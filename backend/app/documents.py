import re
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta

from botocore.exceptions import BotoCoreError, ClientError

from records import document_fields, not_found
from store import record, revise
from validation import DOCUMENT_MIME, RequestError, choice, identifier, invalid


URL_LIFETIME = 300
LEASE_TIME = timedelta(seconds=45)
PATH_PATTERN = re.compile(r"documents/([a-f0-9-]{36})/([a-f0-9-]{36})\.([a-z0-9]{1,8})")


class Documents:
    def __init__(self, client, store, bucket, max_bytes):
        self.client = client
        self.store = store
        self.bucket = bucket
        self.max_bytes = max_bytes

    @staticmethod
    def staging_path(item):
        return "staging/" + item["storage_path"].removeprefix("documents/")

    def begin(self, student, document_id, data, staff, now):
        student_id = student["id"]
        size = data.get("size")
        if type(size) is not int or not 1 <= size <= self.max_bytes:
            raise invalid("file size (maximum 10 MB)")
        extension = data.get("extension")
        if not isinstance(extension, str):
            raise invalid("file extension")
        choice(extension, DOCUMENT_MIME, "file extension")
        case_id = data.get("caseHistoryId")
        case = None
        if case_id is not None:
            case_id = identifier(case_id, "case ID")
            case = self.store.get("cases", case_id, student_id)
            if not case:
                raise not_found()
        fields = {
            **document_fields(data), "case_history_id": case_id, "extension": extension,
            "size": size, "created_by": staff.id, "storage_path": f"documents/{student_id}/{document_id}.{extension}",
        }
        item = self.store.get("documents", document_id, student_id)
        if item:
            if item.get("state") != "pending" or any(item.get(key) != value for key, value in fields.items()):
                raise RequestError(409, "This upload has already started.")
        else:
            item = record("documents", document_id, {
                **fields, "state": "pending", "created_at": now.isoformat(),
            }, student_id)
            operations = [self.store.guard(student), self.store.put(item)]
            if case:
                operations.append(self.store.guard(case))
            self.store.commit(*operations)
        content_type = DOCUMENT_MIME[extension]
        return self.client.generate_presigned_post(
            Bucket=self.bucket, Key=self.staging_path(item),
            Fields={"Content-Type": content_type},
            Conditions=[{"Content-Type": content_type}, ["content-length-range", size, size]],
            ExpiresIn=URL_LIFETIME,
        )

    def finish(self, student, document_id, staff, now):
        student_id = student["id"]
        item = self.store.get("documents", document_id, student_id)
        if not item or item.get("created_by") != staff.id:
            raise not_found()
        if item["state"] == "ready":
            return document_id
        if item["state"] != "pending" or item.get("upload_lease", 0) > int(now.timestamp()):
            raise RequestError(409, "An upload is already being processed. Try again shortly.")
        source = self.staging_path(item)
        try:
            uploaded = self.client.head_object(Bucket=self.bucket, Key=source)
        except ClientError as error:
            # S3 returns 403 for a missing object when the role cannot list the bucket.
            if error.response["Error"]["Code"] in ("404", "403", "NotFound", "NoSuchKey"):
                raise RequestError(409, "The file has not reached storage. Upload it again.") from None
            raise
        content_type = DOCUMENT_MIME[item["extension"]]
        if uploaded["ContentLength"] != item["size"] or uploaded["ContentType"] != content_type:
            raise invalid("uploaded file")
        # A finalize lease prevents a delete from racing with the copy to the permanent key.
        leased = revise(item, {"upload_lease": int((now + LEASE_TIME).timestamp())})
        self.store.commit(self.store.guard(student), self.store.put(leased, item))
        self.client.copy_object(
            Bucket=self.bucket, Key=item["storage_path"], CopySource={"Bucket": self.bucket, "Key": source},
            CopySourceIfMatch=uploaded["ETag"], MetadataDirective="REPLACE", ContentType=content_type,
            CacheControl="private, no-store", ContentDisposition=self.disposition(item["extension"]),
        )
        finished = revise(leased, {"state": "ready", "created_at": now.isoformat()})
        finished.pop("upload_lease", None)
        # The lease tracks the copy until the document is visible.
        self.store.commit(self.store.put(finished, leased))
        try:
            self.client.delete_object(Bucket=self.bucket, Key=source)
        except (BotoCoreError, ClientError):
            # The bucket lifecycle will remove any staged data we could not clean up.
            pass
        return document_id

    def delete(self, item, now, student=None):
        if item.get("upload_lease", 0) > int(now.timestamp()):
            raise RequestError(409, "A file upload is finishing. Retry the deletion in a moment.")
        if item["state"] != "deleting":
            marked = revise(item, {"state": "deleting"})
            operations = [self.store.put(marked, item)]
            if student:
                operations.append(self.store.guard(student))
            self.store.commit(*operations)
            item = marked
        self.client.delete_object(Bucket=self.bucket, Key=item["storage_path"])
        self.store.commit(self.store.delete(item))

    @staticmethod
    def disposition(extension):
        return "attachment" if extension in ("doc", "docx") else "inline"

    def signed_urls(self, paths):
        if not isinstance(paths, list) or len(paths) > 50 or any(not isinstance(path, str) or len(path) > 100 for path in paths):
            raise invalid("file paths (maximum 50)")

        def signed(path):
            match = PATH_PATTERN.fullmatch(path)
            if not match:
                return path, None
            student_id, document_id, extension = match.groups()
            if extension not in DOCUMENT_MIME:
                return path, None
            item = self.store.get("documents", document_id, student_id)
            if not item or item.get("state") != "ready" or item.get("storage_path") != path:
                return path, None
            student = self.store.get("students", student_id)
            if not student or student.get("deleting"):
                return path, None
            return path, self.client.generate_presigned_url(
                "get_object", ExpiresIn=URL_LIFETIME,
                Params={
                    "Bucket": self.bucket, "Key": path, "ResponseContentType": DOCUMENT_MIME[extension],
                    "ResponseContentDisposition": self.disposition(extension),
                    "ResponseCacheControl": "private, no-store",
                },
            )

        with ThreadPoolExecutor(max_workers=8) as executor:
            return {path: url for path, url in executor.map(signed, dict.fromkeys(paths)) if url}
