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
  consumerEvidence: Record<
    "minimal" | "payloadLexical",
    {
      manifestPath: string;
      manifestSha256: string;
      lockPath: string;
      lockSha256: string;
      auditPath: string;
      auditSha256: string;
      stderrPath: string;
      exitCodePath: string;
      expectedExitCode: number;
      expectedFindings: string[];
      graph?: string[];
    }
  >;
  exposure: { releaseTool: string; happyDom: string };
  advisories: ExceptionAdvisory[];
};

type ConsumerEvidence = Record<
  "minimal" | "payloadLexical",
  { manifestRaw: string; lockRaw: string; auditRaw: string; stderr: string; exitCode: string }
>;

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
const approvedPolicy030 = {
  sourceVersion: "0.2.10",
  approvedAt: "2026-12-02T22:52:58Z",
  expiresAt: "2026-12-16T22:52:58Z",
  changeset: {
    path: ".changeset/localized-slug-source.md",
    sha256: "0ee897f4b9cf301d4ed67446d0f0a8a928097a47ff61668b3b429cd05b6595c9",
    package: "@klnap/payload-slug",
    bump: "minor",
    proposedVersion: "0.3.0",
  },
  auditBaseline: {
    path: "security/audit-results/0.3.0-bun-audit.json",
    rawStderrPath: "security/audit-results/0.3.0-bun-audit.stderr",
    rawExitCodePath: "security/audit-results/0.3.0-bun-audit.exit-code",
    command: "bun audit --json",
    exitCode: 1,
    uniqueAdvisories: 26,
    high: 21,
    moderate: 5,
    rawReportSha256: "cd03fcb8d4b854be4266b3e0917d9737131e089b98fd78297bd5307cd04ae773",
    inventorySha256: "bd5182cebf28c5bb391b997ece8d93c007b30cf4fa5b0caa2cde946863db7181",
    lockSha256: "a4c68852ae1f7313b6ba3a9adf284493ed801662623143586c30e5289b6f89a4",
    compareAllFindingsExactly: true,
  },
  consumerEvidence: {
    minimal: {
      manifestSha256: "9ddabab76dc94a409014a7531c2e43d6233fa489f8221588e901b59c7c550c8e",
      lockSha256: "510f4907035aa14478697a55dc5b66e256bb97c053ba5931fc5a26abb669f63c",
      auditSha256: "ca3d163bab055381827226140568f3bef7eaac187cebd76878e0b63e9e442356",
      expectedExitCode: 0,
      expectedFindings: [] as string[],
    },
    payloadLexical: {
      manifestSha256: "0cc6781e3e0ff89f3ada4e390c59377f5416b9fbd85f773310ce961aadf8bb69",
      lockSha256: "d90d91dfdf0db865b093dae0187fe52919594413367a014ed3b65c9f31ab068f",
      auditSha256: "25918c3ba10b5f0f6fadda5e6bfde85307cc6a1317bd91e74896372503e8ab3a",
      expectedExitCode: 1,
      expectedFindings: ["GHSA-834v-8h66-3h79", "GHSA-c8p4-j97h-3vg8"],
    },
  },
  exposureSha256: "3dd447407b947e13f9d6d4110a36fcd94ec2ffd579c573c9fe5df393ccaf9048",
  inventoryPath: "artifacts/dependency-advisories-0.2.9.json",
  expectedPackageCounts: { tar: 19, "happy-dom": 2 } as Record<string, number>,
} as const;
const approvedPolicies = {
  "0.3.0": approvedPolicy030,
  "0.3.1": {
    sourceVersion: "0.3.0",
    approvedAt: "2026-12-04T02:00:00Z",
    expiresAt: "2026-12-18T00:00:00Z",
    changeset: {
      path: ".changeset/brown-ducks-install.md",
      sha256: "c2a3c0ab171b4e52c58cc00d9afcb09b873cad101158b9ce3b19bab3896521e0",
      package: "@klnap/payload-slug",
      bump: "patch",
      proposedVersion: "0.3.1",
    },
    inventoryPath: "artifacts/dependency-advisories-0.3.1.json",
    auditBaseline: {
      path: "security/audit-results/0.3.1-bun-audit.json",
      rawStderrPath: "security/audit-results/0.3.1-bun-audit.stderr",
      rawExitCodePath: "security/audit-results/0.3.1-bun-audit.exit-code",
      command: "bun audit --json",
      exitCode: 1,
      uniqueAdvisories: 28,
      high: 22,
      moderate: 6,
      rawReportSha256: "32769a59b4c59e24089a60cf497bf4a91f299443f517c8b4b21052193ef57db1",
      inventorySha256: "47115241b42746a9d43f93d5ac479e9db349d0326d159009c87ff0248525c56b",
      lockSha256: "a4c68852ae1f7313b6ba3a9adf284493ed801662623143586c30e5289b6f89a4",
      compareAllFindingsExactly: true,
    },
    expectedPackageCounts: { tar: 19, "happy-dom": 2, dompurify: 1 } as Record<string, number>,
    exposureSha256: "dc53e8a6ce7a6561932da4c3cd566a908f31e8f312b299910277beb7e3819c3a",
    consumerEvidence: {
      minimal: {
        manifestPath: "security/audit-results/0.3.1-consumer-minimal.package.json",
        manifestSha256: "d024ee682ab10c0a226c31ad8626eec4bc5647f369e85b9b1497ae2869f26582",
        lockPath: "security/audit-results/0.3.1-consumer-minimal.bun.lock",
        lockSha256: "61832ffbf89ffcfc4b473cceeb8daa1795baccc4bbf6b19c2f28a662248d1acb",
        auditPath: "security/audit-results/0.3.1-consumer-minimal.json",
        auditSha256: "b4a8e50fa1b562836b20f7a8a62cd3d8e27ce941d95296b2b2ad7985a29f8769",
        stderrPath: "security/audit-results/0.3.1-consumer-minimal.stderr",
        exitCodePath: "security/audit-results/0.3.1-consumer-minimal.exit-code",
        expectedExitCode: 1,
        expectedFindings: ["GHSA-hrxw-jjj6-2g2j", "GHSA-qm7q-q8h9-jg8q"] as string[],
      },
      payloadLexical: {
        manifestPath: "security/audit-results/0.3.1-consumer-lexical.package.json",
        manifestSha256: "9e42b3e915b8a588fe79e5f304152868d9b4bd5d6546b52163124e136c10fb6e",
        lockPath: "security/audit-results/0.3.1-consumer-lexical.bun.lock",
        lockSha256: "4f5b0bd700e0ddbf9eacf8552f9882249303371b0140fcacc42b0dfd1d56c9c2",
        auditPath: "security/audit-results/0.3.1-consumer-lexical.json",
        auditSha256: "c8ae7ef7d1a9e71aa42aa493ae4a3d6c82bbf67238734ed3e864d03fc63465b5",
        stderrPath: "security/audit-results/0.3.1-consumer-lexical.stderr",
        exitCodePath: "security/audit-results/0.3.1-consumer-lexical.exit-code",
        expectedExitCode: 1,
        expectedFindings: [
          "GHSA-834v-8h66-3h79",
          "GHSA-c8p4-j97h-3vg8",
          "GHSA-hrxw-jjj6-2g2j",
          "GHSA-qm7q-q8h9-jg8q",
        ] as string[],
        graph: [
          "@payloadcms/richtext-lexical@3.94.1",
          "@lexical/headless@0.50.0",
          "happy-dom@20.14.6",
        ],
      },
    },
  },
  "0.3.2": {
    sourceVersion: "0.3.1",
    approvedAt: "2026-12-04T12:00:00Z",
    expiresAt: "2026-12-18T00:00:00Z",
    changeset: {
      path: ".changeset/quiet-playground-guide.md",
      sha256: "bee5b3ce54a04443da1b28e2a81375a9ba296e2dc23bb8cdee5c2bace57e3dd8",
      package: "@klnap/payload-slug",
      bump: "patch",
      proposedVersion: "0.3.2",
    },
    inventoryPath: "artifacts/dependency-advisories-0.3.2.json",
    auditBaseline: {
      path: "security/audit-results/0.3.2-bun-audit.json",
      rawStderrPath: "security/audit-results/0.3.2-bun-audit.stderr",
      rawExitCodePath: "security/audit-results/0.3.2-bun-audit.exit-code",
      command: "bun audit --json",
      exitCode: 1,
      uniqueAdvisories: 28,
      high: 22,
      moderate: 6,
      rawReportSha256: "32769a59b4c59e24089a60cf497bf4a91f299443f517c8b4b21052193ef57db1",
      inventorySha256: "47115241b42746a9d43f93d5ac479e9db349d0326d159009c87ff0248525c56b",
      lockSha256: "a4c68852ae1f7313b6ba3a9adf284493ed801662623143586c30e5289b6f89a4",
      compareAllFindingsExactly: true,
    },
    expectedPackageCounts: {
      tar: 19,
      "happy-dom": 2,
      dompurify: 1,
    },
    exposureSha256: "57fcbc51975b6215a56f75241b17fbab0b5d32e9e4b04bb6211445560deaacce",
    consumerEvidence: {
      minimal: {
        manifestPath: "security/audit-results/0.3.2-consumer-minimal.package.json",
        manifestSha256: "e3b1df9ca1c97064854cafb2ac9d71f91033bb14a2639067bde68a087b4c05d6",
        lockPath: "security/audit-results/0.3.2-consumer-minimal.bun.lock",
        lockSha256: "726386f9e34f6a41e366c2f5993e8d0a3cf77ea128a9a839a56b7d5f74c72eb4",
        auditPath: "security/audit-results/0.3.2-consumer-minimal.json",
        auditSha256: "b4a8e50fa1b562836b20f7a8a62cd3d8e27ce941d95296b2b2ad7985a29f8769",
        stderrPath: "security/audit-results/0.3.2-consumer-minimal.stderr",
        exitCodePath: "security/audit-results/0.3.2-consumer-minimal.exit-code",
        expectedExitCode: 1,
        expectedFindings: ["GHSA-hrxw-jjj6-2g2j", "GHSA-qm7q-q8h9-jg8q"],
      },
      payloadLexical: {
        manifestPath: "security/audit-results/0.3.2-consumer-lexical.package.json",
        manifestSha256: "ede92ad37e79fca54dacf075f752e8200262d9ce04af728a2718da5ddc5eb818",
        lockPath: "security/audit-results/0.3.2-consumer-lexical.bun.lock",
        lockSha256: "2b53b3a5e1bc4689c43102a40cd1759a7e00085c8e2d89d8c6f6163d9062e4c8",
        auditPath: "security/audit-results/0.3.2-consumer-lexical.json",
        auditSha256: "c8ae7ef7d1a9e71aa42aa493ae4a3d6c82bbf67238734ed3e864d03fc63465b5",
        stderrPath: "security/audit-results/0.3.2-consumer-lexical.stderr",
        exitCodePath: "security/audit-results/0.3.2-consumer-lexical.exit-code",
        expectedExitCode: 1,
        expectedFindings: [
          "GHSA-834v-8h66-3h79",
          "GHSA-c8p4-j97h-3vg8",
          "GHSA-hrxw-jjj6-2g2j",
          "GHSA-qm7q-q8h9-jg8q",
        ],
        graph: [
          "@payloadcms/richtext-lexical@3.94.1",
          "@lexical/headless@0.50.0",
          "happy-dom@20.14.6",
        ],
      },
    },
  },
} as const;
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
  consumerEvidence: ConsumerEvidence;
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
    consumerEvidence,
  } = args;
  const policy = approvedPolicies[exception.releaseVersion as keyof typeof approvedPolicies];
  if (process.env.SECURITY_EXCEPTION_RELEASE !== exception.releaseVersion) {
    throw new Error("The security exception is not enabled for this workflow release");
  }
  if (
    exception.schemaVersion !== 1 ||
    exception.package !== "@klnap/payload-slug" ||
    packageManifest.name !== exception.package ||
    ![exception.sourceVersion, exception.releaseVersion].includes(packageManifest.version) ||
    !policy ||
    exception.sourceVersion !== policy.sourceVersion ||
    exception.approvedAt !== policy.approvedAt ||
    exception.expiresAt !== policy.expiresAt ||
    stableStringify(exception.changeset) !==
      stableStringify({ ...policy.changeset, package: exception.package }) ||
    stableStringify(exception.auditBaseline) !== stableStringify(policy.auditBaseline) ||
    sha256(stableStringify(exception.exposure)) !== policy.exposureSha256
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
      exception.changeset.package !== exception.package ||
      exception.changeset.proposedVersion !== exception.releaseVersion ||
      !changeset.includes(`"${exception.package}": ${exception.changeset.bump}`)
    ) {
      throw new Error("The approved Changeset is absent or has changed");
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
    exception.auditBaseline.uniqueAdvisories !== policy.auditBaseline.uniqueAdvisories ||
    exception.auditBaseline.high !== policy.auditBaseline.high ||
    exception.auditBaseline.moderate !== policy.auditBaseline.moderate ||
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
    ["dompurify", installedVersion("dompurify"), ["3.4.17"]],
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
    inventory.summary.uniqueAdvisories !== policy.auditBaseline.uniqueAdvisories ||
    inventory.summary.high !== policy.auditBaseline.high ||
    inventory.summary.moderate !== policy.auditBaseline.moderate ||
    stableStringify(inventoryIds) !== stableStringify(baselineIds)
  ) {
    throw new Error("The full audit report does not match the retained advisory inventory");
  }

  const expectedExceptions = expectedExceptionAdvisories(inventory);
  const packageCounts = expectedExceptions.reduce<Record<string, number>>((counts, advisory) => {
    counts[advisory.package] = (counts[advisory.package] ?? 0) + 1;
    return counts;
  }, {});
  if (
    expectedExceptions.length !== policy.auditBaseline.high ||
    stableStringify(packageCounts) !== stableStringify(policy.expectedPackageCounts) ||
    stableStringify(
      expectedExceptions
        .filter((advisory) => advisory.package === "happy-dom")
        .map((advisory) => advisory.id)
        .sort(),
    ) !== stableStringify(["GHSA-834v-8h66-3h79", "GHSA-c8p4-j97h-3vg8"].sort()) ||
    stableStringify(
      [...exception.advisories].sort((left, right) => left.id.localeCompare(right.id)),
    ) !== stableStringify(expectedExceptions) ||
    exception.advisories.some((advisory) => advisory.severity !== highSeverity)
  ) {
    throw new Error(
      "The exception does not exactly match the 21 approved high advisories and paths",
    );
  }

  const highIds = currentFindings
    .filter((finding) => finding.severity === highSeverity)
    .map((finding) => finding.id)
    .sort();
  if (
    highIds.length !== policy.auditBaseline.high ||
    stableStringify(highIds) !== stableStringify(expectedExceptions.map((item) => item.id).sort())
  ) {
    throw new Error("The current high-severity findings are not exactly the approved advisory set");
  }
  if (
    currentFindings.filter((finding) => finding.severity !== highSeverity).length !==
    policy.auditBaseline.moderate
  ) {
    throw new Error(
      "The non-high baseline findings changed; only the 21 high findings are excepted",
    );
  }

  for (const profile of ["minimal", "payloadLexical"] as const) {
    const expected = exception.consumerEvidence[profile];
    const approvedEvidence = policy.consumerEvidence[profile];
    const evidence = consumerEvidence[profile];
    if (
      !expected ||
      !approvedEvidence ||
      ("manifestPath" in approvedEvidence &&
        expected.manifestPath !== approvedEvidence.manifestPath) ||
      expected.manifestSha256 !== approvedEvidence.manifestSha256 ||
      ("lockPath" in approvedEvidence && expected.lockPath !== approvedEvidence.lockPath) ||
      expected.lockSha256 !== approvedEvidence.lockSha256 ||
      ("auditPath" in approvedEvidence && expected.auditPath !== approvedEvidence.auditPath) ||
      expected.auditSha256 !== approvedEvidence.auditSha256 ||
      ("stderrPath" in approvedEvidence && expected.stderrPath !== approvedEvidence.stderrPath) ||
      ("exitCodePath" in approvedEvidence &&
        expected.exitCodePath !== approvedEvidence.exitCodePath) ||
      ("graph" in approvedEvidence &&
        stableStringify(expected.graph) !== stableStringify(approvedEvidence.graph)) ||
      expected.expectedExitCode !== approvedEvidence.expectedExitCode ||
      stableStringify(expected.expectedFindings) !==
        stableStringify(approvedEvidence.expectedFindings) ||
      sha256(evidence.manifestRaw) !== expected.manifestSha256 ||
      sha256(evidence.lockRaw) !== expected.lockSha256 ||
      sha256(evidence.auditRaw) !== expected.auditSha256 ||
      evidence.stderr !== "" ||
      evidence.exitCode !== `${expected.expectedExitCode}\n`
    ) {
      throw new Error(`The retained ${profile} consumer evidence changed or is incomplete`);
    }
    const manifest = JSON.parse(evidence.manifestRaw) as {
      dependencies?: Record<string, string>;
    };
    if (manifest.dependencies?.["@klnap/payload-slug"] !== exception.sourceVersion) {
      throw new Error(`The retained ${profile} consumer does not test the accepted plugin package`);
    }
    const consumerLock = Bun.JSONC.parse(evidence.lockRaw) as {
      packages: Record<string, [string, string, { dependencies?: Record<string, string> }]>;
    };
    const consumerVersion = (name: string): string | undefined => {
      const version = consumerLock.packages[name]?.[0];
      const prefix = `${name}@`;
      return typeof version === "string" && version.startsWith(prefix)
        ? version.slice(prefix.length)
        : undefined;
    };
    const findings = normalizeAuditReport(JSON.parse(evidence.auditRaw) as Record<string, unknown>);
    const findingIds = findings.map((finding) => finding.id).sort();
    const expectedIds = [...expected.expectedFindings].sort();
    if (stableStringify(findingIds) !== stableStringify(expectedIds)) {
      throw new Error(`The retained ${profile} consumer audit findings changed`);
    }
    if (profile === "minimal") {
      if (consumerVersion("npm") !== undefined || consumerVersion("happy-dom") !== undefined) {
        throw new Error("The minimal consumer graph contains unexpected vulnerable tooling");
      }
    } else if (
      consumerVersion("@payloadcms/richtext-lexical") !== "3.94.1" ||
      consumerVersion("@lexical/headless") !== "0.50.0" ||
      consumerLock.packages["@lexical/headless"]?.[2]?.dependencies?.["happy-dom"] !== "^20.9.0" ||
      consumerVersion("happy-dom") !== "20.14.6" ||
      consumerVersion("npm") !== undefined
    ) {
      throw new Error("The Payload/Lexical consumer graph no longer matches approved exposure");
    }
  }

  return highIds;
};

const run = (): void => {
  const activeRelease = process.env.SECURITY_EXCEPTION_RELEASE;
  if (!activeRelease) {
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
  if (!Object.hasOwn(approvedPolicies, activeRelease)) {
    throw new Error("No release-scoped security exception is approved for this workflow release");
  }
  const exceptionPath = resolve(root, `security/exceptions/${activeRelease}.json`);
  if (!existsSync(exceptionPath)) {
    throw new Error("The approved release-scoped security exception record is missing");
  }

  const exception = readJSON<SecurityException>(exceptionPath);
  const inventoryPath = resolve(
    root,
    approvedPolicies[activeRelease as keyof typeof approvedPolicies].inventoryPath,
  );
  const inventory = readJSON<Inventory>(inventoryPath);
  const inventoryRaw = readFileSync(inventoryPath, "utf8");
  const packageManifest = readJSON<{
    name: string;
    version: string;
    devDependencies?: Record<string, string>;
  }>(resolve(root, "package.json"));
  const baselineRaw = readFileSync(resolve(root, exception.auditBaseline.path), "utf8");
  const rawStderr = readFileSync(resolve(root, exception.auditBaseline.rawStderrPath), "utf8");
  const rawExitCode = readFileSync(resolve(root, exception.auditBaseline.rawExitCodePath), "utf8");
  const lockRaw = readFileSync(resolve(root, "bun.lock"), "utf8");
  const consumerEvidence = Object.fromEntries(
    (["minimal", "payloadLexical"] as const).map((profile) => {
      const evidence = exception.consumerEvidence[profile];
      return [
        profile,
        {
          manifestRaw: readFileSync(resolve(root, evidence.manifestPath), "utf8"),
          lockRaw: readFileSync(resolve(root, evidence.lockPath), "utf8"),
          auditRaw: readFileSync(resolve(root, evidence.auditPath), "utf8"),
          stderr: readFileSync(resolve(root, evidence.stderrPath), "utf8"),
          exitCode: readFileSync(resolve(root, evidence.exitCodePath), "utf8"),
        },
      ];
    }),
  ) as ConsumerEvidence;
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
    consumerEvidence,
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
