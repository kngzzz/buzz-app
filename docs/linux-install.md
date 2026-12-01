# Linux install: what a new machine needs

This page is for the fork's Linux installer (`fizz/stage1`). It says what to
set up before the first run, what Buzz installs by itself, and what each
harness shows the first time.

Everything here was seen on 1 December 2026 with the `.deb` built from
`c9840e2b`, installed on a new boat.dev VM (Ubuntu 24.04, x86_64) and started
from its launcher entry with an empty profile. The run was done twice: once
with no harness command and no Node.js on the machine, once with them present.
The VM's desktop is boat's own (openbox with auto-login), not a stock Ubuntu
desktop. No agent was run on that VM, because it held no model keys.

## Install

```sh
sudo apt install "./Buzz Foundation_1.0.1-preview.1_amd64.deb"
```

The package asks only for `libwebkit2gtk-4.1-0` and `libgtk-3-0`. It adds a
**Buzz Foundation** launcher entry and `/usr/bin/Buzz`. The installer is
unsigned.

## Before the first run

**A working keyring.** Buzz keeps your key in the desktop's secret store
(Secret Service). If none answers, the first screen is "Your identity could
not be accessed in secure storage" and nothing else works. The package does
not ask for a keyring.

```sh
sudo apt install gnome-keyring
```

Then log out and in, so the desktop starts and unlocks it. On the test VM the
keyring was installed but not unlocked in the desktop session; starting it by
hand (`gnome-keyring-daemon --replace --unlock --components=secrets`, in the
desktop session) was enough. A stock Ubuntu login was not tested.

**A community address, and a key or a Builderlab account.** The first screen
offers **Create account**, **Sign in** and **Other options**. For your own
relay, choose **Other options**, enter the relay address, then **Use an
existing key** and paste an `nsec`. **Create account** was not tested.

## What each harness needs

All six local harnesses are in the **Create agent** list on first run.

| Harness | Nothing installed | What you do |
|---|---|---|
| Claude | **Install integration** | Press it. Buzz downloads its own Claude Code (about 25 s on the VM), then shows **Sign in**. A `claude` already on the machine is not used. |
| Codex | **Install integration** | Press it. Buzz downloads its own Codex, then opens **Sign in to Codex**, which continues in the browser. A `codex` already on the machine is not used. |
| Goose | Ready | Nothing. Goose ships inside the package. It still needs a model provider. |
| Pi | "Pi needs Node.js 22.19 or later" | Install Node.js 22.19 or later. The row then shows **Choose a provider**. Buzz installs its own Pi packages; by the code it does not use a `pi` command, but the run had one present. |
| OMP | "OMP is not installed on this computer, or Buzz cannot find the omp command" | Install `omp` so the desktop can find it (below). The row then shows a model list. |
| Hermes | "Hermes is not installed on this computer, or Buzz cannot find the hermes command" | Install `hermes` and give it its own key (below). With `hermes` present, the row shows a model list. |

Buzz's own Claude and Codex go in `~/.local/share/buzz/` (about 900 MB
after both installs). Neither needs Node.js.

### Commands must be on the desktop's PATH

Buzz started from the launcher sees the desktop session's `PATH`, not the one
your terminal builds from `~/.bashrc`. A command that works in a terminal can
still be "not installed" for Buzz. Put the command, or a link to it, in a
folder the session already has, such as `~/.local/bin` or `/usr/local/bin`.
Buzz finds it the next time you pick the harness; no restart is needed.

### OMP

`omp` (19.4.0) needs Bun 1.4.4 or later. The VM's Bun (1.3.14) was too old:
`omp` stopped with "Bun runtime must be >= 1.4.4". With Bun 1.4.5 it ran.

```sh
bun install -g @oh-my-pi/pi-coding-agent   # puts omp in ~/.bun/bin
ln -s ~/.bun/bin/omp ~/.local/bin/omp      # so the desktop finds it
```

`~/.bun/bin` is not on the desktop's `PATH`, so the link is needed. With an
old system Bun, also put a newer `bun` first on that `PATH`. OMP uses the
providers and keys set up in `omp` itself.

### Hermes

Hermes does not use Buzz's keys or Claude's sign-in. In a terminal, run
`hermes auth add anthropic`, or put `ANTHROPIC_API_KEY` in `~/.hermes/.env`.
Then press **Refresh** in Hermes's dialog in **Settings → Agent setup**.
`hermes auth list` shows which credential Hermes found.

## Removing Buzz

`sudo apt purge buzz-foundation` removes the program. It leaves your key in
the keyring and these in your home folder: `~/.buzz-foundation`,
`~/.local/share/buzz`, `~/.local/share/xyz.block.buzz.desktop`,
`~/.config/xyz.block.buzz.desktop`, `~/.cache/xyz.block.buzz.desktop`, and
the `~/.local/bin/buzz` link. After a reinstall, Buzz found the same key
again and went straight to **Join a community**.

## Not tested

- A stock Ubuntu desktop (GNOME with a normal login), and any other distro.
- The AppImage. Only the `.deb` was installed.
- **Create account** and **Sign in** with Builderlab.
- A real agent run on the new machine. The harness runs were done on the
  build VM, from the dev build, with keys already there.
