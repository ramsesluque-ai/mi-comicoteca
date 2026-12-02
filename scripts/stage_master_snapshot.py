#!/usr/bin/env python3
"""Verify immutable Git blobs and emit SQL for the private Maestro staging area.
No access to user_comics, private covers, or membership/payment data.
Use psql with an authorized database connection outside this script.
"""
import argparse
import hashlib
import json
import re
import subprocess
import sys
from pathlib import PurePosixPath

def git(*args):
    return subprocess.check_output(["git", *args])

def read_blob(commit, path):
    raw = git("show", f"{commit}:{path}")
    sha = git("rev-parse", f"{commit}:{path}").decode().strip()
    calculated = hashlib.sha1(b"blob " + str(len(raw)).encode() + b"\0" + raw).hexdigest()
    if sha != calculated:
        raise ValueError(f"Git blob verification failed: {path}")
    return raw.decode("utf-8"), sha, len(raw)

def manifest(commit):
    if not re.fullmatch(r"[a-f0-9]{40}", commit):
        raise ValueError("An exact 40-character source commit is required")
    text, _, _ = read_blob(commit, "master-data/index.json")
    index = json.loads(text)
    paths = {"master-data/index.json": "index",
             "master-data/manual-additions.json": "manual",
             "master-data/novedades-archive.json": "archive",
             "master-data/cover-overrides.json": "cover_overrides"}
    for publisher in index["publishers"]:
        for part in publisher["chunks"]:
            relative = PurePosixPath(part)
            if relative.is_absolute() or ".." in relative.parts or relative.parts[0] != "publishers":
                raise ValueError(f"Invalid source path: {part}")
            path = "master-data/" + part
            if path in paths:
                raise ValueError(f"Repeated source path: {path}")
            paths[path] = "publisher"
    entries = []
    for path, kind in paths.items():
        raw, sha, size = read_blob(commit, path)
        data = json.loads(raw)
        if kind == "publisher":
            if not isinstance(data, list) or not all(isinstance(row, dict) for row in data):
                raise ValueError(f"Malformed publisher source: {path}")
            if any(not isinstance(row.get("id"), str) or not row["id"] for row in data):
                raise ValueError(f"Missing stable source identity: {path}")
            count = len(data)
        elif kind == "index":
            count = len(data["publishers"])
        elif kind in ("manual", "archive"):
            count = len(data["items"])
        else:
            if not isinstance(data, dict):
                raise ValueError("Malformed cover overrides")
            count = len(data)
        entries.append((path, kind, sha, size, count))
    return index, entries

def quote(value):
    # hex transport ensures exact UTF-8 bytes independent of SQL escape settings
    return "convert_from(decode('" + value.encode("utf-8").hex() + "','hex'),'UTF8')"

def sql_header(commit, index, entries):
    print("BEGIN;")
    print("INSERT INTO mc_master_stage.snapshots(source_commit,index_issue_count,index_publisher_count,index_series_count) VALUES ("+
          ",".join([quote(commit),str(index["totalIssues"]),str(index["totalPublishers"]),str(index["totalSeries"])])+
          ") ON CONFLICT DO NOTHING;")
    for path, kind, sha, size, _ in entries:
        print("INSERT INTO mc_master_stage.expected_files(source_commit,source_path,blob_sha,expected_bytes,source_kind) VALUES ("+
              ",".join([quote(commit),quote(path),quote(sha),str(size),quote(kind)])+
              ") ON CONFLICT DO NOTHING;")
    print("COMMIT;")

def sql_load(commit, entries, paths):
    allowed = {p for p, *_ in entries}
    if set(paths)-allowed:
        raise ValueError("Unrecognized path; refusing SQL generation")
    for path, kind, sha, size, count in entries:
        if paths and path not in paths:
            continue
        raw, actual_sha, actual_bytes = read_blob(commit, path)
        if (actual_sha, actual_bytes) != (sha, size):
            raise ValueError(f"Source changed: {path}")
        print("INSERT INTO mc_master_stage.loaded_files(source_commit,source_path,blob_sha,expected_bytes,source_kind,source_text,row_count) VALUES ("+
              ",".join([quote(commit),quote(path),quote(sha),str(size),quote(kind),quote(raw),str(count)])+
              ") ON CONFLICT DO NOTHING;")

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--commit", required=True)
    parser.add_argument("--emit-sql", action="store_true", help="Emit private staging SQL, not public catalog publication")
    parser.add_argument("--path", action="append", default=[], help="Optionally restrict loaded files")
    args = parser.parse_args()
    index, entries = manifest(args.commit)
    totals = {"commit": args.commit, "files": len(entries),
              "publisher_files": sum(kind == "publisher" for _, kind, *_ in entries),
              "publisher_rows": sum(n for _, kind, _, _, n in entries if kind == "publisher"),
              "index_rows": index["totalIssues"], "publishers": len(index["publishers"]),
              "manual_rows": sum(n for _, kind, _, _, n in entries if kind == "manual"),
              "archive_rows": sum(n for _, kind, _, _, n in entries if kind == "archive"),
              "source_bytes": sum(size for _, _, _, size, _ in entries)}
    print(json.dumps(totals, ensure_ascii=False), file=sys.stderr if args.emit_sql else sys.stdout)
    if totals["publisher_rows"] != totals["index_rows"] or totals["publishers"] != index["totalPublishers"]:
        raise ValueError("Index and source totals differ; do not certify or publish")
    if args.emit_sql:
        sql_header(args.commit, index, entries)
        sql_load(args.commit, entries, args.path)
        print("SELECT * FROM mc_master_stage.progress WHERE source_commit="+quote(args.commit)+";")

if __name__ == "__main__":
    main()
