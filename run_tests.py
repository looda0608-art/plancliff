#!/usr/bin/env python3
"""Run the PlanCliff engine test suite through QuickJS (no Node in this sandbox).

    python3 run_tests.py
"""
import json
import os
import sys

import quickjs

HERE = os.path.dirname(os.path.abspath(__file__))
FILES = ("assets/plan-engine.js", "tests/plan-engine.test.js")

ctx = quickjs.Context()
ctx.eval("var window = globalThis; var console = { log: function(){}, error: function(){}, warn: function(){} };")
for name in FILES:
    with open(os.path.join(HERE, name), encoding="utf-8") as f:
        ctx.eval(f.read())

res = json.loads(ctx.eval("JSON.stringify(window.__plancliffTests)"))
print(f"PlanCliff engine tests: {res['pass']} passed, {res['fail']} failed")
for f in res["failures"]:
    print("  x " + f)
sys.exit(1 if res["fail"] else 0)
