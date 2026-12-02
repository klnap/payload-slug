import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

type AuditFinding = {
  id: string;
  package: string;
  severity: string;
  vulnerable_versions: string;
};

type ExceptionAdvisory = {
  id: string;
  package: string;
  severity: string;
  lockfileVersion: string;
  installedOrBundledVersions: string[];
  vulnerableRange: string;
  fixedVersions: string[];
  dependencyPaths: string[];
};

type SecurityException = {
  schemaVersion: number;
  package: string;
  sourceVersion: string;
  releaseVersion: string;
  approvedAt: string;
  expiresAt: string;
  maxValidityDays: number;
  approval: string;
  policy: string;
  changeset: {
    path: string;
    sha256: string;
    package: string;
    bump: string;
    proposedVersion: string;
  };
  auditBaseline: {
    path: string;
    rawStderrPath: string;
    rawExitCodePath: string;
    command: string;
    exitCode: number;
    uniqueAdvisories: number;
    high: number;
    moderate: number;
    rawReportSha256: string;
    inventorySha256: string;
    lockSha256: string;
    compareAllFindingsExactly: boolean;
  };
  advisories: ExceptionAdvisory[];
};

type Inventory = {
  scanner: { bunVersion: string };
  summary: { uniqueAdvisories: number; high: number; moderate: number };
  advisories: Array<{
    id: string;
    severity: string;
    affectedPackage: string;
    auditResolvedVersion: string;
    vulnerableRange: string;
    firstKnownFixedVersions: string[];
    dependencyPaths: string[];
    installedVersion?: string;
    observedBundledVersionInCurrentNodeModules?: string;
  }>;
};

const root = resolve(import.meta.dir, "..");
const dayMs = 24 * 60 * 60 * 1000;
const highSeverity = "high";
const ghsaPattern =
  /^GHSA-[23456789CFGHJMPQRVWX]{4}-[23456789CFGHJMPQRVWX]{4}-[23456789CFGHJMPQRVWX]{4}$/iu;

const readJSON = <T>(path: string): T => JSON.parse(readFileSync(path, "utf8")) as T;

const stableStringify = (value: unknown): string => {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.entries(value)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, item]) => `${JSON.stringify(key)}:${stableStringify(item)}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
};

const sha256 = (value: string): string => createHash("sha256").update(value).digest("hex");

export const normalizeAuditReport = (report: Record<string, unknown>): AuditFinding[] => {
  const findings: AuditFinding[] = [];
  for (const [packageName, entries] of Object.entries(report)) {
    if (!Array.isArray(entries))
      throw new Error("Security audit report has an invalid package entry");
    for (const entry of entries) {
      if (!entry || typeof entry !== "object")
        throw new Error("Security audit report has an invalid finding");
      const record = entry as Record<string, unknown>;
      const id = typeof record.url === "string" ? record.url.split("/").at(-1) : undefined;
      if (
        !id ||
        !ghsaPattern.test(id) ||
        typeof record.severity !== "string" ||
        typeof record.vulnerable_versions !== "string"
      ) {
        throw new Error(
          "Security audit finding is missing its advisory identity or affected range",
        );
      }
      findings.push({
        id,
        package: packageName,
        severity: record.severity,
        vulnerable_versions: record.vulnerable_versions,
      });
    }
  }
  return findings.sort((left, right) => left.id.localeCompare(right.id));
};

const expectedExceptionAdvisories = (inventory: Inventory): ExceptionAdvisory[] =>
  inventory.advisories
    .filter((advisory) => advisory.severity === highSeverity)
    .map((advisory) => ({
      id: advisory.id,
      package: advisory.affectedPackage,
      severity: advisory.severity,
      lockfileVersion: advisory.auditResolvedVersion,
      installedOrBundledVersions: [
        ...new Set(
          [
            advisory.installedVersion,
            advisory.observedBundledVersionInCurrentNodeModules,
            advisory.auditResolvedVersion,
          ].filter((version): version is string => Boolean(version)),
        ),
      ],
      vulnerableRange: advisory.vulnerableRange,
      fixedVersions: advisory.firstKnownFixedVersions,
      dependencyPaths: advisory.dependencyPaths,
    }))
    .sort((left, right) => left.id.localeCompare(right.id));

export const validateSecurityException = (args: {
  now: Date;
  packageManifest: { name: string; version: string; devDependencies?: Record<string, string> };
  changesetText?: string;
  changelogText: string;
  exception: SecurityException;
  inventory: Inventory;
  baselineRaw: string;
  currentRaw: string;
  rawStderr: string;
  rawExitCode: string;
  inventoryRaw: string;
  lockRaw: string;
  currentReport: Record<string, unknown>;
}): string[] => {
  const {
    now,
    packageManifest,
    changesetText,
    changelogText,
    exception,
    inventory,
    baselineRaw,
    currentRaw,
    rawStderr,
    rawExitCode,
    inventoryRaw,
    lockRaw,
  } = args;
  if (process.env.SECURITY_EXCEPTION_RELEASE !== exception.releaseVersion) {
    throw new Error("The security exception is not enabled for this workflow release");
  }
  if (
    exception.schemaVersion !== 1 ||
    exception.package !== "@klnap/payload-slug" ||
    packageManifest.name !== exception.package ||
    ![exception.sourceVersion, exception.releaseVersion].includes(packageManifest.version) ||
    exception.releaseVersion !== "0.2.10"
  ) {
    throw new Error("The exception package or release scope does not match the candidate");
  }

  const approvedAt = Date.parse(exception.approvedAt);
  const expiresAt = Date.parse(exception.expiresAt);
  if (
    !Number.isFinite(approvedAt) ||
    !Number.isFinite(expiresAt) ||
    approvedAt > now.getTime() ||
    expiresAt <= now.getTime() ||
    exception.maxValidityDays !== 14 ||
    expiresAt <= approvedAt ||
    expiresAt - approvedAt > exception.maxValidityDays * dayMs
  ) {
    throw new Error("The security exception is expired or has an invalid validity window");
  }
  if (!exception.approval.includes("Explicit maintainer authorization")) {
    throw new Error("The security exception does not record maintainer authorization");
  }

  const changeset = changesetText;
  if (packageManifest.version === exception.sourceVersion) {
    if (
      !changeset ||
      sha256(changeset) !== exception.changeset.sha256 ||
      exception.changeset.path !== ".changeset/clear-slugs-preview.md" ||
      exception.changeset.package !== exception.package ||
      exception.changeset.bump !== "patch" ||
      exception.changeset.proposedVersion !== exception.releaseVersion ||
      !changeset.includes(`"${exception.package}": patch`)
    ) {
      throw new Error("The approved patch Changeset is absent or has changed");
    }
  } else if (packageManifest.version === exception.releaseVersion) {
    if (changeset || !changelogText.includes(`## ${exception.releaseVersion}`)) {
      throw new Error("The versioned release does not match the consumed Changeset");
    }
  }

  if (packageManifest.devDependencies?.npm !== "12.2.3") {
    throw new Error("The audited npm CLI version changed; this exception no longer applies");
  }
  if (
    exception.auditBaseline.command !== "bun audit --json" ||
    exception.auditBaseline.exitCode !== 1 ||
    !exception.auditBaseline.compareAllFindingsExactly ||
    sha256(baselineRaw) !== exception.auditBaseline.rawReportSha256 ||
    sha256(inventoryRaw) !== exception.auditBaseline.inventorySha256 ||
    rawStderr !== "" ||
    rawExitCode !== `${exception.auditBaseline.exitCode}\n`
  ) {
    throw new Error("The retained raw audit baseline is invalid or has changed");
  }
  if (sha256(currentRaw) !== exception.auditBaseline.rawReportSha256) {
    throw new Error("The current raw audit differs from the retained approved baseline");
  }
  if (sha256(lockRaw) !== exception.auditBaseline.lockSha256) {
    throw new Error("The full dependency graph changed; the scoped exception no longer applies");
  }

  const lock = Bun.JSONC.parse(lockRaw) as {
    workspaces: Record<
      string,
      { dependencies?: Record<string, string>; devDependencies?: Record<string, string> }
    >;
    packages: Record<string, [string, string, { dependencies?: Record<string, string> }]>;
  };
  const lockedVersion = (name: string): string | undefined => {
    const value = lock.packages[name]?.[0];
    const packageName = name.startsWith("npm/") ? name.slice("npm/".length) : name;
    const prefix = `${packageName}@`;
    return typeof value === "string" && value.startsWith(prefix)
      ? value.slice(prefix.length)
      : undefined;
  };
  const payloadWorkspace = lock.workspaces["example/payload"];
  if (
    lock.workspaces[""]?.devDependencies?.npm !== "12.2.3" ||
    lockedVersion("npm") !== "12.2.3" ||
    lock.packages.npm?.[2]?.dependencies?.tar !== "^7.5.22" ||
    lockedVersion("npm/tar") !== "7.5.23" ||
    lockedVersion("npm/libnpmdiff") !== "9.0.5" ||
    lock.packages["npm/libnpmdiff"]?.[2]?.dependencies?.tar !== "^7.5.1" ||
    lockedVersion("npm/node-gyp") !== "13.1.0" ||
    lock.packages["npm/node-gyp"]?.[2]?.dependencies?.tar !== "^7.5.7" ||
    lockedVersion("npm/pacote") !== "22.0.1" ||
    lock.packages["npm/pacote"]?.[2]?.dependencies?.tar !== "^7.4.3" ||
    payloadWorkspace?.dependencies?.["@payloadcms/richtext-lexical"] !== "3.94.1" ||
    lockedVersion("@payloadcms/richtext-lexical") !== "3.94.1" ||
    lock.packages["@payloadcms/richtext-lexical"]?.[2]?.dependencies?.["@lexical/headless"] !==
      "0.50.0" ||
    lockedVersion("@lexical/headless") !== "0.50.0" ||
    lock.packages["@lexical/headless"]?.[2]?.dependencies?.["happy-dom"] !== "^20.9.0" ||
    lockedVersion("happy-dom") !== "20.14.6"
  ) {
    throw new Error("The locked dependency paths or versions differ from the approved exception");
  }

  const installedVersion = (name: string): string[] => {
    const encodedName = name.replace("/", "+");
    return readdirSync(resolve(root, "node_modules/.bun"))
      .filter((entry) => entry.startsWith(`${encodedName}@`))
      .map((entry) => {
        const path = resolve(
          root,
          "node_modules/.bun",
          entry,
          "node_modules",
          name,
          "package.json",
        );
        return readJSON<{ version: string }>(path).version;
      });
  };
  const installedNpm = installedVersion("npm");
  const installedTar = readJSON<{ version: string }>(
    resolve(root, "node_modules/npm/node_modules/tar/package.json"),
  ).version;
  const installedPackages = [
    ["npm", installedNpm, ["12.2.3"]],
    ["npm-bundled tar", [installedTar], ["7.5.22"]],
    ["happy-dom", installedVersion("happy-dom"), ["20.14.6"]],
    ["@lexical/headless", installedVersion("@lexical/headless"), ["0.50.0"]],
    ["@payloadcms/richtext-lexical", installedVersion("@payloadcms/richtext-lexical"), ["3.94.1"]],
  ] as const;
  for (const [name, actual, expected] of installedPackages) {
    if (actual.length !== 1 || actual[0] !== expected[0]) {
      throw new Error(`Installed dependency path or version changed: ${name}`);
    }
  }

  const baselineFindings = normalizeAuditReport(JSON.parse(baselineRaw) as Record<string, unknown>);
  const currentFindings = normalizeAuditReport(args.currentReport);
  if (stableStringify(currentFindings) !== stableStringify(baselineFindings)) {
    throw new Error("Current security findings differ from the approved complete audit baseline");
  }

  const inventoryIds = inventory.advisories.map((item) => item.id).sort();
  const baselineIds = baselineFindings.map((item) => item.id).sort();
  if (
    inventory.summary.uniqueAdvisories !== 24 ||
    inventory.summary.high !== 19 ||
    inventory.summary.moderate !== 5 ||
    stableStringify(inventoryIds) !== stableStringify(baselineIds)
  ) {
    throw new Error("The full audit report does not match the retained advisory inventory");
  }

  const expectedExceptions = expectedExceptionAdvisories(inventory);
  if (
    expectedExceptions.length !== 19 ||
    stableStringify(
      [...exception.advisories].sort((left, right) => left.id.localeCompare(right.id)),
    ) !== stableStringify(expectedExceptions) ||
    exception.advisories.some((advisory) => advisory.severity !== highSeverity)
  ) {
    throw new Error(
      "The exception does not exactly match the 19 approved high advisories and paths",
    );
  }

  const highIds = currentFindings
    .filter((finding) => finding.severity === highSeverity)
    .map((finding) => finding.id)
    .sort();
  if (
    highIds.length !== 19 ||
    stableStringify(highIds) !== stableStringify(expectedExceptions.map((item) => item.id).sort())
  ) {
    throw new Error("The current high-severity findings are not exactly the approved advisory set");
  }
  if (currentFindings.filter((finding) => finding.severity !== highSeverity).length !== 5) {
    throw new Error(
      "The non-high baseline findings changed; only the 19 high findings are excepted",
    );
  }

  return highIds;
};

const run = (): void => {
  const exceptionPath = resolve(root, "security/exceptions/0.2.10.json");
  if (!existsSync(exceptionPath)) {
    const audit = spawnSync("bun", ["audit", "--audit-level=high"], {
      cwd: root,
      encoding: "utf8",
      maxBuffer: 10 * 1024 * 1024,
    });
    if (audit.error) throw audit.error;
    if (audit.stdout) process.stdout.write(audit.stdout);
    if (audit.stderr) process.stderr.write(audit.stderr);
    if (audit.status !== 0) throw new Error("The standard high-severity security audit failed");
    console.error(
      "The standard high-severity security audit passed; no release exception is active.",
    );
    return;
  }

  const exception = readJSON<SecurityException>(exceptionPath);
  const inventory = readJSON<Inventory>(
    resolve(root, "artifacts/dependency-advisories-0.2.9.json"),
  );
  const inventoryRaw = readFileSync(
    resolve(root, "artifacts/dependency-advisories-0.2.9.json"),
    "utf8",
  );
  const packageManifest = readJSON<{
    name: string;
    version: string;
    devDependencies?: Record<string, string>;
  }>(resolve(root, "package.json"));
  const baselineRaw = readFileSync(resolve(root, exception.auditBaseline.path), "utf8");
  const rawStderr = readFileSync(resolve(root, exception.auditBaseline.rawStderrPath), "utf8");
  const rawExitCode = readFileSync(resolve(root, exception.auditBaseline.rawExitCodePath), "utf8");
  const lockRaw = readFileSync(resolve(root, "bun.lock"), "utf8");
  const changesetPath = resolve(root, exception.changeset.path);
  let changesetText: string | undefined;
  try {
    changesetText = readFileSync(changesetPath, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  const child = spawnSync("bun", ["audit", "--json"], {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 10 * 1024 * 1024,
  });
  if (child.error) throw child.error;
  if (child.status !== 1 || !child.stdout) {
    throw new Error(`bun audit returned unexpected status ${String(child.status)}`);
  }
  const auditOutputPath = process.env.SECURITY_AUDIT_OUTPUT;
  if (auditOutputPath) writeFileSync(auditOutputPath, child.stdout, { mode: 0o600 });
  else process.stdout.write(child.stdout);
  if (child.stderr) process.stderr.write(child.stderr);

  const allowGhsa = validateSecurityException({
    now: new Date(),
    packageManifest,
    changesetText,
    changelogText: readFileSync(resolve(root, "CHANGELOG.md"), "utf8"),
    exception,
    inventory,
    baselineRaw,
    currentRaw: child.stdout,
    rawStderr,
    rawExitCode,
    inventoryRaw,
    lockRaw,
    currentReport: JSON.parse(child.stdout) as Record<string, unknown>,
  });

  const output = process.env.GITHUB_OUTPUT;
  if (output) writeFileSync(output, `allow-ghsas=${allowGhsa.join(", ")}\n`, { flag: "a" });
  console.error(
    `Security exception validated for ${allowGhsa.length} exact high-severity advisories; all other audit findings match the retained baseline.`,
  );
};

if (import.meta.main) {
  try {
    run();
  } catch (error) {
    console.error(error instanceof Error ? error.message : "Security exception validation failed");
    process.exitCode = 1;
  }
}
