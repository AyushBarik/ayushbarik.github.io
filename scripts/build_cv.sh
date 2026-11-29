#!/usr/bin/env bash
# Builds assets/Ayush_Barik_CV.pdf from cv/Ayush_Barik_CV.tex.
#
# Used by both GitHub workflows (update-citations.yml and check-cv.yml), so the LaTeX packages
# the CV needs are listed only here. With --install it first installs them with apt (on the
# Ubuntu runner). If the CV starts using a new \usepackage, add its Debian package below; the
# check-cv workflow builds the CV on every push that touches it, so a missing one fails there
# right away instead of on a later day's citation update.
#
# Usage: scripts/build_cv.sh [--install]
set -euo pipefail
cd "$(dirname "$0")/.."

if [ "${1:-}" = "--install" ]; then
  sudo=$([ "$(id -u)" = 0 ] || echo sudo)
  $sudo apt-get update -qq
  # texlive-plain-generic provides ulem (the underline on my name in author lists).
  DEBIAN_FRONTEND=noninteractive $sudo apt-get install -y -qq --no-install-recommends \
    texlive-latex-base texlive-latex-recommended texlive-latex-extra texlive-fonts-recommended \
    texlive-plain-generic
fi

out=$(mktemp -d)
for pass in 1 2; do
  if ! pdflatex -interaction=nonstopmode -halt-on-error -output-directory "$out" \
      cv/Ayush_Barik_CV.tex > /dev/null; then
    echo "CV build failed (pass $pass). LaTeX errors:" >&2
    grep -A 4 '^!' "$out/Ayush_Barik_CV.log" >&2 || tail -n 30 "$out/Ayush_Barik_CV.log" >&2
    exit 1
  fi
done
cp "$out/Ayush_Barik_CV.pdf" assets/Ayush_Barik_CV.pdf
echo "Built assets/Ayush_Barik_CV.pdf"
