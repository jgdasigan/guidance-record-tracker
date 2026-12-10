from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from uuid import uuid4

from guidance_ai import analyze, draft_narrative
from incident_report import incident_report_draft
from store import record, revise
from validation import (
    DOCUMENT_TYPES, PLAN_STATUSES, STATUSES, RequestError, case_fields, choice,
    date_value, identifier, invalid, object_input, schedule, student_fields, text,
)


DEFAULT_SCHOOL = {
    "school_name": "Napindan Integrated School",
    "office_name": "Guidance and Counseling Office",
}
CHILD_COLLECTIONS = ("cases", "plans", "sessions", "events", "documents", "callSlips", "waivers", "alerts")
DETAIL_COLLECTIONS = CHILD_COLLECTIONS[:-1]
EDIT_WINDOW = timedelta(hours=1)
CASE_MARK_FIELDS = ("id", "student_id", "title", "violations", "sanctions", "sanction_progress", "occurred_on", "created_at")
STUDENT_FIELDS = (
    "id", "full_name", "last_name", "first_name", "middle_name",
    "grade_level", "section", "class_adviser", "sex", "age", "emergency_contact_name",
    "emergency_contact_phone", "emergency_contact_relationship", "status", "created_at", "updated_at",
)


def public_fields(item, fields):
    return {field: item.get(field) for field in fields}


def public_record(item):
    private = {"pk", "sk", "revision", "state", "upload_lease", "size", "extension", "actor_first_last_name"}
    return {key: value for key, value in item.items() if key not in private}


def may_edit(item, now):
    if datetime.fromisoformat(item["created_at"]) < now - EDIT_WINDOW:
        raise RequestError(409, "This can only be changed within an hour of when it was saved.")


def not_found():
    return RequestError(404, "Record not found.")


def by_date(items, field="created_at"):
    if field == "session_date":
        return sorted(items, key=lambda item: item[field], reverse=True)
    return sorted(items, key=lambda item: datetime.fromisoformat(item[field]), reverse=True)


class Records:
    def __init__(self, store, documents, staff, remaining_time=lambda: 20_000):
        self.store = store
        self.documents = documents
        self.staff = staff
        self.remaining_time = remaining_time
        self.now = datetime.now(timezone.utc)
        self.timestamp = self.now.isoformat()

    def input(self, request):
        return object_input(request.get("input"), "record data")

    def student(self, student_id):
        student = self.store.get("students", student_id)
        if not student:
            raise not_found()
        if student.get("deleting"):
            raise RequestError(409, "This student is being deleted.")
        return student

    def child(self, collection, record_id, student_id):
        item = self.store.get(collection, record_id, student_id)
        if not item:
            raise not_found()
        return item

    def status_event(self, student, status, description):
        profile = self.staff.profile()
        return record("events", str(uuid4()), {
            "from_status": student.get("status"), "to_status": status, "description": description,
            "changed_by": self.staff.id, "actor_name": profile["full_name"],
            "actor_first_last_name": profile["first_last_name"], "created_at": self.timestamp,
        }, student["id"])

    def resolve_status_actor_names(self, events):
        # Older entries can use their updater's cached profile without changing stored history.
        actor_ids = {
            event["changed_by"] for event in events
            if not event.get("actor_first_last_name") and event.get("changed_by")
        }
        profiles = {}
        if actor_ids:
            with ThreadPoolExecutor(max_workers=min(8, len(actor_ids))) as executor:
                profiles = dict(zip(actor_ids, executor.map(lambda actor_id: self.store.get("profiles", actor_id), actor_ids)))
        for event in events:
            profile = profiles.get(event.get("changed_by")) or {}
            names = (
                event.get("actor_first_last_name"), profile.get("first_last_name"),
                event.get("actor_name"), profile.get("full_name"),
            )
            event["actor_name"] = next((name for name in names if name and "@" not in name), "Staff member" if any(names) else None)

    def fetch_profile(self, _request):
        return {"id": self.staff.id, "full_name": self.staff.name(refresh=True), "role": self.staff.role}

    def fetch_school(self, _request):
        settings = self.store.get("settings", "school")
        return public_fields(settings, DEFAULT_SCHOOL) if settings else DEFAULT_SCHOOL

    def save_school(self, request):
        data = object_input(request.get("settings"), "school settings")
        settings = {key: text(data.get(key), key.replace("_", " "), 200) for key in DEFAULT_SCHOOL}
        previous = self.store.get("settings", "school")
        item = record("settings", "school", settings)
        self.store.commit(self.store.put(item, previous))

    def list_page(self, collection, request):
        cursor = request.get("cursor")
        if cursor is not None:
            parts = cursor.split("#") if isinstance(cursor, str) else []
            if len(parts) != (1 if collection == "students" else 2):
                raise invalid("page cursor")
            for part in parts:
                identifier(part, "page cursor")
        items, following = self.store.page(collection, after=cursor, limit=80)
        if collection == "students":
            result = [public_fields(item, STUDENT_FIELDS) for item in items
                      if not item.get("deleting") or self.staff.role == "admin"]
        elif collection == "cases":
            result = [public_fields(item, CASE_MARK_FIELDS) for item in items]
        else:
            student_ids = list(dict.fromkeys(item["student_id"] for item in items))
            with ThreadPoolExecutor(max_workers=8) as executor:
                students = dict(zip(student_ids, executor.map(lambda student_id: self.store.get("students", student_id), student_ids)))
            result = []
            for item in items:
                student = students[item["student_id"]]
                if student and not student.get("deleting"):
                    result.append({
                        **public_fields(item, ("id", "student_id", "message", "created_at", "acknowledged_at")),
                        "student_name": student["full_name"],
                        "grade_level": student["grade_level"],
                        "section": student["section"],
                    })
        return {"items": result, "cursor": following}

    def create_students(self, request):
        entries = request.get("students")
        if not isinstance(entries, list) or not 1 <= len(entries) <= 25:
            raise invalid("student batch (maximum 25)")
        validated = []
        seen = set()
        for entry in entries:
            entry = object_input(entry, "student")
            student_id = identifier(entry.get("id"), "student ID")
            if student_id in seen:
                raise invalid("duplicate student ID")
            seen.add(student_id)
            validated.append((student_id, student_fields(self.input(entry))))
        # A stable ID allows an already committed import to be retried after a network failure.
        with ThreadPoolExecutor(max_workers=8) as executor:
            existing = list(executor.map(lambda pair: self.store.get("students", pair[0]), validated))
        operations = []
        for (student_id, fields), previous in zip(validated, existing):
            if previous:
                if previous.get("created_by") != self.staff.id:
                    raise RequestError(409, "Student ID already exists.")
                continue
            student = record("students", student_id, {
                **fields, "status": "cleared", "created_by": self.staff.id,
                "created_at": self.timestamp, "updated_at": self.timestamp,
            })
            event = self.status_event({"id": student_id}, "cleared", None)
            operations.extend((self.store.put(student), self.store.put(event)))
        self.store.commit(*operations)
        return validated[0][0] if request.get("action") == "createStudent" else None

    def change_student(self, student_id, request, status_only):
        student = self.student(student_id)
        if not status_only:
            patch = student_fields(self.input(request), student)
            self.store.commit(self.store.put(revise(student, {**patch, "updated_at": self.timestamp}), student))
            return
        status = choice(request.get("status"), STATUSES, "status")
        note = text(request.get("description"), "status note", 4000, False)
        updated = revise(student, {"status": status, "status_note": note, "updated_at": self.timestamp})
        operations = [self.store.put(updated, student)]
        if student["status"] != status:
            operations.append(self.store.put(self.status_event(student, status, note)))
        self.store.commit(*operations)

    def delete_student(self, student_id):
        if self.staff.role != "admin":
            raise RequestError(403, "Only an administrator can delete a student.")
        student = self.store.get("students", student_id)
        if not student:
            return {"done": True}
        if not student.get("deleting"):
            marked = revise(student, {"deleting": True})
            self.store.commit(self.store.put(marked, student))
            student = marked
        # Keep the tombstone until children and their files are gone, so retrying is safe.
        for collection in CHILD_COLLECTIONS:
            if self.remaining_time() < 3_000:
                return {"done": False}
            page, _cursor = self.store.page(collection, student_id=student_id, limit=8)
            if not page:
                continue
            if collection == "documents":
                for item in page:
                    if self.remaining_time() < 3_000:
                        return {"done": False}
                    self.documents.delete(item, self.now)
            else:
                self.store.commit(*(self.store.delete(item) for item in page))
            return {"done": False}
        self.store.commit(self.store.delete(student))
        return {"done": True}

    def student_detail(self, student_id, cursors):
        self.student(student_id)
        if cursors is None:
            pages = dict.fromkeys(DETAIL_COLLECTIONS)
        else:
            pages = object_input(cursors, "detail cursors")
            if not pages or not set(pages).issubset(DETAIL_COLLECTIONS):
                raise invalid("detail cursors")
            for cursor in pages.values():
                if not isinstance(cursor, str) or not cursor.startswith(f"{student_id}#"):
                    raise invalid("detail cursor")
                identifier(cursor.split("#", 1)[1], "detail cursor")

        def read_page(collection):
            return self.store.page(collection, student_id=student_id, after=pages[collection], limit=10)

        with ThreadPoolExecutor(max_workers=len(pages)) as executor:
            results = dict(zip(pages, executor.map(read_page, pages)))
        records = {collection: results.get(collection, ([], None))[0] for collection in DETAIL_COLLECTIONS}
        self.resolve_status_actor_names(records["events"])
        documents = {
            item["id"]: item for item in records["documents"] if item.get("state") in ("ready", "deleting")
        }
        cases = {item["id"]: item for item in records["cases"]}
        for item in documents.values():
            case_id = item.get("case_history_id")
            if case_id and case_id not in cases:
                cases[case_id] = self.store.get("cases", case_id, student_id)
            item["case_history_id"] = case_id if cases.get(case_id) else None
        records["documents"] = list(documents.values())
        for collection in ("callSlips", "waivers"):
            for form in records[collection]:
                document_id = form.get("document_id")
                if document_id and document_id not in documents:
                    documents[document_id] = self.store.get("documents", document_id, student_id)
                linked = documents.get(document_id)
                if linked and linked.get("state") != "ready":
                    linked = None
                form["document_id"] = linked["id"] if linked else None
                form["document"] = public_fields(linked, ("storage_path", "title")) if linked else None
        detail = {
            collection: [public_record(item) for item in by_date(records[collection], {
                "sessions": "session_date", "callSlips": "scheduled_at",
            }.get(collection, "created_at"))]
            for collection in DETAIL_COLLECTIONS
        }
        return {**detail, "cursors": {collection: cursor for collection, (_, cursor) in results.items() if cursor}}

    def case_change(self, student_id, case_id, request, action):
        student = self.student(student_id)
        previous = self.store.get("cases", case_id, student_id)
        alert = self.store.get("alerts", case_id, student_id)
        if action == "deleteCase":
            if not previous:
                return
            operations = [self.store.guard(student), self.store.delete(previous)]
            if alert:
                operations.append(self.store.delete(alert))
            self.store.commit(*operations)
            return

        creating = action == "createCase"
        if creating and previous:
            if previous.get("recorded_by") != self.staff.id:
                raise RequestError(409, "Case ID already exists.")
            return case_id
        if not creating and not previous:
            raise not_found()
        fields = {**case_fields(self.input(request)), "updated_at": self.timestamp}
        if creating:
            item = record("cases", case_id, {
                **fields, "created_at": self.timestamp, "recorded_by": self.staff.id,
            }, student_id)
        else:
            item = revise(previous, fields)
        operations = [self.store.put(item, previous)]
        if creating and student["status"] == "cleared":
            status, note = "under_assessment", f"New guidance case: {item['title']}"
            operations.append(self.store.put(revise(student, {
                "status": status, "status_note": note, "updated_at": self.timestamp,
            }), student))
            operations.append(self.store.put(self.status_event(student, status, note)))
        else:
            operations.append(self.store.guard(student))
        if "parent_conference" in item["sanctions"] and not alert:
            operations.append(self.store.put(record("alerts", case_id, {
                "case_history_id": case_id, "message": f"Parent conference required: {item['title']}",
                "acknowledged_at": None, "created_at": self.timestamp,
            }, student_id)))
        elif "parent_conference" not in item["sanctions"] and alert and not alert.get("acknowledged_at"):
            operations.append(self.store.delete(alert))
        self.store.commit(*operations)
        return case_id if creating else None

    def acknowledge(self, student_id, alert_id):
        student = self.student(student_id)
        alert = self.child("alerts", alert_id, student_id)
        if not alert.get("acknowledged_at"):
            self.store.commit(self.store.guard(student), self.store.put(revise(alert, {
                "acknowledged_by": self.staff.id, "acknowledged_at": self.timestamp,
            }), alert))

    def child_change(self, student_id, request, action):
        collection, id_field, mode = CHILD_ACTIONS[action]
        record_id = identifier(request.get(id_field))
        student = self.student(student_id)
        previous = self.store.get(collection, record_id, student_id)
        if mode == "create" and previous:
            actor = previous.get("counselor_id") if collection == "sessions" else previous.get("created_by")
            if actor != self.staff.id:
                raise RequestError(409, "Record ID already exists.")
            return record_id
        if mode != "create" and not previous:
            if mode == "delete":
                return
            raise not_found()
        if previous:
            if collection == "documents" and previous.get("state") == "deleting" and mode == "delete":
                self.documents.delete(previous, self.now)
                return
            may_edit(previous, self.now)
        if mode == "delete":
            if collection == "documents":
                self.documents.delete(previous, self.now, student)
            else:
                self.store.commit(self.store.guard(student), self.store.delete(previous))
            return

        fields, guard = self.child_fields(collection, request, mode, student_id)
        if previous:
            if collection == "documents" and previous.get("state") != "ready":
                raise RequestError(409, "The file is not available for editing.")
            item = revise(previous, fields)
        else:
            item = record(collection, record_id, {**fields, "created_at": self.timestamp}, student_id)
        operations = [self.store.guard(student), self.store.put(item, previous)]
        if guard:
            operations.append(self.store.guard(guard))
        self.store.commit(*operations)
        return record_id if mode == "create" else None

    def child_fields(self, collection, request, mode, student_id):
        if mode == "status":
            return {"status": choice(request.get("status"), PLAN_STATUSES, "plan status")}, None
        data = self.input(request)
        if collection == "plans":
            return {
                "goal": text(data.get("goal"), "goal", 8000),
                "status": "active" if mode == "create" else choice(data.get("status"), PLAN_STATUSES, "plan status"),
                "target_date": date_value(data.get("targetDate"), "target date"),
                **({"created_by": self.staff.id} if mode == "create" else {}),
            }, None
        if collection == "sessions":
            return {
                "session_date": date_value(data.get("sessionDate"), "session date", True),
                "session_type": choice(data.get("sessionType"), ("routine", "crisis", "academic"), "session type"),
                "notes": text(data.get("notes"), "session notes", 16000),
                **({"counselor_id": self.staff.id, "counselor_name": self.staff.name()} if mode == "create" else {}),
            }, None
        if collection == "documents":
            return document_fields(data), None
        fields = {"guardian_name": text(data.get("guardianName"), "guardian name", 240)}
        if collection == "callSlips":
            fields.update(scheduled_at=schedule(data.get("scheduledAt")), reason=text(data.get("reason"), "reason", 8000))
        else:
            fields["purpose"] = text(data.get("purpose"), "purpose", 8000)
        if mode == "create":
            fields.update(created_by=self.staff.id, document_id=None)
        document = None
        if data.get("documentId") is not None:
            document = self.child("documents", identifier(data["documentId"], "document ID"), student_id)
            if document.get("state") != "ready":
                raise RequestError(409, "The document is not ready.")
            fields["document_id"] = document["id"]
        return fields, document

    def run(self, request):
        action = request.get("action")
        if not isinstance(action, str):
            raise invalid("action")
        if action == "fetchProfile":
            return self.fetch_profile(request)
        if action == "fetchSchool":
            return self.fetch_school(request)
        if action == "saveSchool":
            return self.save_school(request)
        if action in LIST_ACTIONS:
            return self.list_page(LIST_ACTIONS[action], request)
        if action in ("createStudent", "createStudents"):
            if action == "createStudent":
                request = {**request, "students": [request]}
            return self.create_students(request)
        if action == "signedDocumentUrls":
            return self.documents.signed_urls(request.get("paths"))
        if action == "analyzeGia":
            return analyze(self.input(request))
        if action == "draftGuidanceNarrative":
            return draft_narrative(self.input(request))
        if action not in STUDENT_ACTIONS and action not in CHILD_ACTIONS:
            raise RequestError(404, "Unknown action.")
        student_id = identifier(request.get("studentId"), "student ID")
        if action == "fetchStudentDetail":
            return self.student_detail(student_id, request.get("cursors"))
        if action == "fetchIncidentReportDraft":
            student = self.student(student_id)
            case_id = request.get("caseId")
            case = None if case_id is None else self.child("cases", identifier(case_id, "case ID"), student_id)
            return incident_report_draft(student, case, self.staff.name(), self.now)
        if action == "deleteStudent":
            return self.delete_student(student_id)
        if action in ("updateStudent", "updateStudentStatus"):
            return self.change_student(student_id, request, action == "updateStudentStatus")
        if action in ("createCase", "updateCase", "deleteCase"):
            return self.case_change(student_id, identifier(request.get("id" if action == "createCase" else "caseId")), request, action)
        if action == "acknowledgeAlert":
            return self.acknowledge(student_id, identifier(request.get("alertId")))
        if action in ("beginUpload", "finishUpload"):
            student = self.student(student_id)
            document_id = identifier(request.get("documentId"), "document ID")
            if action == "beginUpload":
                return self.documents.begin(student, document_id, self.input(request), self.staff, self.now)
            return self.documents.finish(student, document_id, self.staff, self.now)
        return self.child_change(student_id, request, action)


def document_fields(data):
    return {
        "title": text(data.get("title"), "document title", 400),
        "doc_type": choice(data.get("docType"), DOCUMENT_TYPES, "document type"),
        "description": text(data.get("description"), "document description", 4000, False),
    }


LIST_ACTIONS = {"fetchStudents": "students", "fetchAlerts": "alerts", "fetchCaseMarks": "cases"}
STUDENT_ACTIONS = {
    "fetchStudentDetail", "fetchIncidentReportDraft", "deleteStudent", "updateStudent", "updateStudentStatus",
    "createCase", "updateCase", "deleteCase", "acknowledgeAlert", "beginUpload", "finishUpload",
}
CHILD_ACTIONS = {
    "createPlan": ("plans", "id", "create"),
    "updatePlan": ("plans", "planId", "update"),
    "updatePlanStatus": ("plans", "planId", "status"),
    "deletePlan": ("plans", "planId", "delete"),
    "createSession": ("sessions", "id", "create"),
    "updateSession": ("sessions", "sessionId", "update"),
    "deleteSession": ("sessions", "sessionId", "delete"),
    "updateDocument": ("documents", "documentId", "update"),
    "deleteStudentFile": ("documents", "documentId", "delete"),
    "insertCallSlip": ("callSlips", "id", "create"),
    "updateCallSlip": ("callSlips", "slipId", "update"),
    "deleteCallSlip": ("callSlips", "slipId", "delete"),
    "insertWaiver": ("waivers", "id", "create"),
    "updateWaiver": ("waivers", "waiverId", "update"),
    "deleteWaiver": ("waivers", "waiverId", "delete"),
}
