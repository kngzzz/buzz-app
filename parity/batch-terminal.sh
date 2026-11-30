#!/bin/bash
cd ~/buzz-app/parity
export PI_MODEL=openai-codex/gpt-5.6-luna CODEX_MODEL=gpt-5.6-luna
./run-terminal.sh claude T2
for h in codex pi; do for t in T1 T2 T3; do ./run-terminal.sh $h $t; done; done
echo ALLDONE
