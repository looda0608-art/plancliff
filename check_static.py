#!/usr/bin/env python3
"""Static checks for the PlanCliff site.

    python3 check_static.py

Verifies: JS syntax (esprima), every DOM id the app touches exists in index.html,
internal links and asset paths resolve, JSON-LD parses, the GA4 tag is present,
and the FAQ markup matches the FAQPage structured data.
"""
import json
import os
import re
import sys

import esprima

ROOT = os.path.dirname(os.path.abspath(__file__))
PAGES = ["index.html", "policy/index.html"]
errors = []
notes = []


def read(path):
    with open(os.path.join(ROOT, path), encoding="utf-8") as f:
        return f.read()


# ---------------------------------------------------------------- 1. JS syntax
js_files = []
for dirpath, _dirs, files in os.walk(os.path.join(ROOT, "assets")):
    for name in files:
        if name.endswith(".js"):
            js_files.append(os.path.relpath(os.path.join(dirpath, name), ROOT))
for js in sorted(js_files):
    try:
        esprima.parseScript(read(js))
        print(f"OK  syntax  {js}")
    except Exception as e:  # noqa: BLE001
        errors.append(f"syntax {js}: {e}")

# ---------------------------------------------------------------- 2. DOM ids
html = read("index.html")
ids = set(re.findall(r'\bid="([^"]+)"', html))
app = read("assets/app.js")
refs = set(re.findall(r"\$\('([^']+)'\)", app))
refs |= set(re.findall(r"getElementById\('([^']+)'\)", app))
# ids created dynamically by the app itself
DYNAMIC = {"toast"}
missing = sorted(r for r in refs if r not in ids and r not in DYNAMIC)
if missing:
    errors.append(f"index.html: missing ids {missing}")
else:
    print(f"OK  ids     {len(refs)} app references resolve")

# chart canvases must exist for both modes
for cid in ("emp-chart", "aca-chart"):
    if cid not in ids:
        errors.append(f"missing canvas #{cid}")

# ---------------------------------------------------------------- 3. links
for page in PAGES:
    body = read(page)
    base = os.path.dirname(page)
    for href in re.findall(r'(?:href|src)="([^"]+)"', body):
        if href.startswith(("http://", "https://", "#", "data:", "mailto:")):
            continue
        target = os.path.normpath(os.path.join(ROOT, base, href.split("?")[0].split("#")[0]))
        if not os.path.exists(target):
            errors.append(f"{page}: dead link {href}")
    print(f"OK  links   {page}")

# ---------------------------------------------------------------- 4. JSON-LD
for page in PAGES:
    body = read(page)
    for block in re.findall(r'<script type="application/ld\+json">(.*?)</script>', body, re.S):
        try:
            json.loads(block)
        except Exception as e:  # noqa: BLE001
            errors.append(f"{page}: bad JSON-LD ({e})")
    print(f"OK  jsonld  {page}")

# ---------------------------------------------------------------- 5. essentials
checks = {
    "GA4 tag": "G-T49T0RE5WC" in read("index.html"),
    "GA4 tag on policy": "G-T49T0RE5WC" in read("policy/index.html"),
    "canonical": 'rel="canonical"' in html,
    "meta description": 'name="description"' in html,
    "og:title": 'property="og:title"' in html,
    "robots meta": 'name="robots"' in html,
    "disclaimer": "Disclaimer" in html,
    "sources": "Sources" in html,
    "privacy link": 'href="policy/"' in html,
    "no external script except gtag": all(
        "googletagmanager.com" in s or s.startswith(("assets/",))
        for s in re.findall(r'<script[^>]+src="([^"]+)"', html)
    ),
}
for name, passed in checks.items():
    if passed:
        print(f"OK  site    {name}")
    else:
        errors.append(f"site: {name} missing")

# ---------------------------------------------------------------- 6. FAQ parity
visible = len(re.findall(r"<details><summary>", html))
ld = re.search(r'<script type="application/ld\+json">(.*?)</script>', html, re.S)
try:
    graph = json.loads(ld.group(1))["@graph"]
    faq = [g for g in graph if g.get("@type") == "FAQPage"][0]
    structured = len(faq["mainEntity"])
except Exception as e:  # noqa: BLE001
    structured = -1
    notes.append(f"could not read FAQPage: {e}")
if structured != visible:
    errors.append(f"FAQ mismatch: {visible} visible questions vs {structured} in JSON-LD")
else:
    print(f"OK  faq     {visible} questions match the structured data")

# ---------------------------------------------------------------- 7. weight
total = 0
for dirpath, _dirs, files in os.walk(ROOT):
    if ".git" in dirpath:
        continue
    for name in files:
        total += os.path.getsize(os.path.join(dirpath, name))
print(f"INFO page weight: {total / 1024:.0f} KB total")

# ---------------------------------------------------------------- result
print()
for n in notes:
    print("note:", n)
if errors:
    print(f"FAILED with {len(errors)} problem(s):")
    for e in errors:
        print("  x " + e)
    sys.exit(1)
print("All static checks passed.")
