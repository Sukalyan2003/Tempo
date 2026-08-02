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

    def test_resolves_future_clock_time_in_configured_timezone(self):
        result = service.resolve_datetime({
            "phrase": "before 6:30 PM",
            "now": "2026-08-02T20:00:00+00:00",
            "timezone": "America/New_York",
        })
        self.assertEqual(result["iso"], "2026-08-02T18:30:00-04:00")
        self.assertEqual(result["confidence"], 0.95)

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
