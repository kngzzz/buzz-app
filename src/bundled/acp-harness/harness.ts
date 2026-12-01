// A harness that speaks plain ACP, started from the owner's own install of
// it: its sessions, models and thinking levels are what ACP itself carries,
// with no extension methods but the ones a harness's spec names. The goose
// runtime runs its agents, on this in place of `goose-acp`.
import { AcpProcess } from "../../features/agent-harness/acp/process";
import type { ConfigOptions } from "../../features/agent-harness/acp/session";
import { errorMessage } from "../../features/agent-harness/acp/steps";
import type { AcpHooks } from "../../features/agent-harness/acp/types";
import type { DefinedIcon } from "../../shared/design-system/icons";
import type { Harness } from "../goose/sessions";

/** What one plain-ACP harness is, for its plugin. */
export type PlainSpec = Readonly<{
  /** The agent type's id, which also keys what Buzz saves of its sessions. */
  id: string;
  /** Its name in the app: "OMP". */
  title: string;
  icon: DefinedIcon;
  description: string;
  /** The manifest process that starts it in ACP mode. */
  program: string;
  /** The command its owner sets it up with, for the setup dialog's help. */
  command: string;
  /** What the command needs to start, as a sentence for when it is not
   * found: a missing runtime looks the same as a missing command. */
  requires?: string;
  /** Its environment, under each launch's own. */
  env?: Readonly<Record<string, string | null>>;
  /** The ids of its session options for the model and the thinking level. */
  options: Readonly<{ model: string; effort: string }>;
  /** It takes the Buzz tool server without advertising HTTP MCP. */
  unadvertisedHttpMcp?: boolean;
  /** Its MCP client connects to a session's Buzz tool server, disconnects
   * and connects again, so the server must admit more than one
   * `initialize`. */
  reconnectsTools?: boolean;
  /** Steers `text` into the session's running turn; throws when no turn
   * took it. Without it, a message sent mid-turn runs as the next turn. */
  steer?(process: AcpProcess, sessionId: string, text: string): Promise<void>;
}>;

/** `spec`'s hooks on the shared ACP client. `defaultModel` is the model its
 * own settings pick, which a session leaves a named model for. */
export function plainHooks(
  spec: PlainSpec,
  defaultModel: () => Promise<string>,
): AcpHooks {
  const { steer } = spec;
  return {
    label: spec.title,
    program: spec.program,
    missing: `${spec.title} is not installed on this computer, or Buzz cannot find the ${spec.command} command.${spec.requires ? ` ${spec.requires}` : ""}`,
    // The owner's own install, found on their login shell's PATH.
    diagnoseStartup: true,
    env: spec.env ?? {},
    ...(spec.unadvertisedHttpMcp && { httpMcp: "unadvertised" as const }),
    ...(steer && {
      steering: {
        steer: (process, sessionId, _runId, text) =>
          steer(process, sessionId, text),
      },
    }),
    select: async (process, session, want) => {
      const configure = async (configId: string, value: string) => {
        try {
          session.offer(
            (await process.request("session/set_config_option", {
              sessionId: session.id,
              configId,
              value,
            })) as ConfigOptions,
          );
        } catch (error) {
          throw new Error(
            `${spec.title} could not switch its ${configId} to ${value}: ${errorMessage(error)}`,
          );
        }
      };
      // A session opens on the model the harness's settings pick, and a
      // resumed one is on whatever it was saved with.
      const resumed = session.chosen.provider !== "";
      if (want.model !== session.chosen.model || resumed) {
        const model =
          want.model ||
          (session.chosen.model || resumed ? await defaultModel() : "");
        if (model) await configure(spec.options.model, model);
        session.chosen = { ...session.chosen, provider: "", model: want.model };
      }
      // Kept across models; a session put on a level has no way back to the
      // harness's own, so it is reopened for that.
      if (want.effort && want.effort !== session.chosen.effort) {
        await configure(spec.options.effort, want.effort);
        session.chosen = { ...session.chosen, effort: want.effort };
      }
    },
  };
}

/** `spec` as the goose runtime runs it. */
export function plainHarness(spec: PlainSpec, hooks: AcpHooks): Harness {
  return {
    id: spec.id,
    label: spec.title,
    ...(spec.reconnectsTools && { sharedToolSession: true }),
    start: (spawn, launch) =>
      AcpProcess.start(spawn, hooks, {
        cwd: launch.cwd,
        ...(launch.env && { env: launch.env }),
        ...(launch.serve && { serve: launch.serve }),
        ...(launch.signal && { signal: launch.signal }),
        ...(launch.agent && { agent: launch.agent }),
        ...(launch.onProcess && { onProcess: launch.onProcess }),
        ...(launch.secrets && { secrets: launch.secrets }),
      }),
  };
}
