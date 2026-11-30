// A plain-ACP harness's own settings, read from it: the models it offers,
// the one its settings pick, and each model's thinking levels. ACP lists
// these only per session, so each read opens a throwaway session in a
// short-lived process. Its providers and keys stay the harness's own: they
// are set up with its command, never in Buzz.
import {
  type AcpProcess,
  REQUEST_TIMEOUT_MS,
} from "../../features/agent-harness/acp/process";
import {
  type ConfigValue,
  valuesOf,
} from "../../features/agent-harness/acp/session";
import type { ModelChoice } from "../../features/agents/ModelPicker";
import type {
  AgentProviderSnapshot,
  Models,
} from "../../features/agents/service";
import type { GooseHost } from "../goose/goose";
import type { Harness } from "../goose/sessions";
import type { PlainSpec } from "./harness";

export type Tested = Readonly<{ ok: boolean; message: string }>;

/** The thinking levels a model offers, and the one it runs on unasked. */
export type Efforts = Readonly<{ current: string; levels: readonly string[] }>;

/** What the harness's settings offer: its models and the one they pick. */
export type Catalog = Readonly<{
  models: readonly ModelChoice[];
  current: string;
}>;

type Option = {
  id?: string;
  category?: string | null;
  currentValue?: string;
  options?: (ConfigValue & { name?: string })[];
};
type Opened = { sessionId: string; configOptions?: Option[] };

const TEST_PROMPT = "Reply with exactly: OK";
const TEST_TIMEOUT_MS = 60_000;

const named = (level: string) => level.charAt(0).toUpperCase() + level.slice(1);

/** Every choice of a select, groups flattened, with its name. */
function choices(options: Option["options"] = []): ModelChoice[] {
  return options.flatMap((option) =>
    option.options
      ? choices(option.options)
      : typeof option.value === "string"
        ? [{ id: option.value, label: option.name || option.value }]
        : [],
  );
}

function efforts(options: readonly Option[] = []): Efforts {
  const option = options.find((item) => item.category === "thought_level");
  return {
    current: option?.currentValue ?? "",
    levels: valuesOf(option?.options),
  };
}

export class PlainSetup {
  private listing: Promise<Catalog> | undefined;
  private readonly thinking = new Map<string, Promise<Efforts>>();
  private state: AgentProviderSnapshot = { readiness: "checking" };
  private readonly listeners = new Set<() => void>();
  private checking: Promise<void> | undefined;
  private checked: string | undefined;

  constructor(
    private readonly spec: PlainSpec,
    private readonly harness: () => Harness,
    private readonly host: GooseHost | undefined,
    /** The model its settings pick changed: sessions on it reopen. */
    private readonly defaultsChanged: () => void = () => {},
  ) {}

  snapshot = () => this.state;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  private update(state: AgentProviderSnapshot) {
    this.state = state;
    for (const listener of this.listeners) listener();
  }

  /** Reads its settings again, which its own command changes. */
  check = (): Promise<void> => {
    if (this.checking) return this.checking;
    this.listing = undefined;
    this.thinking.clear();
    this.update({ readiness: "checking" });
    const { title } = this.spec;
    this.checking = this.catalog()
      .then(
        ({ models, current }) => {
          if (this.checked !== undefined && this.checked !== current)
            this.defaultsChanged();
          this.checked = current;
          const label =
            models.find((model) => model.id === current)?.label ?? current;
          this.update(
            current
              ? {
                  readiness: "ready",
                  // It holds a key or sign-in per provider and names no
                  // account, so the model is what there is to show.
                  account: `runs on ${label}, from ${title}'s settings`,
                }
              : {
                  readiness: "attention",
                  attentionLabel: `Set up ${title}`,
                  attentionDescription: `${title}'s settings name no model.`,
                },
          );
        },
        (error: unknown) =>
          this.update({
            readiness: "attention",
            attentionLabel: `Check ${title} setup`,
            attentionDescription:
              error instanceof Error ? error.message : String(error),
          }),
      )
      .finally(() => {
        this.checking = undefined;
      });
    return this.checking;
  };

  /** Its models and the one its settings pick, read once until a check. */
  catalog(): Promise<Catalog> {
    this.listing ??= this.session(async (_process, opened) => {
      const option = opened.configOptions?.find(
        (item) => item.category === "model",
      );
      // The same read gives the picked model's levels.
      const current = option?.currentValue ?? "";
      this.thinking.set("", Promise.resolve(efforts(opened.configOptions)));
      return { models: choices(option?.options), current };
    });
    const listing = this.listing;
    listing.catch(() => {
      if (this.listing === listing) this.listing = undefined;
    });
    return listing;
  }

  /** The model its settings pick now, for a session leaving a named one. */
  async defaultModel() {
    return (await this.catalog()).current;
  }

  /** The thinking levels it offers on `model`; empty is the model its
   * settings pick. */
  efforts(model: string): Promise<Efforts> {
    model = model.trim();
    let read = this.thinking.get(model);
    if (!read) {
      read = model
        ? this.session(async (process, opened) =>
            efforts(
              (
                (await process.request(
                  "session/set_config_option",
                  {
                    sessionId: opened.sessionId,
                    configId: this.spec.options.model,
                    value: model,
                  },
                  REQUEST_TIMEOUT_MS,
                )) as Opened
              ).configOptions,
            ),
          )
        : this.catalog().then(
            () => this.thinking.get("") ?? { current: "", levels: [] },
          );
      const reading = read;
      reading.catch(() => {
        if (this.thinking.get(model) === reading) this.thinking.delete(model);
      });
      this.thinking.set(model, reading);
    }
    return read;
  }

  /** The models an agent on `choice` can be asked to run a turn on. Only
   * the one it runs on lists its thinking levels: each other model's would
   * take a session of its own to read. */
  async picks(
    choice: Readonly<{ model: string; effort?: string }>,
  ): Promise<Models> {
    const { models, current: picked } = await this.catalog();
    const current = choice.model.trim() || picked;
    const listed =
      !current || models.some((model) => model.id === current)
        ? models
        : [{ id: current, label: current }, ...models];
    const offers = await this.efforts(choice.model).catch(() => undefined);
    const resting = [choice.effort ?? "", offers?.current ?? ""].find(
      (level) => level && offers?.levels.includes(level),
    );
    return {
      current,
      models: listed.map(({ id, label }) => ({
        id,
        label,
        efforts:
          id === current
            ? (offers?.levels ?? []).map((level) => ({
                id: level,
                label: named(level),
              }))
            : [],
        ...(id === current && resting ? { effort: resting } : {}),
      })),
    };
  }

  /** Asks `model` for one short reply, without tools. */
  test(model: string): Promise<Tested> {
    return this.briefly(async (process, cwd) => {
      const session = await process.open({
        cwd,
        title: "Buzz connection test",
        systemPrompt: "",
        choice: () => ({ provider: "", model: model.trim() }),
      });
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        const settled = await Promise.race([
          session.send(TEST_PROMPT),
          new Promise<never>((_, reject) => {
            timer = setTimeout(
              () => reject(new Error("The model did not answer in time")),
              TEST_TIMEOUT_MS,
            );
          }),
        ]);
        const reply = settled.text?.trim() ?? "";
        if (/^\W*ok\W*$/i.test(reply))
          return { ok: true, message: "Connected" };
        return {
          ok: false,
          message: reply || settled.error || "The model sent no reply",
        };
      } finally {
        clearTimeout(timer);
        await process.close(session);
      }
    }).catch((error: unknown) => ({
      ok: false,
      message: error instanceof Error ? error.message : String(error),
    }));
  }

  /** Runs `run` on a session opened only for it, with no tools. */
  private session<T>(
    run: (process: AcpProcess, opened: Opened) => Promise<T>,
  ): Promise<T> {
    return this.briefly(async (process, cwd) => {
      const opened = (await process.request(
        "session/new",
        { cwd, mcpServers: [] },
        REQUEST_TIMEOUT_MS,
      )) as Opened;
      try {
        return await run(process, opened);
      } finally {
        if (process.advertises("close"))
          await process
            .request(
              "session/close",
              { sessionId: opened.sessionId },
              REQUEST_TIMEOUT_MS,
            )
            .catch(() => undefined);
      }
    });
  }

  /** Runs `run` against the harness started for it in the home folder, with
   * the device's environment variables, and stops it after. */
  private async briefly<T>(
    run: (process: AcpProcess, cwd: string) => Promise<T>,
  ): Promise<T> {
    const { host } = this;
    if (!host)
      throw new Error(`${this.spec.title} runs only in the desktop app`);
    const cwd = await host.resolveDirectory("~");
    const process = await this.harness().start(host.spawn, {
      cwd,
      secrets: ["agent-env"],
    });
    try {
      return await run(process, cwd);
    } finally {
      await process.kill();
    }
  }
}
