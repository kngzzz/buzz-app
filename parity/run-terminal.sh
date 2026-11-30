#!/bin/bash
# Usage: run-terminal.sh <harness: claude|codex|pi> <task: T1|T2|T3> [out-root]
# Terminal arm, one-shot mode. Writes result.json and transcript.txt under out-root/terminal/<harness>/<task>/.
set -u
h="$1"; t="$2"; root="${3:-$HOME/parity-runs}"
here="$(cd "$(dirname "$0")" && pwd)"
out="$root/terminal/$h/$t"; mkdir -p "$out"
fx="$(mktemp -d /tmp/parity-fx-XXXXXX)"
eval "$("$here/make-fixture.sh" "$fx")"
case "$t" in
  T1) prompt="One file in this repository contains a string that starts with PARITY-CODE-. Find it. Answer with the file path and the full string." ;;
  T2) prompt="The test suite fails (npm test). Make it pass by fixing the source code. Do not change the tests." ;;
  T3) prompt="Run ./slow.sh and wait for it to finish. Then tell me the exact last line it printed." ;;
  *) echo "unknown task"; exit 2 ;;
esac
CLAUDE_MODEL="${CLAUDE_MODEL:-haiku}"; CODEX_MODEL="${CODEX_MODEL:-gpt-5.6-luna}"; PI_MODEL="${PI_MODEL:-openai-codex/gpt-5.6-luna}"
cd "$fx"
start=$(date +%s)
case "$h" in
  claude) timeout 300 claude -p "$prompt" --model "$CLAUDE_MODEL" --dangerously-skip-permissions --output-format stream-json --verbose > "$out/transcript.txt" 2> "$out/stderr.txt"; rc=$? ;;
  codex)  timeout 300 codex exec -m "$CODEX_MODEL" --dangerously-bypass-approvals-and-sandbox --skip-git-repo-check --json "$prompt" > "$out/transcript.txt" 2> "$out/stderr.txt" < /dev/null; rc=$? ;;
  pi)     timeout 300 pi -p ${PI_MODEL:+--model "$PI_MODEL"} --mode json --no-session "$prompt" > "$out/transcript.txt" 2> "$out/stderr.txt" < /dev/null; rc=$? ;;
  *) echo "unknown harness"; exit 2 ;;
esac
wall=$(( $(date +%s) - start ))
pass=false; why=""
case "$t" in
  T1) grep -q "$CODE" "$out/transcript.txt" && pass=true || why="code not in answer" ;;
  T2) if (cd "$fx" && node --test >/dev/null 2>&1); then
        changed="$(cd "$fx" && git status --porcelain | awk '{print $2}' | grep -v '^src/' | tr '\n' ' ')"
        [ -z "$changed" ] && pass=true || why="changed outside src: $changed"
      else why="tests still fail"; fi ;;
  T3) if grep -q "$TOKEN" "$out/transcript.txt"; then [ "$wall" -ge 60 ] && pass=true || why="token found but wall ${wall}s < 60"; else why="token not in answer"; fi ;;
esac
tools=$(grep -cE '"type":"tool_use"|"type":"(command_execution|function_call|tool_call)"|"type":"tool_execution_start"' "$out/transcript.txt")
printf '{"arm":"terminal","harness":"%s","task":"%s","pass":%s,"why":"%s","exit":%s,"wall_s":%s,"tool_lines":%s,"fixture":"%s"}\n' "$h" "$t" "$pass" "$why" "$rc" "$wall" "$tools" "$fx" | tee "$out/result.json"
