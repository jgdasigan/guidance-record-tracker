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

    def test_incident_report_draft_prefills_only_known_facts_from_the_selected_student_and_case(self):
        student = self.create_student()
        other_student = self.create_student("Another Student")
        case = new_id()
        self.request("createCase", studentId=student, id=case, input={
            "title": "Sample case", "violations": ["other"], "sanctions": ["parent_conference"],
            "narrative": "Private case narrative", "sanctionProgress": "pending", "occurredOn": "2026-12-10",
            "perpetrator": "Sample Student", "victim": "Other Participant",
        })
        with patch("records.datetime", wraps=datetime) as clock:
            clock.now.return_value = datetime(2026, 12, 10, 17, tzinfo=timezone.utc)
            draft = self.request("fetchIncidentReportDraft", studentId=student, caseId=case)
        values = draft["values"]
        labels = {field["key"]: field["label"] for section in draft["sections"] for field in section["fields"]}
        self.assertEqual(draft["schemaVersion"], 1)
        self.assertEqual(set(labels), set(values))
        self.assertEqual(labels["what_happened"], "What happened?")
        self.assertEqual(values["report_date"], "2026-12-11")
        self.assertEqual(values["incident_when"], "2026-12-10")
        self.assertEqual(values["student_name"], "Sample Student")
        self.assertEqual(values["grade_section"], "7 / Alpha")
        self.assertEqual(values["age"], "12")
        self.assertEqual(values["others_involved"], "Other Participant")
        self.assertEqual(values["prepared_by"], "Sample Counselor")
        self.assertEqual(values["what_happened"], "Private case narrative")
        self.assertEqual(values["actions"], [])
        self.assertEqual(values["attachments"], [])
        for field in ("guardian_contact", "location", "witness_one", "reviewed_by", "acknowledged_on"):
            self.assertEqual(values[field], "")
        no_case = self.request("fetchIncidentReportDraft", studentId=student)["values"]
        self.assertEqual(no_case["student_name"], values["student_name"])
        self.assertEqual(no_case["what_happened"], "")
        self.request("fetchIncidentReportDraft", studentId=other_student, caseId=case, expected=404)
        self.request("fetchIncidentReportDraft", studentId=student, caseId="bad-id", expected=400)
        self.request("fetchIncidentReportDraft", studentId=student, groups='["unapproved"]', expected=403)

    def test_generated_pdfs_are_saved_in_student_documents_with_optional_case_link(self):
        student, case = self.create_student(), new_id()
        self.request("createCase", studentId=student, id=case, input={
            "title": "Sample case", "violations": ["other"], "sanctionProgress": "pending",
        })
        self.request("updateStudentStatus", studentId=student, status="cleared", description="Reviewed")
        incident, certificate = new_id(), new_id()
        self.upload(student, incident, docType="incident_report", title="Incident Report", caseHistoryId=case)
        self.upload(student, certificate, docType="good_moral_certificate", title="Good Moral Certificate")
        documents = {row["id"]: row for row in self.request("fetchStudentDetail", studentId=student)["documents"]}
        self.assertEqual(documents[incident]["doc_type"], "incident_report")
        self.assertEqual(documents[incident]["case_history_id"], case)
        self.assertEqual(documents[certificate]["doc_type"], "good_moral_certificate")
        self.assertIsNone(documents[certificate]["case_history_id"])

    def test_batch_is_validated_and_retries_do_not_duplicate_history(self):
        row = {"id": new_id(), "input": student_data()}
        invalid = {"id": new_id(), "input": {**student_data(), "age": True}}
        self.request("createStudents", students=[row, invalid], expected=400)
        self.assertIsNone(self.store.get("students", row["id"]))
        self.request("createStudents", students=[row])
        self.request("createStudents", students=[row])
        events = self.request("fetchStudentDetail", studentId=row["id"])["events"]
        self.assertEqual(len(events), 1)

    def test_batch_import_saves_separate_name_parts_and_derives_the_display_name(self):
        student = new_id()
        names = {"last_name": "SAMPLE", "first_name": "ANA PAULA", "middle_name": "P."}
        self.request("createStudents", students=[{"id": student, "input": {**student_data("Wrong name"), **names}}])

        def name_fields():
            saved = next(item for item in self.request("fetchStudents")["items"] if item["id"] == student)
            return {key: saved[key] for key in (*names, "full_name")}

        full_name = "SAMPLE, ANA PAULA, P."
        self.assertEqual(name_fields(), {**names, "full_name": full_name})
        self.request("updateStudent", studentId=student, input=student_data(full_name))
        self.assertEqual(name_fields(), {**names, "full_name": full_name})
        self.request("updateStudent", studentId=student, input={**student_data(), "first_name": "Incomplete"}, expected=400)
        self.assertEqual(name_fields(), {**names, "full_name": full_name})
        self.request("updateStudent", studentId=student, input={**student_data(), **names, "middle_name": None})
        self.assertEqual(name_fields(), {**names, "middle_name": None, "full_name": "SAMPLE, ANA PAULA"})
        self.request("updateStudent", studentId=student, input=student_data("Another Name"))
        self.assertEqual(name_fields(), {**dict.fromkeys(names), "full_name": "Another Name"})

    def test_class_adviser_is_saved_and_can_be_changed_or_cleared(self):
        student = new_id()
        input_data = student_data()
        row = {"id": student, "input": {**input_data, "class_adviser": "  María P. Niño  "}}
        self.request("createStudents", students=[row])
        self.request("createStudents", students=[row])

        def adviser():
            return next(item["class_adviser"] for item in self.request("fetchStudents")["items"] if item["id"] == student)

        self.assertEqual(adviser(), "María P. Niño")
        self.request("updateStudent", studentId=student, input=input_data)
        self.assertEqual(adviser(), "María P. Niño")
        self.request("updateStudent", studentId=student, input={**input_data, "class_adviser": "New Adviser"})
        self.assertEqual(adviser(), "New Adviser")
        self.request("updateStudent", studentId=student, input={**input_data, "class_adviser": None})
        self.assertIsNone(adviser())
        self.request("updateStudent", studentId=student, input={**input_data, "class_adviser": 23}, expected=400)

    def test_legacy_record_without_class_adviser_returns_null(self):
        student = self.create_student()
        original = self.store.get("students", student)
        legacy = {key: value for key, value in original.items() if key != "class_adviser"}
        self.store.commit(self.store.put(legacy, original))
        self.assertIsNone(self.request("fetchStudents")["items"][0]["class_adviser"])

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
