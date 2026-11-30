// Hermes agents: an agent type whose agents are the owner's own Hermes Agent
// on this computer, through its ACP adapter (`hermes acp`).
import { HermesLogoIcon } from "../../shared/design-system/icons";
import type { PlainSpec } from "../acp-harness/harness";
import { plainPlugin } from "../acp-harness/plugin";

export { inject } from "../acp-harness/plugin";

export const TYPE_ID = "hermes";

export const HERMES: PlainSpec = {
  id: TYPE_ID,
  title: "Hermes",
  icon: HermesLogoIcon,
  description:
    "Hermes Agent on this computer, with any provider Hermes supports. Each thread it is mentioned in is one continuing session.",
  program: "hermes",
  command: "hermes",
  options: { model: "model", effort: "reasoning_effort" },
  // Hermes registers an HTTP MCP server given in `session/new`, though its
  // `initialize` advertises no `mcpCapabilities`.
  unadvertisedHttpMcp: true,
  // Hermes lists a server's tools as the session opens, closes that MCP
  // session, and opens another for each turn.
  reconnectsTools: true,
  // Hermes's own `/steer` command gives the running turn guidance. It is a
  // prompt of its own, which Hermes answers at once while the turn runs on.
  steer: async (hermes, sessionId, text) => {
    await hermes.request("session/prompt", {
      sessionId,
      prompt: [{ type: "text", text: `/steer ${text}` }],
    });
  },
};

export const apply = plainPlugin(HERMES);
