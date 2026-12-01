# Working on the Buzz app

**Start with `bin/just web` for UI work; use `bin/just desktop` before calling a harness, credential, or relay change done.** The two share most of the app, not its host. A browser screenshot alone does not establish desktop behavior.

[Open this guide and its source links on GitHub](https://github.com/kngzzz/buzz-app/blob/lapis/guide/WORKING-ON-BUZZ-APP.md).

This checkout was tested on Ubuntu 24.04 x86-64 against a separate, loopback-only Rust relay. App base: [`43a224936`](https://github.com/block/buzz-app/commit/43a224936cbc49b3cd712b2d9a4808247798d0c4); relay: [`832ff39a3`](https://github.com/block/buzz/commit/832ff39a3cd0ee568ef76ca80148d37e056e9acd). The fork's [`lapis/hello`](https://github.com/kngzzz/buzz-app/compare/main...lapis/hello) changes only the empty-canvas copy and its test. `lapis/guide` contains this guide, test lab scripts, and evidence, not the copy change. No changes went to `main`.

**Evidence:** [before](docs/fork-lab/evidence/before.png) · [after](docs/fork-lab/evidence/after.png) (same live channel, browser build) · [native desktop round trip](docs/fork-lab/evidence/native-roundtrip.png) (second identity, same channel and canvas).

## First checkout and build

```sh
git clone -b lapis/guide https://github.com/kngzzz/buzz-app.git ~/buzz-app
git clone https://github.com/block/buzz.git ~/buzz-relay
git -C ~/buzz-relay checkout --detach 832ff39a3cd0ee568ef76ca80148d37e056e9acd
cd ~/buzz-app
cp -R docs/fork-lab "$HOME/buzz-fork-lab"  # so helpers survive branch changes
git switch lapis/hello                       # or branch lapis/<topic> from origin/main
source bin/activate-hermit
rustup toolchain install
pnpm install --frozen-lockfile
pnpm build                                  # TypeScript + Vite → dist/, NOT a desktop binary
```

The repo’s Hermit wrappers pinned Node **24.18.0**, pnpm **11.8.0**, and Rust **1.98.1** in this run. For the normal desktop build install the [Tauri Linux prerequisites](https://v2.tauri.app/start/prerequisites/); [`.github/workflows/desktop-build.yml`](.github/workflows/desktop-build.yml) gives the release runner's package list. The headless lab also used Docker Engine + Compose, `dbus-x11`, `gnome-keyring`, `libsecret-tools`, `xvfb`, `xauth`, `xdotool`, `openssl`, Python 3, and Chromium/Chrome for the web UI. Example native packages on Ubuntu: `build-essential pkg-config libwebkit2gtk-4.1-dev libgtk-3-dev libssl-dev librsvg2-dev libayatana-appindicator3-dev libxdo-dev libasound2-dev libopus-dev patchelf`. Allow ample disk for the Rust checkout/cache; the app's debug `target/` alone grew to ~7 GB here.

On a developer desktop, `bin/just desktop` stages the agent-command helper, pinned Goose ACP and Buzz CLI, starts Vite, builds Tauri and opens the app. `bin/just web` opens a Vite server; without a public viewer pin it is not a signed-in live browser client. See [CONTRIBUTING](CONTRIBUTING.md) for hooks (`bin/just hooks`), sign-off, draft PRs and worktree ports. Do **not** run `desktop me` or supply a personal account in a lab.

## Reproduce the isolated relay and two clients

**Fresh disposable Linux VM only.** These lab helpers deliberately use open relay membership, generate one-use credentials, and install a short-lived local test CA. They are not a production deployment. Use no real Buzz, GitHub, or model credential on the VM. Do not expose its ports. A separate checkout/profile alone is not an identity boundary: Buzz debug builds normally share a development key.

In the following commands, keep each long-running command in its own terminal/session, all **on the VM**:

1. `bash ~/buzz-fork-lab/relay.sh` uses the relay checkout's `deploy/compose/compose.yml`, with an exact relay image digest; makes fresh local DB/Redis/S3/relay credentials in an ignored, mode-0600 `.env`; starts Postgres, Redis, Silo/MinIO and the Rust relay. Only port **127.0.0.1:3000** is mapped to the host. `cd ~/buzz-relay/deploy/compose && sudo docker compose ps` should show healthy services. `just fullstack` in the app repo is a stub, not this stack.
2. `bash ~/buzz-fork-lab/tls.sh` fronts that port at `https://localhost:3443` / `wss://localhost:3443`, on loopback only, with its own CA. `curl -fsS -o /dev/null -w '%{http_code}\n' -H 'Accept: application/nostr+json' https://localhost:3443/` should print **200**. A bare `ws://localhost` does not satisfy the app's community-address policy. Do not disable TLS verification.
3. **Web:** `dbus-run-session -- bash ~/buzz-fork-lab/web-session.sh`. This creates a VM-only Nostr key and stores it in a private Secret Service **session** keyring. `.env.local` contains its **public** pin plus the local relay URL and `BUZZ_DEV_OPEN_RELAY=1`. Open `http://localhost:5173` **on the VM**. Create an open channel, post a message, then use **Channel actions → View canvas → Edit → Save Canvas**. A fresh browser visit can reopen it. The helper refuses to overwrite `.env.local`; it is intended for one fresh checkout, not for replacing an existing identity.
4. **Native:** `dbus-run-session -- bash ~/buzz-fork-lab/native.sh` runs `bin/just desktop --port 1420` on a private Xvfb with a separate in-memory keyring. `BUZZ_DEV_VIEWER` is explicitly **empty** here, so the WebKit window uses the native host, not the web broker. In **Other options**, enter `https://localhost:3443` and use a **second, newly generated test key**. For unattended input into the focused, masked key field on that private display, a VM-local helper can pipe `nip19.nsecEncode(generateSecretKey())` from `nostr-tools` to `xdotool type --file -`; do not print it, move it off the VM or put it in `.env.local`. Join, set a test display name, search for the open channel, join it and reply. Open its canvas. On a normal graphical workstation use plain `bin/just desktop` with an unlocked credential store and a disposable OS account instead of Xvfb.

The web/native helpers use *different* keyring layouts by design. The browser broker reads the legacy `buzz-desktop`/`secrets` record and checks it against the public pin; native debug uses its own identity service. D-Bus alone is insufficient: a fresh, unlocked Secret Service collection is needed. Without it the desktop showed “Retry secure storage access.” Hidden throwaway keys are not part of any guide, screenshot or Git branch. Destroy the disposable environment when done, including its CA and test credentials; no hosted relay or model subscription is needed.

## Where things live

| Change | Start here |
|---|---|
| Boot, shell, settings, layout | [`src/main.tsx`](src/main.tsx) creates services, [`src/app/`](src/app) composes them. [`src/bundled/`](src/bundled) owns much of the actual product UI; [`src/shared/design-system/`](src/shared/design-system) owns shared controls. |
| Relay and chat | [`src/features/relay/`](src/features/relay) for transport, session, verified events, live subscriptions, optimistic outbox and delivery receipts. The selected community's **secure origin** identifies the workspace. Native signing/HTTP/WebSocket implementation: [`src-tauri/src/relay/`](src-tauri/src/relay), [`relay.rs`](src-tauri/src/relay.rs) and [`identity.rs`](src-tauri/src/identity.rs); dev browser host: [`browser-host/relay-broker.mjs`](browser-host/relay-broker.mjs). Both use signed Nostr events; HTTP APIs plus NIP-98 authentication complement the live socket and its NIP-42 challenge. NIP-11 advertises capabilities. The browser dev host is neither a production backend nor a relay. |
| Plugins, grants, native processes | [`src/plugins/author.ts`](src/plugins/author.ts) (type contract), [`src/plugins/`](src/plugins), [`src/bundled/index.ts`](src/bundled/index.ts) (explicit built-in registry and defaults), [`crates/plugin-manager/`](crates/plugin-manager) (Rust catalog/CLI), [`src-tauri/src/host_process/`](src-tauri/src/host_process) (desktop subprocesses). |
| Agents and adapters | [`src/features/agents/service.ts`](src/features/agents/service.ts) (`AgentType`, `Delivery`, `agents.register`); [`src/features/agent-harness/kit.ts`](src/features/agent-harness/kit.ts) (conversation, prompts, tools, reply); [`src/buzz-mcp/`](src/buzz-mcp) (Buzz tools). Each adapter has its own manifest, registration, runtime and tests under [`src/bundled/`](src/bundled). |
| Channel canvas | The panel, view, editor and history live in [`src/bundled/channels/`](src/bundled/channels), particularly [`canvas-panel.tsx`](src/bundled/channels/canvas-panel.tsx) and [`CanvasEditor.tsx`](src/bundled/channels/CanvasEditor.tsx). [`src/features/channel-templates/capability.ts`](src/features/channel-templates/capability.ts) reads/writes kind **40100** for the channel; it is **one revisioned Markdown document**, not a drawing surface. A write carries an expected revision; restore publishes a new revision. Content limit 256 KiB. Agent-side `canvas_get/set/history/restore` use the same data. |
| Notes vs Docs | **Shared notes** are NIP-23 addressable records (kind **30023**); [`src/buzz-mcp/tools.ts`](src/buzz-mcp/tools.ts) implements `notes_get/set/rm`. The old Notes reader is no longer bundled; don't confuse `examples/plugins/notes` (a playground) with it. **Docs** is a separate, opt-in [bundled plugin](src/bundled/docs/README.md) with `doc_*` tools, sharing, versions, and NIP-AR records (kind **45010**); it does not migrate canvas or notes. No general-purpose drawing whiteboard was identified in the bundled UI. For a visual whiteboard, design a distinct panel and persistence model rather than altering the Markdown event. |

## What a harness plugin actually does

Most product features are Cordis plugins. `inject` lists services; `apply(ctx)` registers contributions; `ctx.effect` owns cleanup. A desktop harness registers an **agent type**; merely adding a shell command or `agents.addTool` does not create one. Agents handles the Buzz identity, admission and signing. The adapter owns the child process, protocol, working directory, thread/session bindings, streaming, cancellation and restart behavior. This division lets different harnesses keep their real semantics.

| Bundled type | Local runtime | Supported hosts at this revision |
|---|---|---|
| [Claude](src/bundled/claude-code) | Installed integration drives the Claude CLI with stream-JSON I/O; resumes the provider session. Can use compatible existing CLI settings; not a copy of the terminal UI. | Desktop macOS/Linux; explicit registration guard excludes Windows. |
| [Codex](src/bundled/codex) | A local `codex app-server` shared across local agents; separate Codex thread per Buzz conversation, with saved bindings and a Buzz-owned Codex home. | Desktop macOS/Linux; same Windows guard. |
| [Pi](src/bundled/pi) | One Node host with Pi **durable** and separate agent storage. This is not an invocation of the interactive `pi` binary: extensions and provider setup may differ. | Desktop macOS/Linux/Windows; Node ≥22.19. On by default in this fork (off upstream). |
| [Goose](src/bundled/goose) | Bundled `goose-acp` executable; ACP session per conversation. | Desktop macOS/Linux/Windows. |
| [OMP](src/bundled/omp) | Fork only. Runs the installed `omp --mode acp` on the ACP client that Goose uses ([`acp-harness`](src/bundled/acp-harness)). Uses OMP's own providers and keys. | Tested on Linux only. On by default in this fork. |
| [Hermes](src/bundled/hermes) | Fork only. Runs the installed `hermes acp` on the same client. Uses Hermes's own providers and keys. | Tested on Linux only. On by default in this fork. |

Claude, Codex and Pi are independent adapters, **not wrappers around ACP**; Goose, OMP and Hermes share one ACP client. None of them registers a runnable harness in the browser. Windows support above is from the code/README, not a Windows run.

**Hermes setup.** Hermes does not use Buzz's keys or Claude's sign-in. Give Hermes its own key in a terminal: run `hermes auth add anthropic` (the command Hermes's own message names; not run in this lab), or put `ANTHROPIC_API_KEY` in `~/.hermes/.env`. Then press **Refresh** in Hermes's dialog in **Settings → Agent setup**. `hermes auth list` shows which credential Hermes found and where it came from. In the lab, Hermes worked only while the app's environment held `CLAUDE_CODE_OAUTH_TOKEN`, and showed “No Anthropic credentials found” without it.

**Installing on a new Linux machine.** [docs/linux-install.md](docs/linux-install.md) says what a new machine needs before the first run and what each harness shows there.

### First OMP plugin: the smallest useful experiment

1. Develop it as an **external desktop plugin** first. API v1 wants `manifest.json` and a single self-contained `plugin.js` exporting `inject` and `apply`; no runtime imports or split chunks, React from `ctx.react`. Give it a unique ID, declare the OMP executable under `host.processes` and only the additional grants it needs. Use the [authoring guide](docs/plugin-authoring-guide.md) and [author types](src/plugins/author.ts); [Codex with MCP](https://github.com/panosdigital/buzz-plugin-codex-with-mcp) is a real third-party example to **read**, not an installation dependency. For a bundled experiment the equivalent registry entry belongs in `src/bundled/index.ts`.
2. Inject `agents` and `host`, require desktop `host.spawn`, and `ctx.agents.register({id, title, defaults, run, …})`. Map an admitted delivery with `ctx.agents.harness.conversation`, build the system and turn prompts, and use the host-bound tools or `reply` under the **agent's** identity. Don't pass private Buzz keys to OMP. Save the provider session binding and last accepted prompt cursor per community/agent/conversation; handle stop, crash, reload and plugin disable explicitly.
3. OMP already documents [`omp --mode rpc`](https://github.com/can1357/oh-my-pi/blob/main/docs/rpc.md): newline-delimited JSON over stdio, with a ready frame, request responses, session events and UI/tool requests. It is **neither ACP nor JSON-RPC 2.0**. Map the events into Buzz activity and make approval prompts visible, instead of screen-scraping the terminal or silently treating `--no-ui` as parity. Verify the installed OMP revision, session resume, provider auth, permissions and extension behavior before promising compatibility.
4. In desktop **Settings → Plugins → Manage plugins → Add → Browse**, select the folder and approve it. Browse retains a reloadable source link; dragging copies it. Edit, `plugin_reload`, inspect `plugin_status`. A host-grant change requires owner review/update. **Plugins are unsandboxed trusted code**: manifest grants wire up host APIs, not a boundary for hostile authors. See [plugins](docs/plugins.md) and [trust](docs/plugin-trust.md).
5. Acceptance test, before rolling out more adapters: give the terminal and Buzz the same small task in throwaway workspaces, verify the resulting file, interrupt one operation, restart and resume the same thread, and check the visible tool/approval record. Repeat on the OS people will use. A model reply or a harness name in a picker is not terminal parity.

## Tests and observations from the fork

```sh
# Focused unit/component feedback (the six files passed here):
bin/pnpm exec vitest run src/bundled/{claude-code,codex,goose,pi}/index.test.ts \
  src/bundled/channels/{CanvasView,CanvasEditor}.test.tsx
# Real Rust relay with fresh per-test signers (the old-relay URL is optional):
BUZZ_E2E_RELAY_URL=https://localhost:3443 NODE_EXTRA_CA_CERTS="$HOME/.local-buzz-tls/ca.crt" \
  bin/pnpm exec vitest run src/features/relay/container-relay.e2e.test.ts
# Different test lane: production frontend, signed FIXTURES, not the external relay.
bin/pnpm test:browser:install
bin/pnpm test:browser tests/browser/canvas-history.spec.mjs --project chromium --no-deps --workers=1
```

* **Passed:** production frontend build at base and on `lapis/hello`; Linux Tauri debug build and launch; **98/98** focused tests on the change; **3/3** Chromium canvas history/reconciliation journeys using the signed-fixture test server. Source-built web created `#workshop`, posted a message and saved a canvas. A separate, native desktop identity found it, joined, read that canvas and replied. An independent Postgres check found two kind-9 messages from **two distinct authors** and the kind-40100 canvas record. No fixtures in that round trip.
* **Known failure:** real-relay suite passed channel-label create/find/replace/clear and private-system-channel visibility/history. “a running session learns at once that it joined or left a system channel” failed twice, including alone: the new member’s running session still returned `undefined` at the `channels.get(id)` assertion (line 356) after its wait. Old-relay compatibility case skipped; no comparison relay configured. This is not evidence ordinary channel messaging is broken; it is an open live-update defect or environment mismatch.
* **Build gotcha:** simultaneous native compilation and the production typecheck exhausted RAM on the 8 GB VM (exit 137). Build serially: `GOMAXPROCS=2 GOMEMLIMIT=1300MiB RAYON_NUM_THREADS=2 bin/pnpm build` passed after native compiled. The initial Playwright `--with-deps` install also hit a concurrent apt lock; the manual UI smoke used the VM's installed Chrome.
* **Not verified:** full CI/fixture-browser matrix, packaging or signing a release, Windows/macOS behavior, actual provider login/inference or terminal parity, or an installed OMP plugin. The latter is the next experiment—not part of this bootstrap.
