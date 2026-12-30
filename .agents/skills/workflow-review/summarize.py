"""Summarize completed tasks from a workflow JSONL journal."""
import argparse
from collections import Counter
import json
from datetime import date
from pathlib import Path
import re


FIELDS = {"date", "project", "task", "actions"}
SLUG = re.compile(r"[a-z0-9]+(?:-[a-z0-9]+)*")


def is_slug(value):
    return isinstance(value, str) and SLUG.fullmatch(value) is not None


def read_event(line):
    event = json.loads(line.decode("utf-8"))
    if not isinstance(event, dict) or event.keys() != FIELDS:
        raise ValueError("unexpected fields")

    if not all(is_slug(event[key]) for key in ("project", "task")):
        raise ValueError("invalid project or task ID")
    actions = event["actions"]
    if not isinstance(actions, list) or not actions or not all(map(is_slug, actions)):
        raise ValueError("invalid actions")

    raw_date = event["date"]
    if type(raw_date) is not str or date.fromisoformat(raw_date).isoformat() != raw_date:
        raise ValueError("invalid completion date")
    return event


def summarize(journal):
    tasks = {}
    dates = []
    errors = []

    for line_number, line in enumerate(journal, start=1):
        try:
            event = read_event(line)
        except (UnicodeError, ValueError):
            errors.append(line_number)
            continue

        dates.append(event["date"])
        task = tasks.setdefault(event["task"], {
            "projects": set(),
            "lines": [],
            "sequences": Counter(),
            "actions": Counter(),
        })
        task["projects"].add(event["project"])
        task["lines"].append(line_number)
        task["sequences"][tuple(event["actions"])] += 1
        task["actions"].update(event["actions"])

    return {
        "events": len(dates),
        "period": [min(dates), max(dates)] if dates else None,
        "projects": sorted(set().union(*(task["projects"] for task in tasks.values()))),
        "invalid_lines": errors,
        "tasks": [
            {
                "task": name,
                "events": len(task["lines"]),
                "project_count": len(task["projects"]),
                "projects": sorted(task["projects"]),
                "lines": task["lines"],
                "sequences": [
                    {"actions": sequence, "events": count}
                    for sequence, count in sorted(task["sequences"].items())
                ],
                "action_counts": dict(sorted(task["actions"].items())),
            }
            for name, task in sorted(tasks.items(), key=lambda item: (-len(item[1]["lines"]), item[0]))
        ],
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("journal", type=Path)
    args = parser.parse_args()
    with args.journal.open("rb") as journal:
        print(json.dumps(summarize(journal), indent=2))
