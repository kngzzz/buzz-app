// Minimal ACP client: node acp-probe.mjs <cwd> "<prompt>" -- <command> [args...]
// Prints one JSON line: handshake, session, answer text, tool calls, stop reason.
import { spawn } from "node:child_process";

const split = process.argv.indexOf("--");
const [cwd, prompt] = process.argv.slice(2, split);
const [command, ...args] = process.argv.slice(split + 1);
const child = spawn(command, args, { cwd, stdio: ["pipe", "pipe", "pipe"] });
const out = { command: [command, ...args].join(" "), tools: [], text: "" };
const waiting = new Map();
let next = 1;
let buffer = "";
let stderr = "";
child.stderr.on("data", (data) => {
  stderr = (stderr + data).slice(-600);
});
const send = (message) => child.stdin.write(`${JSON.stringify(message)}\n`);
const call = (method, params) =>
  new Promise((resolve, reject) => {
    const id = next++;
    waiting.set(id, { resolve, reject });
    send({ jsonrpc: "2.0", id, method, params });
  });
child.stdout.on("data", (data) => {
  buffer += data;
  for (;;) {
    const end = buffer.indexOf("\n");
    if (end < 0) break;
    const line = buffer.slice(0, end).trim();
    buffer = buffer.slice(end + 1);
    if (!line.startsWith("{")) continue;
    let message;
    try {
      message = JSON.parse(line);
    } catch {
      continue;
    }
    if (message.id !== undefined && !message.method) {
      const waiter = waiting.get(message.id);
      waiting.delete(message.id);
      if (message.error)
        waiter?.reject(new Error(JSON.stringify(message.error)));
      else waiter?.resolve(message.result);
    } else if (message.method === "session/update") {
      const update = message.params?.update ?? {};
      if (update.sessionUpdate === "agent_message_chunk")
        out.text += update.content?.text ?? "";
      if (update.sessionUpdate === "tool_call")
        out.tools.push(update.title ?? update.kind ?? "tool");
    } else if (message.method === "session/request_permission") {
      const options = message.params?.options ?? [];
      const allow =
        options.find((option) => String(option.kind).startsWith("allow")) ??
        options[0];
      out.permissionAsked = (out.permissionAsked ?? 0) + 1;
      send({
        jsonrpc: "2.0",
        id: message.id,
        result: { outcome: { outcome: "selected", optionId: allow?.optionId } },
      });
    } else if (message.id !== undefined) {
      send({
        jsonrpc: "2.0",
        id: message.id,
        error: { code: -32601, message: "not supported by probe" },
      });
    }
  }
});
const finish = (extra) => {
  console.log(
    JSON.stringify({
      ...out,
      ...extra,
      stderr: extra.error ? stderr : undefined,
    }),
  );
  child.kill();
  process.exit(0);
};
setTimeout(
  () => finish({ error: `timeout at step ${out.step}` }),
  Number(process.env.PROBE_TIMEOUT_MS ?? 150_000),
);
try {
  out.step = "initialize";
  const started = Date.now();
  const init = await call("initialize", {
    protocolVersion: 1,
    clientCapabilities: {
      fs: { readTextFile: false, writeTextFile: false },
      terminal: false,
    },
    clientInfo: { name: "parity-probe", version: "0" },
  });
  out.agent = init.agentInfo;
  out.initMs = Date.now() - started;
  out.step = "session/new";
  const session = await call("session/new", { cwd, mcpServers: [] });
  out.sessionId = session.sessionId;
  out.models = session.models?.currentModelId;
  out.step = "session/prompt";
  const turn = Date.now();
  const result = await call("session/prompt", {
    sessionId: session.sessionId,
    prompt: [{ type: "text", text: prompt }],
  });
  finish({
    stopReason: result.stopReason,
    turnMs: Date.now() - turn,
    step: "done",
  });
} catch (error) {
  finish({ error: String(error).slice(0, 500) });
}
