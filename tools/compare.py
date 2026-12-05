#!/usr/bin/env python3
"""Diff the JS town fold (__bazaar.recountAll dump) against the
independent Python recount (tools/recount.py). Exact everywhere;
floats (bestTiles shares) to 1e-9. Exit 1 on any divergence."""
import json
import sys

js = json.load(open("/tmp/bazaar-js-dump.json"))
py = json.load(open("/tmp/bazaar-py-recount.json"))

errors = []


def cmp(path, a, b):
    if isinstance(a, float) or isinstance(b, float):
        if a is None or b is None or abs(a - b) > 1e-9:
            errors.append(f"{path}: {a!r} != {b!r}")
        return
    if type(a) is not type(b):
        errors.append(f"{path}: type {type(a).__name__} != {type(b).__name__} ({a!r} vs {b!r})")
        return
    if isinstance(a, dict):
        if list(a.keys()) != list(b.keys()):
            errors.append(f"{path}: keys {list(a.keys())} != {list(b.keys())}")
            return
        for k in a:
            cmp(path + "." + str(k), a[k], b[k])
    elif isinstance(a, list):
        if len(a) != len(b):
            errors.append(f"{path}: len {len(a)} != {len(b)}")
            return
        for i, (x, y) in enumerate(zip(a, b)):
            cmp(f"{path}[{i}]", x, y)
    else:
        if a != b:
            errors.append(f"{path}: {a!r} != {b!r}")


cmp("root", js, py)

if errors:
    print(f"DIVERGENCE — {len(errors)} mismatch(es):")
    for e in errors[:25]:
        print(" ", e)
    sys.exit(1)

print(f"RECOUNT MATCH — {len(py['keepers'])} keepers, {len(py['stalls'])} stalls, "
      f"{len(py['gazette'])} gazette lines, {py['daysClosed']} days: JS fold == Python recount, exact.")
