// A plugin for one plain-ACP harness: an agent type whose agents are that
// harness on this computer, each in its own process. Each conversation an
// agent is in is one ACP session in it; the harness answers with the
// in-process Buzz tools, served to it over loopback HTTP MCP, as goose does.
import { isTauri } from "@tauri-apps/api/core";
import { usageOn } from "../../features/agents/standalone-sessions";
import { repositoriesContext } from "../../features/communities/repositories";
import type { PluginModule } from "../../plugins/api";
import { gooseRun } from "../goose/run";
import {
  type Config,
  config,
  DEFAULT_CONFIG,
  GooseRuntime,
} from "../goose/runtime";
import { type PlainSpec, plainHarness, plainHooks } from "./harness";
import { PlainSetup } from "./setup";
import { createTabs } from "./tabs";

export const inject = ["agents", "host", "settingsCards"];

/** `spec`'s plugin: what its module exports as `apply`. */
export const plainPlugin =
  (spec: PlainSpec): PluginModule["apply"] =>
  (ctx) => {
    // Only the desktop app can start the harness; no unusable type elsewhere.
    if (!isTauri()) return;
    const { agents, host } = ctx;
    const typeKey = `${ctx.pluginOwner?.id ?? `buzz.${spec.id}`}/${spec.id}`;
    const hooks = plainHooks(spec, () => setup.defaultModel());
    const harness = plainHarness(spec, hooks);
    const runtime = new GooseRuntime(
      host,
      agents.relay,
      (key, signal) => agents.core(key, signal),
      localStorage,
      () => agents.tools(),
      repositoriesContext,
      agents.storage,
      // Nothing is recommended for it, and no gateway forwards its turns.
      undefined,
      undefined,
      undefined,
      agents.conversationReads,
      harness,
    );
    runtime.usageOn = usageOn(ctx.settingsCards);
    const desktop =
      host.spawn && host.resolveDirectory
        ? {
            spawn: host.spawn.bind(host),
            resolveDirectory: host.resolveDirectory.bind(host),
          }
        : undefined;
    const setup = new PlainSetup(
      spec,
      () => harness,
      desktop,
      () => runtime.defaultsChanged(),
    );
    const {
      Create,
      CreateModel,
      CreateThinking,
      SettingsTab,
      ProviderDialogBody,
    } = createTabs({ spec, setup });
    const sync = () => {
      const snapshot = agents.snapshot();
      if (snapshot.status === "loading") return;
      runtime.sync(snapshot.running.filter((agent) => agent.type === typeKey));
    };
    if (host.spawn) {
      const unsubscribe = agents.subscribe(sync);
      sync();
      ctx.effect(() => () => {
        unsubscribe();
        runtime.dispose();
      });
    }

    agents.register<Config>({
      id: spec.id,
      retire: (pubkey) => runtime.retire(pubkey),
      conversationFolders: true,
      conversationSections: true,
      skillFolders: ["~/.agents/skills"],
      notes: true,
      title: spec.title,
      icon: spec.icon,
      description: spec.description,
      defaults: () => ({ config: DEFAULT_CONFIG }),
      Create,
      CreateModel,
      CreateThinking,
      createModelReportsReadiness: true,
      provider: {
        snapshot: setup.snapshot,
        subscribe: setup.subscribe,
        check: setup.check,
        DialogBody: ProviderDialogBody,
      },
      adopt: (carry, saved) => ({
        ...saved,
        instructions: carry.instructions ?? saved.instructions,
        scope: carry.sessionScope ?? saved.scope,
        workspace: carry.workspace ?? saved.workspace,
      }),
      carry: (saved) => {
        const { instructions, workspace, scope } = config(saved);
        return {
          ...(instructions.trim() && { instructions }),
          ...(workspace !== DEFAULT_CONFIG.workspace && { workspace }),
          ...(scope !== DEFAULT_CONFIG.scope && { sessionScope: scope }),
        };
      },
      summary: (agent) => config(agent.config).model || spec.title,
      sessions: {
        ready: (agentKey) => runtime.listed(agentKey),
        list: (agentKey) => {
          const live = runtime.sessions(agentKey);
          const busy = new Map(live.map((view) => [view.key, view.busy]));
          const used = new Map(
            runtime.conversations(agentKey).map(({ key, at }) => [key, at]),
          );
          // Open ones are listed even when saving them failed. A one-off
          // turn joins no conversation.
          for (const { key, at } of live)
            if (at !== undefined) used.set(key, at);
          return [...used]
            .sort(([, a], [, b]) => b - a)
            .map(([key, at]) => {
              const { channelId, root, community } = runtime.source(
                agentKey,
                key,
              );
              const working = busy.get(key);
              return {
                channelId,
                ...(community && { community }),
                ...(root && { root }),
                at,
                ...(working !== undefined && {
                  status: working ? "Working" : "Idle",
                }),
              };
            });
        },
        subscribe: (listener) => runtime.subscribe(listener),
      },
      tabs: [
        {
          id: "settings",
          title: "Settings",
          role: "settings",
          splitSettings: true,
          component: SettingsTab,
        },
      ],
      models: (agent) => setup.picks(config(agent.config)),
      ...gooseRun(runtime),
    });
  };
