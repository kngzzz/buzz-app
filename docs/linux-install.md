# Linux install: what a new machine needs

This page is for the fork's Linux installer (`fizz/stage1`). It says what to
set up before the first run, what Buzz installs by itself, and what each
harness needs before it can work.

Everything here was seen on 1 December 2026, on new boat.dev VMs (Ubuntu
24.04, x86_64), with the `.deb` started from its launcher entry:

- **First run**, with the `c9840e2b` build and an empty profile, twice: with
  no harness command and no Node.js on the machine, and with them present.
- **One real task per harness**, with the `915c314a` build, on a VM that held
  model sign-ins. Each of the six harnesses found a string in a folder and
  answered with its path.

The VMs' desktop is boat's own (openbox with auto-login), not a stock Ubuntu
desktop.

## Install

```sh
sudo apt install "./Buzz Foundation_1.0.1-preview.1_amd64.deb"
```

The package needs `libwebkit2gtk-4.1-0` and `libgtk-3-0`, and recommends
`gnome-keyring`, which `apt` installs unless you decline it. It adds a **Buzz
Foundation** launcher entry and `/usr/bin/Buzz`. The installer is unsigned.

## Before the first run

**A running, unlocked keyring.** Buzz keeps your key, and the keys you give
it, in the desktop's secret store (Secret Service). If none answers, the
first screen says "Your identity could not be accessed in secure storage",
and that Buzz needs a running, unlocked keyring. Install `gnome-keyring` if
it is missing, then log out and in.

On both test VMs the keyring was installed but the desktop session had not
started or unlocked it. Each needed work by hand in the desktop session:
start it (`gnome-keyring-daemon --replace --unlock --components=secrets`),
and on the second VM also point its default alias at the keyring that exists
and unlock that one. After that, restart Buzz: before the restart, Claude's
install test still failed with "Secure storage is unavailable". A stock
Ubuntu login was not tested, so it is not known whether a normal user meets
any of this.

**A community address, and a key or a Builderlab account.** The first screen
offers **Create account**, **Sign in** and **Other options**. For your own
relay, choose **Other options**, enter the relay address, then **Use an
existing key** and paste an `nsec`. **Create account** was not tested.

## What each harness needs

All six local harnesses are in the **Create agent** list on first run.

| Harness | Nothing installed | What you do |
|---|---|---|
| Claude | **Install integration** | Press it. Buzz downloads its own Claude Code (about 25 s on the VM). Then sign in (below). A `claude` already on the machine is not used. |
| Codex | **Install integration** | Press it. Buzz downloads its own Codex. With no Codex sign-in on the machine it opens **Sign in to Codex**, which continues in the browser; with one in `~/.codex`, it showed the account at once. |
| Goose | Ready | Goose ships inside the package. Choose a provider in **Settings → Agent setup → Set up Goose**. |
| Pi | "Pi needs Node.js 22.19 or later" | Install Node.js 22.19 or later. Then choose a provider and a model in **Create agent**. Buzz installs its own Pi packages; by the code it does not use a `pi` command, but the runs had one present. |
| OMP | "OMP is not installed on this computer, or Buzz cannot find the omp command. OMP needs Bun 1.4.4 or later." | Install Bun and `omp` (below). |
| Hermes | "Hermes is not installed on this computer, or Buzz cannot find the hermes command" | Install `hermes` and give it a key (below). |

Buzz's own Claude and Codex go in `~/.local/share/buzz/` (about 900 MB
after both installs). Neither needs Node.js.

### Where Buzz looks for commands

Buzz started from the launcher has the desktop session's `PATH`, without the
lines installers add to `~/.bashrc`. On Linux it also looks in `~/.local/bin`,
`~/.bun/bin`, `~/.npm-global/bin` and `~/.cargo/bin`, after the session's
folders. A command anywhere else must be linked into one of these. A command
installed while Buzz runs is found the next time you pick the harness; one
removed while Buzz runs is still listed until a restart.

Because the session's folders come first, an old system-wide copy wins over
a newer one in your home folder. The test VM's image had Bun 1.3.14 in
`/usr/local/bin`; `omp` started on that one until it was moved away.

### Keys and sign-ins

**Settings → Agent setup → Environment variables** holds variables that
every local agent on the device starts with. Buzz keeps them in the keyring
and shows only that a value is saved. In the test, `DEEPSEEK_API_KEY` was
saved there. OMP, which had said "OMP's settings name no model", then showed
"Runs on DeepSeek V4 Pro" after a restart. Goose, Pi and OMP then each ran
their task on DeepSeek, and Hermes ran its task on Anthropic with
`CLAUDE_CODE_OAUTH_TOKEN` saved there too. Only for OMP was it checked that
the key came from this setting; the others were not run without it.

**Claude does not take its sign-in from these variables.** With
`CLAUDE_CODE_OAUTH_TOKEN` saved there, Claude's dialog still said "needs a
sign-in or an Anthropic API key". Use **Sign in**, paste an API key in that
dialog, or set Claude up with the `claude` command and press **Refresh**. In
the test no account was at hand, so Buzz was started from its launcher entry
with that one variable added to its environment; Claude was then ready.

### OMP

`omp` (19.4.0) needs Bun 1.4.4 or later. With Bun 1.3.14 it stopped with
"Bun runtime must be >= 1.4.4".

```sh
curl -fsSL https://bun.sh/install | bash      # Bun, in ~/.bun/bin
~/.bun/bin/bun install -g @oh-my-pi/pi-coding-agent   # omp, in ~/.bun/bin
```

Buzz finds both there. OMP uses the providers and keys set up in `omp`
itself, or a key saved under Environment variables.

### Hermes

Hermes does not use Buzz's stored keys or Claude's sign-in. In a terminal,
run `hermes auth add anthropic`, or put `ANTHROPIC_API_KEY` in
`~/.hermes/.env`, or save a key under Environment variables. Then press
**Refresh** in Hermes's dialog in **Settings → Agent setup**.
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
- Claude's and Codex's own sign-in pages. Codex used a sign-in already on
  the VM; Claude used a token in the app's environment.
- Pi with Node.js present and no `pi` command.
- More than one short task per harness on the installed build. Steering and
  stopping a run were tested on the dev build only.
