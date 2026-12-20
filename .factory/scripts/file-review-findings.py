#!/usr/bin/env python3
"""File each finding (medium or higher by default) of the final independent review of a merged factory PR as an issue.

The factory fixes blocking findings before a pull request can merge, but it does not
track the non-blocking findings of the passing review. This script files each of them
as a factory suggestion (label factory:suggestion), so the factory picks it up after
the planned tasks.

Each issue body carries a hidden key, so running the script again never files a
finding twice. Run it from cron or by hand:

    python3 .factory/scripts/file-review-findings.py [--dry-run] [--limit 30]
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import subprocess
import sys

REPO_DIR = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
REVIEW_RE = re.compile(r"<!-- factory-review: (\{.*?\}) -->", re.S)
BATCH_RE = re.compile(r"<!-- factory-fix-batch: (\{.*?\}) -->", re.S)
KEY_RE = re.compile(r"<!-- review-finding-key: ([0-9a-f]+) -->")
SEVERITIES = ["low", "medium", "high", "critical"]


def run(args: list[str], stdin: str | None = None) -> str:
    result = subprocess.run(
        args, cwd=REPO_DIR, input=stdin, capture_output=True, text=True, check=False
    )
    if result.returncode != 0:
        raise RuntimeError(f"{' '.join(args[:4])} failed: {result.stderr.strip()[:500]}")
    return result.stdout


def gh_json(args: list[str]):
    return json.loads(run(["gh", *args]))


def repo_name() -> str:
    return gh_json(["repo", "view", "--json", "nameWithOwner"])["nameWithOwner"]


def existing_keys() -> set[str]:
    issues = gh_json(["issue", "list", "--state", "all", "--limit", "1000", "--json", "body"])
    return {key for issue in issues for key in KEY_RE.findall(issue.get("body") or "")}


def final_review_findings(repo: str, pr: int) -> tuple[str | None, list[dict]]:
    """Return the head SHA and the findings of the review with the highest round."""
    reviews = json.loads(run(["gh", "api", f"repos/{repo}/pulls/{pr}/reviews?per_page=100"]))
    best: tuple[int, str | None, list[dict]] | None = None
    for review in reviews:
        body = review.get("body") or ""
        marker = REVIEW_RE.search(body)
        if not marker:
            continue
        meta = json.loads(marker.group(1))
        findings: list[dict] = []
        for batch in BATCH_RE.findall(body):
            findings.extend(json.loads(batch).get("findings", []))
        round_ = int(meta.get("round", 0))
        if best is None or round_ >= best[0]:
            best = (round_, meta.get("head_sha"), findings)
    if best is None:
        return None, []
    return best[1], best[2]


def finding_key(pr: int, finding: dict) -> str:
    raw = json.dumps(
        [pr, finding.get("file"), finding.get("line"), finding.get("message")], sort_keys=True
    )
    return hashlib.sha1(raw.encode()).hexdigest()[:16]


def title_for(finding: dict) -> str:
    message = " ".join((finding.get("message") or "Review finding").split())
    first = re.split(r"(?<=[.!?])\s", message, maxsplit=1)[0].rstrip(".")
    if len(first) > 90:
        first = first[:87].rstrip() + "..."
    return first


def body_for(repo: str, pr: int, head: str | None, finding: dict, key: str) -> str:
    location = finding.get("file") or "(no file)"
    if finding.get("line"):
        location += f":{finding['line']}"
    return "\n".join(
        [
            "### Review finding",
            "",
            f"The independent review of PR #{pr} reported this {finding.get('severity', 'unknown')} "
            "finding. It did not block the merge, so it is filed here as follow-up work.",
            "",
            f"- Location: `{location}`",
            f"- Severity: {finding.get('severity', 'unknown')}",
            f"- Pull request: https://github.com/{repo}/pull/{pr}"
            + (f" (reviewed head `{head[:12]}`)" if head else ""),
            "",
            "### Finding",
            "",
            finding.get("message") or "(no message)",
            "",
            "### Done when",
            "",
            "- The finding is fixed, or the pull request explains why no change is needed.",
            "- `npm run lint && npm run typecheck && npm test && npm run build` exits 0.",
            "",
            f"<!-- review-finding-key: {key} -->",
        ]
    )


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--dry-run", action="store_true", help="print what would be filed")
    parser.add_argument("--limit", type=int, default=30, help="merged PRs to scan")
    parser.add_argument(
        "--min-severity", choices=SEVERITIES, default="medium",
        help="lowest severity to file (default: medium)",
    )
    args = parser.parse_args()

    repo = repo_name()
    known = existing_keys()
    prs = gh_json(
        ["pr", "list", "--state", "merged", "--label", "factory:pr", "--limit", str(args.limit),
         "--json", "number"]
    )
    filed = 0
    for pr in sorted(p["number"] for p in prs):
        head, findings = final_review_findings(repo, pr)
        for finding in findings:
            severity = str(finding.get("severity", "")).lower()
            if severity in SEVERITIES and SEVERITIES.index(severity) < SEVERITIES.index(args.min_severity):
                continue
            key = finding_key(pr, finding)
            if key in known:
                continue
            title = title_for(finding)
            if args.dry_run:
                print(f"would file: PR #{pr} [{finding.get('severity')}] {title}")
                continue
            out = run(
                ["factory", "file", "suggestion", "--json", "--title", title, "--body-file", "-"],
                stdin=body_for(repo, pr, head, finding, key),
            )
            number = json.loads(out).get("number") if out.strip().startswith("{") else None
            print(f"filed #{number or '?'}: PR #{pr} [{finding.get('severity')}] {title}")
            known.add(key)
            filed += 1
    if not args.dry_run:
        print(f"{filed} finding(s) filed")
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except RuntimeError as error:
        print(f"error: {error}", file=sys.stderr)
        sys.exit(1)
