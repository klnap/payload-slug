import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  evaluateReleaseToolchainAudit,
  releaseToolchainException,
} from "./release-toolchain-audit-policy.mjs";

// The argument is the prefix that the release workflow installed npm into, with its package-lock.json.
const prefix = path.resolve(process.argv[2] ?? "");
const readVersion = (dir) =>
  JSON.parse(readFileSync(path.join(dir, "package.json"), "utf8")).version;
const npmRoot = path.join(prefix, "node_modules", "npm");
const npmVersion = readVersion(npmRoot);
const tarVersion = readVersion(path.join(npmRoot, "node_modules", "tar"));

const result = spawnSync(path.join(prefix, "node_modules", ".bin", "npm"), ["audit", "--json"], {
  cwd: prefix,
  encoding: "utf8",
  maxBuffer: 64 * 1024 * 1024,
});
if (result.error) throw result.error;
let audit;
try {
  audit = JSON.parse(result.stdout);
} catch {
  console.error(`npm audit did not return JSON:\n${result.stderr}`);
  process.exit(1);
}

const evaluation = evaluateReleaseToolchainAudit({
  now: Date.now(),
  npmVersion,
  tarVersion,
  audit,
});

console.log(`Release toolchain: npm ${npmVersion}; bundled tar ${tarVersion}.`);
console.log(
  evaluation.exceptionApplies
    ? `Temporary exception applies through ${releaseToolchainException.expiresAt} to ${evaluation.approved.length} tar advisories.`
    : `Temporary exception does not apply (expired, or npm/tar version differs from ${releaseToolchainException.npm}/${releaseToolchainException.tar}).`,
);
if (evaluation.reported.length > 0) {
  console.log(`Reported, not blocking (below high): ${evaluation.reported.join("; ")}`);
}
if (evaluation.failures.length > 0) {
  console.error("Release toolchain audit failed. Unapproved high or critical advisories:");
  for (const failure of evaluation.failures) console.error(`  ${failure}`);
  process.exit(1);
}
console.log("Release toolchain audit passed.");
