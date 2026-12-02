import { spawn } from "node:child_process";
import { watch } from "node:fs";
import { cp, mkdir, readdir, rename, rm } from "node:fs/promises";
import { join, relative } from "node:path";

const root = process.cwd(),
  source = join(root, "src"),
  stage = join(root, ".dist-development"),
  dist = join(root, "dist");
let building = false,
  pending = false,
  stopped = false,
  timer: ReturnType<typeof setTimeout> | undefined;
async function files(dir: string): Promise<string[]> {
  return (
    await Promise.all(
      (
        await readdir(dir, { withFileTypes: true })
      ).map((e) => (e.isDirectory() ? files(join(dir, e.name)) : [join(dir, e.name)])),
    )
  ).flat();
}
async function build() {
  if (stopped) return;
  if (building) {
    pending = true;
    return;
  }
  building = true;
  pending = false;
  try {
    const child = spawn("bun", [join(root, "scripts/build-dev.ts")], {
      cwd: root,
      stdio: "inherit",
    });
    const code = await new Promise<number>((resolveCode, reject) => {
      child.once("error", reject);
      child.once("exit", (c) => resolveCode(c ?? 1));
    });
    if (code !== 0) throw new Error(`Development build exited ${code}`);
    await mkdir(dist, { recursive: true });
    const emitted = await files(stage),
      names = new Set(emitted.map((f) => relative(stage, f)));
    for (const file of emitted) {
      const rel = relative(stage, file),
        target = join(dist, rel);
      await mkdir(join(target, ".."), { recursive: true });
      await cp(file, `${target}.next`);
      await rename(`${target}.next`, target);
    }
    for (const file of await files(dist))
      if (!names.has(relative(dist, file))) await rm(file, { force: true });
    console.info("[slug] Package JavaScript, declarations, and CSS updated.");
  } catch (error) {
    console.error("[slug] Build failed; keeping the last good distribution.", String(error));
  } finally {
    building = false;
    if (pending) void build();
  }
}
if (!process.argv.includes("--no-initial")) await build();
if (process.argv.includes("--once")) process.exit(0);
const watcher = watch(source, { recursive: true }, (_, name) => {
  if (name?.toString().startsWith(".")) return;
  pending = true;
  clearTimeout(timer);
  timer = setTimeout(() => void build(), 150);
});
function stop() {
  stopped = true;
  clearTimeout(timer);
  watcher.close();
}
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
console.info("[slug] Watching TypeScript, React components, and stylesheets.");
