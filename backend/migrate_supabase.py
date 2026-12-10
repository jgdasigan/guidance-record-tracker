import argparse
import hashlib
import json
import sys
from collections import Counter
from pathlib import Path, PurePosixPath
from uuid import uuid4

from app.validation import DOCUMENT_MIME, RequestError, identifier


TABLES = {
    "students": "students",
    "case_history": "cases",
    "action_plans": "plans",
    "session_logs": "sessions",
    "status_events": "events",
    "documents": "documents",
    "call_slips": "callSlips",
    "waivers": "waivers",
    "alerts": "alerts",
}


def export_rows(export, table):
    rows = export.get(table)
    if not isinstance(rows, list) or not all(isinstance(row, dict) for row in rows):
        raise ValueError(f"Missing or invalid {table} export.")
    return rows


def file_source(root, key):
    if not isinstance(key, str) or "\\" in key:
        raise ValueError("Invalid source document path.")
    relative = PurePosixPath(key)
    if relative.is_absolute() or ".." in relative.parts:
        raise ValueError("Invalid source document path.")
    local = root.joinpath(*relative.parts).resolve()
    if not local.is_relative_to(root) or not local.is_file():
        raise ValueError("A document is missing from the local object export.")
    extension = local.suffix.lower().removeprefix(".")
    if extension not in DOCUMENT_MIME:
        raise ValueError("The export contains a document with an unsupported extension.")
    return local, extension


def prepare(export, root):
    names = {identifier(row.get("id")): row.get("full_name") for row in export_rows(export, "profiles")}
    students, cases, documents = set(), set(), set()
    items, files, keys = [], {}, set()
    for source, collection in TABLES.items():
        for row in export_rows(export, source):
            record_id = identifier(row.get("id"))
            item = {**row, "pk": collection}
            if source == "students":
                students.add(record_id)
                item["sk"] = record_id
            else:
                student_id = identifier(row.get("student_id"))
                if student_id not in students:
                    raise ValueError(f"The {source} export refers to a missing student.")
                if source == "alerts":
                    record_id = identifier(row.get("case_history_id"))
                    item.update(id=record_id, legacy_id=row["id"])
                    if (student_id, record_id) not in cases:
                        raise ValueError("An alert refers to a missing case.")
                item["sk"] = f"{student_id}#{record_id}"
                if source == "case_history":
                    if not isinstance(row.get("violations"), list) or not isinstance(row.get("sanctions"), list):
                        raise ValueError("Case exports must use the combined-case schema.")
                    cases.add((student_id, record_id))
                elif source == "documents":
                    if row.get("case_history_id") and (student_id, row["case_history_id"]) not in cases:
                        raise ValueError("A document refers to a missing case.")
                    local, extension = file_source(root, row.get("storage_path"))
                    key = f"documents/{student_id}/{record_id}.{extension}"
                    item.update(storage_path=key, state="ready")
                    documents.add((student_id, record_id))
                    files[key] = (local, extension)
                elif source in ("call_slips", "waivers"):
                    if row.get("document_id") and (student_id, row["document_id"]) not in documents:
                        raise ValueError("A form refers to a missing document.")
                elif source == "session_logs":
                    item["counselor_name"] = names.get(row.get("counselor_id"))
                elif source == "status_events":
                    item["actor_name"] = names.get(row.get("changed_by"))
            key = (item["pk"], item["sk"])
            if key in keys:
                raise ValueError(f"The {source} export contains a duplicate record.")
            keys.add(key)
            items.append(item)

    settings = export_rows(export, "school_settings")
    if len(settings) != 1 or not all(isinstance(settings[0].get(field), str) for field in ("school_name", "office_name")):
        raise ValueError("The export must contain one school settings record.")
    items.append({"pk": "settings", "sk": "school", **{field: settings[0][field] for field in ("school_name", "office_name")}})
    return items, files


def migrate(table, s3, bucket, items, files):
    from botocore.exceptions import ClientError

    def key(item):
        return {field: item[field] for field in ("pk", "sk")}

    def matches(existing, item):
        return existing is not None and {field: value for field, value in existing.items() if field != "revision"} == item

    pending = []
    for item in items:
        existing = table.get_item(Key=key(item), ConsistentRead=True).get("Item")
        if existing and not matches(existing, item):
            raise ValueError(f"An existing {item['pk']} item differs. Use an empty target or reconcile before retrying.")
        if not existing:
            pending.append(item)
    for storage_path, (local, extension) in files.items():
        with local.open("rb") as source:
            checksum = hashlib.file_digest(source, "sha256").hexdigest()
            source.seek(0)
            try:
                s3.put_object(
                    Bucket=bucket, Key=storage_path, Body=source, ContentType=DOCUMENT_MIME[extension],
                    ContentDisposition="attachment" if extension in ("doc", "docx") else "inline",
                    CacheControl="private, no-store", Metadata={"sha256": checksum}, IfNoneMatch="*",
                )
            except ClientError as error:
                if error.response["Error"]["Code"] not in ("PreconditionFailed", "412"):
                    raise
                stored = s3.head_object(Bucket=bucket, Key=storage_path)
                if stored.get("Metadata", {}).get("sha256") != checksum:
                    raise ValueError("A destination attachment differs from the export.")
    for item in pending:
        try:
            table.put_item(Item={**item, "revision": uuid4().hex}, ConditionExpression="attribute_not_exists(pk)")
        except ClientError as error:
            if error.response["Error"]["Code"] != "ConditionalCheckFailedException":
                raise
            existing = table.get_item(Key=key(item), ConsistentRead=True).get("Item")
            if not matches(existing, item):
                raise ValueError(f"An existing {item['pk']} item changed during the migration.") from None


def main():
    parser = argparse.ArgumentParser(description="Preflight or import an offline Supabase export into an AWS stack.")
    parser.add_argument("--export", type=Path, required=True, help="Local JSON export")
    parser.add_argument("--files", type=Path, required=True, help="Directory holding the downloaded bucket contents")
    parser.add_argument("--apply", action="store_true", help="Write to AWS; omitted by default")
    parser.add_argument("--table")
    parser.add_argument("--bucket")
    parser.add_argument("--region")
    args = parser.parse_args()
    if args.apply and not (args.table and args.bucket and args.region):
        parser.error("--apply requires --table, --bucket, and --region")
    try:
        with args.export.open(encoding="utf-8-sig") as source:
            export = json.load(source)
        if not isinstance(export, dict):
            raise ValueError("Expected a JSON object export.")
        items, files = prepare(export, args.files.resolve())
        print(f"Preflight passed: {dict(Counter(item['pk'] for item in items))}, {len(files)} attachment objects.")
        if args.apply:
            import boto3

            aws = boto3.Session(region_name=args.region)
            migrate(aws.resource("dynamodb").Table(args.table), aws.client("s3"), args.bucket, items, files)
            print("Migration complete.")
        return 0
    except (OSError, RequestError) as error:
        print(f"Migration blocked: {type(error).__name__}. Check the export, UUIDs, and file access.", file=sys.stderr)
    except ValueError as error:
        print(f"Migration blocked: {error}", file=sys.stderr)
    except Exception as error:
        print(f"Migration did not complete: {type(error).__name__}. Check AWS credentials, target names, and permissions before retrying.", file=sys.stderr)
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
