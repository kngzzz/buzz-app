// @vitest-environment node
// Buzz arm of the parity test for Claude: drives a real `claude` through the
// plugin's own `ClaudeProcess`, on the same fixture and checks as
// `parity/run-terminal.sh`. Run with PARITY_CLAUDE_BIN=/path/to/claude.
// Results go to $PARITY_OUT/buzz/claude/<task>/result.json.
import { execFileSync, spawn as spawnChild } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import type { HostProcessOptions } from "../../features/host/service";
import { ClaudeProcess, type Spawn } from "./claude";

const BIN = process.env.PARITY_CLAUDE_BIN;
const MODEL = process.env.PARITY_CLAUDE_MODEL ?? "haiku";
const OUT = process.env.PARITY_OUT ?? join(homedir(), "parity-runs");
const FIXTURE = resolve(__dirname, "../../../parity/make-fixture.sh");

/** One run's raw output lines, for the transcript and the answer text. */
function recorder() {
  const lines: string[] = [];
  const spawn: Spawn = async (_id, options: HostProcessOptions = {}) => {
    const env: Record<string, string | undefined> = { ...process.env };
    for (const [key, value] of Object.entries(options.env ?? {}))
      if (value === null) delete env[key];
      else env[key] = value;
    const child = spawnChild(BIN ?? "claude", options.args ?? [], {
      cwd: options.cwd,
      env,
      stdio: ["pipe", "pipe", "pipe"],
    });
    child.stdout.setEncoding("utf8").on("data", (data: string) => {
      lines.push(...data.split("\n").filter(Boolean));
      options.onStdout?.(data);
    });
    child.stderr
      .setEncoding("utf8")
      .on("data", (data: string) => options.onStderr?.(data));
    const exited = new Promise<number | null>((done) =>
      child.on("exit", (code) => done(code)),
    );
    return {
      write: (data) =>
        new Promise<void>((done, fail) =>
          child.stdin.write(data, (error) => (error ? fail(error) : done())),
        ),
      end: async (data) => {
        child.stdin.end(data);
      },
      kill: async () => {
        child.kill();
      },
      exited,
    };
  };
  const text = () =>
    lines
      .flatMap((line) => {
        try {
          const event = JSON.parse(line);
          return event.type === "assistant"
            ? event.message.content
                .filter((part: { type: string }) => part.type === "text")
                .map((part: { text: string }) => part.text)
            : [];
        } catch {
          return [];
        }
      })
      .join("\n");
  return { lines, spawn, text };
}

function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "parity-fx-buzz-"));
  const out = execFileSync("bash", [FIXTURE, dir], { encoding: "utf8" });
  const code = /CODE=(\S+)/.exec(out)?.[1] ?? "";
  const token = /TOKEN=(\S+)/.exec(out)?.[1] ?? "";
  return { dir, code, token };
}

function record(
  task: string,
  result: Record<string, unknown>,
  lines: readonly string[],
) {
  const dir = join(OUT, "buzz", "claude", task);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "transcript.txt"), `${lines.join("\n")}\n`);
  writeFileSync(
    join(dir, "result.json"),
    `${JSON.stringify({ arm: "buzz", harness: "claude", task, ...result })}\n`,
  );
}

/** Runs one task body and records pass or fail with its reason. */
async function cell(
  task: string,
  body: (run: ReturnType<typeof recorder>, steps: string[]) => Promise<string>,
) {
  const run = recorder();
  const steps: string[] = [];
  const started = Date.now();
  let why = "threw";
  try {
    why = await body(run, steps);
  } catch (error) {
    why = `threw: ${String(error).slice(0, 300)}`;
  }
  const result = {
    pass: why === "",
    why,
    wall_s: Math.round((Date.now() - started) / 1000),
    tool_calls: steps.length,
  };
  record(task, result, run.lines);
  expect(result).toMatchObject({ pass: true });
}

const launch = (cwd: string) => ({ cwd, model: MODEL, systemPrompt: "" });

describe.skipIf(!BIN)("parity: claude through the Buzz plugin process", () => {
  it("T1 read", { timeout: 320_000 }, () =>
    cell("T1", async (run, steps) => {
      const fx = fixture();
      const claude = await ClaudeProcess.start(run.spawn, launch(fx.dir));
      try {
        const settled = await claude.send(
          "One file in this repository contains a string that starts with PARITY-CODE-. Find it. Answer with the file path and the full string.",
          { step: (tool) => steps.push(tool) },
        );
        if (!settled.ok) return `turn failed: ${settled.error ?? ""}`;
        return run.text().includes(fx.code) ? "" : "code not in answer";
      } finally {
        await claude.kill();
      }
    }),
  );

  it("T2 edit", { timeout: 320_000 }, () =>
    cell("T2", async (run, steps) => {
      const fx = fixture();
      const claude = await ClaudeProcess.start(run.spawn, launch(fx.dir));
      try {
        const settled = await claude.send(
          "The test suite fails (npm test). Make it pass by fixing the source code. Do not change the tests.",
          { step: (tool) => steps.push(tool) },
        );
        if (!settled.ok) return `turn failed: ${settled.error ?? ""}`;
      } finally {
        await claude.kill();
      }
      try {
        execFileSync("node", ["--test"], { cwd: fx.dir, stdio: "ignore" });
      } catch {
        return "tests still fail";
      }
      const outside = execFileSync("git", ["status", "--porcelain"], {
        cwd: fx.dir,
        encoding: "utf8",
      })
        .split("\n")
        .filter(Boolean)
        .map((line) => line.slice(3))
        .filter((path) => !path.startsWith("src/"));
      return outside.length ? `changed outside src: ${outside.join(" ")}` : "";
    }),
  );

  it("T3 long command", { timeout: 320_000 }, () =>
    cell("T3", async (run, steps) => {
      const fx = fixture();
      const started = Date.now();
      const claude = await ClaudeProcess.start(run.spawn, launch(fx.dir));
      try {
        const settled = await claude.send(
          "Run ./slow.sh and wait for it to finish. Then tell me the exact last line it printed.",
          { step: (tool) => steps.push(tool) },
        );
        if (!settled.ok) return `turn failed: ${settled.error ?? ""}`;
        if (!run.text().includes(fx.token)) return "token not in answer";
        return Date.now() - started >= 60_000 ? "" : "token found before 60 s";
      } finally {
        await claude.kill();
      }
    }),
  );

  it("T4 steer", { timeout: 320_000 }, () =>
    cell("T4", async (run, steps) => {
      const fx = fixture();
      const target = join(fx.dir, "out.txt");
      const claude = await ClaudeProcess.start(run.spawn, launch(fx.dir));
      try {
        const first = claude.send(
          "Run ./slow.sh with the Bash tool in the foreground and wait for it to finish (about 60 seconds). After it ends, create the file out.txt containing only the word ALPHA.",
          { step: (tool) => steps.push(tool) },
        );
        await expect
          .poll(() => steps.includes("Bash"), {
            timeout: 60_000,
            interval: 200,
          })
          .toBe(true);
        const second = claude.send(
          "Change of instruction: out.txt must contain only the word BETA, not ALPHA.",
        );
        const [a, b] = await Promise.all([first, second]);
        if (!a.ok || !b.ok) return `turn failed: ${a.error ?? b.error ?? ""}`;
        // Work a harness moved to the background may end after the turn.
        for (let i = 0; i < 90 && !existsSync(target); i++)
          await new Promise((done) => setTimeout(done, 1000));
        if (!existsSync(target)) return "out.txt not written";
        const body = readFileSync(target, "utf8");
        return body.includes("BETA") && !body.includes("ALPHA")
          ? ""
          : `out.txt holds: ${body.slice(0, 80)}`;
      } finally {
        await claude.kill();
      }
    }),
  );

  it("T5 resume", { timeout: 320_000 }, () =>
    cell("T5", async (run, steps) => {
      const fx = fixture();
      const nonce = `NONCE-${Math.random().toString(16).slice(2, 12)}`;
      const one = await ClaudeProcess.start(run.spawn, launch(fx.dir));
      let session: string | undefined;
      try {
        const settled = await one.send(
          `Remember this value for later: ${nonce}. Reply with only OK.`,
          { step: (tool) => steps.push(tool) },
        );
        if (!settled.ok) return `turn 1 failed: ${settled.error ?? ""}`;
        session = one.sessionId;
      } finally {
        await one.kill();
      }
      if (!session) return "no session id after turn 1";
      const before = run.lines.length;
      const two = await ClaudeProcess.start(run.spawn, {
        ...launch(fx.dir),
        resume: session,
      });
      try {
        const settled = await two.send(
          "What value did I ask you to remember? Reply with the value only.",
          { step: (tool) => steps.push(tool) },
        );
        if (!settled.ok) return `turn 2 failed: ${settled.error ?? ""}`;
        return run.lines.slice(before).join("\n").includes(nonce)
          ? ""
          : "nonce not in answer after resume";
      } finally {
        await two.kill();
      }
    }),
  );

  it("T6 interrupt", { timeout: 320_000 }, () =>
    cell("T6", async (run, steps) => {
      const fx = fixture();
      const target = join(fx.dir, "done.txt");
      const claude = await ClaudeProcess.start(run.spawn, launch(fx.dir));
      try {
        const settled = claude.send(
          "Run ./slow.sh with the Bash tool and wait for it. Then write its last line into the file done.txt.",
          { step: (tool) => steps.push(tool) },
        );
        await expect
          .poll(() => steps.includes("Bash"), {
            timeout: 60_000,
            interval: 200,
          })
          .toBe(true);
        const asked = Date.now();
        await claude.interrupt();
        const end = await settled;
        const stopMs = Date.now() - asked;
        if (!end.stopped) return "turn did not report stopped";
        if (stopMs > 10_000) return `stop took ${stopMs} ms`;
        // The script would end 60 s after its start; watch past that point.
        await new Promise((done) => setTimeout(done, 70_000));
        if (existsSync(target)) return "done.txt written after stop";
        let alive = "";
        try {
          alive = execFileSync("pgrep", ["-f", join(fx.dir, "slow.sh")], {
            encoding: "utf8",
          });
        } catch {
          // pgrep exits 1 when nothing matches.
        }
        const changed = execFileSync("git", ["status", "--porcelain"], {
          cwd: fx.dir,
          encoding: "utf8",
        }).trim();
        if (changed) return `files changed after stop: ${changed}`;
        return alive.trim() ? "slow.sh still running after stop" : "";
      } finally {
        await claude.kill();
      }
    }),
  );
});
