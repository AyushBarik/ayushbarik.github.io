"""Writes the citation numbers from data/citations.json into the CV source.

Rewrites the one "Citations: ... h-index: ... i10-index: ... as of <month> <year>" line in
cv/Ayush_Barik_CV.tex, using the totals and the "updated" date of data/citations.json. The
daily GitHub Action runs this after scripts/update_citations.py and rebuilds
assets/Ayush_Barik_CV.pdf when the line changed.

Usage: python3 scripts/update_cv.py
"""

import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "data", "citations.json")
TEX = os.path.join(ROOT, "cv", "Ayush_Barik_CV.tex")

# LaTeX month names: abbreviated with ".\ " so the period is not treated as a sentence end.
MONTHS = ["Jan.\\", "Feb.\\", "Mar.\\", "Apr.\\", "May", "June", "July", "Aug.\\", "Sep.\\",
          "Oct.\\", "Nov.\\", "Dec.\\"]

LINE = re.compile(
    r"Citations: \\textbf\{[\d,]+\}(.*?)h-index: \\textbf\{\d+\}(.*?)i10-index: \\textbf\{\d+\}"
    r"(.*?)\\textit\{as of [^}]*\}"
)


def main():
    data = json.load(open(DATA, encoding="utf-8"))
    totals = data["totals"]
    year, month, _ = data["updated"].split("-")
    as_of = f"{MONTHS[int(month) - 1]} {year}"

    tex = open(TEX, encoding="utf-8").read()
    if len(LINE.findall(tex)) != 1:
        sys.exit("update_cv: expected exactly one citation line in the CV, not changing it")

    def replace(m):
        return (f"Citations: \\textbf{{{totals['citations']:,}}}{m.group(1)}"
                f"h-index: \\textbf{{{totals['h']}}}{m.group(2)}"
                f"i10-index: \\textbf{{{totals['i10']}}}{m.group(3)}\\textit{{as of {as_of}}}")

    new = LINE.sub(replace, tex)
    if new == tex:
        print("CV already up to date.")
        return
    open(TEX, "w", encoding="utf-8").write(new)
    print(f"CV updated: {totals['citations']} citations, h {totals['h']}, i10 {totals['i10']}, as of {as_of}")


if __name__ == "__main__":
    main()
