import { expect, it } from "vitest";
import type { AcpProcess } from "../../features/agent-harness/acp/process";
import { SAVED } from "../../features/agent-harness/acp/process";
import type { Choice } from "../../features/agent-harness/acp/types";
import { TerminalWindowIcon } from "../../shared/design-system/icons";
import { type PlainSpec, plainHooks } from "./harness";

const SPEC: PlainSpec = {
  id: "plain",
  title: "Plain",
  icon: TerminalWindowIcon,
  description: "",
  program: "plain",
  command: "plain",
  options: { model: "model", effort: "thinking" },
};

/** What `select` asks the harness to set, in order, for a session on `chosen`. */
async function selected(chosen: Choice, want: Choice) {
  const set: [unknown, unknown][] = [];
  const process = {
    request: async (_method: string, params: Record<string, unknown>) => {
      set.push([params.configId, params.value]);
      return {};
    },
  } as unknown as AcpProcess;
  const session = { id: "session-1", chosen, offer: () => {} };
  await plainHooks(SPEC, async () => "settings/model").select?.(
    process,
    session,
    want,
  );
  return { set, chosen: session.chosen };
}

it("leaves a new session on the model the harness's settings pick", async () => {
  const { set } = await selected(
    { provider: "", model: "" },
    { provider: "", model: "" },
  );
  expect(set).toEqual([]);
});

it("puts a session on the agent's model and thinking level", async () => {
  const { set, chosen } = await selected(
    { provider: "", model: "" },
    { provider: "", model: "openai/small", effort: "low" },
  );
  expect(set).toEqual([
    ["model", "openai/small"],
    ["thinking", "low"],
  ]);
  expect(chosen).toEqual({
    provider: "",
    model: "openai/small",
    effort: "low",
  });
});

it("moves a session back to the settings' model when the agent names none, as it does a resumed one", async () => {
  for (const chosen of [{ provider: "", model: "openai/small" }, SAVED]) {
    const { set } = await selected(chosen, { provider: "", model: "" });
    expect(set).toEqual([["model", "settings/model"]]);
  }
});
