import { describe, expect, test } from "bun:test";
import { windowsInstallerVersion } from "../../desktop/scripts/windows-installer-config";
import { nextForkReleaseTag } from "../../scripts/fork-release-version";
import { readVersionSources } from "../../scripts/release-version-sources";
import { compareVersions, devReleaseVersion } from "../../scripts/version-line";
import { repoRoot } from "../helpers/repo-root";

describe("release version line", () => {
  test("starts the fork tag namespace with a numeric MSI upgrade from the last legacy release", () => {
    const tag = nextForkReleaseTag("2.100.15", ["v2.100.14", "v2.100.15", "v2.100.22", "v9.0.0"]);
    expect(tag).toBe("fork/v2.100.15");
    const version = windowsInstallerVersion(tag.slice("fork/v".length));
    expect(version).toBe("2.100.15");
    expect(compareVersions(version, "2.100.14")).toBeGreaterThan(0);
  });

  test("advances only the fork release line and respects a higher planned version", () => {
    const tags = ["fork/v2.100.9", "fork/v2.100.19", "v9.0.0"];
    expect(nextForkReleaseTag("2.100.15", tags)).toBe("fork/v2.100.20");
    expect(nextForkReleaseTag("2.101.0", tags)).toBe("fork/v2.101.0");
    expect(() => nextForkReleaseTag("2.100.15", ["fork/v2.100.65535"])).toThrow("MSI numeric limits");
    expect(() => nextForkReleaseTag("2.100.15", ["fork/v2.100.16-preview.1"])).toThrow("Invalid numeric version");
  });

  test("the committed base is plain and consistent across all four sources", () => {
    const sources = readVersionSources(repoRoot());
    expect(sources).toHaveLength(4);
    const base = sources[0]?.version;
    expect(base).toMatch(/^\d+\.\d+\.\d+$/);
    expect(sources.map(source => source.version)).toEqual([base, base, base, base]);
  });

  test("a published stable can equal or exceed the committed base without a dev bump", () => {
    const base = "2.100.0";
    const stable = devReleaseVersion({ base, stableTags: ["v2.100.0"], previewTags: [], channel: "latest" });
    const preview = devReleaseVersion({ base, stableTags: ["v2.100.1"], previewTags: [], channel: "preview", stamp: "20261108" });
    expect(stable).toBe("2.100.1");
    expect(preview).toBe("2.100.2-preview.20261108.1");
    expect(compareVersions(preview, "2.100.1")).toBeGreaterThan(0);
  });
});
