import re
from datetime import date, datetime
from uuid import UUID


class RequestError(Exception):
    def __init__(self, status, message):
        super().__init__(message)
        self.status = status


STATUSES = ("under_assessment", "for_counseling", "cleared", "for_recommendation")
PLAN_STATUSES = ("active", "met", "dropped")
DOCUMENT_TYPES = ("call_slip", "waiver", "case_file", "good_moral_certificate", "incident_report", "other")
DOCUMENT_MIME = {
    "pdf": "application/pdf",
    "jpg": "image/jpeg",
    "jpeg": "image/jpeg",
    "png": "image/png",
    "webp": "image/webp",
    "gif": "image/gif",
    "doc": "application/msword",
    "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
}
VIOLATIONS = (
    "vape", "cigarettes", "alcohol", "illegal_drugs", "deadly_weapons", "bullying",
    "cheating", "physical_abuse", "frequent_absences", "behavioral_concerns", "other",
)
SANCTIONS = (
    "student_conference", "parent_conference", "suspension_1_day",
    "suspension_2_days", "suspension_3_days", "suspension_4_days",
    "suspension_5_days", "transfer_out", "other",
)


def invalid(label):
    return RequestError(400, f"Invalid {label}.")


def object_input(value, label="request"):
    if not isinstance(value, dict):
        raise invalid(label)
    return value


def identifier(value, label="record ID"):
    try:
        canonical = str(UUID(value))
    except (ValueError, TypeError, AttributeError):
        raise invalid(label) from None
    if value != canonical:
        raise invalid(label)
    return canonical


def text(value, label, limit, required=True):
    if isinstance(value, str):
        value = value.strip()
        if value and len(value) <= limit and not any(0xD800 <= ord(char) <= 0xDFFF for char in value):
            return value
    if not required and (value is None or value == ""):
        return None
    raise invalid(label)


def choice(value, options, label):
    if value not in options:
        raise invalid(label)
    return value


def choices(value, options, label, required=False):
    if not isinstance(value, list) or len(value) > len(options) or (required and not value):
        raise invalid(label)
    return list(dict.fromkeys(choice(item, options, label) for item in value))


def date_value(value, label, required=False):
    if value in (None, "") and not required:
        return None
    try:
        if isinstance(value, str) and re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", value):
            return date.fromisoformat(value).isoformat()
    except ValueError:
        pass
    raise invalid(label)


def schedule(value):
    try:
        parsed = datetime.fromisoformat(value)
        if parsed.tzinfo is not None:
            return parsed.isoformat()
    except (ValueError, TypeError):
        pass
    raise invalid("scheduled date and time")


def student_name_fields(data, previous):
    keys = ("last_name", "first_name", "middle_name")
    if any(key in data for key in keys):
        names = {
            "last_name": text(data.get("last_name"), "last name", 240),
            "first_name": text(data.get("first_name"), "first name", 240),
            "middle_name": text(data.get("middle_name"), "middle name", 240, False),
        }
        full_name = text(", ".join(names[key] for key in keys if names[key]), "student name", 240)
        return {**names, "full_name": full_name}

    full_name = text(data.get("full_name"), "student name", 240)
    # Older clients send only a full name. Keep the saved parts only if that name did not change.
    existing_parts = previous if previous and previous.get("full_name") == full_name else {}
    return {"full_name": full_name, **{key: existing_parts.get(key) for key in keys}}


def student_fields(data, previous=None):
    age = data.get("age")
    if age is not None and (type(age) is not int or not 3 <= age <= 25):
        raise invalid("age")
    sex = data.get("sex")
    if sex is not None or previous is None or previous.get("sex") is not None:
        sex = choice(sex, ("male", "female"), "sex")
    return {
        **student_name_fields(data, previous),
        "grade_level": text(data.get("grade_level"), "grade", 60),
        "section": text(data.get("section"), "section", 120),
        "class_adviser": text(data.get("class_adviser", (previous or {}).get("class_adviser")), "class adviser", 240, False),
        "sex": sex,
        "age": age,
        "emergency_contact_name": text(data.get("emergency_contact_name"), "contact name", 240, False),
        "emergency_contact_phone": text(data.get("emergency_contact_phone"), "contact phone", 60, False),
        "emergency_contact_relationship": text(data.get("emergency_contact_relationship"), "relationship", 120, False),
    }


def case_fields(data):
    return {
        "title": text(data.get("title"), "case title", 400),
        "violations": choices(data.get("violations"), VIOLATIONS, "violations", True),
        "sanctions": choices(data.get("sanctions", []), SANCTIONS, "sanctions"),
        "narrative": text(data.get("narrative"), "case narrative", 16000, False) or "",
        "perpetrator": text(data.get("perpetrator"), "perpetrator", 500, False),
        "victim": text(data.get("victim"), "victim", 500, False),
        "additional_notes": text(data.get("additionalNotes"), "additional notes", 4000, False),
        "sanction_remarks": text(data.get("sanctionRemarks"), "sanction remarks", 4000, False),
        "sanction_progress": choice(data.get("sanctionProgress"), ("pending", "ongoing", "completed"), "sanction progress"),
        "occurred_on": date_value(data.get("occurredOn"), "incident date"),
    }
