#!/usr/bin/env python3
"""Fetch the configured APIs and render the static site."""

import hashlib
import json
import os
from datetime import date, datetime
from pathlib import Path
import shutil
from urllib.request import Request, urlopen

from jinja2 import Environment, FileSystemLoader, select_autoescape


ROOT = Path(__file__).resolve().parents[1]
TEMPLATE_DIR = ROOT / "templates"
STATIC_DIR = ROOT / "static"
API_ENDPOINTS = {
    "seasons": "https://ftcregion.com/api/meta/seasons",
    "region": "https://ftcregion.com/api/r/fl",
    "news": "https://ftcregion.com/api/r/fl/news",
    "events": "https://ftcregion.com/api/r/fl/events",
    "leagues": "https://ftcregion.com/api/r/fl/leagues",
}
PAGES = {
    "index.html": ".",
    "leagues.html": "leagues",
    "events.html": "events",
    "start.html": "start",
    "involved.html": "get-involved",
}


def reject_nonstandard_constant(value):
    raise ValueError(f"Invalid JSON constant: {value}")


def fetch_data():
    headers = {
        "Accept": "application/json",
        "User-Agent": "github-actions-site-builder",
    }
    token = os.environ.get("DATA_API_TOKEN")
    if token:
        headers["Authorization"] = "Bearer " + token

    data = {}
    for key, url in API_ENDPOINTS.items():
        request = Request(url, headers=headers)
        with urlopen(request, timeout=30) as response:
            payload = json.loads(
                response.read(),
                parse_constant=reject_nonstandard_constant,
            )
        if not isinstance(payload, dict) or payload.get("success") is not True:
            errors = payload.get("errors") if isinstance(payload, dict) else None
            raise ValueError(f"{key} API request failed: {errors!r}")
        endpoint_data = payload.get("data")
        if not isinstance(endpoint_data, dict):
            raise ValueError(f"{key} API response did not contain an object in 'data'.")
        data[key] = endpoint_data
    return data


def canonical_json(data):
    return json.dumps(
        data,
        ensure_ascii=False,
        sort_keys=True,
        separators=(",", ":"),
        allow_nan=False,
    )


def collection_items(payload, collection_name):
    items = payload.get(collection_name) if isinstance(payload, dict) else None
    if not isinstance(items, list):
        raise ValueError(f"API data did not contain a '{collection_name}' list.")
    return items


def format_date_label(value):
    parsed = date.fromisoformat(value)
    return f"{parsed:%B} {parsed.day}, {parsed.year}"


def format_datetime_label(value):
    parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    return f"{parsed:%B} {parsed.day}, {parsed.year}"


def league_map_position(league, index):
    identity = " ".join(
        str(value)
        for value in (league.get("name", ""), league.get("location", ""))
    ).casefold()
    locations = (
        (("aerocoast", "panhandle", "northwest"), (38, 19)),
        (("northeast", "north east", "jacksonville"), (124, 20)),
        (("south florida", "miami"), (146, 103)),
        (("first united", "f.u.n", "palm beach"), (150, 88)),
        (("space coast", "brevard"), (141, 63)),
        (("orlando",), (130, 50)),
        (("gulf coast", "pinellas"), (105, 70)),
        (("southwest", "fort myers", "naples"), (118, 88)),
        (("robot", "tampa", "central florida"), (119, 62)),
    )
    for terms, point in locations:
        if any(term in identity for term in terms):
            return point
    return (42 + (index % 4) * 28, 38 + (index // 4) * 24)


def render_site(data, output_dir):
    canonical_data = canonical_json(data)
    data_hash = hashlib.sha256(canonical_data.encode("utf-8")).hexdigest()
    seasons = collection_items(data.get("seasons"), "seasons")
    news = collection_items(data.get("news"), "news")
    leagues = collection_items(data.get("leagues"), "leagues")
    all_events = collection_items(data.get("events"), "events")
    region = data.get("region")
    if not isinstance(region, dict) or not isinstance(region.get("stats"), dict):
        raise ValueError("Region API data did not contain a 'stats' object.")
    stats = region["stats"]
    league_count = stats["league_count"]
    current_season = max(seasons, key=lambda season: season["year"], default=None)
    if current_season is None:
        raise ValueError("Seasons API data did not contain any seasons.")
    current_season_events = sorted(
        (
            event
            for event in all_events
            if event.get("season") == current_season["year"]
        ),
        key=lambda event: event["date_start"],
    )
    latest_news = sorted(news, key=lambda item: item["sent_at"], reverse=True)
    mapped_leagues = []
    for index, league in enumerate(leagues):
        map_x, map_y = league_map_position(league, index)
        mapped_leagues.append({**league, "map_x": map_x, "map_y": map_y})
    event_leagues = sorted(
        {
            event["league"]["name"]
            if isinstance(event.get("league"), dict) and event["league"].get("name")
            else "Statewide"
            for event in current_season_events
        },
        key=str.casefold,
    )

    environment = Environment(
        loader=FileSystemLoader(TEMPLATE_DIR),
        autoescape=select_autoescape(("html", "xml")),
    )
    environment.filters["date_label"] = format_date_label
    environment.filters["date_time_label"] = format_datetime_label
    output_dir.mkdir(parents=True, exist_ok=True)
    shutil.copytree(STATIC_DIR, output_dir / "assets", dirs_exist_ok=True)
    for template_name, route in PAGES.items():
        template = environment.get_template(f"pages/{template_name}")
        page_dir = output_dir if route == "." else output_dir / route
        page_dir.mkdir(parents=True, exist_ok=True)
        rendered = template.render(
            events=current_season_events,
            leagues=mapped_leagues,
            news=latest_news[:3],
            event_leagues=event_leagues,
            region=region,
            stats=stats,
            current_season=current_season,
            league_count=league_count,
            league_word="league" if league_count == 1 else "leagues",
            page_dir="." if route == "." else "..",
            active_page=Path(template_name).stem,
            data_hash=data_hash,
        )
        (page_dir / "index.html").write_text(rendered, encoding="utf-8")

    # Remove the generated JavaScript from the previous client-rendered build.
    legacy_script = output_dir / "app.js"
    if legacy_script.is_file():
        legacy_script.unlink()

    (output_dir / ".data-hash").write_text(f"{data_hash}\n", encoding="ascii")
    (output_dir / ".nojekyll").write_text("", encoding="ascii")


def main():
    render_site(fetch_data(), ROOT / "docs")


if __name__ == "__main__":
    main()
