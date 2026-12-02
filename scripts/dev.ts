import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { access, chmod, mkdir, readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { resolve } from "node:path";
import { supportsPackageNodeVersion } from "./supported-node-version.js";

const root = process.cwd(),
  app = resolve(root, "example/payload"),
  port = Number(process.env.SLUG_PORT ?? 4200),
  children = new Set<ChildProcess>();
let stopping = false;
function track(child: ChildProcess) {
  children.add(child);
  child.once("exit", () => children.delete(child));
  return child;
}
function run(args: string[], cwd: string, env: NodeJS.ProcessEnv) {
  return new Promise<void>((ok, bad) => {
    const child = track(
      spawn("bun", args, { cwd, env, stdio: "inherit", detached: process.platform !== "win32" }),
    );
    child.once("error", bad);
    child.once("exit", (c) =>
      c === 0 ? ok() : bad(new Error(`bun ${args.join(" ")} exited ${c}`)),
    );
  });
}
function set(text: string, key: string, value: string) {
  const lines = text.split(/\r?\n/),
    i = lines.findIndex((line) => line.startsWith(`${key}=`));
  if (i < 0) lines.push(`${key}=${value}`);
  else lines[i] = `${key}=${value}`;
  return `${lines.filter(Boolean).join("\n")}\n`;
}
async function prepareEnv() {
  const file = resolve(app, ".env");
  let text: string;
  try {
    text = await readFile(file, "utf8");
  } catch {
    text = await readFile(resolve(app, ".env.example"), "utf8");
  }
  for (const key of ["PAYLOAD_SECRET", "PLAYGROUND_ADMIN_PASSWORD"]) {
    const value = text
      .split(/\r?\n/)
      .find((line) => line.startsWith(`${key}=`))
      ?.slice(key.length + 1);
    if (!value || value === "generate-locally")
      text = set(text, key, randomBytes(32).toString("base64url"));
  }
  text = set(text, "SLUG_PUBLIC_URL", `http://127.0.0.1:${port}`);
  await writeFile(file, text, { mode: 0o600 });
  await chmod(file, 0o600);
  return Object.fromEntries(
    text
      .trim()
      .split(/\r?\n/)
      .map((line) => {
        const i = line.indexOf("=");
        return [line.slice(0, i), line.slice(i + 1)];
      }),
  ) as NodeJS.ProcessEnv;
}
async function freePort() {
  await new Promise<void>((ok, bad) => {
    const server = createServer();
    server.once("error", () =>
      bad(
        new Error(
          `Port ${port} is in use. Stop its owner or set SLUG_PORT to another fixed local port.`,
        ),
      ),
    );
    server.listen(port, "127.0.0.1", () => server.close(() => ok()));
  });
}
function stop() {
  if (stopping) return;
  stopping = true;
  for (const child of children)
    try {
      if (process.platform !== "win32" && child.pid) process.kill(-child.pid, "SIGTERM");
      else child.kill("SIGTERM");
    } catch {}
  setTimeout(() => {
    for (const child of children)
      try {
        if (child.pid) process.kill(-child.pid, "SIGKILL");
      } catch {}
  }, 5000).unref();
}
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
try {
  const node = spawnSync("node", ["-p", "process.versions.node"], { encoding: "utf8" });
  if (node.status !== 0 || !supportsPackageNodeVersion(node.stdout.trim()))
    throw new Error("Payload Slug requires Node.js ^22.23.5, ^24.22.3, or >=26.13.1 and Bun.");
  await freePort();
  await mkdir(resolve(app, "data"), { recursive: true });
  const local = await prepareEnv(),
    env = { ...process.env, ...local, PAYLOAD_CONFIG_PATH: "src/payload.config.ts" };
  try {
    await access(resolve(app, "node_modules/next/package.json"));
    await access(resolve(app, "node_modules/@klnap/payload-slug/package.json"));
  } catch {
    await run(["install", "--frozen-lockfile"], root, env);
  }
  const watcherScript = resolve(root, "scripts/watch.ts");
  await run([watcherScript, "--once"], root, env);
  await run(["run", "importmap"], app, env);
  await run(["run", "types"], app, env);
  if (stopping) process.exit(0);
  const watcher = track(
    spawn("bun", [watcherScript, "--no-initial"], {
      cwd: root,
      stdio: "inherit",
      detached: process.platform !== "win32",
    }),
  );
  watcher.once("exit", (code) => {
    if (!stopping && code !== 0) stop();
  });
  const server = track(
    spawn("bun", ["run", "dev"], {
      cwd: app,
      env,
      stdio: "inherit",
      detached: process.platform !== "win32",
    }),
  );
  server.once("exit", (code) => {
    if (!stopping && code !== 0) stop();
  });
  const deadline = Date.now() + 120000;
  let ready = false;
  while (Date.now() < deadline && !stopping) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/admin`);
      if (response.ok) {
        ready = true;
        break;
      }
    } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  if (!ready) throw new Error("Payload Admin did not become ready within 120 seconds.");
  console.info(`[slug] Payload Admin: http://localhost:${port}/admin`);
  console.info(`[slug] Slug field examples: articles, case-studies, stories`);
  console.info("[slug] Run `bun run seed` from the package root for synthetic content.");
  await new Promise<void>((resolveExit) => server.once("exit", () => resolveExit()));
  stop();
} catch (error) {
  const interrupted = stopping;
  stop();
  if (!interrupted)
    console.error(`[slug] ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = interrupted ? 0 : 1;
}
