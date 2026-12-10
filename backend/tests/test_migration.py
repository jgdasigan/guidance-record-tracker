import sys
import tempfile
import unittest
from pathlib import Path
from uuid import uuid4

import boto3
from moto import mock_aws

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from migrate_supabase import TABLES, migrate, prepare


class MigrationTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.files = Path(directory.name).resolve()
        self.student, self.document, self.counselor = (str(uuid4()) for _ in range(3))
        self.object_path = self.files / "legacy" / "scan.PDF"
        self.object_path.parent.mkdir()
        self.object_path.write_bytes(b"%PDF-1")
        self.export = {table: [] for table in TABLES}
        self.export.update(
            profiles=[{"id": self.counselor, "full_name": "Former Counselor"}],
            school_settings=[{"id": True, "school_name": "Sample School", "office_name": "Guidance"}],
            students=[{"id": self.student, "full_name": "Sample Student"}],
            documents=[{"id": self.document, "student_id": self.student, "storage_path": "legacy/scan.PDF"}],
            session_logs=[{"id": str(uuid4()), "student_id": self.student, "counselor_id": self.counselor}],
        )

    def test_preflight_validates_files_and_preserves_audit_names(self):
        items, files = prepare(self.export, self.files)
        target = f"documents/{self.student}/{self.document}.pdf"
        self.assertEqual(list(files), [target])
        self.assertEqual(next(row for row in items if row["pk"] == "sessions")["counselor_name"], "Former Counselor")
        self.object_path.unlink()
        with self.assertRaisesRegex(ValueError, "missing from the local object export"):
            prepare(self.export, self.files)

    @mock_aws
    def test_apply_is_repeatable_and_refuses_to_overwrite_edits(self):
        region_name = "us-east-1"
        s3 = boto3.client("s3", region_name=region_name)
        s3.create_bucket(Bucket="private-migration")
        dynamodb = boto3.resource("dynamodb", region_name=region_name)
        table = dynamodb.create_table(
            TableName="records",
            AttributeDefinitions=[{"AttributeName": field, "AttributeType": "S"} for field in ("pk", "sk")],
            KeySchema=[{"AttributeName": "pk", "KeyType": "HASH"}, {"AttributeName": "sk", "KeyType": "RANGE"}],
            ProvisionedThroughput={"ReadCapacityUnits": 12, "WriteCapacityUnits": 12},
        )
        items, files = prepare(self.export, self.files)
        migrate(table, s3, "private-migration", items, files)
        migrate(table, s3, "private-migration", items, files)
        self.assertEqual(table.scan()["Count"], len(items))
        existing = table.get_item(Key={"pk": "students", "sk": self.student})["Item"]
        table.put_item(Item={**existing, "full_name": "Changed after import"})
        with self.assertRaisesRegex(ValueError, "existing students item differs"):
            migrate(table, s3, "private-migration", items, files)


if __name__ == "__main__":
    unittest.main()
