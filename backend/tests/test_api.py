import base64
import json
import sys
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import Mock, patch
from uuid import uuid4

import boto3
from botocore.config import Config
from moto import mock_aws

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "app"))

import handler
from documents import Documents
from store import Store, revise


def new_id():
    return str(uuid4())


def student_data(name="Sample Student"):
    return {"full_name": name, "grade_level": "7", "section": "Alpha", "sex": "female", "age": 12}


class ApiTests(unittest.TestCase):
    def setUp(self):
        aws = mock_aws()
        aws.start()
        self.addCleanup(aws.stop)
        dynamodb = boto3.client("dynamodb", region_name="us-east-1")
        dynamodb.create_table(
            TableName="records",
            AttributeDefinitions=[{"AttributeName": field, "AttributeType": "S"} for field in ("pk", "sk")],
            KeySchema=[{"AttributeName": "pk", "KeyType": "HASH"}, {"AttributeName": "sk", "KeyType": "RANGE"}],
            ProvisionedThroughput={"ReadCapacityUnits": 12, "WriteCapacityUnits": 12},
        )
        self.store = Store(dynamodb, "records")
        self.s3 = boto3.client("s3", region_name="us-east-1", config=Config(signature_version="s3v4"))
        self.s3.create_bucket(Bucket="private-records")
        self.staff_id = new_id()
        cognito = Mock()
        cognito.get_user.return_value = {"UserAttributes": [{"Name": "name", "Value": "Sample Counselor"}]}
        resources = patch.object(handler, "resources", return_value=(
            self.store, Documents(self.s3, self.store, "private-records", 10 * 1024 * 1024), cognito,
        ))
        resources.start()
        self.addCleanup(resources.stop)

    def request(self, action, *, groups='["counselor"]', token_use="access", expected=200, **payload):
        result = handler.lambda_handler({
            "requestContext": {"authorizer": {"jwt": {"claims": {
                "sub": self.staff_id, "cognito:groups": groups, "token_use": token_use,
            }}}},
            "headers": {"authorization": "Bearer test-token"},
            "body": json.dumps({"action": action, **payload}),
        }, Mock(get_remaining_time_in_millis=lambda: 20_000))
        value = json.loads(result["body"])
        self.assertEqual(result["statusCode"], expected, value)
        self.assertEqual(result["headers"]["cache-control"], "no-store")
        return value

    def create_student(self, name="Sample Student"):
        student = new_id()
        self.assertEqual(self.request("createStudent", id=student, input=student_data(name)), student)
        return student

    def upload(self, student, document, **fields):
        ticket = self.request("beginUpload", studentId=student, documentId=document, input={
            "extension": "pdf", "docType": "other", "title": "Sample attachment", "size": 6, **fields,
        })
        key = ticket["fields"]["key"]
        conditions = json.loads(base64.b64decode(ticket["fields"]["policy"]))["conditions"]
        self.assertIn(["content-length-range", 6, 6], conditions)
        self.assertTrue(key.startswith("staging/"))
        self.s3.put_object(Bucket="private-records", Key=key, Body=b"%PDF-1", ContentType="application/pdf")
        self.assertEqual(self.request("finishUpload", studentId=student, documentId=document), document)
        self.assertEqual(self.request("finishUpload", studentId=student, documentId=document), document)
        return key.replace("staging/", "documents/", 1)

    def test_staff_role_boundaries(self):
        self.request("fetchStudents", groups='["not-admin"]', expected=403)
        self.request("fetchStudents", token_use="id", expected=401)
        profile = self.request("fetchProfile", groups="[admin counselor]")
        self.assertEqual(profile, {"id": self.staff_id, "full_name": "Sample Counselor", "role": "admin"})
        student = self.create_student()
        self.request("deleteStudent", studentId=student, expected=403)
        self.assertTrue(self.store.get("students", student))

    def test_case_transitions_and_acknowledgement(self):
        student = self.create_student()
        case = new_id()
        payload = {
            "title": "Sample case", "violations": ["other"], "sanctions": ["parent_conference"],
            "narrative": "Private case narrative", "sanctionProgress": "pending", "recordedBy": new_id(),
        }
        self.request("createCase", studentId=student, id=case, input=payload)
        self.request("createCase", studentId=student, id=case, input=payload)
        student_item = self.store.get("students", student)
        self.assertEqual(student_item["status"], "under_assessment")
        alerts = self.request("fetchAlerts")["items"]
        self.assertEqual([(alert["id"], alert["student_name"]) for alert in alerts], [(case, "Sample Student")])
        case_marks = self.request("fetchCaseMarks")["items"]
        self.assertNotIn("narrative", case_marks[0])

        self.request("updateCase", studentId=student, caseId=case, input={**payload, "sanctions": []})
        self.assertEqual(self.request("fetchAlerts")["items"], [])
        self.request("updateCase", studentId=student, caseId=case, input=payload)
        self.request("acknowledgeAlert", studentId=student, alertId=case)
        self.request("updateCase", studentId=student, caseId=case, input={**payload, "sanctions": []})
        self.assertIsNotNone(self.request("fetchAlerts")["items"][0]["acknowledged_at"])
        self.request("updateStudentStatus", studentId=student, status="cleared", description="Reviewed")

        detail = self.request("fetchStudentDetail", studentId=student)
        self.assertEqual([event["to_status"] for event in detail["events"]], ["cleared", "under_assessment", "cleared"])
        self.assertEqual(detail["events"][0]["actor_name"], "Sample Counselor")
        self.assertEqual(detail["cases"][0]["recorded_by"], self.staff_id)
        self.request("deleteCase", studentId=student, caseId=case)
        self.assertEqual(self.request("fetchAlerts")["items"], [])

    def test_batch_is_validated_and_retries_do_not_duplicate_history(self):
        row = {"id": new_id(), "input": student_data()}
        invalid = {"id": new_id(), "input": {**student_data(), "age": True}}
        self.request("createStudents", students=[row, invalid], expected=400)
        self.assertIsNone(self.store.get("students", row["id"]))
        self.request("createStudents", students=[row])
        self.request("createStudents", students=[row])
        events = self.request("fetchStudentDetail", studentId=row["id"])["events"]
        self.assertEqual(len(events), 1)

    def test_edit_window_and_attribution_are_server_enforced(self):
        student = self.create_student()
        session = new_id()
        self.request("createSession", studentId=student, id=session, input={
            "sessionDate": "2026-11-05", "sessionType": "routine", "notes": "Sample session", "counselorId": new_id(),
        })
        item = self.store.get("sessions", session, student)
        self.assertEqual(item["counselor_id"], self.staff_id)
        self.assertEqual(item["counselor_name"], "Sample Counselor")
        expired = (datetime.now(timezone.utc) - timedelta(hours=2)).isoformat()
        self.store.commit(self.store.put(revise(item, {"created_at": expired}), item))
        self.request("deleteSession", studentId=student, sessionId=session, expected=409)

    def test_large_student_history_is_paginated(self):
        student = self.create_student()
        plan_ids = {new_id() for _ in range(12)}
        for plan_id in plan_ids:
            self.request("createPlan", studentId=student, id=plan_id, input={"goal": "Sample goal"})
        first = self.request("fetchStudentDetail", studentId=student)
        self.assertEqual(len(first["plans"]), 10)
        self.assertEqual(set(first["cursors"]), {"plans"})
        second = self.request("fetchStudentDetail", studentId=student, cursors=first["cursors"])
        self.assertEqual(second["cursors"], {})
        self.assertEqual({item["id"] for item in first["plans"] + second["plans"]}, plan_ids)
        self.request("fetchStudentDetail", studentId=student, cursors={"plans": f"{new_id()}#{new_id()}"}, expected=400)

    def test_document_upload_linking_and_delete(self):
        student = self.create_student()
        other = self.create_student("Other Student")
        document, waiver = new_id(), new_id()
        self.request("beginUpload", studentId=student, documentId=new_id(), expected=400, input={
            "extension": "pdf", "docType": "other", "title": "Oversized", "size": 10 * 1024 * 1024 + 1,
        })
        path = self.upload(student, document)
        waiver_data = {"guardianName": "Sample Guardian", "purpose": "Sample purpose", "documentId": document}
        self.request("insertWaiver", studentId=other, id=waiver, input=waiver_data, expected=404)
        self.request("insertWaiver", studentId=student, id=waiver, input=waiver_data)
        detail = self.request("fetchStudentDetail", studentId=student)
        self.assertEqual(detail["waivers"][0]["document"]["storage_path"], path)
        urls = self.request("signedDocumentUrls", paths=[path, path.replace("documents/", "staging/"), path + "x"])
        self.assertEqual(list(urls), [path])
        self.assertIn("X-Amz-Expires=300", urls[path])
        self.request("deleteStudentFile", studentId=student, documentId=document)
        self.assertEqual(self.request("signedDocumentUrls", paths=[path]), {})
        self.assertIsNone(self.request("fetchStudentDetail", studentId=student)["waivers"][0]["document_id"])
        with self.assertRaises(self.s3.exceptions.ClientError):
            self.s3.head_object(Bucket="private-records", Key=path)

    def test_admin_delete_resumes_after_partial_failure(self):
        student = self.create_student()
        document = new_id()
        self.upload(student, document)
        self.request("deleteStudent", studentId=student, groups="other-admin", expected=403)
        self.request("deleteStudent", studentId=student, groups='["admin"]')
        self.request("fetchStudentDetail", studentId=student, expected=409)
        self.assertEqual(self.request("fetchStudents")["items"], [])
        self.assertEqual(len(self.request("fetchStudents", groups='["admin"]')["items"]), 1)
        for _ in range(10):
            if self.request("deleteStudent", studentId=student, groups='["admin"]')["done"]:
                break
        else:
            self.fail("Student did not finish deleting.")
        self.assertEqual(self.request("deleteStudent", studentId=student, groups='["admin"]'), {"done": True})
        self.assertIsNone(self.store.get("documents", document, student))


if __name__ == "__main__":
    unittest.main()
