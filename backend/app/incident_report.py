from datetime import timedelta, timezone


def field(key, label, kind="text"):
    return {"key": key, "label": label, "kind": kind}


def checklist(key, label, options):
    return {**field(key, label, "checklist"), "options": [
        {"value": value, "label": option_label} for value, option_label in options
    ]}


SCHEMA_VERSION = 1
# English labels for the fields in the Filipino DepEd incident report template.
SCHEMA = (
    {"title": "Incident details", "fields": [
        field("report_date", "Date report was written", "date"),
        field("incident_when", "Incident date and time"),
        field("location", "Incident location"),
        field("grade_section", "Grade and section"),
        field("student_name", "Student name"),
        field("age", "Age"),
    ]},
    {"title": "People involved", "fields": [
        field("staff_involved", "Teacher or personnel involved"),
        field("others_involved", "Other people involved"),
        field("witness_one", "Witness 1"),
        field("witness_two", "Witness 2"),
        field("guardian_contact", "Communication with parent or guardian"),
        field("contact_method", "How the parent or guardian was contacted"),
    ]},
    {"title": "Incident description", "fields": [
        field("what_happened", "What happened?", "textarea"),
        field("how_happened", "How did it happen?", "textarea"),
        field("people_present", "Who was present or witnessed it?", "textarea"),
    ]},
    {"title": "Immediate actions taken", "fields": [
        checklist("actions", "Actions taken", (
            ("first_aid", "Gave first aid"),
            ("health_room", "Took student to the clinic or health room"),
            ("parent_notified", "Notified the parent or guardian"),
            ("guidance_office", "Took student to the guidance office"),
            ("spoke_to_student", "Spoke to the student"),
            ("school_head_notified", "Notified the school head"),
            ("separated_students", "Separated the students involved"),
            ("other", "Other action"),
        )),
        field("other_action", "Other action taken"),
        field("action_details", "Details of actions taken", "textarea"),
    ]},
    {"title": "Next steps and recommendations", "fields": [
        field("recommendations", "Next steps and recommendations", "textarea"),
    ]},
    {"title": "Supporting documents", "fields": [
        checklist("attachments", "Documents included", (
            ("student_statement", "Student statement"),
            ("witness_statement", "Witness statement"),
            ("photos", "Photographs or documentation"),
            ("medical_record", "Medical certificate or record"),
            ("contact_proof", "Proof of communication"),
            ("other", "Other document"),
        )),
        field("other_attachment", "Other supporting document"),
    ]},
    {"title": "Sign-off details", "fields": [
        field("prepared_by", "Prepared by"),
        field("preparer_signature", "Preparer's typed signature (optional)"),
        field("preparer_role", "Preparer's position"),
        field("prepared_on", "Date prepared", "date"),
        field("reviewed_by", "Guidance officer who reviewed the report"),
        field("reviewer_signature", "Reviewer's typed signature (optional)"),
        field("reviewed_on", "Date reviewed", "date"),
        field("acknowledged_by", "School head who acknowledged the report"),
        field("acknowledger_signature", "School head's typed signature (optional)"),
        field("acknowledged_on", "Date acknowledged", "date"),
    ]},
)


def incident_report_draft(student, case, preparer, now):
    values = {
        item["key"]: [] if item["kind"] == "checklist" else ""
        for section in SCHEMA for item in section["fields"]
    }
    values.update({
        "report_date": now.astimezone(timezone(timedelta(hours=8))).date().isoformat(),
        "grade_section": f'{student["grade_level"]} / {student["section"]}',
        "student_name": student["full_name"],
        "age": str(student["age"]) if student.get("age") is not None else "",
        "prepared_by": preparer,
    })
    if case:
        student_name = student["full_name"].casefold()
        other_people = (
            name for name in (case.get("perpetrator"), case.get("victim"))
            if name and name.casefold() != student_name
        )
        values.update({
            "incident_when": case.get("occurred_on") or "",
            "others_involved": "; ".join(dict.fromkeys(other_people)),
            "what_happened": case.get("narrative") or case["title"],
        })
    return {"schemaVersion": SCHEMA_VERSION, "sections": SCHEMA, "values": values}
