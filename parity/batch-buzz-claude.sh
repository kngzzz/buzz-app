#!/bin/bash
cd ~/buzz-app
export PARITY_CLAUDE_BIN=/usr/local/bin/claude PARITY_OUT=$HOME/parity-runs
bin/pnpm vitest run src/bundled/claude-code/parity.live.test.ts "$@" 2>&1
echo BUZZARM_DONE
