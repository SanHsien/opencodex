import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  RESOLVE_DEFAULT_PORT,
  RESOLVE_SCHEMA,
  buildResolveJson,
  parseResolveArgs,
  runResolve,
  windowsServiceWrapperPresent,
} from "../../src/cli/resolve";
import type { LiveProxy } from "../../src/server/proxy-liveness";
import type { ConfigDiagnostics } from "../../src/config";
import { repoPath } from "../helpers/repo-root";
import { removeTreeWithRetry } from "../helpers/remove-tree";

const OWNERSHIP_NONE = { kind: "none", revision: 0 } as const;
const OWNERSHIP_OWNED = {
  kind: "owned",
  ownership: { owner: "desktop", installId: "install-a", consentGeneration: 3 },
  revision: 7,
} as const;
const OWNERSHIP_UNKNOWN = { kind: "unknown", reason: "a service state path could not be read" } as const;

const TAKEOVER_SUPPORTED = {
  kind: "supported",
  protocolVersion: 1,
  minimumCliVersion: "2.61.0",
  token: "deadbeef",
} as const;
const TAKEOVER_BLOCKED = {
  kind: "blocked",
  reason: "managing-cli-unsupported",
  detail: "path uses OpenCodex 2.59.0; 2.61.0 or later is required",
  minimumCliVersion: "2.61.0",
} as const;

function fakeLive(overrides: Partial<LiveProxy> = {}): LiveProxy {
  return {
    pid: 4242,
    port: 10110,
    hostname: "127.0.0.1",
    source: "runtime",
    version: "9.9.9",
    ...overrides,
  };
}

describe("parseResolveArgs", () => {
  test("accepts the bare verb and --json, rejects anything else with code 64", () => {
    expect(parseResolveArgs([])).toEqual({ ok: true, args: { json: false } });
    expect(parseResolveArgs(["--json"])).toEqual({ ok: true, args: { json: true } });
    expect(parseResolveArgs(["--json", "--json"])).toEqual({ ok: true, args: { json: true } });
    for (const argv of [["extra"], ["--wait", "5"], ["-"], ["--json", "extra"]]) {
      expect(parseResolveArgs(argv)).toEqual({ ok: false, code: 64 });
    }
  });
});

describe("buildResolveJson", () => {
  test("a live runtime-record proxy answers with its own port and identity", () => {
    const json = buildResolveJson({ port: 12345 }, fakeLive(), "/home/fixture/.opencodex", "1.2.3", OWNERSHIP_OWNED, TAKEOVER_SUPPORTED);
    expect(json).toEqual({
      schema: RESOLVE_SCHEMA,
      cliVersion: "1.2.3",
      configHome: "/home/fixture/.opencodex",
      port: { effective: 10110, configured: 12345, source: "runtime" },
      liveness: {
        status: "live",
        pid: 4242,
        port: 10110,
        hostname: "127.0.0.1",
        source: "runtime",
        version: "9.9.9",
      },
      ownership: OWNERSHIP_OWNED,
      takeover: TAKEOVER_SUPPORTED,
      versionSkew: {
        cliVersion: "1.2.3",
        proxyVersion: "9.9.9",
        skewed: true,
        relation: "proxy-newer",
        warning: expect.stringContaining("1.2.3"),
      },
    });
  });

  test("the skew names the direction, and absence omits the field", () => {
    const live = buildResolveJson({}, fakeLive({ version: "1.2.2" }), "/h", "1.2.3", OWNERSHIP_NONE, TAKEOVER_BLOCKED);
    expect(live.versionSkew?.relation).toBe("cli-newer");
    expect(live.versionSkew?.warning).toContain("the running proxy is older");
    const matching = buildResolveJson({}, fakeLive({ version: "1.2.3" }), "/h", "1.2.3", OWNERSHIP_NONE, TAKEOVER_BLOCKED);
    expect(matching.versionSkew?.relation).toBe("match");
    const unreported = buildResolveJson({}, fakeLive({ version: undefined }), "/h", "1.2.3", OWNERSHIP_NONE, TAKEOVER_BLOCKED);
    expect(unreported.versionSkew?.relation).toBe("unknown");
    expect(buildResolveJson({}, null, "/h", "1.2.3", OWNERSHIP_NONE, TAKEOVER_BLOCKED).versionSkew).toBeUndefined();
  });

  test("without a live proxy the configured port is the effective one", () => {
    const json = buildResolveJson({ port: 12345 }, null, "/home/fixture/.opencodex", "1.2.3", OWNERSHIP_NONE, TAKEOVER_BLOCKED);
    expect(json.port).toEqual({ effective: 12345, configured: 12345, source: "config" });
    expect(json.liveness).toEqual({ status: "absent-proven", pid: null, port: null, source: null });
  });

  test("an absent configured port resolves to the CLI default", () => {
    const json = buildResolveJson({}, null, "/home/fixture/.opencodex", "1.2.3", OWNERSHIP_NONE, TAKEOVER_BLOCKED);
    expect(json.port).toEqual({
      effective: RESOLVE_DEFAULT_PORT,
      configured: RESOLVE_DEFAULT_PORT,
      source: "config",
    });
  });

  test("optional liveness identity fields are omitted, never null-coerced", () => {
    const legacy = fakeLive({ version: undefined, role: undefined, hostname: undefined });
    const json = buildResolveJson({}, legacy, "/h", "1.2.3", OWNERSHIP_NONE, TAKEOVER_BLOCKED);
    expect(json.liveness).toEqual({
      status: "live",
      pid: 4242,
      port: 10110,
      source: "runtime",
    });
  });
});

/** Deterministic ownership seams: the production defaults read the real state directory. */
function ioOwnership(
  ownership: typeof OWNERSHIP_NONE | typeof OWNERSHIP_OWNED | typeof OWNERSHIP_UNKNOWN = OWNERSHIP_NONE,
  managers?: ReturnType<NonNullable<Parameters<typeof runResolve>[1]>["observeManagers"]> ,) {
  return {
    inspectSupervision: () => ({ kind: "none" as const }),
    // Deterministic: the production default looks for the service wrapper in the config home.
    serviceArtifactsPresent: () => false,
    resolveOwnership: () => ownership,
    resolveState: () => ({ kind: "none", revision: 0, needsRepair: false }) as const,
    observeManagers: () => managers ?? ({
      "service-registration": { status: "absent" },
      path: { status: "absent" },
    }) as ReturnType<NonNullable<Parameters<typeof runResolve>[1]>["observeManagers"]>,
  };
}

describe("runResolve", () => {
  test("an unreadable second state read blocks takeover before manager observation", async () => {
    const lines: string[] = [];
    let observed = false;
    const code = await runResolve({ json: true }, {
      configDir: () => "/sandbox",
      readDiagnostics: () => ({ config: { port: 10100 }, source: "file", error: null } as ConfigDiagnostics),
      findLive: async () => fakeLive(),
      cliVersion: () => "2.61.0",
      inspectSupervision: () => ({ kind: "none" }),
      resolveOwnership: () => ({ kind: "none", revision: 0 }),
      resolveState: () => ({ kind: "unknown", reason: "state unreadable" }),
      observeManagers: () => {
        observed = true;
        return {
          "service-registration": { status: "absent" },
          path: { status: "observed", version: "2.61.0", identity: "path-manager" },
        };
      },
      stdout: { log: value => lines.push(value) },
    });
    expect(code).toBe(0);
    expect(JSON.parse(lines[0]!)).toMatchObject({
      ownership: { kind: "none", revision: 0 },
      takeover: { kind: "blocked", reason: "ownership-unknown", detail: "state unreadable" },
    });
    expect(observed).toBe(false);
  });
  test("prints exactly one JSON document and exits 0 for a live proxy", async () => {
    const lines: string[] = [];
    const errors: string[] = [];
    const code = await runResolve({ json: true }, {
      configDir: () => "/home/fixture/.opencodex",
      readDiagnostics: () => ({ config: { port: 12345 }, source: "file", error: null } as ConfigDiagnostics),
      findLive: async () => fakeLive(),
      cliVersion: () => "1.2.3",
      ...ioOwnership(OWNERSHIP_OWNED),
      resolveState: () => ({ kind: "state", state: { ownershipProtocolVersion: 1 } as never, revision: 7, needsRepair: false }),
      observeManagers: () => ({
        "service-registration": { status: "observed", version: "2.61.0", identity: "registered" },
        path: { status: "observed", version: "2.61.0", identity: "path" },
      }),
      stdout: { log: value => lines.push(value) },
      stderr: { error: value => errors.push(value) },
    });
    expect(code).toBe(0);
    expect(errors).toEqual([]);
    expect(lines).toHaveLength(1);
    const document = JSON.parse(lines[0]!);
    expect(document).toMatchObject({
      schema: RESOLVE_SCHEMA,
      cliVersion: "1.2.3",
      configHome: "/home/fixture/.opencodex",
      port: { effective: 10110, configured: 12345, source: "runtime" },
      liveness: {
        status: "live",
        pid: 4242,
        port: 10110,
        hostname: "127.0.0.1",
        source: "runtime",
        version: "9.9.9",
      },
      ownership: OWNERSHIP_OWNED,
    });
    expect(document.takeover).toMatchObject({ kind: "supported", protocolVersion: 1 });
  });

  test("a proven-absent verdict is a successful answer, not a failure", async () => {
    const lines: string[] = [];
    let managerProbes = 0;
    const code = await runResolve({ json: true }, {
      configDir: () => "/h",
      readDiagnostics: () => ({ config: {}, source: "default", error: null } as ConfigDiagnostics),
      findLive: async () => null,
      readRuntime: () => null,
      probeEndpoint: () => "dead",
      cliVersion: () => "1.2.3",
      ...ioOwnership(),
      observeManagers: () => {
        managerProbes++;
        throw new Error("manager version probe must not run without a live runtime");
      },
      stdout: { log: value => lines.push(value) },
    });
    expect(code).toBe(0);
    const parsed = JSON.parse(lines[0]!) as {
      liveness: { status: string }; port: { effective: number };
      takeover: { kind: string; reason: string };
    };
    expect(parsed.liveness.status).toBe("absent-proven");
    expect(parsed.port.effective).toBe(RESOLVE_DEFAULT_PORT);
    expect(parsed.takeover).toMatchObject({ kind: "blocked", reason: "runtime-absent" });
    expect(managerProbes).toBe(0);
  });

  test("accepts async dead probes for every candidate endpoint", async () => {
    const lines: string[] = [];
    const code = await runResolve({ json: true }, {
      configDir: () => "/h",
      readDiagnostics: () => ({ config: {}, source: "default", error: null } as ConfigDiagnostics),
      findLive: async () => null,
      readRuntime: () => ({ port: 10110, hostname: "127.0.0.1" }),
      probeEndpoint: async () => "dead",
      cliVersion: () => "1.2.3",
      ...ioOwnership(),
      stdout: { log: value => lines.push(value) },
    });
    expect(code).toBe(0);
    expect((JSON.parse(lines[0]!) as { liveness: { status: string } }).liveness.status).toBe("absent-proven");
  });

  test("an undecidable probe is unknown, and unknown is never answered as absent", async () => {
    // The launch decision keys on this verdict: a timed-out probe or a listener that
    // withholds /healthz must exit 1 rather than let the caller start a second runtime.
    for (const probeEndpoint of [() => "unknown" as const, () => { throw new Error("spawn unavailable"); }]) {
      const lines: string[] = [];
      const errors: string[] = [];
      const code = await runResolve({ json: true }, {
        configDir: () => "/h",
        readDiagnostics: () => ({ config: {}, source: "default", error: null } as ConfigDiagnostics),
        findLive: async () => null,
        readRuntime: () => null,
        probeEndpoint,
        cliVersion: () => "1.2.3",
        ...ioOwnership(),
        stdout: { log: value => lines.push(value) },
        stderr: { error: value => errors.push(value) },
      });
      expect(code).toBe(1);
      // --json still owes the caller one document on stdout (#8318): a structured refusal.
      expect(lines.map(line => JSON.parse(line))).toEqual([{
        schema: "ocx-resolve/1",
        ok: false,
        reason: "liveness_unknown",
        error: errors[0],
      }]);
      expect(errors.join("\n")).toContain("unknown");
    }
  });

  test("absence requires every endpoint dead, not just the configured one", async () => {
    // The runtime record can point at a live port while the configured port refuses;
    // answering from the configured port alone would shadow-start over the record.
    // Every candidate is probed: an unknown runtime endpoint defeats the proof even when the
    // configured endpoint is dead.
    const seen: string[] = [];
    const code = await runResolve({ json: true }, {
      configDir: () => "/h",
      readDiagnostics: () => ({ config: { port: 10100 }, source: "file", error: null } as ConfigDiagnostics),
      findLive: async () => null,
      readRuntime: () => ({ port: 10110, hostname: "127.0.0.1" }),
      probeEndpoint: endpoint => { seen.push(String(endpoint.port)); return endpoint.port === 10110 ? "unknown" : "dead"; },
      cliVersion: () => "1.2.3",
      ...ioOwnership(),
      stdout: { log: () => {} },
      stderr: { error: () => {} },
    });
    expect(code).toBe(1);
    expect(seen).toContain("10110");
  });

  test("proven absent probes both the runtime record and the configured port", async () => {
    const seen: string[] = [];
    const lines: string[] = [];
    const code = await runResolve({ json: true }, {
      configDir: () => "/h",
      readDiagnostics: () => ({ config: { port: 10100 }, source: "file", error: null } as ConfigDiagnostics),
      findLive: async () => null,
      readRuntime: () => ({ port: 10110, hostname: "127.0.0.1" }),
      probeEndpoint: endpoint => { seen.push(String(endpoint.port)); return "dead"; },
      cliVersion: () => "1.2.3",
      ...ioOwnership(),
      stdout: { log: value => lines.push(value) },
    });
    expect(code).toBe(0);
    expect(seen).toEqual(["10110", "10100"]);
    expect((JSON.parse(lines[0]!) as { liveness: { status: string } }).liveness.status).toBe("absent-proven");
  });

  test("a config read failure exits 1 with a structured failure on stdout", async () => {
    const lines: string[] = [];
    const errors: string[] = [];
    const code = await runResolve({ json: true }, {
      configDir: () => "/h",
      readDiagnostics: () => { throw new Error("config.json is not readable"); },
      findLive: async () => null,
      cliVersion: () => "1.2.3",
      ...ioOwnership(),
      stdout: { log: value => lines.push(value) },
      stderr: { error: value => errors.push(value) },
    });
    expect(code).toBe(1);
    expect(lines.map(line => JSON.parse(line))).toEqual([{ schema: "ocx-resolve/1", ok: false, reason: "config_unreadable", error: errors[0] }]);
    expect(errors.join("\n")).toContain("config.json is not readable");
  });

  test("a discovery failure is a structured refusal under --json and silent on stdout otherwise (#8318)", async () => {
    for (const json of [true, false]) {
      const lines: string[] = [];
      const errors: string[] = [];
      const code = await runResolve({ json }, {
        configDir: () => "/h",
        readDiagnostics: () => ({ config: {}, source: "default", error: null } as ConfigDiagnostics),
        findLive: async () => { throw new Error("pid file unreadable"); },
        cliVersion: () => "1.2.3",
        ...ioOwnership(),
        stdout: { log: value => lines.push(value) },
        stderr: { error: value => errors.push(value) },
      });
      expect(code).toBe(1);
      expect(errors).toEqual(["resolve failed: pid file unreadable"]);
      expect(lines.map(line => JSON.parse(line))).toEqual(json
        ? [{ schema: "ocx-resolve/1", ok: false, reason: "discovery_failed", error: errors[0] }]
        : []);
    }
  });


  test("an invalid config is refused, not repaired to defaults", async () => {
    // loadConfig repairs a broken config to factory defaults; a shell contract must not
    // answer 10100 for a config the operator pointed at another port. The diagnostics
    // surface distinguishes that case (source "fallback") so resolve can exit 1.
    const lines: string[] = [];
    const errors: string[] = [];
    let probed = false;
    const code = await runResolve({ json: true }, {
      configDir: () => "/h",
      readDiagnostics: () => ({ config: {}, source: "fallback", error: "invalid_json" } as ConfigDiagnostics),
      findLive: async () => { probed = true; return null; },
      cliVersion: () => "1.2.3",
      ...ioOwnership(),
      stdout: { log: value => lines.push(value) },
      stderr: { error: value => errors.push(value) },
    });
    expect(code).toBe(1);
    expect(lines.map(line => JSON.parse(line))).toEqual([{ schema: "ocx-resolve/1", ok: false, reason: "config_invalid", error: errors[0] }]);
    expect(errors.join("\n")).toContain("refusing to guess");
    // No liveness probe may run against a guessed port.
    expect(probed).toBe(false);
  });

  test("the production default probes with the ownership-safe budget", () => {
    // Source oracle: the verdict feeds the shell's launch decision, so it borrows the
    // start path's START_OWNERSHIP_LIVENESS budget instead of the 750ms single probe.
    const src = readFileSync(repoPath("src", "cli", "resolve.ts"), "utf8");
    expect(src).toContain("findLiveProxy(START_OWNERSHIP_LIVENESS)");
  });

  test("the default output is two human lines, never JSON", async () => {
    const lines: string[] = [];
    const code = await runResolve({ json: false }, {
      configDir: () => "/home/fixture/.opencodex",
      readDiagnostics: () => ({ config: { port: 12345 }, source: "file", error: null } as ConfigDiagnostics),
      findLive: async () => fakeLive(),
      cliVersion: () => "1.2.3",
      ...ioOwnership(),
      stdout: { log: value => lines.push(value) },
    });
    expect(code).toBe(0);
    // The fifth line is the version-skew warning the same document carries on the wire;
    // a CLI older than the live proxy says so in the operator output too.
    expect(lines).toHaveLength(5);
    expect(lines[0]).toBe("Config home: /home/fixture/.opencodex");
    expect(lines[1]).toContain("Proxy live on port 10110 (PID 4242, 9.9.9)");
    expect(lines[2]).toBe("Owner: none recorded");
    expect(lines[3]).toBe("Takeover: blocked (managing-cli-unobserved: no managing OpenCodex CLI installation was observed)");
    expect(lines[4]).toContain("Version skew: CLI 1.2.3 does not match the running proxy 9.9.9");
    expect(lines.every(line => { try { JSON.parse(line); return false; } catch { return true; } })).toBe(true);
  });

  test("human output for a proven-absent verdict names the effective port", async () => {
    const lines: string[] = [];
    const code = await runResolve({ json: false }, {
      configDir: () => "/h",
      readDiagnostics: () => ({ config: {}, source: "default", error: null } as ConfigDiagnostics),
      findLive: async () => null,
      readRuntime: () => null,
      probeEndpoint: () => "dead",
      cliVersion: () => "1.2.3",
      ...ioOwnership(),
      stdout: { log: value => lines.push(value) },
    });
    expect(code).toBe(0);
    expect(lines[1]).toBe(`No live proxy (absence proven); effective port ${RESOLVE_DEFAULT_PORT} (configured).`);
  });
});

describe("resolve ownership and takeover fields", () => {
  async function resolveWith(io: Parameters<typeof runResolve>[1]) {
    const lines: string[] = [];
    const code = await runResolve({ json: true }, {
      configDir: () => "/h",
      readDiagnostics: () => ({ config: {}, source: "default", error: null } as ConfigDiagnostics),
      findLive: async () => fakeLive(),
      cliVersion: () => "1.2.3",
      stdout: { log: value => lines.push(value) },
      stderr: { error: () => {} },
      ...io,
    });
    return { code, json: JSON.parse(lines[0]!) as { ownership: unknown; takeover: { kind: string; reason?: string } } };
  }

  test("no recorded claim lands as kind none and never blocks the verdict", async () => {
    const { code, json } = await resolveWith(ioOwnership());
    expect(code).toBe(0);
    expect(json.ownership).toEqual(OWNERSHIP_NONE);
    expect(json.takeover.kind).toBe("blocked");
    expect(json.takeover.reason).toBe("managing-cli-unobserved");
  });

  test("a recorded claim is carried through with its revision", async () => {
    const { code, json } = await resolveWith({
      ...ioOwnership(OWNERSHIP_OWNED),
      resolveState: () => ({ kind: "state", state: { ownershipProtocolVersion: 1 } as never, revision: 7, needsRepair: false }),
      observeManagers: () => ({
        "service-registration": { status: "observed", version: "2.61.0", identity: "registered" },
        path: { status: "observed", version: "2.61.0", identity: "path" },
      }),
    });
    expect(code).toBe(0);
    expect(json.ownership).toEqual(OWNERSHIP_OWNED);
    expect(json.takeover).toMatchObject({ kind: "supported", protocolVersion: 1 });
  });

  test("an unreadable claim is unknown on the wire and blocks takeover without failing resolve", async () => {
    const { code, json } = await resolveWith(ioOwnership(OWNERSHIP_UNKNOWN));
    expect(code).toBe(0);
    expect(json.ownership).toEqual(OWNERSHIP_UNKNOWN);
    expect(json.takeover).toMatchObject({
      kind: "blocked",
      reason: "ownership-unknown",
      detail: "a service state path could not be read",
    });
  });

  test("a below-floor managing CLI blocks takeover with the real version", async () => {
    const { code, json } = await resolveWith({
      ...ioOwnership(),
      observeManagers: () => ({
        "service-registration": { status: "absent" },
        path: { status: "observed", version: "2.59.0", identity: "path" },
      }),
    });
    expect(code).toBe(0);
    expect(json.takeover).toMatchObject({ kind: "blocked", reason: "managing-cli-unsupported" });
  });

  test("a managing CLI at or above the floor with no service registration answers supported with a token", async () => {
    const { json } = await resolveWith({
      ...ioOwnership(),
      observeManagers: () => ({
        "service-registration": { status: "absent" },
        path: { status: "observed", version: "2.61.0", identity: "path" },
      }),
    });
    expect(json.takeover).toMatchObject({ kind: "supported", protocolVersion: 1, minimumCliVersion: "2.61.0" });
    expect(typeof (json.takeover as { token?: unknown }).token).toBe("string");
  });

  // A registered background service restarts its runtime on its own schedule, so a takeover
  // would race the supervisor for the port and then ask again on every launch the user
  // declined. The app attaches as a guest instead, which the shell already does for any
  // blocked offer, so no prompt appears and nothing is stopped.
  describe("a registered background service owns the runtime it supervises", () => {
    const REGISTERED = {
      resolveState: () => ({ kind: "state", state: { ownershipProtocolVersion: 1 } as never, revision: 0, needsRepair: false }) as const,
      observeManagers: () => ({
        "service-registration": { status: "observed", version: "2.62.0", identity: "registered" },
        path: { status: "observed", version: "2.61.0", identity: "path" },
      }) as const,
    };
    const OWNED_BY_CLI = {
      kind: "owned",
      ownership: { owner: "cli", installId: "npm-1", consentGeneration: 1 },
      revision: 3,
    } as const;

    test("no recorded claim plus a registration offers no takeover", async () => {
      const { code, json } = await resolveWith({ ...ioOwnership(), ...REGISTERED });
      expect(code).toBe(0);
      expect(json.ownership).toEqual(OWNERSHIP_NONE);
      expect(json.takeover).toMatchObject({ kind: "blocked", reason: "service-managed", minimumCliVersion: "2.61.0" });
      expect((json.takeover as { detail?: string }).detail).toContain("ocx service uninstall");
      expect(json.takeover).not.toHaveProperty("token");
    });

    test("an explicit CLI claim is the same case as no claim", async () => {
      const { json } = await resolveWith({
        ...ioOwnership(),
        resolveOwnership: () => OWNED_BY_CLI,
        ...REGISTERED,
      });
      expect(json.takeover).toMatchObject({ kind: "blocked", reason: "service-managed" });
    });

    test("a desktop claim is not service-managed: the service stands down for it", async () => {
      const { json } = await resolveWith({ ...ioOwnership(OWNERSHIP_OWNED), ...REGISTERED });
      expect(json.takeover).toMatchObject({ kind: "supported", protocolVersion: 1 });
    });

    test("the service wrapper on disk counts even when its install state is gone", async () => {
      // A lost or never-written state record leaves the registration unobservable, but the
      // scheduler wrapper that relaunches the runtime is still there to race the app.
      const withoutState = {
        ...ioOwnership(),
        observeManagers: () => ({
          "service-registration": { status: "absent" },
          path: { status: "observed", version: "2.61.0", identity: "path" },
        }) as const,
      };
      const bare = await resolveWith(withoutState);
      expect(bare.json.takeover).toMatchObject({ kind: "supported" });
      const wrapped = await resolveWith({ ...withoutState, serviceArtifactsPresent: () => true });
      expect(wrapped.json.takeover).toMatchObject({ kind: "blocked", reason: "service-managed" });
      const claimed = await resolveWith({
        ...withoutState,
        resolveOwnership: () => OWNERSHIP_OWNED,
        serviceArtifactsPresent: () => true,
      });
      expect(claimed.json.takeover).toMatchObject({ kind: "supported" });
    });

    test("an unreadable artifact probe is no evidence of a service", async () => {
      const { code, json } = await resolveWith({
        ...ioOwnership(),
        observeManagers: () => ({
          "service-registration": { status: "absent" },
          path: { status: "observed", version: "2.61.0", identity: "path" },
        }) as const,
        serviceArtifactsPresent: () => { throw new Error("EACCES"); },
      });
      expect(code).toBe(0);
      expect(json.takeover).toMatchObject({ kind: "supported" });
    });

    test("an older reason keeps its precedence over the service-managed one", async () => {
      const unsupported = await resolveWith({
        ...ioOwnership(),
        resolveState: REGISTERED.resolveState,
        observeManagers: () => ({
          "service-registration": { status: "observed", version: "2.59.0", identity: "registered" },
          path: { status: "absent" },
        }),
      });
      expect(unsupported.json.takeover).toMatchObject({ kind: "blocked", reason: "managing-cli-unsupported" });
      const legacy = await resolveWith({
        ...ioOwnership(),
        resolveState: () => ({ kind: "state", state: {} as never, revision: 0, needsRepair: false }),
        observeManagers: REGISTERED.observeManagers,
      });
      expect(legacy.json.takeover).toMatchObject({ kind: "blocked", reason: "service-protocol-unsupported" });
    });

    test("the human line names the reason so an operator sees why the app did not ask", async () => {
      const lines: string[] = [];
      await runResolve({ json: false }, {
        configDir: () => "/h",
        readDiagnostics: () => ({ config: {}, source: "default", error: null } as ConfigDiagnostics),
        findLive: async () => fakeLive(),
        cliVersion: () => "1.2.3",
        stdout: { log: value => lines.push(value) },
        stderr: { error: () => {} },
        ...ioOwnership(),
        ...REGISTERED,
      });
      expect(lines.join("\n")).toContain("Takeover: blocked (service-managed:");
    });
  });

  test("a throwing observation is managing-cli-unknown, not an exception", async () => {
    const { code, json } = await resolveWith({
      ...ioOwnership(),
      observeManagers: () => { throw new Error("probe blew up"); },
    });
    expect(code).toBe(0);
    expect(json.takeover).toMatchObject({ kind: "blocked", reason: "managing-cli-unknown", detail: "probe blew up" });
  });
});


describe("the production wrapper probe reads the config home", () => {
  function withHome(populate: (home: string) => void, run: () => void): void {
    const home = mkdtempSync(join(tmpdir(), "ocx-resolve-wrapper-"));
    const previous = process.env.OPENCODEX_HOME;
    try {
      populate(home);
      process.env.OPENCODEX_HOME = home;
      run();
    } finally {
      if (previous === undefined) delete process.env.OPENCODEX_HOME;
      else process.env.OPENCODEX_HOME = previous;
      removeTreeWithRetry(home);
    }
  }

  const writeWrapper = (home: string, file = "opencodex-service.cmd") => {
    mkdirSync(home, { recursive: true });
    writeFileSync(join(home, file), "@echo off");
  };
  const probeIs = (status: "present" | "absent" | "unknown") => () =>
    status === "unknown" ? { status, detail: "schtasks failed" } as const : { status } as const;

  test("an empty home has no wrapper, so the first-time offer is untouched", () => {
    let probed = false;
    withHome(() => {}, () => expect(windowsServiceWrapperPresent(() => { probed = true; return probeIs("present")(); })).toBe(false));
    // No file means no reason to spend a Task Scheduler query on the launch path.
    expect(probed).toBe(false);
  });

  test("either half of the scheduler wrapper pair is the registered service's footprint", () => {
    for (const file of ["opencodex-service.cmd", "opencodex-service-launcher.vbs"]) {
      withHome(
        home => writeWrapper(home, file),
        () => expect(windowsServiceWrapperPresent(probeIs("present"))).toBe(true),
      );
    }
  });

  test("a leftover wrapper with the scheduler task proven absent is not a registration", () => {
    // Residue from a failed or partial uninstall must not become a prompt-less permanent block.
    withHome(home => writeWrapper(home), () => expect(windowsServiceWrapperPresent(probeIs("absent"), () => [])).toBe(false));
  });

  describe("a task deleted by hand while its wrapper loop still runs", () => {
    const wrapperProcess = (home: string, name = "opencodex-service.cmd") => [
      { pid: 4100, parentPid: 1, name: "cmd.exe", commandLine: `cmd.exe /c "${join(home, name)}"` },
      { pid: 4200, parentPid: 1, name: "notepad.exe", commandLine: "notepad.exe notes.txt" },
    ];

    test("a surviving wrapper process keeps the registration even though the task is gone", () => {
      // The loop relaunches `ocx start` on its own, so a takeover would still race it for the port.
      for (const name of ["opencodex-service.cmd", "opencodex-service-launcher.vbs"]) {
        withHome(home => writeWrapper(home), () => {
          const home = process.env.OPENCODEX_HOME!;
          expect(windowsServiceWrapperPresent(probeIs("absent"), () => wrapperProcess(home, name))).toBe(true);
        });
      }
    });

    test("an editor showing the wrapper file is not a wrapper loop", () => {
      withHome(home => writeWrapper(home), () => {
        const home = process.env.OPENCODEX_HOME!;
        const editor = [{ pid: 4700, parentPid: 1, name: "notepad.exe", commandLine: `notepad.exe "${join(home, "opencodex-service.cmd")}"` }];
        expect(windowsServiceWrapperPresent(probeIs("absent"), () => editor)).toBe(false);
      });
    });

    test("unrelated processes leave the files as residue", () => {
      withHome(home => writeWrapper(home), () => {
        const home = process.env.OPENCODEX_HOME!;
        expect(windowsServiceWrapperPresent(probeIs("absent"), () => wrapperProcess(home).slice(1))).toBe(false);
        expect(windowsServiceWrapperPresent(probeIs("absent"), () => [])).toBe(false);
      });
    });

    test("a wscript/cscript/cmd row with no readable command line may be the loop and counts", () => {
      // Another user's or an elevated process reports a null CommandLine to a non-admin query.
      withHome(home => writeWrapper(home), () => {
        for (const name of ["cmd.exe", "wscript.exe", "cscript.exe"]) {
          const hidden = [{ pid: 4300, parentPid: 1, name, commandLine: null }];
          expect(windowsServiceWrapperPresent(probeIs("absent"), () => hidden)).toBe(true);
        }
        const unrelated = [{ pid: 4400, parentPid: 1, name: "explorer.exe", commandLine: null }];
        expect(windowsServiceWrapperPresent(probeIs("absent"), () => unrelated)).toBe(false);
      });
    });

    test("with the runtime pid known only its ancestors count, so an unrelated elevated cmd.exe does not block", () => {
      withHome(home => writeWrapper(home), () => {
        const table = [
          { pid: 4300, parentPid: 1, name: "cmd.exe", commandLine: null },
          { pid: 4500, parentPid: 4300, name: "ocx.exe", commandLine: "ocx.exe start --port 10100" },
          { pid: 4600, parentPid: 1, name: "ocx.exe", commandLine: "ocx.exe start --port 10101" },
        ];
        expect(windowsServiceWrapperPresent(probeIs("absent"), () => table, 4500)).toBe(true);
        expect(windowsServiceWrapperPresent(probeIs("absent"), () => table, 4600)).toBe(false);
        expect(windowsServiceWrapperPresent(probeIs("absent"), () => table, null)).toBe(true);
      });
    });

    test("an unreadable process table is evidence, never proof of residue", () => {
      withHome(home => writeWrapper(home), () => {
        expect(windowsServiceWrapperPresent(probeIs("absent"), () => null)).toBe(true);
        expect(windowsServiceWrapperPresent(probeIs("absent"), () => { throw new Error("powershell"); })).toBe(true);
      });
    });

    test("processes are enumerated only for files with an absent task, so the ordinary launch pays nothing", () => {
      let listed = 0;
      const list = () => { listed++; return []; };
      withHome(() => {}, () => { windowsServiceWrapperPresent(probeIs("absent"), list); });
      withHome(home => writeWrapper(home), () => {
        windowsServiceWrapperPresent(probeIs("present"), list);
        windowsServiceWrapperPresent(probeIs("unknown"), list);
      });
      expect(listed).toBe(0);
      withHome(home => writeWrapper(home), () => { windowsServiceWrapperPresent(probeIs("absent"), list); });
      expect(listed).toBe(1);
    });
  });

  test("a scheduler that cannot be asked leaves the wrapper as evidence, the guest-safe direction", () => {
    withHome(home => writeWrapper(home), () => expect(windowsServiceWrapperPresent(probeIs("unknown"))).toBe(true));
    withHome(home => writeWrapper(home), () => expect(windowsServiceWrapperPresent(() => { throw new Error("spawn"); })).toBe(true));
  });
});

const DESKTOP_SUPERVISION = { kind: "desktop" as const, supervisorPid: 3131, runtimePid: 4242,
  app: "/fixture/opencodex-desktop", proxy: "/fixture/ocx" };

test("resolve projects only public supervision fields and only for live runtimes", () => {
  const json = buildResolveJson({}, fakeLive(), "/h", "1.2.3", OWNERSHIP_NONE, TAKEOVER_BLOCKED, DESKTOP_SUPERVISION);
  expect(json.supervisor).toEqual({ kind: "desktop", supervisorPid: 3131, runtimePid: 4242, app: DESKTOP_SUPERVISION.app });
  expect(buildResolveJson({}, null, "/h", "1.2.3", OWNERSHIP_NONE, TAKEOVER_BLOCKED, DESKTOP_SUPERVISION).supervisor).toBeUndefined();
});

test("resolve binds the probe to live PID and retains exit zero on failure or mismatch", async () => {
  for (const evidence of [DESKTOP_SUPERVISION, { kind: "unknown" as const, reason: "pid-mismatch", desktopSeen: true }, null]) {
    const lines: string[] = [];
    const code = await runResolve({ json: true }, {
      ...ioOwnership(), configDir: () => "/h", cliVersion: () => "1.2.3",
      readDiagnostics: () => ({ config: {}, source: "default", error: null } as ConfigDiagnostics),
      findLive: async () => fakeLive(), stdout: { log: value => lines.push(value) },
      inspectSupervision: input => {
        expect(input?.targetPid).toBe(4242);
        if (!evidence) throw new Error("probe failed");
        return evidence;
      },
    });
    expect(code).toBe(0);
    expect(JSON.parse(lines[0]!).supervisor).toEqual(evidence?.kind === "desktop"
      ? { kind: "desktop", supervisorPid: 3131, runtimePid: 4242, app: DESKTOP_SUPERVISION.app }
      : { kind: "unknown" });
    expect(lines[0]).not.toContain("desktopSeen");
    expect(lines[0]).not.toContain("probe failed");
  }
});

test("resolve human output names the supervisor and absence never probes it", async () => {
  for (const live of [fakeLive(), null]) {
    const lines: string[] = [];
    let probes = 0;
    expect(await runResolve({ json: false }, {
      ...ioOwnership(), configDir: () => "/h", cliVersion: () => "1.2.3",
      readDiagnostics: () => ({ config: {}, source: "default", error: null } as ConfigDiagnostics),
      findLive: async () => live, readRuntime: () => null, probeEndpoint: () => "dead",
      stdout: { log: value => lines.push(value) }, inspectSupervision: () => { probes++; return DESKTOP_SUPERVISION; },
    })).toBe(0);
    expect(probes).toBe(live ? 1 : 0);
    if (live) expect(lines[1]).toContain("supervisor: desktop (pid 3131)");
    else expect(lines.join(" ")).not.toContain("supervisor:");
  }
});
