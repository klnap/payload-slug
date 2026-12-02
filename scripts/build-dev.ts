import { spawn } from "node:child_process";
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const root = process.cwd();
const stage = resolve(root, ".dist-development");
await rm(stage, { recursive: true, force: true });
await new Promise<void>((ok, bad) => {
  const child = spawn(
    "bunx",
    ["tsc", "-p", "tsconfig.build.json", "--outDir", ".dist-development"],
    { cwd: root, stdio: "inherit" },
  );
  child.once("error", bad);
  child.once("exit", (code) =>
    code === 0 ? ok() : bad(new Error(`TypeScript build exited ${code}`)),
  );
});
await mkdir(resolve(stage, "styles"), { recursive: true });
await cp(resolve(root, "src/styles/slug-field.css"), resolve(stage, "styles/slug-field.css"));
const declaration = resolve(stage, "components/slug-field/slug-field.d.ts");
const text = await readFile(declaration, "utf8");
await writeFile(declaration, text.replace(/^import [^\n]*\.css[^\n]*\r?\n/gm, ""));
