// OMP agents: an agent type whose agents are the owner's own `omp` on this
// computer, in its ACP mode.
import { errorMessage } from "../../features/agent-harness/acp/steps";
import { TerminalWindowIcon } from "../../shared/design-system/icons";
import type { PlainSpec } from "../acp-harness/harness";
import { plainPlugin } from "../acp-harness/plugin";

export { inject } from "../acp-harness/plugin";

export const TYPE_ID = "omp";

export const OMP: PlainSpec = {
  id: TYPE_ID,
  title: "OMP",
  icon: TerminalWindowIcon,
  description:
    "OMP on this computer, with any provider OMP supports. Each thread it is mentioned in is one continuing session.",
  program: "omp",
  command: "omp",
  // `omp` runs on Bun, and stops on an older one.
  requires: "OMP needs Bun 1.4.4 or later.",
  // OMP started with a display reaches for the desktop; a Buzz agent has none.
  env: { DISPLAY: null, WAYLAND_DISPLAY: null },
  options: { model: "model", effort: "thinking" },
  // OMP probes each MCP server, closes that session and opens another.
  reconnectsTools: true,
  // OMP's `_session/steering` joins the running turn, or says a prompt is
  // required when none runs: the message then runs as the next turn.
  steer: async (omp, sessionId, text) => {
    const { outcome, reason } = (await omp.request("_session/steering", {
      sessionId,
      prompt: [{ type: "text", text }],
    })) as { outcome?: string; reason?: string };
    if (outcome !== "injected")
      throw new Error(
        `OMP did not take the message: ${errorMessage(reason ?? outcome)}`,
      );
  },
};

export const apply = plainPlugin(OMP);
