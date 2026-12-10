import base64
import binascii
import json
import logging
import os
import re
from decimal import Decimal
from functools import cached_property, lru_cache

import boto3
from botocore.config import Config
from botocore.exceptions import BotoCoreError, ClientError

from documents import Documents
from records import Records
from store import Store, record
from validation import RequestError, identifier, object_input


LOGGER = logging.getLogger(__name__)
CLIENT_CONFIG = Config(connect_timeout=2, read_timeout=4, retries={"mode": "standard", "total_max_attempts": 3})
THROTTLING = {
    "ProvisionedThroughputExceededException", "Throttling", "ThrottlingException",
    "RequestLimitExceeded", "TooManyRequestsException", "SlowDown",
}
CONFLICTS = {"ConditionalCheckFailedException", "TransactionConflictException"}
MAX_BODY_BYTES = 256 * 1024
MAX_RESPONSE_BYTES = 5 * 1024 * 1024


@lru_cache
def resources():
    store = Store(boto3.client("dynamodb", config=CLIENT_CONFIG), os.environ["TABLE_NAME"])
    s3 = boto3.client("s3", config=CLIENT_CONFIG.merge(Config(signature_version="s3v4")))
    documents = Documents(s3, store, os.environ["BUCKET_NAME"], int(os.getenv("MAX_DOCUMENT_BYTES", 10 * 1024 * 1024)))
    return store, documents, boto3.client("cognito-idp", config=CLIENT_CONFIG)


def staff_groups(claim):
    if isinstance(claim, str):
        # HTTP API serializes array-valued claims as strings in some event formats.
        try:
            claim = json.loads(claim)
        except ValueError:
            claim = re.split(r"[\s,]+", claim.strip("[] "))
    return {entry for entry in claim if isinstance(entry, str)} if isinstance(claim, list) else set()


class Staff:
    def __init__(self, event, store, cognito):
        claims = event.get("requestContext", {}).get("authorizer", {}).get("jwt", {}).get("claims") or {}
        if claims.get("token_use") != "access":
            raise RequestError(401, "Please sign in again.")
        groups = staff_groups(claims.get("cognito:groups"))
        if not groups.intersection(("admin", "counselor")):
            raise RequestError(403, "This account does not have staff access.")
        try:
            self.id = identifier(claims.get("sub"))
        except RequestError:
            raise RequestError(401, "Please sign in again.") from None
        self.role = "admin" if "admin" in groups else "counselor"
        self.token = next((value for key, value in (event.get("headers") or {}).items() if key.lower() == "authorization"), "")
        self.fallback_name = claims.get("username") or "Staff member"
        self.store = store
        self.cognito = cognito

    @cached_property
    def cached(self):
        return self.store.get("profiles", self.id)

    def name(self, refresh=False):
        return self.profile(refresh)["full_name"]

    def profile(self, refresh=False):
        if self.cached and not refresh and "first_last_name" in self.cached:
            return self.cached
        _, separator, token = self.token.partition(" ")
        if not separator or not token:
            raise RequestError(401, "Please sign in again.")
        try:
            user = self.cognito.get_user(AccessToken=token)
        except ClientError as error:
            if error.response["Error"]["Code"] in ("NotAuthorizedException", "UserNotFoundException", "UserNotConfirmedException"):
                raise RequestError(401, "Please sign in again.") from None
            raise
        attributes = {item["Name"]: item["Value"].strip() for item in user["UserAttributes"]}
        first, last = attributes.get("given_name"), attributes.get("family_name")
        first_last_name = f"{first} {last}" if first and last else None
        fields = {
            "first_last_name": first_last_name,
            "full_name": attributes.get("name") or first_last_name or attributes.get("email") or self.fallback_name,
        }
        if not self.cached or any(key not in self.cached or self.cached[key] != value for key, value in fields.items()):
            saved = record("profiles", self.id, fields)
            try:
                self.store.commit(self.store.put(saved, self.cached))
            except ClientError as error:
                if error.response["Error"]["Code"] not in CONFLICTS:
                    raise
            self.cached = saved
        return self.cached


def parse_body(event):
    raw = event.get("body")
    if not isinstance(raw, str) or len(raw) > MAX_BODY_BYTES * 2:
        raise RequestError(400, "Invalid request body.")
    try:
        raw = base64.b64decode(raw, validate=True) if event.get("isBase64Encoded") else raw.encode()
        if len(raw) > MAX_BODY_BYTES:
            raise RequestError(413, "Request is too large.")
        return object_input(json.loads(raw))
    except (ValueError, UnicodeError, binascii.Error):
        raise RequestError(400, "Invalid JSON request.") from None


def number(value):
    if isinstance(value, Decimal) and value == value.to_integral_value():
        return int(value)
    if isinstance(value, Decimal):
        return float(value)
    raise TypeError("Unsupported response value")


def response(status, data):
    body = json.dumps(data, default=number, separators=(",", ":"), ensure_ascii=False)
    if len(body.encode()) > MAX_RESPONSE_BYTES:
        return response(413, {"message": "This record is too large to load in one request."})
    return {
        "statusCode": status,
        "headers": {"content-type": "application/json", "cache-control": "no-store", "x-content-type-options": "nosniff"},
        "body": body,
    }


def lambda_handler(event, context):
    try:
        store, documents, cognito = resources()
        staff = Staff(event, store, cognito)
        request = parse_body(event)
        records = Records(store, documents, staff, context.get_remaining_time_in_millis)
        return response(200, records.run(request))
    except RequestError as error:
        return response(error.status, {"message": str(error)})
    except ClientError as error:
        code = error.response["Error"]["Code"]
        reasons = {reason.get("Code") for reason in error.response.get("CancellationReasons", [])}
        if code in THROTTLING or reasons.intersection({"ProvisionedThroughputExceeded", "ThrottlingError"}):
            return response(503, {"message": "The office is busy. Please retry in a moment."})
        if code in CONFLICTS or reasons.intersection({"ConditionalCheckFailed", "TransactionConflict"}):
            return response(409, {"message": "This record changed in another request. Refresh and retry."})
        LOGGER.error("AWS service operation failed: %s (%s)", error.operation_name, code)
    except BotoCoreError as error:
        LOGGER.error("AWS request failed: %s", type(error).__name__)
    except Exception as error:
        # Exception text can contain record content or signed credentials.
        LOGGER.error("Unhandled API error: %s", type(error).__name__)
    return response(500, {"message": "Could not complete the request. Please try again."})
