import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { windowsInstallerVersion } from "../desktop/scripts/windows-installer-config";
import { readVersionSources, versionSourceMismatches } from "./release-version-sources";
import { compareVersions, nextStableRelease } from "./version-line";

const FORK_TAG_PREFIX = "fork/v";

export function nextForkReleaseTag(base: string, tags: readonly string[]): string {
  if (windowsInstallerVersion(base) !== base) {
    throw new Error("The fork release base must be a numeric MSI version");
  }
  const stableTags = tags.filter(tag => tag.startsWith(FORK_TAG_PREFIX)).map(tag => {
    const version = tag.slice(FORK_TAG_PREFIX.length);
    if (windowsInstallerVersion(version) !== version) {
      throw new Error(`Invalid numeric version in fork tag: ${tag}`);
    }
    return version;
  });
  const candidate = stableTags.some(version => compareVersions(version, base) >= 0)
    ? nextStableRelease({ kind: "patch", stableTip: null, stableTags, previewTags: [] })
    : base;
  return FORK_TAG_PREFIX + windowsInstallerVersion(candidate);
}

if (import.meta.main) {
  const root = fileURLToPath(new URL("../", import.meta.url));
  const [source] = readVersionSources(root);
  if (!source?.version) throw new Error("package.json has no release version");
  const mismatches = versionSourceMismatches(root, source.version);
  if (mismatches.length) throw new Error(mismatches.join("\n"));
  const tags = execFileSync("git", ["tag", "--list", "fork/v*"], { cwd: root, encoding: "utf8" });
  console.log(nextForkReleaseTag(source.version, tags.split(/\r?\n/)));
}
