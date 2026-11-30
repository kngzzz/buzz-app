#!/usr/bin/env bash
# Single-user disposable test VM only. Do not deploy this open-membership configuration.
set -euo pipefail
umask 077
cd "$HOME/buzz-relay/deploy/compose"
[[ ! -e .env ]] || { echo 'Existing relay .env: refusing to replace it.' >&2; exit 1; }
python3 - <<'PY'
from pathlib import Path
import secrets

pairs = dict(line.split('=', 1) for line in Path('.env.example').read_text().splitlines()
             if line and not line.startswith('#'))
pairs.update(
    BUZZ_IMAGE='ghcr.io/block/buzz@sha256:1ad381b1ecc2a77943c8ccef6dc764c754c563f2fa94d2fd6a6e739c4339f825',
    BUZZ_DOMAIN='localhost', RELAY_URL='wss://localhost:3443',
    BUZZ_HTTP_PORT='127.0.0.1:3000', BUZZ_CORS_ORIGINS='http://localhost:5173',
    BUZZ_MEDIA_BASE_URL='https://localhost:3443/media', BUZZ_MEDIA_SERVER_DOMAIN='localhost',
    BUZZ_REQUIRE_AUTH_TOKEN='false', BUZZ_REQUIRE_RELAY_MEMBERSHIP='false',
    BUZZ_GIT_CONFORMANCE_PROBE='false', BUZZ_PUSH_ENABLED='false',
)
pairs.pop('RELAY_OWNER_PUBKEY')
pairs.pop('BUZZ_PUSH_GATEWAY_DELIVERY_URL')
with Path('.env').open('x') as f:
    for name, value in pairs.items():
        f.write(f'{name}={secrets.token_hex(32) if value.startswith("CHANGE_ME") else value}\n')
PY
sudo docker compose up -d
