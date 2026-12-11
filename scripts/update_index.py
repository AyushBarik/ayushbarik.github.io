"""Writes the citation numbers from data/citations.json into index.html.

js/scholar-stats.js also fills these numbers in from data/citations.json when the page loads,
but the HTML is what shows first (and what shows if the fetch fails), so it is kept in step:
otherwise visitors see an old total flash before the new one replaces it.

Rewrites, for each paper in data/citations.json, the counts on its Google Scholar (data-gs),
Semantic Scholar (data-s2-paper) and OpenAlex (data-oa-work) buttons inside <li id="paperN">,
and the sidebar totals (<dd data-stat="citations|h|i10">). The daily GitHub Action runs this
after scripts/update_citations.py.

Usage: python3 scripts/update_index.py
"""

import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "data", "citations.json")
INDEX = os.path.join(ROOT, "index.html")

BUTTONS = {"gs": r"data-gs\b", "s2": r'data-s2-paper="', "oa": r'data-oa-work="'}


def set_button(body, attr, count):
    """Sets the count and its citation/citations label on the one button in body with attr."""
    pattern = re.compile(
        r'(<a\b[^>]*' + attr + r'[^>]*>(?:(?!</a>).)*?<span class="citation-count">)[\d,]+'
        r'(</span>\s*<span class="citation-label">)citations?(</span>)',
        re.S,
    )
    label = "citation" if count == 1 else "citations"
    new, n = pattern.subn(lambda m: f"{m.group(1)}{count:,}{m.group(2)}{label}{m.group(3)}", body)
    return new, n


def main():
    data = json.load(open(DATA, encoding="utf-8"))
    page = open(INDEX, encoding="utf-8").read()
    new = page

    for key, paper in data.get("papers", {}).items():
        item = re.search(r'<li id="' + re.escape(key) + r'".*?</li>', new, re.S)
        if not item:
            print(f"update_index: no <li id=\"{key}\"> on index.html, skipping", file=sys.stderr)
            continue
        body = item.group(0)
        for source, attr in BUTTONS.items():
            if isinstance(paper.get(source), int):
                body, n = set_button(body, attr, paper[source])
                if n > 1:
                    sys.exit(f"update_index: {key} has {n} {source} buttons, not changing index.html")
        new = new[:item.start()] + body + new[item.end():]

    for stat, value in data.get("totals", {}).items():
        pattern = re.compile(r'(<dd data-stat="' + re.escape(stat) + r'">)[\d,]+(</dd>)')
        new, n = pattern.subn(lambda m: f"{m.group(1)}{value:,}{m.group(2)}", new)
        if n != 1:
            sys.exit(f"update_index: expected one data-stat=\"{stat}\" on index.html, found {n}")

    if new == page:
        print("index.html already up to date.")
        return
    open(INDEX, "w", encoding="utf-8").write(new)
    print(f"index.html updated: {data['totals']['citations']} citations")


if __name__ == "__main__":
    main()
