export declare const releaseToolchainException: {
  expiresAt: string;
  npm: string;
  tar: string;
  advisories: string[];
};

export declare function evaluateReleaseToolchainAudit(input: {
  now: number;
  npmVersion: string;
  tarVersion: string;
  audit: { vulnerabilities?: Record<string, { via?: unknown[] }> };
}): { exceptionApplies: boolean; approved: string[]; failures: string[]; reported: string[] };
