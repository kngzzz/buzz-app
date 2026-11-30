import { expect, test } from "vitest";
import { PiProvider, type Providers, shownModels } from "./setup";

const model = (id: string, label: string) => ({ id, label, thinking: [] });

test("sorts provider models naturally by label without mutating input", () => {
  const input = [
    model("gpt-10", "GPT-10"),
    model("claude-opus-4-5", "Claude Opus 4.5"),
    model("gpt-2", "GPT-2"),
    model("claude-fable-5-2", "Claude Fable 5.2"),
  ];
  expect(shownModels(input).map(({ label }) => label)).toEqual([
    "Claude Fable 5.2",
    "Claude Opus 4.5",
    "GPT-2",
    "GPT-10",
  ]);
  expect(input.map(({ id }) => id)).toEqual([
    "gpt-10",
    "claude-opus-4-5",
    "gpt-2",
    "claude-fable-5-2",
  ]);
});

test("lists Pi in Agent setup by what Pi's own settings pick", async () => {
  const openai = { id: "openai", name: "OpenAI", key: true, signsIn: false };
  let listing: Providers = {
    providers: [{ ...openai, configured: "auth.json" }],
    defaults: { provider: "openai", model: "model-a" },
  };
  const provider = new PiProvider({ providers: async () => listing });
  await provider.check();
  expect(provider.snapshot()).toEqual({
    readiness: "ready",
    account: "runs on OpenAI with model-a, from Pi's settings",
  });
  listing = { providers: [openai], defaults: listing.defaults };
  await provider.check();
  expect(provider.snapshot()).toMatchObject({
    readiness: "attention",
    attentionDescription: "OpenAI isn't set up in Pi.",
  });
});
