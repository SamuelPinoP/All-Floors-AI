export const RELEASES_URL = "https://github.com/SamuelPinoP/All-Floors-AI/releases/latest";
const LATEST_RELEASE_API = "https://api.github.com/repos/SamuelPinoP/All-Floors-AI/releases/latest";

function versionParts(version: string): number[] | null {
  const match = /^v?(\d+)\.(\d+)\.(\d+)(-[0-9A-Za-z.-]+)?$/.exec(version);
  if (!match) return null;
  // A preview comes before the finished version with the same number.
  const parts = [...match.slice(1, 4).map(Number), match[4] ? 0 : 1];
  return parts.every(Number.isSafeInteger) ? parts : null;
}

export function isNewerRelease(latest: string, installed: string): boolean {
  const next = versionParts(latest);
  const current = versionParts(installed);
  if (!next || !current || next[3] === 0) return false; // Only finished versions are offered.
  for (let i = 0; i < next.length; i++) {
    if (next[i] !== current[i]) return next[i] > current[i];
  }
  return false;
}

export async function checkForUpdate(installed: string, signal: AbortSignal): Promise<string | null> {
  try {
    const response = await fetch(LATEST_RELEASE_API, { signal });
    if (!response.ok) return null;
    const release: unknown = await response.json();
    if (!release || typeof release !== "object" || !("tag_name" in release)) return null;
    const tag = release.tag_name;
    return typeof tag === "string" && isNewerRelease(tag, installed) ? tag : null;
  } catch {
    return null;
  }
}
