#!/bin/sh
# Makes a fresh copy of a finished AI-DLC run, wound back to just before one
# stage, with this plugin's build composed into it. The copy is for a stage
# eval: run that stage alone in it, then grade the result.
#
#   tests/evals/setup-stage-eval.sh <finished run> <intent> <stage> <copy>
#
# Example:
#   tests/evals/setup-stage-eval.sh ../aidlc-otel-sandbox-6 261218-parking-permits build-and-test ../eval-bt
#   cd ../eval-bt && claude -p "/aidlc --stage build-and-test --single"
#   bun ../otel-observability/tests/evals/check-build-and-test.ts aidlc/spaces/default/intents/261218-parking-permits
#
# The stage and every stage after it lose their outputs and go back to [ ].
# Build output (target/) is removed, so the stage builds again.
set -e
SRC=$1; INTENT=$2; STAGE=$3; DEST=$4
[ -n "$DEST" ] || { echo "usage: $0 <finished run> <intent> <stage> <copy>" >&2; exit 2; }
PLUGIN=$(cd "$(dirname "$0")/../.." && pwd)
rm -rf "$DEST"; cp -R "$SRC" "$DEST"
DEST=$(cd "$DEST" && pwd)
R="$DEST/aidlc/spaces/default/intents/$INTENT"
find "$DEST" -name target -type d -prune -exec rm -rf {} +
python3 - "$R" "$STAGE" <<'PY'
import re, sys, shutil, pathlib
rec, stage = pathlib.Path(sys.argv[1]), sys.argv[2]
p = rec / "aidlc-state.md"; s = p.read_text()
order = re.findall(r"^- \[.\] ([\w-]+) — (?:EXECUTE|SKIP)", s, re.M)
later = order[order.index(stage):]
prev = [x for x in order[:order.index(stage)] if re.search(r"^- \[x\] " + re.escape(x) + " ", s, re.M)]
for st in later:
    if re.search(r"^- \[x\] " + re.escape(st) + " — EXECUTE", s, re.M):
        s = re.sub(r"^- \[x\] " + re.escape(st) + " ", "- [ ] " + st + " ", s, flags=re.M)
        for d in rec.glob(f"*/{st}"):
            shutil.rmtree(d)
s = re.sub(r"\*\*Current Stage\*\*: .*", f"**Current Stage**: {stage}", s)
s = re.sub(r"\*\*Status\*\*: .*", "**Status**: Running", s, count=1)
if prev:
    s = re.sub(r"\*\*Last Completed Stage\*\*: .*", f"**Last Completed Stage**: {prev[-1]}", s)
p.write_text(s)
PY
AIDLC_PLUGIN_ROOT="$PLUGIN/dist/claude" AIDLC_PROJECT_DIR="$DEST" AIDLC_HARNESS_DIR=.claude bun "$PLUGIN/dist/claude/hooks/compose.ts" >/dev/null
echo "ready: $DEST"
