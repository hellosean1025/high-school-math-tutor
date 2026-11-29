"""Local question storage and the command-line importer used by Codex."""
import argparse
import hashlib
import json
import os
import re
import tempfile
import unicodedata
from contextlib import contextmanager
from datetime import datetime
from pathlib import Path

if os.name == "nt":
    import msvcrt
else:
    import fcntl

ROOT = Path(__file__).resolve().parent
DATA = Path(os.environ.get("MATH_NOTEBOOK_DATA", ROOT / "data")).resolve()
TYPES = {".png", ".jpg", ".jpeg", ".webp", ".gif", ".pdf", ".docx", ".doc"}
SAMPLES = ROOT / "examples.json"


def now():
    return datetime.now().astimezone().isoformat(timespec="microseconds")


def read(path):
    return json.loads(path.read_text(encoding="utf-8"))


@contextmanager
def locked():
    DATA.mkdir(parents=True, exist_ok=True)
    with (DATA / ".lock").open("a+b") as lock:
        if os.name == "nt":
            if lock.tell() == 0:
                lock.write(b"0")
                lock.flush()
            lock.seek(0)
            msvcrt.locking(lock.fileno(), msvcrt.LK_LOCK, 1)
        else:
            fcntl.flock(lock, fcntl.LOCK_EX)
        yield


def save(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as temp:
        pending = Path(temp.name)
        try:
            temp.write(value)
            temp.flush()
            os.fsync(temp.fileno())
        except BaseException:
            pending.unlink(missing_ok=True)
            raise
    try:
        os.replace(pending, path)
    finally:
        pending.unlink(missing_ok=True)


def save_json(path, record):
    save(path, (json.dumps(record, ensure_ascii=False, indent=2) + "\n").encode())


def personal():
    return [read(p) for p in sorted((DATA / "questions").glob("*.json"))]


def samples():
    items = read(SAMPLES)
    for item in items:
        edits = DATA / "examples" / (item["id"] + ".json")
        if edits.exists():
            item.update(read(edits))
    return items


class Conflict(ValueError):
    pass


def update(qid, action, body):
    with locked():
        path = DATA / "questions" / (qid + ".json")
        demo = qid.startswith("demo-")
        if demo:
            record = next((q for q in samples() if q["id"] == qid), None)
            path = DATA / "examples" / (qid + ".json")
        else:
            record = read(path) if path.is_file() else None
        if not record:
            raise KeyError(qid)
        if action == "note":
            note = body.get("note")
            if not isinstance(note, str) or len(note) > 20000:
                raise ValueError("错因记录最多可保存 20000 字")
            if record["note"] != body.get("previous"):
                raise Conflict("其他窗口已修改这条记录，请复制草稿后刷新核对。")
            record["note"] = note
        else:
            if record["repeats"] != body.get("previous"):
                raise Conflict("该题的次数已更新，请刷新后核对。")
            record["repeats"] += 1
        record["updatedAt"] = now()
        save_json(path, {k: record[k] for k in ("note", "repeats", "updatedAt")} if demo else record)
        return record


def normalized(text):
    return " ".join(unicodedata.normalize("NFC", text).split())


def knowledge_points(item):
    points = item.get("knowledgePoints", [])
    if not isinstance(points, list):
        raise ValueError("knowledgePoints 应为知识点数组")
    result = []
    for point in points:
        if not isinstance(point, dict):
            raise ValueError("每个知识点应为对象")
        entry = {}
        for key in ("name", "concept", "method", "check"):
            value = point.get(key)
            if not isinstance(value, str) or not value.strip():
                raise ValueError(f"知识点缺少有效的 {key}")
            entry[key] = value.strip()
        sources = point.get("sources", [])
        if not isinstance(sources, list):
            raise ValueError("sources 应为教材来源数组")
        entry["sources"] = []
        for source in sources:
            if not isinstance(source, dict):
                raise ValueError("教材来源应为对象")
            fields = {key: source.get(key) for key in ("book", "section")}
            if any(not isinstance(value, str) or not value.strip() for value in fields.values()):
                raise ValueError("教材来源需要 book 和 section")
            cleaned = {key: value.strip() for key, value in fields.items()}
            if cleaned not in entry["sources"]:
                entry["sources"].append(cleaned)
        result.append(entry)
    return result


def supplement_points(record, additions):
    points = record.setdefault("knowledgePoints", [])
    by_name = {normalized(point["name"]): point for point in points}
    changed = False
    for point in additions:
        key = normalized(point["name"])
        if key not in by_name:
            points.append(point)
            by_name[key] = point
            changed = True
            continue
        existing = by_name[key].setdefault("sources", [])
        for source in point["sources"]:
            if source not in existing:
                existing.append(source)
                changed = True
    if changed:
        record["updatedAt"] = now()
    return changed


def parse_entry(item, base, digest):
    if not isinstance(item, dict):
        raise ValueError("每道题需要使用 JSON 对象")
    fields = {}
    for key in ("number", "title", "content", "chapter", "answer", "answerSource", "analysis", "page"):
        value = item.get(key, "")
        if not isinstance(value, str):
            raise ValueError(f"{key} 应为字符串")
        fields[key] = value.strip()
    if not all(fields[k] for k in ("number", "title", "content", "analysis")):
        raise ValueError("每题需要 number、title、content 和 analysis")
    fields["knowledgePoints"] = knowledge_points(item)
    fields["chapter"] = fields["chapter"] or "未分类"
    if fields["answer"] and fields["answerSource"] not in ("原题答案", "AI 推导", "人工提供"):
        raise ValueError("有答案时须注明 answerSource（原题答案、AI 推导或人工提供）")
    if not fields["answer"]:
        fields["answerSource"] = "待补充"
    when = item.get("mistakeAt") or now()
    try:
        fields["mistakeAt"] = datetime.fromisoformat(when).astimezone().isoformat(timespec="seconds")
    except (TypeError, ValueError):
        raise ValueError("mistakeAt 请使用 ISO 日期或日期时间")
    fields["id"] = hashlib.sha256((digest + "|" + fields["number"]).encode()).hexdigest()
    fields.update(note="", repeats=0, updatedAt=now())
    crop = item.get("image")
    if crop is not None and not isinstance(crop, str):
        raise ValueError("image 应为图片文件路径")
    image = (base / crop).resolve() if crop else None
    if image and (not image.is_file() or image.suffix.lower() not in {".png", ".jpg", ".jpeg", ".webp", ".gif"}):
        raise ValueError(f"请检查题图路径 {crop}")
    return fields, image


def attachment(path):
    data = path.read_bytes()
    digest = hashlib.sha256(data).hexdigest()
    name = digest + path.suffix.lower()
    dest = DATA / "attachments" / name
    if not dest.exists():
        save(dest, data)
    return {"file": name, "name": path.name}


def import_batch(manifest, validate=None):
    batch = read(manifest)
    if not isinstance(batch, dict) or not isinstance(batch.get("source"), str):
        raise ValueError("请指定 source 原始材料路径")
    source = (manifest.parent / batch["source"]).resolve()
    if not source.is_file() or source.suffix.lower() not in TYPES:
        raise ValueError("找不到原始材料，或文件格式不支持")
    if not isinstance(batch.get("questions"), list) or not batch["questions"]:
        raise ValueError("questions 需要至少一道题")
    with locked():
        original = attachment(source)
        entries = [parse_entry(q, manifest.parent, original["file"].split(".")[0]) for q in batch["questions"]]
        if validate:
            for question, _ in entries:
                validate(question["knowledgePoints"])
        if len({q["id"] for q, _ in entries}) != len(entries):
            raise ValueError("同一材料内每题的 number 必须唯一")
        old = personal()
        for q, image in entries:
            dest = DATA / "questions" / (q["id"] + ".json")
            if dest.exists():
                existing = read(dest)
                if supplement_points(existing, q["knowledgePoints"]):
                    save_json(dest, existing)
                    print("已补充知识点：", existing["title"])
                else:
                    print("已收录，保留原记录：", existing["title"])
                continue
            q["source"] = original
            if image:
                q["image"] = attachment(image)
            similar = next((r for r in old if normalized(r["content"]) == normalized(q["content"])), None)
            if similar:
                print("题干与已有题目相同，请核对图形或来源：", similar["title"])
            save_json(dest, q)
            old.append(q)
            print("已导入：", q["title"])


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="将 Codex 整理的错题清单保存到本地")
    parser.add_argument("manifest", type=Path, help="JSON 清单路径")
    try:
        import_batch(parser.parse_args().manifest.resolve())
    except (ValueError, OSError) as exc:
        parser.exit(1, f"导入失败：{exc}\n")
