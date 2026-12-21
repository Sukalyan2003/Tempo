from __future__ import annotations

import json
import os
import re
from datetime import datetime, timedelta
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any, Callable
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

HOST = "127.0.0.1"
PORT = int(os.getenv("TEMPO_TOOLS_PORT", "8765"))
TOKEN = os.getenv("TEMPO_TOOLS_TOKEN", "")
MAX_BODY = 1_000_000


class ToolFailure(ValueError):
    pass


def configured_roots() -> tuple[Path, ...]:
    roots = os.getenv("TEMPO_FILE_ROOTS", "")
    return tuple(Path(value).expanduser().resolve() for value in roots.split(os.pathsep) if value)


def approved_path(raw: Any, *, writing: bool = False) -> Path:
    if not isinstance(raw, str) or not raw or "\x00" in raw:
        raise ToolFailure("path must be a non-empty string")
    candidate = Path(raw).expanduser().resolve(strict=not writing)
    if not any(candidate == root or root in candidate.parents for root in configured_roots()):
        raise ToolFailure("path is outside configured TEMPO_FILE_ROOTS")
    return candidate


# Browsers still report some zones by their old names (Chrome says "Asia/Calcutta"
# for India), and newer systems ship those names in a separate legacy package.
LEGACY_TIMEZONES = {
    "Asia/Calcutta": "Asia/Kolkata", "Asia/Katmandu": "Asia/Kathmandu", "Asia/Saigon": "Asia/Ho_Chi_Minh",
    "Asia/Rangoon": "Asia/Yangon", "Asia/Dacca": "Asia/Dhaka", "Asia/Thimbu": "Asia/Thimphu",
    "Asia/Ujung_Pandang": "Asia/Makassar", "Asia/Ulan_Bator": "Asia/Ulaanbaatar", "Asia/Macao": "Asia/Macau",
    "Europe/Kiev": "Europe/Kyiv", "Atlantic/Faeroe": "Atlantic/Faroe", "America/Godthab": "America/Nuuk",
    "America/Buenos_Aires": "America/Argentina/Buenos_Aires", "America/Indianapolis": "America/Indiana/Indianapolis",
    "America/Louisville": "America/Kentucky/Louisville", "Pacific/Ponape": "Pacific/Pohnpei",
    "Pacific/Truk": "Pacific/Chuuk", "Pacific/Enderbury": "Pacific/Kanton", "Africa/Asmera": "Africa/Asmara",
}


def zone(name: str) -> ZoneInfo:
    try:
        return ZoneInfo(name)
    except ZoneInfoNotFoundError:
        if name in LEGACY_TIMEZONES:
            return ZoneInfo(LEGACY_TIMEZONES[name])
        raise


WEEKDAYS = ("monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday")
# A clock time needs minutes or am/pm, so "2 groups" or "in two weeks" never reads as a time.
CLOCK_TIME = re.compile(r"(?:\b(?:at|by|before|after|around|from)\s+)?\b(\d{1,2})(?::(\d{2})\s*(am|pm)?|\s*(am|pm))(?![\w:])")
CLOCK_DAY = re.compile(r"(?:(today|tomorrow|this|tonight)|(?:next\s+)?(" + "|".join(WEEKDAYS) + r"))?\s*(morning|afternoon|evening|night)?")


MONTHS = {name: index + 1 for index, names in enumerate((
    ("jan", "january"), ("feb", "february"), ("mar", "march"), ("apr", "april"), ("may",), ("jun", "june"),
    ("jul", "july"), ("aug", "august"), ("sep", "sept", "september"), ("oct", "october"), ("nov", "november"), ("dec", "december"),
)) for name in names}
_MONTH = "(" + "|".join(sorted(MONTHS, key=len, reverse=True)) + ")"
# "27th", "the 27th", "27 december", "27th of dec", "december 27", "dec 27th"; "this week/month" is ignored.
CALENDAR_DATE = re.compile(
    r"(?:on\s+)?(?:the\s+)?(?:(\d{1,2})(?:(st|nd|rd|th)(?:\s+(?:of\s+)?" + _MONTH + r")?|\s+(?:of\s+)?" + _MONTH + r")"
    r"|" + _MONTH + r"\s+(\d{1,2})(?:st|nd|rd|th)?)(?:\s+this\s+(?:week|month))?")


def _calendar_day(text: str, now: datetime) -> datetime | None:
    """Midnight of the next date matching a day of the month (and month, when given)."""
    match = CALENDAR_DATE.fullmatch(text)
    if not match:
        return None
    day = int(match.group(1) or match.group(6))
    month_name = match.group(3) or match.group(4) or match.group(5)
    start = now.replace(hour=0, minute=0, second=0, microsecond=0)
    candidates = []
    for offset in range(0, 13):
        year, month = start.year + (start.month - 1 + offset) // 12, (start.month - 1 + offset) % 12 + 1
        if month_name and month != MONTHS[month_name]:
            continue
        try:
            candidates.append(start.replace(year=year, month=month, day=day))
        except ValueError:
            continue
    future = [candidate for candidate in candidates if candidate >= start]
    if not future:
        raise ToolFailure("that date does not exist")
    return future[0]


def _resolve_with_clock(phrase: str, clock: re.Match, now: datetime) -> dict[str, Any]:
    """A clock time with an optional day: '10:30', 'tomorrow morning after 10:30', 'friday 5pm'."""
    hour, minute = int(clock.group(1)), int(clock.group(2) or 0)
    meridiem = clock.group(3) or clock.group(4)
    rest = re.sub(r"\s+", " ", f"{phrase[:clock.start()]} {phrase[clock.end():]}").strip()
    rest = re.sub(r"\s*\b(?:at|by|before|after|around|from)$", "", rest).strip()
    day = CLOCK_DAY.fullmatch(rest)
    calendar = None if day else _calendar_day(rest, now)
    if not day and calendar is None:
        raise ToolFailure("supported: a clock time alone or after today, tonight, tomorrow, [next] weekday or a date such as the 27th, with an optional time of day")
    relative, weekday, part = (day.group(1), day.group(2), day.group(3)) if day else (None, None, None)
    if relative == "tonight":
        part = part or "night"
    if relative == "this" and not part:
        raise ToolFailure("say which part of the day, for example this evening")
    if not 0 <= minute <= 59:
        raise ToolFailure("clock time is invalid")
    confidence = 0.95
    if meridiem:
        if not 1 <= hour <= 12:
            raise ToolFailure("clock time is invalid")
        hour = (hour % 12) + (12 if meridiem == "pm" else 0)
    elif hour > 23:
        raise ToolFailure("clock time is invalid")
    elif part == "morning":
        hour = hour % 12
    elif part in ("afternoon", "evening", "night"):
        hour = hour + 12 if 1 <= hour < 12 else hour
    elif 1 <= hour <= 6:
        hour, confidence = hour + 12, 0.7  # "at 5:30" with no am/pm: read as the afternoon
    else:
        confidence = 0.8
    if calendar is not None:
        days = (calendar.date() - now.date()).days
    elif weekday:
        days = (WEEKDAYS.index(weekday) - now.weekday()) % 7 or 7
    else:
        days = 1 if relative == "tomorrow" else 0
    result = (now + timedelta(days=days)).replace(hour=hour, minute=minute, second=0, microsecond=0)
    if days == 0 and result <= now:
        raise ToolFailure("that time has already passed today; specify tomorrow if intended")
    return {"iso": result.isoformat(), "interpretation": result.strftime("%A %Y-%m-%d %H:%M %Z"), "confidence": confidence}


def resolve_datetime(args: dict[str, Any]) -> dict[str, Any]:
    phrase = str(args.get("phrase", "")).strip().lower()
    if not phrase or len(phrase) > 200:
        raise ToolFailure("phrase must be 1-200 characters")
    try:
        timezone = zone(str(args.get("timezone", "UTC")))
        now = datetime.fromisoformat(args["now"]).astimezone(timezone) if args.get("now") else datetime.now(timezone)
    except (ValueError, ZoneInfoNotFoundError) as exc:
        raise ToolFailure("now or timezone is invalid") from exc
    if now.tzinfo is None:
        raise ToolFailure("now must include a timezone")

    confidence = 1.0
    phrase = re.sub(r"\b(?:noon|midday)\b", "12:00 pm", phrase)
    phrase = re.sub(r"\bmidnight\b", "11:59 pm", phrase)
    clock = CLOCK_TIME.search(phrase)
    if clock:
        return _resolve_with_clock(phrase, clock, now)
    if phrase == "today":
        result = now.replace(hour=17, minute=0, second=0, microsecond=0)
    elif re.fullmatch(r"(today|tomorrow|this)\s+(morning|afternoon|evening|night)", phrase):
        day, part = phrase.split()
        hour = {"morning": 9, "afternoon": 14, "evening": 18, "night": 21}[part]
        result = (now + timedelta(days=1 if day == "tomorrow" else 0)).replace(hour=hour, minute=0, second=0, microsecond=0)
        if result <= now:
            raise ToolFailure(f"{phrase} has already passed; specify tomorrow if intended")
        confidence = 0.8
    elif phrase == "tonight":
        result = now.replace(hour=21, minute=0, second=0, microsecond=0)
        if result <= now:
            raise ToolFailure("tonight has already passed; specify tomorrow if intended")
        confidence = 0.75
    elif phrase == "tomorrow":
        result = (now + timedelta(days=1)).replace(hour=17, minute=0, second=0, microsecond=0)
    else:
        weekdays = {name: index for index, name in enumerate(("monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"))}
        match = re.fullmatch(r"(?:next\s+)?(" + "|".join(weekdays) + r")(?:\s+(morning|afternoon|evening))?", phrase)
        calendar = None if match else _calendar_day(phrase, now)
        if calendar is not None:
            return {"iso": calendar.replace(hour=17).isoformat(), "interpretation": calendar.replace(hour=17).strftime("%A %Y-%m-%d %H:%M %Z"), "confidence": 0.9}
        if not match:
            raise ToolFailure("supported phrases are a future clock time, today, tonight, tomorrow, today, tomorrow or [next] weekday with an optional time of day, and a date such as the 27th or Dec 27")
        days = (weekdays[match.group(1)] - now.weekday()) % 7
        if days == 0:
            days += 7
        hour = {None: 17, "morning": 9, "afternoon": 14, "evening": 18}[match.group(2)]
        result = (now + timedelta(days=days)).replace(hour=hour, minute=0, second=0, microsecond=0)
        confidence = 0.9 if match.group(2) else 0.75
    return {"iso": result.isoformat(), "interpretation": result.strftime("%A %Y-%m-%d %H:%M %Z"), "confidence": confidence}


def build_schedule(args: dict[str, Any]) -> dict[str, Any]:
    tasks = args.get("tasks")
    if not isinstance(tasks, list) or len(tasks) > 100:
        raise ToolFailure("tasks must be an array of at most 100 items")
    start_hour = int(args.get("startHour", 9))
    end_hour = int(args.get("endHour", 17))
    start_minute = int(args.get("startMinute", start_hour * 60))
    break_minutes = int(args.get("breakMinutes", 10))
    if not 0 <= start_hour < end_hour <= 24 or not start_hour * 60 <= start_minute <= end_hour * 60 or not 0 <= break_minutes <= 60:
        raise ToolFailure("working hours or break duration are invalid")
    cursor = start_minute
    limit = end_hour * 60
    fixed_commitments = args.get("fixedCommitments", [])
    if not isinstance(fixed_commitments, list) or len(fixed_commitments) > 100:
        raise ToolFailure("fixedCommitments must be an array of at most 100 items")

    def clock_minutes(value: Any) -> int:
        if not isinstance(value, str) or not re.fullmatch(r"\d{2}:\d{2}", value):
            raise ToolFailure("commitment times must use HH:MM")
        hour, minute = map(int, value.split(":"))
        if not 0 <= hour <= 23 or not 0 <= minute <= 59:
            raise ToolFailure("commitment time is invalid")
        return hour * 60 + minute

    busy = []
    for commitment in fixed_commitments:
        if not isinstance(commitment, dict) or not isinstance(commitment.get("id"), str) or not isinstance(commitment.get("title"), str):
            raise ToolFailure("each fixed commitment needs an id and title")
        start, end = clock_minutes(commitment.get("start")), clock_minutes(commitment.get("end"))
        if start >= end:
            raise ToolFailure("fixed commitment start must be before end")
        busy.append((start, end))
    busy.sort()
    if any(start < busy[index - 1][1] for index, (start, _end) in enumerate(busy) if index > 0):
        raise ToolFailure("fixed commitments cannot overlap")

    blocks = []
    ordered = sorted(tasks, key=lambda item: (-int(item.get("urgency", 5)), str(item.get("dueDate", "9999"))))
    for task in ordered:
        task_id = task.get("id")
        title = task.get("title")
        minutes = int(task.get("estimatedMinutes", 30))
        if not isinstance(task_id, str) or not isinstance(title, str) or not 5 <= minutes <= 480:
            raise ToolFailure("each task needs id, title, and a 5-480 minute estimate")
        candidate = cursor
        for busy_start, busy_end in busy:
            if candidate >= busy_end:
                continue
            if candidate + minutes <= busy_start:
                break
            candidate = busy_end
        if candidate + minutes > limit:
            continue
        start, end = candidate, candidate + minutes
        blocks.append({"taskId": task_id, "taskTitle": title, "start": f"{start // 60:02d}:{start % 60:02d}", "end": f"{end // 60:02d}:{end % 60:02d}"})
        cursor = end + break_minutes
    scheduled = {block["taskId"] for block in blocks}
    reserved_minutes = sum(
        max(0, min(limit, busy_end) - max(start_minute, busy_start))
        for busy_start, busy_end in busy
    )
    return {
        "blocks": blocks,
        "unscheduledTaskIds": [task["id"] for task in tasks if task.get("id") not in scheduled],
        "availableMinutes": max(0, limit - start_minute - reserved_minutes),
    }


def read_file(args: dict[str, Any]) -> dict[str, Any]:
    if args.get("approved") is not True:
        raise ToolFailure("explicit per-call approval is required")
    path = approved_path(args.get("path"))
    limit = min(int(args.get("maxBytes", 200_000)), 1_000_000)
    data = path.read_bytes()
    truncated = len(data) > limit
    return {"path": str(path), "text": data[:limit].decode("utf-8", errors="replace"), "bytes": len(data), "truncated": truncated}


def write_draft(args: dict[str, Any]) -> dict[str, Any]:
    if args.get("approved") is not True:
        raise ToolFailure("explicit per-call approval is required")
    content = args.get("content")
    if not isinstance(content, str) or len(content.encode()) > 1_000_000:
        raise ToolFailure("content must be a string under 1 MB")
    path = approved_path(args.get("path"), writing=True)
    if path.exists():
        raise ToolFailure("refusing to overwrite an existing file")
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(content, encoding="utf-8")
    return {"path": str(path), "bytesWritten": len(content.encode())}


TOOLS: dict[str, tuple[int, str, str, Callable[[dict[str, Any]], dict[str, Any]]]] = {
    "datetime.resolve.v1": (1, "Resolve a bounded set of relative date phrases", "local-compute", resolve_datetime),
    "schedule.build.v1": (1, "Build a deterministic feasible workday", "local-compute", build_schedule),
    "file.read.v1": (1, "Read an explicitly approved UTF-8 file", "sensitive-read", read_file),
    "file.write-draft.v1": (1, "Create an explicitly approved new draft file", "external-write", write_draft),
}

PLANNED = {
    "document.extract.v1": "Installable PDF extraction backend is not configured.",
    "document.ocr.v1": "Installable OCR backend is not configured.",
    "speech.transcribe.v1": "Installable Faster Whisper backend is not configured.",
}


class Handler(BaseHTTPRequestHandler):
    server_version = "TempoTools/1"

    def log_message(self, _format: str, *_args: object) -> None:
        return

    def response(self, status: int, payload: Any) -> None:
        body = json.dumps(payload, separators=(",", ":")).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def authorized(self) -> bool:
        return bool(TOKEN) and self.headers.get("Authorization") == f"Bearer {TOKEN}"

    def do_GET(self) -> None:
        if not self.authorized():
            self.response(401, {"error": "invalid tool-service token"})
            return
        if self.path == "/health":
            self.response(200, {"ok": True, "service": "tempo-tools", "version": 1})
        elif self.path == "/v1/capabilities":
            self.response(200, {"tools": [{"name": name, "version": spec[0], "description": spec[1], "risk": spec[2], "available": True} for name, spec in TOOLS.items()] + [{"name": name, "version": 1, "available": False, "warning": warning} for name, warning in PLANNED.items()]})
        else:
            self.response(404, {"error": "not found"})

    def do_POST(self) -> None:
        if not self.authorized():
            self.response(401, {"error": "invalid tool-service token"})
            return
        if self.path != "/v1/tools/execute":
            self.response(404, {"error": "not found"})
            return
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if length <= 0 or length > MAX_BODY:
                raise ToolFailure("invalid request size")
            request = json.loads(self.rfile.read(length))
            call_id, name, args = request.get("id"), request.get("name"), request.get("arguments")
            if not isinstance(call_id, str) or name not in TOOLS or not isinstance(args, dict):
                raise ToolFailure("id, registered tool name, and object arguments are required")
            data = TOOLS[name][3](args)
            self.response(200, {"callId": call_id, "ok": True, "data": data, "sources": [{"kind": "local-tool", "name": name, "version": 1}], "warning": None})
        except (ToolFailure, ValueError, json.JSONDecodeError) as exc:
            self.response(400, {"callId": locals().get("call_id"), "ok": False, "error": {"code": "INVALID_TOOL_CALL", "message": str(exc)}})
        except OSError as exc:
            self.response(422, {"callId": locals().get("call_id"), "ok": False, "error": {"code": "TOOL_IO_ERROR", "message": exc.strerror or "local I/O failed"}})


def main() -> None:
    if not TOKEN:
        raise SystemExit("TEMPO_TOOLS_TOKEN is required")
    ThreadingHTTPServer((HOST, PORT), Handler).serve_forever()


if __name__ == "__main__":
    main()
