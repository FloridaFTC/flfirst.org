import hashlib
import json
from io import BytesIO
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from scripts.build_site import API_ENDPOINTS, canonical_json, fetch_data, render_site


class BuildSiteTests(unittest.TestCase):
    def test_fetch_data_collects_each_endpoint_under_its_key(self):
        expected = {
            "seasons": {"seasons": [{"year": 2026}], "season_count": 1},
            "region": {"name": "Florida", "stats": {"league_count": 1}},
            "news": {"news": [], "news_count": 0},
            "events": {"events": [], "event_count": 0},
            "leagues": {"leagues": [], "league_count": 0},
        }
        responses = [
            BytesIO(
                json.dumps({
                    "data": expected[key],
                    "success": True,
                    "errors": None,
                }).encode("utf-8")
            )
            for key in API_ENDPOINTS
        ]

        with (
            patch.dict(os.environ, {"DATA_API_TOKEN": "test-token"}),
            patch("scripts.build_site.urlopen", side_effect=responses) as urlopen,
        ):
            data = fetch_data()

        self.assertEqual(data, expected)
        self.assertEqual(urlopen.call_count, len(API_ENDPOINTS))
        for call, url in zip(urlopen.call_args_list, API_ENDPOINTS.values()):
            request = call.args[0]
            self.assertEqual(request.full_url, url)
            self.assertEqual(request.get_header("Authorization"), "Bearer test-token")
            self.assertEqual(call.kwargs["timeout"], 30)

    def test_fetch_data_reports_unsuccessful_api_response(self):
        response = BytesIO(
            json.dumps({
                "data": None,
                "success": False,
                "errors": ["temporarily unavailable"],
            }).encode("utf-8")
        )
        with patch("scripts.build_site.urlopen", return_value=response):
            with self.assertRaisesRegex(ValueError, "seasons API request failed"):
                fetch_data()

    def test_canonical_json_ignores_object_key_order(self):
        first = {"z": 1, "a": {"y": 2, "x": 3}}
        reordered = {"a": {"x": 3, "y": 2}, "z": 1}

        self.assertEqual(canonical_json(first), canonical_json(reordered))

    def test_render_site_generates_directory_based_pages(self):
        data = {
            "seasons": {
                "seasons": [
                    {"name": "Older Season", "year": 2025, "kickoff": "2025-09-06"},
                    {"name": "Current Season", "year": 2026, "kickoff": "2026-09-12"},
                ],
            },
            "region": {
                "name": "Florida",
                "description": "State of Florida, United States",
                "stats": {"event_count": 2, "league_count": 1, "team_count": 12},
            },
            "news": {
                "news": [{
                    "url": "https://example.com/news",
                    "subject": "Season Update",
                    "sent_at": "2026-09-13T22:11:59Z",
                    "preview_text": "Important dates.",
                }],
            },
            "events": {
                "events": [
                    {
                        "name": "Older Event",
                        "url": "https://example.com/older",
                        "season": 2025,
                        "date_start": "2025-09-12",
                        "date_end": "2025-09-12",
                        "location": {"name": "Old Venue", "city": "Tampa"},
                        "type": "Tournament",
                        "format": "Traditional",
                        "league": None,
                    },
                    {
                        "name": "Regional Event",
                        "url": "https://example.com/event",
                        "season": 2026,
                        "date_start": "2026-10-10",
                        "date_end": "2026-10-11",
                        "location": {"name": "Event Center", "city": "Tampa"},
                        "type": "Tournament",
                        "format": "Traditional",
                        "league": {"name": "Example League"},
                    },
                ],
            },
            "leagues": {
                "leagues": [{
                    "code": "EX",
                    "name": "<Example League>",
                    "remote": False,
                    "location": "Central Florida",
                    "stats": {"event_count": 2, "team_count": 12},
                }],
            },
        }
        with tempfile.TemporaryDirectory() as temporary_directory:
            output_dir = Path(temporary_directory)
            render_site(data, output_dir)

            data_hash = hashlib.sha256(
                canonical_json(data).encode("utf-8")
            ).hexdigest()
            pages = {
                route: (output_dir / route / "index.html").read_text(encoding="utf-8")
                for route in (".", "leagues", "events", "start")
            }
            involved_page = (output_dir / "get-involved" / "index.html").read_text(encoding="utf-8")
            stored_hash = (output_dir / ".data-hash").read_text(encoding="ascii")
            has_nojekyll = (output_dir / ".nojekyll").exists()
            css = (output_dir / "assets" / "site.css").read_text(encoding="utf-8")
            javascript = (output_dir / "assets" / "site.js").read_text(encoding="utf-8")

        self.assertIn(
            f'<meta name="source-data-hash" content="{data_hash}">',
            pages["."],
        )
        self.assertIn("Florida has 1 league.", pages["."])
        self.assertIn("Current Season", pages["."])
        self.assertIn("<dd>12</dd>", pages["."])
        self.assertIn("Teams statewide", pages["."])
        self.assertIn('href="./assets/site.css"', pages["."])
        self.assertIn("Season Update", pages["."])
        self.assertIn("Regional Event", pages["."])
        self.assertIn("data-home-event-card", pages["."])
        self.assertIn("&lt;Example League&gt;", pages["leagues"])
        self.assertIn("data-league-select=", pages["leagues"])
        self.assertIn("Approximate Florida league locations", pages["leagues"])
        self.assertIn('href="../assets/site.css"', pages["leagues"])
        self.assertIn("Regional Event", pages["events"])
        self.assertIn("2026-10-10", pages["events"])
        self.assertIn("Event Center", pages["events"])
        self.assertIn("Hosted by Example League", pages["events"])
        self.assertIn("data-event-league-filter", pages["events"])
        self.assertNotIn("Older Event", pages["events"])
        self.assertIn("Start a Team", pages["start"])
        self.assertIn("Team checklist", pages["start"])
        self.assertIn("Event Ready", pages["start"])
        self.assertIn('href="../get-involved/"', pages["start"])
        self.assertIn("SPONSOR · DONOR", involved_page)
        self.assertIn("Email AJ Foster", involved_page)
        self.assertIn("Florida sponsor guide", involved_page)
        self.assertIn('href="../events/"', pages["leagues"])
        self.assertIn("data-home-event-list", javascript)
        self.assertIn("data-event-league-filter", javascript)
        self.assertIn(".hero", css)
        self.assertFalse((output_dir / "app.js").exists())
        self.assertEqual(stored_hash, f"{data_hash}\n")
        self.assertTrue(has_nojekyll)

    def test_render_site_pluralizes_league_count(self):
        data = {
            "seasons": {"seasons": [{"name": "Current", "year": 2026}]},
            "region": {
                "name": "Florida",
                "stats": {"league_count": 2, "team_count": 12},
            },
            "events": {"events": []},
            "leagues": {"leagues": []},
            "news": {"news": []},
        }
        with tempfile.TemporaryDirectory() as temporary_directory:
            output_dir = Path(temporary_directory)
            render_site(data, output_dir)
            html = (output_dir / "index.html").read_text(encoding="utf-8")

        self.assertIn("Florida has 2 leagues.", html)


if __name__ == "__main__":
    unittest.main()
