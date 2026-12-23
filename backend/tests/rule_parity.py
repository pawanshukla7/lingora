"""Parity check: the backend Python grammar engine vs the APK's JavaScript engine.

Runs the 40 sentence cases from build/rule_test.cjs through both engines (JS via
Node `vm` on build/js_parts/p1.js + p2.js, Python via app.grammar) and compares
the corrected sentence and the list of rule ids.

Run from the lingora/ project root:
    PYTHONPATH=build/pydeps:backend python3 backend/tests/rule_parity.py
"""
import json
import os
import re
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, os.path.join(ROOT, "backend"))
from app.grammar import analyze_sentence  # noqa: E402


def cases_from_js_test():
    src = open(os.path.join(ROOT, "build/rule_test.cjs"), encoding="utf-8").read()
    block = src[src.index("const cases = ["):src.index("];", src.index("const cases = [")) + 2]
    js = block + "\nconsole.log(JSON.stringify(cases));"
    out = subprocess.run(["node", "-e", js], capture_output=True, text=True, check=True).stdout
    return json.loads(out)


def js_results(inputs):
    code = r"""
const fs = require('fs'), vm = require('vm');
const src = fs.readFileSync('build/js_parts/p1.js','utf8') + '\n' + fs.readFileSync('build/js_parts/p2.js','utf8');
const ctx = { window: {}, console, localStorage: { getItem(){return null;}, setItem(){} }, document: {} };
vm.createContext(ctx);
vm.runInContext(src + '\n;globalThis.__analyze = analyzeSentence;', ctx);
const inputs = JSON.parse(process.argv[1]);
console.log(JSON.stringify(inputs.map(t => { const r = ctx.__analyze(t); return { corrected: r.corrected, rules: r.issues.map(i => i.rule) }; })));
"""
    out = subprocess.run(["node", "-e", code, json.dumps(inputs)], cwd=ROOT, capture_output=True, text=True, check=True).stdout
    return json.loads(out)


def main():
    cases = cases_from_js_test()
    inputs = [c[0] for c in cases]
    js = js_results(inputs)
    failed = 0
    for (inp, expected_js), j in zip(cases, js):
        if j["corrected"] != expected_js or not j["rules"] and inp != expected_js:
            failed += 1
            print("JS FAIL:", repr(inp), "->", repr(j["corrected"]), "expected", repr(expected_js), j["rules"])
        py = analyze_sentence(inp)
        py_rules = [i["rule"] for i in py["issues"]]
        ok = py["corrected"] == j["corrected"] and py_rules == j["rules"]
        if not ok:
            failed += 1
            print("PARITY FAIL:", repr(inp))
            print("   JS:", repr(j["corrected"]), j["rules"])
            print("   PY:", repr(py["corrected"]), py_rules)
    print("=== RULE PARITY: %d cases, %d mismatches ===" % (len(cases), failed))
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
