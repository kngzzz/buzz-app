// How Buzz's Claude authenticates: with the person's own Claude setup when
// it already works (such as Amazon Bedrock or Google Vertex AI, as
// `claude auth status` finds it), and otherwise with an
// Anthropic API key, pasted in setup and kept by native code in the OS
// credential store (`claude_key.rs`), which gives it to `claude` as
// `ANTHROPIC_API_KEY`, never as an argument, and never back to the app.
//
// Builds can replace this one file with another way to sign in, so the rest
// of the plugin reaches authentication only through its exports: keep their
// names and shapes when changing it. The optional ClaudeAuth.Settings surface
// belongs to this authentication method; other implementations may omit it.
import { invoke, isTauri } from "@tauri-apps/api/core";
import {
  type ComponentType,
  type ReactNode,
  useEffect,
  useState,
  useSyncExternalStore,
} from "react";
import { ClaudeSettings, type ClaudeConnection } from "./ClaudeSettings";
import { ApiKeyForm } from "../../features/settings/ApiKeyForm";
import inlineStyles from "../../shared/InlineReference.module.css";
import { Button } from "../../shared/design-system/ui/Button";
import { deviceEnvNames, ownEnvNames } from "../agents/agent-env";
import { ENV, type Spawn } from "./claude";
import { PROCESS_LIMIT } from "./sessions";
import type { ClaudeSetup } from "./setup";

const NO_KEY =
  "Claude needs an Anthropic API key. Add one in Settings → Claude.";
/** What setup says while Claude has no working setup: either way works. */
export const CONNECT =
  "Sign in with your Claude account, or give Buzz an Anthropic API key. A setup made with the Claude CLI works too: refresh Buzz after making one.";
/** What setup says first: the key is one for all of Claude, not per agent. */
export const KEY_ONCE = `${CONNECT} Create a key at console.anthropic.com and paste it below.`;
const REJECTED_KEY =
  "Anthropic rejected the Claude API key. It may have been revoked or run out of credit. Paste a working key in Settings → Claude.";

/** Runs one process as a setup step, its output shown; throws unless it
 * succeeds. */
export type Step = (
  id: string,
  args: readonly string[],
  label: string,
) => Promise<void>;
type Env = Readonly<Record<string, string | null>>;

/** Runs a `claude.sh` step; its output, or throws what it printed. */
async function output(spawn: Spawn, id: string) {
  let stdout = "";
  let stderr = "";
  const process = await spawn(id, {
    onStdout: (text) => {
      stdout += text;
    },
    onStderr: (text) => {
      stderr += text;
    },
  });
  await process.end();
  const code = await process.exited;
  if (code !== 0)
    throw new Error(stderr.trim() || `${id} ended (${code ?? "stopped"}).`);
  return stdout;
}

/** How long `claude auth status` may take; it reads only local settings. */
const STATUS_TIMEOUT_MS = 15_000;
/** `account` says who or what Claude runs as, to end "Claude …": "signed in
 * as ada@example.com via Claude subscription", "runs on gateway.example". */
type Connection = Readonly<{
  account?: string;
  /** Whether it is a sign-in Claude keeps, which `signOut` removes: not a
   * token or endpoint from the environment, nor a cloud provider. */
  signedIn?: true;
}>;
/** The person's own setup as `claude auth status` reported it. */
type Own = Readonly<{ status: Readonly<Record<string, unknown>> }>;

/** What the environment Claude starts with sets, from `claude.sh`'s
 * `provider` step: names and a host, never a credential. */
type Inherited = Readonly<{
  /** The host of `ANTHROPIC_BASE_URL`. */
  host?: string;
  /** Whether `CLAUDE_CODE_OAUTH_TOKEN` is set. */
  oauthToken: boolean;
}>;

/** The endpoint and token the app's environment sets, asked as
 * `claude auth status` is; nothing when the check fails. The device's
 * variables are not asked: Buzz refuses an endpoint among them. */
async function inherited(spawn: Spawn): Promise<Inherited> {
  let stdout = "";
  try {
    const check = await spawn("provider", {
      env: ENV,
      onStdout: (text) => {
        stdout += text;
      },
    });
    const timer = setTimeout(() => void check.kill(), STATUS_TIMEOUT_MS);
    const code = await check.exited;
    clearTimeout(timer);
    if (code !== 0) return { oauthToken: false };
  } catch {
    return { oauthToken: false };
  }
  const lines = stdout.split("\n").map((line) => line.trim());
  const host = lines
    .find((line) => line.startsWith("base-url "))
    ?.slice("base-url ".length);
  return {
    ...(host && { host }),
    oauthToken: lines.includes("oauth-token"),
  };
}

/** Anthropic's own endpoint, which is no override when named outright. */
const ANTHROPIC_HOST = "api.anthropic.com";
/** How `claude auth status` names where a signed-in account came from. */
const METHODS: Readonly<Record<string, string>> = {
  "claude.ai": "Claude subscription",
  console: "Anthropic Console",
};
/** The cloud providers `claude auth status` reports as `apiProvider`. */
const PROVIDERS: Readonly<Record<string, string>> = {
  bedrock: "Amazon Bedrock",
  vertex: "Google Vertex AI",
  foundry: "Microsoft Foundry",
};

/** Who or what a working Claude setup runs as. An endpoint the environment
 * sets comes first: Claude reports its own sign-in beside one, but turns go
 * to that endpoint, so it is never called signed in. */
export function describeConnection(
  status: Readonly<Record<string, unknown>>,
  env: Inherited,
): string | undefined {
  const text = (value: unknown) =>
    typeof value === "string" && value.trim() ? value.trim() : undefined;
  if (env.host && env.host !== ANTHROPIC_HOST)
    return `runs on ${env.host} (set by ANTHROPIC_BASE_URL)`;
  const provider = text(status.apiProvider);
  if (provider && provider !== "firstParty")
    return `runs on ${PROVIDERS[provider] ?? provider}`;
  const method = text(status.authMethod);
  const email = text(status.email);
  if (email)
    return `signed in as ${email}${method ? ` via ${METHODS[method] ?? method}` : ""}`;
  if (method === "oauth_token")
    return env.oauthToken
      ? "uses the token in CLAUDE_CODE_OAUTH_TOKEN"
      : "uses a long-lived Claude token";
  return method && METHODS[method]
    ? `signed in via ${METHODS[method]}`
    : undefined;
}

/** Whether the setup is a sign-in Claude keeps in `~/.claude`, which
 * `claude auth logout` removes. A token the environment sets is not. */
export const keepsSignIn = (status: Readonly<Record<string, unknown>>) =>
  (typeof status.email === "string" && !!status.email.trim()) ||
  (typeof status.authMethod === "string" &&
    Object.hasOwn(METHODS, status.authMethod));

/** The person's own Claude setup, which works without Buzz's key: what
 * `claude auth status` finds in `~/.claude`, its settings and the app's
 * environment, asked as every Claude starts (`ENV`) and without the key:
 * found, or undefined when it is signed out; throws when Claude cannot say,
 * such as before Buzz's copy is installed. Which setup it is, `describeConnection`
 * says. It reads only local settings, so revoked
 * credentials still count until a turn fails. */
async function ownConnection(spawn: Spawn): Promise<Own | undefined> {
  let stdout = "";
  const process = await spawn("claude", {
    args: ["auth", "status", "--json"],
    env: ENV,
    onStdout: (text) => {
      stdout += text;
    },
  });
  const timer = setTimeout(() => void process.kill(), STATUS_TIMEOUT_MS);
  try {
    await process.end();
    await process.exited;
  } finally {
    clearTimeout(timer);
  }
  // Signed out exits 1, still with its JSON.
  const status = JSON.parse(stdout) as Record<string, unknown> | null;
  if (!status || typeof status !== "object")
    throw new Error("Claude did not report its setup");
  return status.loggedIn === true ? { status } : undefined;
}

/** The native store never returns saved credentials to setup or Settings.
 * Native code injects the key into the Claude processes that request it. */
const nativeStore = ():
  | Readonly<{
      /** Whether a key is saved. */
      status(): Promise<boolean>;
      /** Saves the key without echoing it. */
      save(key: string): Promise<void>;
      clear(): Promise<void>;
    }>
  | undefined =>
  isTauri()
    ? {
        status: async () => (await invoke("claude_api_key_status")) === true,
        save: (value) => invoke("claude_api_key_set", { value }),
        clear: () => invoke("claude_api_key_clear"),
      }
    : undefined;

/** Whether Claude leads the Harness list and is new agents' default
 * (`src/bundled/index.ts`). Not here: Claude asks for an API key before its
 * first agent, so Codex leads. A build whose Claude signs in without that
 * friction can put it first. */
export const leadsHarnesses = false;

/** Why a new protected Claude agent can't be made yet. */
export const PROTECTED_NEEDS =
  "Protected Claude agents need your own Claude sign-in or a saved API key. Keys on the device list don't count.";

/** Claude's credentials on this computer. */
export class ClaudeAuth {
  /** Which way this build authenticates. */
  readonly id = "buzz-claude-auth:api-key";
  /** What the agent type's row asks for while Claude cannot run. */
  readonly attentionLabel = "Sign in to Claude";
  /** Ends "Claude 2.1.0 …" while Claude cannot run. */
  readonly needs = "needs a sign-in or an Anthropic API key";
  /** An interactive sign-in setup runs as its step: Claude's own, which opens
   * the browser on this computer, waits for it to come back, and keeps the
   * sign-in in `~/.claude`, where the person's own `claude` finds it too. */
  readonly signIn: ((step: Step) => Promise<void>) | undefined = (step) =>
    step("claude", ["auth", "login"], "Sign in");
  /** Removes that sign-in, as a setup step: Claude's own sign-out, so the
   * person's own `claude` is signed out with it. */
  readonly signOut: ((step: Step) => Promise<void>) | undefined = (step) =>
    step("claude", ["auth", "logout"], "Sign out");
  private saved: Promise<boolean> | undefined;
  /** The person's own setup, asked once until checked again. */
  private own: Promise<Own | undefined> | undefined;
  /** Whether the last answer found the person's own setup; undefined until
   * one has. */
  private owned: boolean | undefined;
  private readonly listeners = new Set<() => void>();

  private readonly store;

  constructor(private readonly spawn: Spawn | undefined) {
    this.store = spawn ? nativeStore() : undefined;
  }

  /** Optional management UI for this build's authentication method. */
  get Settings():
    | ComponentType<{
        setup: ClaudeSetup;
        active(): boolean;
        connection?: ClaudeConnection | undefined;
      }>
    | undefined {
    return ({ setup, active, connection }) => (
      <ClaudeSettings
        setup={setup}
        active={active}
        read={this.credentials}
        connect={CONNECT}
        clearKey={() => this.clear()}
        connection={connection}
      />
    );
  }

  /** Told when the credentials change, so running sessions start again. */
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** Whether a key is saved, asked once until it is saved again or checked;
   * no key is asked again each time. */
  /** Whether a key was saved, as last asked: protected launches use it even
   * beside the person's own setup. */
  private keySaved = false;
  /** Whether `owned` is the latest probe's answer, not one before a probe
   * that failed. */
  private ownCurrent = false;
  /** Whether `keySaved` is an answer yet, not its starting value. */
  private keyKnown = false;

  /** Whether a key is saved: the only key reviews run with. */
  has() {
    const store = this.store;
    if (!store) return Promise.resolve(false);
    if (this.saved) return this.saved;
    const asking = store.status();
    this.saved = asking;
    // Only a saved key is kept: another Buzz on this computer may save one.
    const forget = () => {
      if (this.saved === asking) this.saved = undefined;
    };
    asking.then((saved) => {
      this.keySaved = saved;
      this.keyKnown = true;
      if (!saved) forget();
    }, forget);
    return asking;
  }

  /** The person's own setup, asked once until it is checked again. An
   * answer Claude could not give is not kept. A change of answer is a change
   * of credentials, so listeners are told. */
  /** The person's own setup, or none when the host is too full to ask, as
   * for any check that cannot make room. */
  private settled() {
    return this.connection().catch((error: unknown) => {
      if (error === PROCESS_LIMIT) return undefined;
      throw error;
    });
  }
  private connection() {
    const spawn = this.spawn;
    if (!spawn) return Promise.resolve(undefined);
    if (this.own) return this.own;
    const asking = ownConnection(spawn).then(
      (own) => {
        if (this.own === asking) {
          const changed = this.owned !== undefined && this.owned !== !!own;
          this.owned = !!own;
          this.ownCurrent = true;
          if (changed) for (const listener of this.listeners) listener();
        }
        return own;
      },
      (error: unknown) => {
        if (this.own === asking) {
          this.own = undefined;
          // `owned` keeps the last answer for ordinary agents, but it is no
          // longer current, so it can't admit a protected one.
          this.ownCurrent = false;
        }
        // A full host is not a missing setup: the turn makes room and asks
        // again.
        if (error === PROCESS_LIMIT) throw error;
        return undefined;
      },
    );
    this.own = asking;
    return asking;
  }

  /** Whether Claude runs with the person's own setup rather than the key, as
   * last checked. */
  get usesOwnSetup() {
    return this.owned === true;
  }

  /** Whether Claude can run turns: an account to show, or undefined. The
   * person's own setup comes first, so a key never overrides it; then the
   * saved key, or the device list's, which ordinary agents start with. */
  async check(): Promise<Connection | undefined> {
    this.saved = undefined;
    this.own = undefined;
    const own = await this.settled();
    if (own) return this.described(own);
    // Asked together, so the device list adds no wait to the check.
    const [key, device] = await Promise.all([this.has(), deviceSetsKey()]);
    return key || device ? {} : undefined;
  }

  /** The person's own setup with who or what it runs as, for setup and
   * Settings to show. Asked only for a check, never as a turn starts: the
   * environment's endpoint changes what is shown, not whether Claude runs. */
  private async described(own: Own): Promise<Connection> {
    const spawn = this.spawn;
    const account =
      spawn && describeConnection(own.status, await inherited(spawn));
    return {
      ...(account && { account }),
      ...(keepsSignIn(own.status) && { signedIn: true as const }),
    };
  }

  /** Whether a protected agent can run, as last sampled: the person's own
   * setup or a saved key. Protected launches never get the device list, so
   * it never counts. Undefined while either answer is unknown. */
  get protectedEligible(): boolean | undefined {
    if (this.keyKnown && this.keySaved) return true;
    if (!this.ownCurrent) return undefined;
    if (this.owned) return true;
    return this.keyKnown ? false : undefined;
  }

  /** `protectedEligible`, asked only for answers not yet sampled, so it
   * never starts a check over. */
  async protectedReady() {
    const known = this.protectedEligible;
    if (known !== undefined) return known;
    const quiet = () => undefined;
    let asking = this.connection();
    await Promise.all([asking.catch(quiet), this.has()]);
    // A newer check under way replaced that probe: its answer is the current one.
    while (this.own && this.own !== asking) {
      asking = this.own;
      await asking.catch(quiet);
    }
    // The current answer, never an older probe's: one a newer check replaced
    // may have answered yes after the newer one failed.
    const current = this.protectedEligible;
    // An answer Claude couldn't give is unknown, never a no.
    if (current === undefined)
      throw new Error("Claude couldn't say whether it is set up");
    return current;
  }

  /** What Settings needs, asked again: whether the person has a setup of
   * their own, and whether a key is saved, which security reviews still
   * need. */
  private readonly credentials = async () => {
    this.saved = undefined;
    this.own = undefined;
    const [own, key] = await Promise.all([this.settled(), this.has()]);
    return { own: !!own, key, ...(own && (await this.described(own))) };
  };

  /** Saves `key` for every `claude` started from now on; what to say. A
   * save can't be stopped once it reaches the store, so `signal` only
   * stops one that hasn't. */
  async save(key: string, signal?: AbortSignal) {
    const store = this.store;
    if (!store) throw new Error("Claude runs only in the desktop app");
    signal?.throwIfAborted();
    try {
      await store.save(key);
      this.keySaved = true;
      this.keyKnown = true;
    } finally {
      // A refused save leaves the key as it was; anything else may not.
      this.saved = undefined;
    }
    for (const listener of this.listeners) listener();
    return "Saved the Anthropic API key.";
  }

  /** Removes the saved key and retires sessions using it through the same
   * credential-change notification as replacement. */
  async clear() {
    const store = this.store;
    if (!store) throw new Error("Claude runs only in the desktop app");
    try {
      await store.clear();
      this.keySaved = false;
      this.keyKnown = true;
    } finally {
      this.saved = undefined;
    }
    for (const listener of this.listeners) listener();
  }

  /** `spawn`, starting each `claude` as the person set it up when that
   * works, and otherwise with the saved key, which native code sets itself.
   * `required` refuses to start one with neither. Security reviews always
   * run with the key, and protected launches whenever one is saved. */
  authorize(spawn: Spawn, required = false): Spawn {
    return async (id, options) => {
      // Buzz's copy, and the protected release (`claude-protected-*`).
      if (id !== "claude" && !id.startsWith("claude-protected-"))
        return spawn(id, options);
      const args = options?.args ?? [];
      // The person's own setup is in `~/.claude`, so a Claude given a folder
      // of its own, a security review's, runs with the key. A protected
      // launch reads no settings files, where a setup can live (provider
      // variables, `apiKeyHelper`), and `auth status` cannot be asked that
      // way: it keeps the key when one is saved. Its version needs no
      // credentials.
      const ownSetupUsable =
        args[0] !== "--version" &&
        !options?.env?.CLAUDE_CONFIG_DIR &&
        (!args.includes("--setting-sources") || !(await this.has()));
      if (ownSetupUsable && (await this.connection()))
        return spawn(id, options);
      if (required && !(await this.has()) && !(await agentSetsKey(options)))
        throw new Error(NO_KEY);
      return spawn(id, {
        ...options,
        secrets: [...(options?.secrets ?? []), "anthropic-api-key"],
      });
    };
  }

  /** Security reviews' own Claude folder (absolute), which contained agents
   * cannot write, and what they authenticate with: the key, which
   * `authorize` asks native code for. */
  async review(): Promise<Readonly<{ home: string; env: Env }>> {
    const spawn = this.spawn;
    if (!spawn) throw new Error("Claude reviews need the desktop app");
    if (!(await this.has())) throw new Error(NO_KEY);
    const home = (await output(spawn, "review")).trim();
    if (!home.startsWith("/"))
      throw new Error("Claude's review folder is unreadable");
    return { home, env: {} };
  }

  /** A failed review's error, as the person can act on it. */
  explain(error: string) {
    return rejected(error) ? REJECTED_KEY : error;
  }

  /** A failed turn's error as its report in the conversation says it, in
   * Markdown: a missing or rejected key links to `settings`, where it is
   * added once for every Claude agent. */
  explainTurn(error: string, settings: string) {
    // Claude's words don't say which credential failed. Beside the person's
    // own setup, a saved key is still what protected launches use.
    if (this.usesOwnSetup && (rejected(error) || /\/login\b/.test(error)))
      return this.keySaved
        ? `Claude could not authenticate. Protected agents use the API key in [Settings](${settings}): replace it there if it was revoked or ran out of credit. Other agents use your own Claude setup: fix it with the Claude CLI. Then try again.`
        : "Claude could not authenticate with your own Claude setup. Fix it with the Claude CLI, then try again.";
    if (error.includes(NO_KEY))
      return `Claude is missing an API key. Head to [Settings](${settings}) to add one.`;
    return rejected(error)
      ? `Anthropic rejected Claude's API key. It may have been revoked or run out of credit. Head to [Settings](${settings}) to replace it.`
      : error;
  }
}

/** Whether the device's variables set an Anthropic API key. */
const deviceSetsKey = async () =>
  !!(await deviceEnvNames())?.includes("ANTHROPIC_API_KEY");

/** Whether the device's variables or the local agent's own set an Anthropic
 * API key, which native code gives its `claude` in place of the saved one. */
const agentSetsKey = async (options: Parameters<Spawn>[1]) =>
  !!options?.secrets?.includes("agent-env") &&
  (
    await Promise.all([
      deviceEnvNames(),
      ...(options.envAgent ? [ownEnvNames(options.envAgent)] : []),
    ])
  ).some((names) => names?.includes("ANTHROPIC_API_KEY"));

/** Whether a turn's error is Buzz's own refusal to start Claude without a
 * key, rather than anything Claude said. */
export const refusedByBuzz = (error: string) => error.includes(NO_KEY);

/** Whether Claude's error says Anthropic refused the key; turns end with
 * "Invalid API key · Fix external API key". */
const rejected = (error: string) =>
  /authentication_error|invalid x-api-key|invalid api key/i.test(error);

const message = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

/** Setup's ask while Claude cannot run: the key, once for every agent.
 * `onSaved` follows a saved key, so a surface can close. */
export function SignIn({
  setup,
  disabled = false,
  readOnly = false,
  variant = "full",
  onSaved,
  active,
  onSavingChange,
  render,
}: {
  setup: ClaudeSetup;
  disabled?: boolean;
  readOnly?: boolean;
  variant?: "full" | "compact" | "dialog";
  onSaved?: (() => void) | undefined;
  active?: (() => boolean) | undefined;
  onSavingChange?: ((saving: boolean) => void) | undefined;
  /** Keep the form owner alive while its navigated presentation is hidden. */
  render?: ((form: ReactNode) => ReactNode) | undefined;
}) {
  const state = useSyncExternalStore(setup.subscribe, setup.snapshot);
  // The browser has the sign-in now; a key pasted meanwhile would race it.
  // Settings' own dialog keeps its form, which it owns the life of.
  if (state.running === "sign-in" && variant !== "dialog")
    return (
      <p role="status" className="m-0 text-body-sm text-secondary">
        Finish signing in in your browser. Buzz carries on when Claude hears
        back.
      </p>
    );
  return (
    <div className="grid gap-3">
      {/* Settings puts the introduction in its shared page header. */}
      {variant !== "dialog" && (
        <p className="m-0 text-body-sm text-secondary">{KEY_ONCE}</p>
      )}
      <KeyForm
        setup={setup}
        disabled={disabled}
        readOnly={readOnly}
        onSaved={onSaved}
        active={active}
        onSavingChange={onSavingChange}
        render={render}
      />
    </div>
  );
}

/** Claude's settings once it can run: replacing the key. `onSaved` follows
 * a saved key, so a surface can close. */
export function SignedIn({
  setup,
  onSaved,
}: {
  setup: ClaudeSetup;
  onSaved?: (() => void) | undefined;
}) {
  // Claude runs as the person set it up; there is no key to replace here,
  // only who or what it runs as.
  if (setup.auth.usesOwnSetup) {
    const status = setup.snapshot().status;
    const account = status?.state === "ready" ? status.account : undefined;
    const signOut =
      status?.state === "ready" && status.signedIn && setup.auth.signOut;
    if (!account && !signOut) return null;
    return (
      <div className="grid gap-3">
        {account && (
          <p role="status" className="m-0 text-body-sm text-secondary">
            Claude {account}.
          </p>
        )}
        {signOut && <SignOut setup={setup} />}
      </div>
    );
  }
  return (
    <div className="grid gap-2">
      <p className="m-0 text-body-sm text-subtle">
        Claude runs with your Anthropic API key.
      </p>
      <KeyForm setup={setup} replace onSaved={onSaved} />
    </div>
  );
}

/** Signs Claude out on this computer. It asks first: the sign-in is shared
 * with the person's own `claude`, and every Claude agent stops answering. */
function SignOut({ setup }: { setup: ClaudeSetup }) {
  const state = useSyncExternalStore(setup.subscribe, setup.snapshot);
  const [asking, setAsking] = useState(false);
  if (state.running === "sign-out")
    return (
      <p role="status" className="m-0 text-body-sm text-secondary">
        Signing out…
      </p>
    );
  return asking ? (
    <div className="grid gap-2">
      <p className="m-0 text-body-sm text-secondary">
        This signs Claude out on this computer, the claude command too. Your
        Claude agents stop answering until you sign in again.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="destructive"
          onClick={() => {
            setAsking(false);
            void setup.run("sign-out");
          }}
        >
          Sign out of Claude
        </Button>
        <Button onClick={() => setAsking(false)}>Keep signed in</Button>
      </div>
    </div>
  ) : (
    <div>
      <Button disabled={!!state.running} onClick={() => setAsking(true)}>
        Sign out
      </Button>
    </div>
  );
}

/** Where an agent's own surface, such as its library card, says Claude
 * cannot run: setup is one step in Settings, not one per agent. */
export function Missing({
  openSettings,
}: {
  openSettings?: (() => void) | undefined;
}) {
  return (
    <p className="m-0 text-body-sm text-secondary">
      Claude is missing an API key.{" "}
      {openSettings ? (
        <>
          Head to{" "}
          <button
            type="button"
            className={inlineStyles.link}
            onClick={openSettings}
          >
            Settings
          </button>{" "}
          to add one.
        </>
      ) : (
        "Add one in Settings → Claude."
      )}
    </p>
  );
}

function KeyForm({
  setup,
  disabled = false,
  readOnly = false,
  replace = false,
  onSaved,
  active = () => true,
  onSavingChange,
  render,
}: {
  setup: ClaudeSetup;
  disabled?: boolean;
  readOnly?: boolean;
  replace?: boolean;
  onSaved?: (() => void) | undefined;
  active?: (() => boolean) | undefined;
  onSavingChange?: ((saving: boolean) => void) | undefined;
  render?: ((form: ReactNode) => ReactNode) | undefined;
}) {
  const [key, setKey] = useState("");
  const [saving, setSaving] = useState<AbortController>();
  // Kept until the form closes.
  const [saved, setSaved] = useState<{ ok: boolean; text: string }>();
  // Closing the form cancels a save.
  useEffect(() => () => saving?.abort(), [saving]);
  const save = async () => {
    if (!active() || !key.trim() || saving || disabled) return;
    const controller = new AbortController();
    setSaving(controller);
    onSavingChange?.(true);
    setSaved(undefined);
    try {
      const text = await setup.auth.save(key.trim(), controller.signal);
      setKey("");
      setSaved({ ok: true, text });
      await setup.check();
      onSaved?.();
    } catch (error) {
      if (!controller.signal.aborted)
        setSaved({ ok: false, text: message(error) });
    } finally {
      setSaving(undefined);
      onSavingChange?.(false);
    }
  };
  const form = (
    <ApiKeyForm
      label={replace ? "Replace API key" : "Anthropic API key"}
      description={
        replace
          ? "Create a key at console.anthropic.com. Buzz keeps it securely on this computer and gives it only to Claude, so commands your Claude agents run can read it."
          : "Your key will be stored securely on this computer."
      }
      value={key}
      onValueChange={setKey}
      onSave={() => void save()}
      disabled={disabled}
      readOnly={readOnly}
      saving={!!saving}
      variant={replace ? "subtle" : "prominent"}
      feedback={
        saved && (
          <p
            role={saved.ok ? "status" : "alert"}
            className={
              saved.ok ? "m-0 text-body-sm text-subtle" : "buzz-field-error m-0"
            }
          >
            {saved.text}
          </p>
        )
      }
    />
  );
  return render ? render(form) : form;
}
