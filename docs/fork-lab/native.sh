#!/bin/bash
set -eu
cd ~/buzz-app
export DISPLAY=:76 XDG_RUNTIME_DIR=$(mktemp -d) XDG_DATA_HOME=$(mktemp -d) GDK_BACKEND=x11 LIBGL_ALWAYS_SOFTWARE=1
export XAUTHORITY="$XDG_RUNTIME_DIR/display.cookie"
touch "$XAUTHORITY"; xauth add "$DISPLAY" . "$(mcookie)"
unset GNOME_KEYRING_CONTROL
gnome-keyring-daemon --start --components=secrets >/dev/null
gdbus call --session --dest org.freedesktop.secrets --object-path /org/freedesktop/secrets --method org.freedesktop.Secret.Service.SetAlias default /org/freedesktop/secrets/collection/session >/dev/null
Xvfb "$DISPLAY" -auth "$XAUTHORITY" -screen 0 1360x900x24 -nolisten tcp &
display_pid=$!
trap 'kill "$display_pid" 2>/dev/null || true' EXIT
export BUZZ_DEV_VIEWER='' BUZZ_BUILDERLAB_URL='' BUZZ_BUILD_FEDERATED_IDENTITY_CONFIG='' BUZZ_DEV_NOTIFICATIONS=0 BUZZ_RELAY_URL=wss://localhost:3443 BUZZ_DEV_OPEN_RELAY=1
export CARGO_BUILD_JOBS=2 CARGO_PROFILE_DEV_DEBUG=0 CARGO_INCREMENTAL=0
export NODE_EXTRA_CA_CERTS="$HOME/.local-buzz-tls/ca.crt"
bin/just desktop --port 1420
