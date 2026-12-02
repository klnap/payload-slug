export function supportsPackageNodeVersion(version: string): boolean {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(version);
  if (!match) return false;

  const [, majorPart, minorPart, patchPart] = match;
  const major = Number(majorPart),
    minor = Number(minorPart),
    patch = Number(patchPart);

  return (
    (major === 22 && (minor > 23 || (minor === 23 && patch >= 5))) ||
    (major === 24 && (minor > 22 || (minor === 22 && patch >= 3))) ||
    major > 26 ||
    (major === 26 && (minor > 13 || (minor === 13 && patch >= 1)))
  );
}
