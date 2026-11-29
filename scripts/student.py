"""Student workspace entry point for imports, review evidence and the local reader."""
import argparse
import json
import os
import re
import sys
from datetime import date, datetime
from pathlib import Path

APP = Path(__file__).resolve().parents[1] / "assets" / "notebook"
sys.path.insert(0, str(APP))
import notebook as db
from textbooks import catalog, search, validate_sources


def summarize(records):
    topics = {}
    evidence = []
    for q in sorted(records, key=lambda q: (-q["repeats"], q["title"], q["id"])):
        names = set()
        for point in q.get("knowledgePoints", []):
            name = db.normalized(point["name"])
            if name in names:
                continue
            names.add(name)
            topic = topics.setdefault(name, {"name": name, "questionIds": [], "associatedRepeats": 0})
            topic["questionIds"].append(q["id"])
            topic["associatedRepeats"] += q["repeats"]
        evidence.append({key: q.get(key) for key in (
            "id", "title", "chapter", "mistakeAt", "repeats", "content",
            "note", "analysis", "knowledgePoints")})
    return {
        "questions": len(records), "repeatCount": sum(q["repeats"] for q in records),
        "topics": sorted(topics.values(), key=lambda t: (
            -t["associatedRepeats"], -len(t["questionIds"]), t["name"])),
        "records": evidence
    }


def supplement(manifest, available):
    batch = db.read(manifest)
    if not isinstance(batch, list) or not batch:
        raise ValueError("补录清单应为非空数组")
    with db.locked():
        pending = []
        ids = set()
        for item in batch:
            qid = item.get("id") if isinstance(item, dict) else None
            if not isinstance(qid, str) or not re.fullmatch("[a-f0-9]{64}", qid) or qid in ids:
                raise ValueError("补录需要不重复的个人错题 ID")
            ids.add(qid)
            points = db.knowledge_points(item)
            validate_sources(points, available)
            path = db.DATA / "questions" / (qid + ".json")
            record = db.read(path)
            if db.supplement_points(record, points):
                pending.append((path, record))
        for path, record in pending:
            db.save_json(path, record)
        return len(pending)


def main():
    parser = argparse.ArgumentParser(description="高中数学学习助手 · 学生学习空间")
    parser.add_argument("--workspace", type=Path, default=Path.cwd(), help="学生打开的学习文件夹")
    commands = parser.add_subparsers(dest="action", required=True)
    collect = commands.add_parser("collect", help="归档已整理的题目及原件")
    collect.add_argument("manifest", type=Path)
    lookup = commands.add_parser("textbook", help="在内置教材中检索原文")
    lookup.add_argument("query")
    lookup.add_argument("--book", help="限定教材目录名")
    lookup.add_argument("--limit", type=int, default=8)
    backfill = commands.add_parser("supplement", help="补录现有错题的知识点及教材来源")
    backfill.add_argument("manifest", type=Path)
    view = commands.add_parser("open", help="打开本机错题本")
    view.add_argument("--no-browser", action="store_true", help="仅打印本地网址")
    review = commands.add_parser("insights", help="提取个人错题的知识点、重复次数和错因证据")
    review.add_argument("--since", type=date.fromisoformat, help="首次错题日期下限（含）")
    review.add_argument("--until", type=date.fromisoformat, help="首次错题日期上限（含）")
    review.add_argument("--chapter", help="只看指定章节")
    args = parser.parse_args()
    folder = args.workspace.resolve()
    # The original notebook can also be opened as a student workspace.
    original = all((folder / name).is_file() for name in ("notebook.py", "server.py", "examples.json"))
    db.DATA = folder / "data" if original else folder / "我的错题本" / "data"
    try:
        if args.action == "textbook":
            print(json.dumps(search(args.query, args.book, args.limit), ensure_ascii=False, indent=2))
        elif args.action in {"collect", "supplement"}:
            available = {(book, section) for book, section, _ in catalog()}
            if args.action == "collect":
                manifest = args.manifest.resolve()
                db.import_batch(manifest, validate=lambda points: validate_sources(points, available))
            else:
                print(f"已补录 {supplement(args.manifest, available)} 道错题")
        elif args.action == "open":
            cmd = [sys.executable, str(APP / "server.py")]
            if not args.no_browser:
                cmd.append("--open")
            os.execve(sys.executable, cmd, {**os.environ, "MATH_NOTEBOOK_DATA": str(db.DATA)})
        else:
            if args.since and args.until and args.since > args.until:
                parser.error("开始日期须早于或等于结束日期")
            with db.locked():
                records = db.personal()
            selected = []
            for q in records:
                day = datetime.fromisoformat(q["mistakeAt"]).astimezone().date()
                if ((args.since and day < args.since) or (args.until and day > args.until)
                        or (args.chapter and q["chapter"] != args.chapter)):
                    continue
                selected.append(q)
            print(json.dumps(summarize(selected), ensure_ascii=False, indent=2))
        return 0
    except (ValueError, OSError) as error:
        parser.exit(1, f"错题本操作失败：{error}\n")


if __name__ == "__main__":
    sys.exit(main())
