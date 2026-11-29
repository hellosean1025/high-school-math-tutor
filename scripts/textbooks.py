"""Find relevant sections and PDF page anchors in the bundled textbooks."""
import re
import unicodedata
from pathlib import Path

BOOKS = Path(__file__).resolve().parents[1] / "books"
NAVIGATION = re.compile(r"^\s*\* \[([^\]\n]+)\]\((.+\.md)\)\s*$", re.M)
PAGE_ANCHOR = re.compile(r'<a id="pdf-(\d+)"></a>')


def compact(text):
    return "".join(unicodedata.normalize("NFKC", text).casefold().split())


def catalog():
    for summary in sorted(BOOKS.glob("*/SUMMARY.md")):
        for title, relative in NAVIGATION.findall(summary.read_text(encoding="utf-8")):
            if relative != "README.md":
                yield summary.parent.name, title, summary.parent / relative


def validate_sources(points, available):
    for point in points:
        for source in point["sources"]:
            if (source["book"], source["section"]) not in available:
                raise ValueError(f'教材目录中找不到 {source["book"]} · {source["section"]}')


def search(query, book=None, limit=8):
    key = compact(query)
    if not key or limit < 1:
        raise ValueError("请提供关键词和正数结果上限")
    if book and not (BOOKS / book).parent == BOOKS:
        raise ValueError("请使用教材目录名")
    results = []
    for name, section, path in catalog():
        if book and name != book:
            continue
        text = path.read_text(encoding="utf-8")
        title_match = key in compact(section)
        parts = PAGE_ANCHOR.split(text)
        for index in range(1, len(parts), 2):
            page, body = int(parts[index]), parts[index + 1]
            body = re.sub(r"^\s*!?\[[^\n]+\]\(\.\./assets/pages/[^\n]+\)\s*", "", body)
            plain = compact(body)
            matches = plain.count(key)
            if not matches and not (title_match and index == 1):
                continue
            original = " ".join(body.split())
            context = next((line.strip() for line in body.splitlines() if key in compact(line)), original)
            result = {"book": name, "section": section, "path": str(path),
                      "pdfPage": page, "excerpt": context[:260]}
            rank = 0 if title_match and index == 1 else 1
            results.append((rank, -matches, name, page, result))
    results.sort(key=lambda row: row[:4])
    return [row[-1] for row in results[:limit]]
