/**
 * Dev launcher — starts Next.js, the worker API, and the worker process.
 *
 * Features:
 *   - Cross-platform Next.js binary (Windows-safe)
 *   - API binds the ZeroMQ queue before the worker connects
 *   - Colored, prefixed output per process
 *   - Ctrl+C kills all cleanly
 */

import { spawn } from "child_process";
import { fileURLToPath } from "url";
import { dirname, join } from "path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, "..");
const nextBin = join(root, "node_modules", "next", "dist", "bin", "next");

const RESET = "\x1b[0m";
const COLORS = {
  next: "\x1b[36m",
  api: "\x1b[33m",
  worker: "\x1b[32m",
};

/** @type {import("child_process").ChildProcess[]} */
const children = [];

function prefix(name) {
  const color = COLORS[name] ?? RESET;
  return `${color}[${name}]`.padEnd(18) + RESET + " ";
}

/**
 * @param {string} name
 * @param {import("child_process").ChildProcessWithoutNullStreams} child
 */
function attachOutput(name, child) {
  for (const stream of [child.stdout, child.stderr]) {
    stream.setEncoding("utf8");
    let buf = "";
    stream.on("data", (chunk) => {
      buf += chunk;
      const lines = buf.split("\n");
      buf = lines.pop() ?? "";
      for (const line of lines) {
        process.stdout.write(prefix(name) + line + "\n");
      }
    });
    stream.on("end", () => {
      if (buf) process.stdout.write(prefix(name) + buf + "\n");
    });
  }

  child.on("exit", (code, signal) => {
    if (signal !== "SIGTERM" && signal !== "SIGINT") {
      process.stdout.write(
        prefix(name) + `exited with code ${code ?? signal}\n`,
      );
    }
  });

  children.push(child);
  return child;
}

/**
 * @param {string} name
 * @param {string} cmd
 * @param {string[]} args
 * @param {RegExp} readyPattern
 * @param {number} [timeoutMs]
 */
function spawnAndWaitFor(name, cmd, args, readyPattern, timeoutMs = 30_000) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, {
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env },
      cwd: root,
    });

    attachOutput(name, child);

    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new Error(`[${name}] timed out waiting for ${readyPattern}`));
    }, timeoutMs);

    const onData = (chunk) => {
      if (!settled && readyPattern.test(chunk.toString())) {
        settled = true;
        clearTimeout(timer);
        resolve(child);
      }
    };

    child.stdout.on("data", onData);
    child.stderr.on("data", onData);

    child.on("exit", (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(
        new Error(`[${name}] exited with code ${code} before ready`),
      );
    });
  });
}

function spawnProcess(name, cmd, args) {
  const child = spawn(cmd, args, {
    stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env },
    cwd: root,
  });
  return attachOutput(name, child);
}

function shutdown() {
  for (const child of children) {
    child.kill("SIGTERM");
  }
  process.exit(0);
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

async function main() {
  console.info("[dev] Starting worker API (ZeroMQ push must bind first)…");

  const apiChild = await spawnAndWaitFor(
    "api",
    process.execPath,
    [join(__dirname, "api.js")],
    /\[push\] Bound/,
  );

  console.info("[dev] Queue ready — starting worker and Next.js…");

  spawnProcess("worker", process.execPath, [join(__dirname, "worker.js")]);
  spawnProcess("next", process.execPath, [nextBin, "dev"]);

  apiChild.on("exit", (code) => {
    if (code !== 0 && code !== null) {
      console.error(`[dev] API exited (${code}); shutting down`);
      shutdown();
    }
  });
}

main().catch((err) => {
  console.error("[dev]", err.message);
  shutdown();
});
