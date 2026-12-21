import os
import tempfile
import unittest
from datetime import datetime, timezone
from pathlib import Path

from tempo_tools import service


class ToolTests(unittest.TestCase):
    def test_resolves_next_friday_evening_deterministically(self):
        result = service.resolve_datetime({"phrase": "next Friday evening", "now": datetime(2026, 7, 18, 12, tzinfo=timezone.utc).isoformat()})
        self.assertEqual(result["iso"], "2026-07-24T18:00:00+00:00")
        self.assertEqual(result["confidence"], 0.9)

    def test_resolves_tonight_and_refuses_it_once_passed(self):
        result = service.resolve_datetime({"phrase": "tonight", "now": "2026-11-14T12:00:00+00:00", "timezone": "UTC"})
        self.assertEqual(result["iso"], "2026-11-14T21:00:00+00:00")
        with self.assertRaises(service.ToolFailure):
            service.resolve_datetime({"phrase": "tonight", "now": "2026-11-14T22:30:00+00:00", "timezone": "UTC"})

    def test_accepts_the_old_timezone_name_browsers_report_for_india(self):
        result = service.resolve_datetime({"phrase": "Friday", "now": "2026-11-15T09:42:00.123Z", "timezone": "Asia/Calcutta"})
        self.assertEqual(result["iso"], "2026-11-20T17:00:00+05:30")
        with self.assertRaises(service.ToolFailure):
            service.resolve_datetime({"phrase": "Friday", "now": "2026-11-15T09:42:00Z", "timezone": "Mars/Olympus"})

    def test_resolves_today_and_tomorrow_with_a_time_of_day(self):
        now = "2026-11-16T00:55:00+05:30"
        resolve = lambda phrase: service.resolve_datetime({"phrase": phrase, "now": now, "timezone": "Asia/Kolkata"})["iso"]
        self.assertEqual(resolve("tomorrow evening"), "2026-11-17T18:00:00+05:30")
        self.assertEqual(resolve("this afternoon"), "2026-11-16T14:00:00+05:30")
        self.assertEqual(resolve("today morning"), "2026-11-16T09:00:00+05:30")
        with self.assertRaises(service.ToolFailure):
            service.resolve_datetime({"phrase": "this morning", "now": "2026-11-16T10:00:00+05:30", "timezone": "Asia/Kolkata"})

    def test_resolves_future_clock_time_in_configured_timezone(self):
        result = service.resolve_datetime({
            "phrase": "before 6:30 PM",
            "now": "2026-08-02T20:00:00+00:00",
            "timezone": "America/New_York",
        })
        self.assertEqual(result["iso"], "2026-08-02T18:30:00-04:00")
        self.assertEqual(result["confidence"], 0.95)

    def test_combines_a_clock_time_with_its_day_and_part_of_day(self):
        now = "2026-12-21T22:40:00+05:30"  # Monday night
        resolve = lambda phrase: service.resolve_datetime({"phrase": phrase, "now": now, "timezone": "Asia/Kolkata"})
        self.assertEqual(resolve("tomorrow morning after 10:30")["iso"], "2026-12-22T10:30:00+05:30")
        self.assertEqual(resolve("wednesday evening at 7:15")["iso"], "2026-12-23T19:15:00+05:30")
        self.assertEqual(resolve("friday 5pm")["iso"], "2026-12-25T17:00:00+05:30")
        self.assertEqual(resolve("tomorrow at 14:00")["iso"], "2026-12-22T14:00:00+05:30")
        self.assertEqual(resolve("next monday 9am")["iso"], "2026-12-28T09:00:00+05:30")
        self.assertEqual(resolve("tomorrow 5:30")["iso"], "2026-12-22T17:30:00+05:30")
        self.assertEqual(resolve("tomorrow 5:30")["confidence"], 0.7)
        with self.assertRaises(service.ToolFailure):
            resolve("at 10:30")  # already passed today
        with self.assertRaises(service.ToolFailure):
            resolve("in two weeks at 10:30")
        with self.assertRaises(service.ToolFailure):
            resolve("tomorrow 13pm")

    def test_resolves_calendar_dates_and_noon(self):
        now = "2026-12-21T22:40:00+05:30"
        resolve = lambda phrase: service.resolve_datetime({"phrase": phrase, "now": now, "timezone": "Asia/Kolkata"})["iso"]
        for phrase in ("27th this week", "the 27th", "dec 27", "27 december", "27th of dec"):
            self.assertEqual(resolve(phrase), "2026-12-27T17:00:00+05:30", phrase)
        self.assertEqual(resolve("on the 27th at 3pm"), "2026-12-27T15:00:00+05:30")
        self.assertEqual(resolve("the 2nd"), "2027-01-02T17:00:00+05:30")
        self.assertEqual(resolve("tomorrow at noon"), "2026-12-22T12:00:00+05:30")
        with self.assertRaises(service.ToolFailure):
            resolve("noon")  # already passed today
        with self.assertRaises(service.ToolFailure):
            resolve("27")

    def test_schedule_does_not_overfill_day(self):
        result = service.build_schedule({"startHour": 9, "endHour": 10, "breakMinutes": 10, "tasks": [
            {"id": "urgent", "title": "Urgent", "urgency": 10, "estimatedMinutes": 40},
            {"id": "later", "title": "Later", "urgency": 2, "estimatedMinutes": 30},
        ]})
        self.assertEqual([item["taskId"] for item in result["blocks"]], ["urgent"])
        self.assertEqual(result["unscheduledTaskIds"], ["later"])

    def test_schedule_starts_at_supplied_current_time(self):
        result = service.build_schedule({"startHour": 9, "startMinute": 14 * 60 + 20, "endHour": 17, "breakMinutes": 10, "tasks": [
            {"id": "current", "title": "Current task", "urgency": 8, "estimatedMinutes": 30},
        ]})
        self.assertEqual(result["blocks"][0]["start"], "14:20")
        self.assertEqual(result["blocks"][0]["end"], "14:50")
        self.assertEqual(result["availableMinutes"], 160)

    def test_schedule_moves_work_outside_fixed_commitments(self):
        result = service.build_schedule({
            "startHour": 9,
            "startMinute": 20 * 60 + 10,
            "endHour": 23,
            "breakMinutes": 10,
            "fixedCommitments": [{"id": "class", "title": "Evening class", "start": "20:30", "end": "21:30"}],
            "tasks": [{"id": "podcast", "title": "Work on podcast", "urgency": 8, "estimatedMinutes": 30}],
        })
        self.assertEqual(result["blocks"][0]["start"], "21:30")
        self.assertEqual(result["blocks"][0]["end"], "22:00")
        self.assertEqual(result["availableMinutes"], 110)

    def test_file_read_requires_approval_and_configured_root(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory, "note.txt")
            path.write_text("private", encoding="utf-8")
            previous = os.environ.get("TEMPO_FILE_ROOTS")
            os.environ["TEMPO_FILE_ROOTS"] = directory
            try:
                with self.assertRaises(service.ToolFailure):
                    service.read_file({"path": str(path)})
                self.assertEqual(service.read_file({"path": str(path), "approved": True})["text"], "private")
            finally:
                if previous is None:
                    os.environ.pop("TEMPO_FILE_ROOTS", None)
                else:
                    os.environ["TEMPO_FILE_ROOTS"] = previous


if __name__ == "__main__":
    unittest.main()
