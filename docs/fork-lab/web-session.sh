#!/bin/bash
# Disposable VM only. Run within a fresh private D-Bus session.
set -eu
umask 077
cd ~/buzz-app
[[ ! -e .env.local ]] || { echo "Existing app .env.local: refusing to replace it." >&2; exit 1; }
export XDG_RUNTIME_DIR=$(mktemp -d) XDG_DATA_HOME=$(mktemp -d)
unset GNOME_KEYRING_CONTROL
# A fresh keyring in this VM for the development browser host only.
gnome-keyring-daemon --start --components=secrets >/dev/null
gdbus call --session --dest org.freedesktop.secrets --object-path /org/freedesktop/secrets --method org.freedesktop.Secret.Service.SetAlias default /org/freedesktop/secrets/collection/session >/dev/null
node --input-type=module <<'JS'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools';
import { writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
const key = generateSecretKey();
execFileSync('secret-tool',['store','--label=Local Buzz throwaway','service','buzz-desktop','username','secrets'],{input:JSON.stringify({identity:nip19.nsecEncode(key)})});
writeFileSync('.env.local',`BUZZ_DEV_VIEWER=${getPublicKey(key)}\nBUZZ_RELAY_URL=wss://localhost:3443\nBUZZ_DEV_OPEN_RELAY=1\nBUZZ_DEV_NOTIFICATIONS=0\nBUZZ_BUILDERLAB_URL=\nBUZZ_BUILD_FEDERATED_IDENTITY_CONFIG=\n`,{flag:'wx',mode:0o600}); key.fill(0);
JS
export NODE_EXTRA_CA_CERTS="$HOME/.local-buzz-tls/ca.crt"
exec bin/just web --host localhost --port 5173 --strictPort
