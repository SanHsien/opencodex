import { describe, expect, spyOn, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { checkDocument, iterDocuments } from "../../tools/check-links";
import {
  findHangulViolations,
  findNonWindowsRunners,
  findRemovedCiJobs,
  findRemovedPaths,
  findUpstreamUpdateRefs,
  HANGUL_ALLOWLIST,
  HANGUL_ROOTS,
  listTextFiles,
  listTrackedTextFiles,
  readTextOrUndefined,
  readTextOrUndefinedAsync,
  REMOVED_CI_JOBS,
  REMOVED_DIRECTORIES,
  REMOVED_FILES,
  UPDATE_PATH_ROOTS,
  UPSTREAM_RELEASE_REF,
  UPSTREAM_REPO,
} from "../../tools/fork-hygiene-guards";
import {
  collectNewCommits,
  collectUnmergedPullRequests,
  fetchUpstream,
  filterUnmergedPullRequests,
  loadBaseline,
  newestStableTagAbove,
  PULL_REQUEST_LIST_LIMIT,
  renderIssueSection,
  renderMarkdown,
  UpstreamCheckError,
  renderPullRequestSection,
  runGit,
  sortStableTags,
  upstreamSlug,
} from "../../tools/check-upstream-updates";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const NEWLINE = String.fromCharCode(10);
const OFFICIAL_REPO_GUARD = "github.repository == 'lidge-jun/opencodex'";
const FORK_OWNED_WORKFLOWS = new Set([
  "bun-audit.yml",
  "fork-maintenance.yml",
  "upstream-check.yml",
  "codeql.yml",
  "fork-release-windows.yml",
]);
const KEEP_RUNNING_UPSTREAM_WORKFLOWS = new Set([
  "ci.yml",
  "react-doctor.yml",
  "catalog-async-contracts.yml",
  "issue-quality-tests.yml",
]);

describe("fork maintainer files", () => {
  test("fork package excludes ocx-child release digests that authorize upstream downloads", async () => {
    expect(existsSync(join(ROOT, "native/ocx-child/SHA256SUMS"))).toBe(false);
    const { files } = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
    expect(files).not.toContain("native/ocx-child/SHA256SUMS");
  });
  test("required overlay files exist", () => {
    const required = [
      "FORK.md",
      "NOTICE.md",
      "SKILL.md",
      "REVIEW.md",
      "SECURITY.md",
      "AGENTS.md",
      "README.md",
      "LICENSE",
      "docs/fork/UPSTREAM.md",
      "docs/fork/DECISIONS.md",
      "docs/fork/DEVELOPMENT.md",
      "tools/dev_check.ps1",
      "tools/check-upstream-updates.ts",
      "tools/check-links.ts",
      "tools/upstream_baseline.json",
    ];
    const missing = required.filter((rel) => !existsSync(join(ROOT, rel)));
    expect(missing).toEqual([]);
  });

  test("README is Traditional Chinese; English lives in README.en.md", async () => {
    const agents = await Bun.file(join(ROOT, "AGENTS.md")).text();
    const fork = await Bun.file(join(ROOT, "FORK.md")).text();
    const readme = await Bun.file(join(ROOT, "README.md")).text();
    const readmeEn = await Bun.file(join(ROOT, "README.en.md")).text();

    expect(agents).toContain("SanHsien 維護型 fork overlay");
    expect(fork).toContain("繁體中文產品說明");
    expect(fork).toContain("gh pr create --repo SanHsien/opencodex");
    expect(fork).toContain("唯一例外");
    expect(readme).toContain("ChatGPT 帳號池");
    expect(readmeEn).toContain("ChatGPT account pool");
    expect(existsSync(join(ROOT, "README.en.md"))).toBe(true);
    expect(existsSync(join(ROOT, "README.zh-Hant.md"))).toBe(false);
  });

  test("gitignore covers generated reports", async () => {
    const gitignore = await Bun.file(join(ROOT, ".gitignore")).text();
    expect(gitignore).toContain("upstream-review-report.md");
  });
});

describe("upstream workflow isolation", () => {
  test("non-fork workflows that must not run here have the official-repo guard", async () => {
    const workflows = join(ROOT, ".github", "workflows");
    const glob = new Bun.Glob("*.yml");
    let scanned = 0;
    for await (const name of glob.scan({ cwd: workflows })) {
      if (FORK_OWNED_WORKFLOWS.has(name) || KEEP_RUNNING_UPSTREAM_WORKFLOWS.has(name)) {
        continue;
      }
      scanned += 1;
      const text = await Bun.file(join(workflows, name)).text();
      expect(text.includes(OFFICIAL_REPO_GUARD)).toBe(true);
    }
    expect(scanned).toBeGreaterThanOrEqual(8);
  });

  test("product CI and fork-owned workflows stay enabled on this fork", async () => {
    const ci = await Bun.file(join(ROOT, ".github/workflows/ci.yml")).text();
    expect(ci).not.toContain(OFFICIAL_REPO_GUARD);

    for (const name of FORK_OWNED_WORKFLOWS) {
      const text = await Bun.file(join(ROOT, ".github/workflows", name)).text();
      expect(text.includes(OFFICIAL_REPO_GUARD)).toBe(false);
    }
  });

  test("nightly dev-resolution step does not swallow gh errors with 2>/dev/null", async () => {
    const ci = await Bun.file(join(ROOT, ".github/workflows/ci.yml")).text();
    const nightlyBlock = ci.slice(
      ci.indexOf("id: nightly"),
      ci.indexOf("test-changed:"),
    );
    expect(nightlyBlock).not.toContain("2>/dev/null || true");
    expect(nightlyBlock).toContain("HTTP (404|422)|404");
  });
});

describe("fork release workflow", () => {
  test("refuses a tag that is not an ancestor of origin/main and keeps a read-only token", async () => {
    const text = (await Bun.file(join(ROOT, ".github/workflows/fork-release-windows.yml")).text()).replaceAll("\r\n", "\n");
    expect(text).toContain('tags: ["fork/v*"]');
    expect(text).toContain('[[ ! "$TAG" =~ ^fork/v');
    expect(text).toContain('RELEASE_VERSION=${BASH_REMATCH[1]}');
    const guard = text.slice(
      text.indexOf("- name: Refuse a tag that is not a fork commit"),
      text.indexOf("- name: Setup project Bun"),
    );
    expect(guard).toContain("FORK.md");
    expect(guard).toContain("tools/upstream_baseline.json");
    expect(guard).toContain("git merge-base --is-ancestor HEAD refs/remotes/origin/main");
    expect(guard).toContain("::error::");
    // The ancestry check needs history, so the checkout must not be the default depth-1 clone.
    const checkout = text.slice(text.indexOf("- name: Checkout tag"), text.indexOf("- name: Refuse a tag"));
    expect(checkout).toContain("fetch-depth: 0");
    expect(checkout).toContain("persist-credentials: false");
    // Permissions stay read-only for the build job; only publish may write.
    expect(text).toMatch(/\npermissions:\n  contents: read\n/);
    const msiJob = text.slice(text.indexOf("\n  msi:"), text.indexOf("\n  publish:"));
    expect(msiJob).not.toContain("permissions:");
    expect(text.match(/contents: write/g)?.length).toBe(1);
  });
});

describe("fork markdown links", () => {
  test("check-links scans overlay docs and not README", () => {
    const rels = iterDocuments().map((path) =>
      relative(ROOT, path).replaceAll("\\", "/"),
    );
    expect(rels).toContain("FORK.md");
    expect(rels).toContain("docs/fork/UPSTREAM.md");
    expect(rels).not.toContain("README.md");
  });

  test("check-links rejects a path outside the repo", () => {
    const dir = mkdtempSync(join(tmpdir(), "opencodex-fork-links-"));
    const doc = join(dir, "note.md");
    // TEMP can be inside the worktree in a sandbox. Target its parent explicitly.
    const outside = relative(dir, dirname(ROOT)).replaceAll("\\", "/");
    writeFileSync(doc, `[here](${outside})\n`, "utf8");
    const problems = checkDocument(doc);
    expect(problems.some((item) => item.includes("逃出"))).toBe(true);
  });

  test("maintainer markdown links resolve", () => {
    const failures: string[] = [];
    for (const path of iterDocuments()) {
      for (const problem of checkDocument(path)) {
        failures.push(`${path}: ${problem}`);
      }
    }
    expect(failures).toEqual([]);
  });
});

describe("upstream checker", () => {
  test("baseline file is valid and complete", () => {
    const baseline = loadBaseline();
    expect(baseline.repo.endsWith("opencodex.git")).toBe(true);
    // Upstream deleted `main` on 2026-11-08 and the fork reviews stable releases, so the
    // checker follows stable tags (DECISIONS 2026-11-09). A fetch of `+refs/heads/main` would fail.
    expect(baseline.track).toBe("stable-tags");
    expect(baseline.integrated_tag).toMatch(/^v\d+\.\d+\.\d+$/);
    expect(baseline.reviewed_through).toHaveLength(40);
    // Not a frozen value: this date moves every time the upstream review runs, and
    // pinning it turns a completed review into a red test. What matters is that it
    // is a real ISO date and that the decisions record carries it -- the test below
    // checks the second half.
    expect(baseline.reviewed_date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  test("workflow warns on triage candidates and propagates checker failures", async () => {
    const workflow = await Bun.file(
      join(ROOT, ".github/workflows/upstream-check.yml"),
    ).text();
    expect(workflow).toContain("schedule:");
    expect(workflow).toContain("cron:");
    expect(workflow).toContain("workflow_dispatch:");
    expect(workflow).toContain("tools/check-upstream-updates.ts --github-output");
    expect(workflow).toContain("steps.upstream.outputs.needs_attention == 'true'");
    expect(workflow).toContain("::warning::");
    expect(workflow).toContain("fetch-depth: 0");
    expect(workflow).not.toContain("--strict");
    expect(workflow).not.toContain("continue-on-error");
  });

  test("the pull request axis asks for the ones that never arrive", () => {
    // The fork's reason for skipping pull requests was that upstream's work
    // arrives through releases on `main`. That holds for merged ones only: a
    // pull request closed without merging never becomes a commit, so it never
    // arrives — and `reviewed_pr_through` sat in the baseline with nothing
    // reading it while that whole class went unwatched.
    const baseline = {
      repo: "https://github.com/example/product.git",
      branch: "main",
      reviewed_through: "a".repeat(40),
      reviewed_date: "2026-08-29",
      reviewed_pr_through: 9,
    };

    const section = renderPullRequestSection(baseline, [
      { number: 11, title: "declined upstream", labels: [] },
    ]).join(NEWLINE);

    expect(section).toContain("closed without merging");
    expect(section).toContain("#11");
    expect(section).toContain("reviewed_pr_numbers");
  });

  test("ticket fields stay inside one Markdown table cell", () => {
    const baseline = {
      repo: "https://github.com/example/product.git",
      branch: "main",
      reviewed_through: "a".repeat(40),
      reviewed_date: "2026-08-29",
      reviewed_pr_through: 9,
      reviewed_issue_through: 9,
    };

    const ticket = {
      number: 10,
      title: "left \\| right\nnext\u2028tail",
      labels: ["needs|review"],
    };
    const expectedRow = "| #10 | needs\\|review | left \\\\\\| right next tail |";

    expect(renderPullRequestSection(baseline, [ticket])).toContain(expectedRow);
    expect(renderIssueSection(baseline, [ticket])).toContain(expectedRow);
  });

  test("an unavailable gh reports not-checked, never an empty result", () => {
    // "Not checked" and "nothing to review" look identical in a green report,
    // and only one of them is true.
    const baseline = {
      repo: "https://github.com/example/product.git",
      branch: "main",
      reviewed_through: "a".repeat(40),
      reviewed_date: "2026-08-29",
      reviewed_pr_through: 9,
    };

    const section = renderPullRequestSection(baseline, undefined).join(NEWLINE);

    expect(section).toContain("Not checked");
  });

  test("a truncated pull request list returns undefined and indicates truncation", () => {
    const baseline = {
      repo: "https://github.com/example/product.git",
      branch: "main",
      reviewed_through: "a".repeat(40),
      reviewed_date: "2026-08-29",
      reviewed_pr_through: 500,
    };

    // Any full result may omit older PRs that closed after the legacy snapshot.
    const fullPage = Array.from({ length: PULL_REQUEST_LIST_LIMIT }, (_, index) => ({
      number: 501 + index,
      title: `PR #${501 + index}`,
      mergedAt: null,
      labels: [],
    }));

    let message = "";
    const result = collectUnmergedPullRequests(baseline, fullPage, (msg) => {
      message = msg;
    });

    expect(result).toBeUndefined();
    expect(message).toContain("truncated");

    let filterMessage = "";
    const filterResult = filterUnmergedPullRequests(fullPage, {}, PULL_REQUEST_LIST_LIMIT, (msg) => {
      filterMessage = msg;
    });
    expect(filterResult).toBeUndefined();
    expect(filterMessage).toContain("truncated");

    const section = renderPullRequestSection(baseline, undefined, message).join(NEWLINE);
    expect(section).toContain("Not checked");
    expect(section).toContain("truncated");
  });

  test("a PR open at the old watermark is reported when it later closes unmerged", () => {
    const baseline = {
      repo: "https://github.com/example/product.git", branch: "main",
      reviewed_through: "a".repeat(40), reviewed_date: "2026-08-29",
      reviewed_pr_through: 500, reviewed_pr_closed_before: "2026-08-29", reviewed_pr_numbers: [501],
    };
    expect(collectUnmergedPullRequests(baseline, [])).toEqual([]);
    baseline.reviewed_pr_through = 600;
    const closed = [
      { number: 499, title: "closed later", closedAt: "2026-08-30T00:00:00Z", mergedAt: null },
      { number: 498, title: "closed before cutoff", closedAt: "2026-08-28T23:59:59Z", mergedAt: null },
      { number: 497, title: "closed on cutoff", closedAt: "2026-08-29T00:00:00Z", mergedAt: null },
      { number: 501, title: "already triaged", mergedAt: null },
      { number: 502, title: "merged", mergedAt: "2026-08-30T00:00:00Z" },
      { number: 601, title: "new closed PR", mergedAt: null },
    ];
    expect(collectUnmergedPullRequests(baseline, closed)?.map(pr => pr.number)).toEqual([497, 499, 601]);
    const { reviewed_pr_numbers, ...withoutList } = baseline;
    expect(collectUnmergedPullRequests(withoutList, closed)?.map(pr => pr.number)).toEqual([497, 499, 501, 601]);
    const { reviewed_pr_closed_before, ...legacy } = withoutList;
    expect(collectUnmergedPullRequests(legacy, closed)?.map(pr => pr.number)).toEqual([601]);
    baseline.reviewed_pr_numbers.push(497, 499, 601);
    expect(collectUnmergedPullRequests(baseline, closed)).toEqual([]);
  });

  test("a full page cannot prove coverage even below the legacy watermark", () => {
    let message = "";
    const baseline = {
      repo: "https://github.com/example/product.git", branch: "main",
      reviewed_through: "a".repeat(40), reviewed_date: "2026-08-29",
      reviewed_pr_through: PULL_REQUEST_LIST_LIMIT + 1,
    };
    const page = Array.from({ length: PULL_REQUEST_LIST_LIMIT }, (_, index) => ({
      number: index + 1, title: "closed", mergedAt: null,
    }));
    expect(collectUnmergedPullRequests(baseline, page, msg => { message = msg; })).toBeUndefined();
    expect(message).toContain("truncated");
  });

  test("the shipped baseline bounds PR enumeration instead of permanently returning not-checked", () => {
    const baseline = loadBaseline();
    expect(baseline.reviewed_pr_closed_before).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(typeof baseline.reviewed_issue_through).toBe("number");
    const recent = [{ number: (baseline.reviewed_pr_through ?? 0) + 1, title: "recent",
      closedAt: `${baseline.reviewed_pr_closed_before}T00:00:00Z`, mergedAt: null }];
    const historical = Array.from({ length: PULL_REQUEST_LIST_LIMIT + 1 }, (_, i) => ({
      number: i + 1, title: "historical", closedAt: "2000-01-01T00:00:00Z", mergedAt: null,
    }));
    let query: string[] = [];
    const spawn = spyOn(Bun, "spawnSync").mockImplementation(((args: string[]) => {
      query = args;
      const search = args[args.indexOf("--search") + 1];
      const limit = Number(args[args.indexOf("--limit") + 1]);
      const rows = search.includes(`closed:>=${baseline.reviewed_pr_closed_before}`)
        ? recent : [...recent, ...historical];
      return { exitCode: 0, stdout: Buffer.from(JSON.stringify(rows.slice(0, limit))) };
    }) as typeof Bun.spawnSync);
    let result;
    try {
      result = collectUnmergedPullRequests(baseline, undefined, () => {});
    } finally {
      spawn.mockRestore();
    }
    expect(query[query.indexOf("--search") + 1]).toBe(`is:unmerged closed:>=${baseline.reviewed_pr_closed_before}`);
    expect(query[query.indexOf("--json") + 1].split(",")).toContain("closedAt");
    expect(Number(query[query.indexOf("--limit") + 1])).toBeGreaterThan(recent.length);
    expect(result?.map(pr => pr.number)).toEqual(recent.map(pr => pr.number));
  });

  test("renderMarkdown reports no new commits", () => {
    const baseline = {
      repo: "https://example.invalid/upstream.git",
      branch: "main",
      reviewed_through: "a".repeat(40),
      reviewed_date: "2026-08-22",
    };
    const report = renderMarkdown(baseline, []);
    expect(report).toContain("No new upstream commits");
  });

  test("renderMarkdown surfaces check failure", () => {
    const baseline = {
      repo: "https://example.invalid/upstream.git",
      branch: "main",
      reviewed_through: "a".repeat(40),
      reviewed_date: "2026-08-22",
    };
    const report = renderMarkdown(baseline, [], "git fetch failed");
    expect(report).toContain("Check failed");
    expect(report).toContain("git fetch failed");
  });

  test("cutoff validation rejects invalid dates and accepts legacy baselines", () => {
    mkdirSync(join(ROOT, ".tmp"), { recursive: true });
    const dir = mkdtempSync(join(ROOT, ".tmp", "upstream-baseline-"));
    try {
      const file = join(dir, "baseline.json");
      const { reviewed_pr_closed_before, reviewed_pr_numbers, ...legacy } = loadBaseline();
      writeFileSync(file, JSON.stringify(legacy));
      expect(loadBaseline(file)).toEqual(legacy);
      for (const cutoff of ["2026-02-30", "2026-10-28T00:00:00Z", "", 42]) {
        writeFileSync(file, JSON.stringify({ ...legacy, reviewed_pr_closed_before: cutoff }));
        expect(() => loadBaseline(file)).toThrow("reviewed_pr_closed_before");
      }
      for (const numbers of [[0], [-1], [1.5], "499"]) {
        writeFileSync(file, JSON.stringify({ ...legacy, reviewed_pr_numbers: numbers }));
        expect(() => loadBaseline(file)).toThrow("reviewed_pr_numbers");
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("stable tag order is numeric and never counts a pre-release", () => {
    const tags = ["v2.99.0", "v2.100.0", "v2.100.0-preview.20261201", "v2.98.0", "v2.99.0-preview.20261108", "v2.99.1", "latest"];
    expect(sortStableTags(tags)).toEqual(["v2.98.0", "v2.99.0", "v2.99.1", "v2.100.0"]);
    // Lexicographic order would put v2.100.0 below v2.99.0 and silently stop reporting releases.
    expect(newestStableTagAbove(tags, "v2.99.0")).toBe("v2.100.0");
    expect(newestStableTagAbove(tags, "v2.100.0")).toBeUndefined();
    expect(newestStableTagAbove(["v2.100.0-preview.1"], "v2.99.0")).toBeUndefined();
  });

  test("baseline validation: stable-tags needs a stable integrated_tag, branch mode needs a branch", () => {
    mkdirSync(join(ROOT, ".tmp"), { recursive: true });
    const dir = mkdtempSync(join(ROOT, ".tmp", "upstream-baseline-"));
    try {
      const file = join(dir, "baseline.json");
      const base = { repo: "https://example.invalid/u.git", reviewed_through: "a".repeat(40), reviewed_date: "2026-11-09" };
      writeFileSync(file, JSON.stringify({ ...base, track: "stable-tags" }));
      expect(() => loadBaseline(file)).toThrow("integrated_tag");
      writeFileSync(file, JSON.stringify({ ...base, track: "stable-tags", integrated_tag: "v2.99.0-preview.1" }));
      expect(() => loadBaseline(file)).toThrow("integrated_tag");
      writeFileSync(file, JSON.stringify({ ...base, track: "stable-tags", integrated_tag: "v2.99.0" }));
      expect(loadBaseline(file).track).toBe("stable-tags");
      writeFileSync(file, JSON.stringify(base));
      expect(() => loadBaseline(file)).toThrow("branch");
      writeFileSync(file, JSON.stringify({ ...base, branch: "main" }));
      expect(loadBaseline(file).branch).toBe("main");
      writeFileSync(file, JSON.stringify({ ...base, track: "tags", branch: "main" }));
      expect(() => loadBaseline(file)).toThrow("track");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("stable-tags tracking works against an upstream with no main branch", () => {
    // The 2026-11-08 situation: upstream HEAD is `dev`, releases exist only as tags (the
    // release commit is an ours-merge, so it is not reachable from `dev`), and the old
    // `+refs/heads/main` fetch fails. The checker must still say what is new, and must say
    // "nothing" only when no stable tag is above the integrated one.
    mkdirSync(join(ROOT, ".tmp"), { recursive: true });
    const dir = mkdtempSync(join(ROOT, ".tmp", "upstream-tags-"));
    const git = (cwd: string, ...args: string[]) => {
      const result = Bun.spawnSync(
        ["git", "-c", "user.name=t", "-c", `user.email=${["t", "example.invalid"].join("@")}`, "-c", "commit.gpgsign=false", "-c", "init.defaultBranch=dev", ...args],
        { cwd, stdout: "pipe", stderr: "pipe" },
      );
      if (result.exitCode !== 0) throw new Error(`git ${args.join(" ")}: ${new TextDecoder().decode(result.stderr)}`);
      return new TextDecoder().decode(result.stdout).trim();
    };
    try {
      const upstream = join(dir, "upstream");
      const fork = join(dir, "fork");
      mkdirSync(upstream); mkdirSync(fork);
      git(upstream, "init", "--quiet");
      const commit = (message: string) => { git(upstream, "commit", "--quiet", "--allow-empty", "-m", message); return git(upstream, "rev-parse", "HEAD"); };
      const first = commit("release 1.0.0");
      git(upstream, "tag", "v1.0.0");
      const second = commit("feature after 1.0.0");
      git(upstream, "tag", "v1.1.0-preview.1");
      const third = commit("release 1.1.0");
      git(upstream, "tag", "v1.1.0");
      git(upstream, "tag", "v1.0.10", first);
      git(fork, "init", "--quiet");
      expect(git(upstream, "branch", "--list", "main")).toBe("");

      const baseline = {
        repo: upstream,
        track: "stable-tags" as const,
        integrated_tag: "v1.0.10",
        reviewed_through: first,
        reviewed_date: "2026-11-09",
      };
      // A newer stable tag exists: the report lists exactly the commits it adds.
      const ref = fetchUpstream(baseline, fork);
      expect(ref).toEndWith("/tags/v1.1.0");
      expect(collectNewCommits(baseline, fork, ref).map(item => item.sha)).toEqual([second, third]);
      // Local ref names must not shadow real tags.
      expect(runGit(["tag", "--list"], fork)).toBe("");

      // Integrated up to the newest stable tag: nothing to review, even though a pre-release
      // and a lower-numbered tag exist.
      const caught = { ...baseline, integrated_tag: "v1.1.0", reviewed_through: third };
      const quietRef = fetchUpstream(caught, fork);
      expect(collectNewCommits(caught, fork, quietRef)).toEqual([]);
      expect(renderMarkdown(caught, [])).toContain("stable release tags above `v1.1.0`");

      // A tag upstream deletes must not linger locally: a stale v1.1.0 would keep winning as
      // "newest" after a retracted release. Only the checker's own namespace is pruned.
      git(upstream, "tag", "-d", "v1.1.0");
      git(fork, "tag", "local-only-tag", first);
      const afterDelete = fetchUpstream(baseline, fork);
      const remaining = runGit(["for-each-ref", "--format=%(refname)", "refs/upstream-check/tags"], fork).split("\n");
      expect(remaining).not.toContain("refs/upstream-check/tags/v1.1.0");
      expect(remaining).toContain("refs/upstream-check/tags/v1.1.0-preview.1");
      expect(afterDelete).toBe(first);
      expect(collectNewCommits(baseline, fork, afterDelete)).toEqual([]);
      expect(runGit(["tag", "--list"], fork).trim()).toBe("local-only-tag");
      git(upstream, "tag", "v1.1.0", third);

      // Branch mode keeps working for a repository that still has the branch.
      const legacy = { repo: upstream, branch: "dev", reviewed_through: first, reviewed_date: "2026-11-09" };
      expect(collectNewCommits(legacy, fork, fetchUpstream(legacy, fork)).map(item => item.sha)).toEqual([second, third]);

      // A fetch that finds no stable tag at all is an error, never "nothing to review".
      const empty = join(dir, "empty");
      mkdirSync(empty);
      git(empty, "init", "--quiet");
      git(empty, "commit", "--quiet", "--allow-empty", "-m", "x");
      git(empty, "tag", "v9.0.0-preview.1");
      const fresh = join(dir, "fresh");
      mkdirSync(fresh);
      git(fresh, "init", "--quiet");
      expect(() => fetchUpstream({ ...baseline, repo: empty }, fresh)).toThrow(UpstreamCheckError);
    } finally {
      // Windows can still hold git's pack files for a moment after the last child exits (EBUSY).
      rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    }
    // Six git processes on a cold Windows runner exceed Bun's default 5 s.
  }, 60_000);

  test("loadBaseline rejects a missing file", () => {
    expect(() => loadBaseline(join(ROOT, "tools", "nope.json"))).toThrow(
      UpstreamCheckError,
    );
  });

  test("issue triage watermark is recorded", () => {
    // Without it every weekly run re-asks about the same upstream issues, and a
    // check that asks a question already answered stops being read.
    const baseline = loadBaseline();
    expect(typeof baseline.reviewed_issue_through).toBe("number");
    expect(baseline.reviewed_issue_through!).toBeGreaterThan(0);
  });

  test("upstreamSlug reads owner/name from the clone URL", () => {
    // The SSH form is assembled rather than written out: `privacy:scan` reads a
    // literal `user@host` as an email address and fails the gate, and silencing
    // that scanner to keep one test string readable is the wrong trade.
    const sshUrl = ["git", "github.com:lidge-jun/opencodex"].join("@");

    expect(upstreamSlug("https://github.com/lidge-jun/opencodex.git")).toBe("lidge-jun/opencodex");
    expect(upstreamSlug(sshUrl)).toBe("lidge-jun/opencodex");
    expect(upstreamSlug("https://example.invalid/thing.git")).toBeUndefined();
  });

  test("an unavailable gh reads as 'not checked', never as 'nothing to review'", () => {
    const baseline = loadBaseline();
    const unchecked = renderIssueSection(baseline, undefined).join(NEWLINE);
    const empty = renderIssueSection(baseline, []).join(NEWLINE);
    expect(unchecked).toContain("Not checked");
    expect(unchecked).not.toContain("No new");
    expect(empty).toContain("No new");
  });

  test("only issues above the watermark are listed, with the number to bump", () => {
    const baseline = loadBaseline();
    const section = renderIssueSection(baseline, [
      { number: 9001, title: "[Bug][Windows]: something | with a pipe", labels: ["bug", "platform"] },
    ]).join(NEWLINE);
    expect(section).toContain(`Triaged through \`#${baseline.reviewed_issue_through}\``);
    expect(section).toContain("#9001");
    expect(section).toContain("with a pipe");
    expect(section).toContain("reviewed_issue_through");
  });

  test("baseline matches the decisions record", async () => {
    const decisions = await Bun.file(join(ROOT, "docs/fork/DECISIONS.md")).text();
    const upstream = await Bun.file(join(ROOT, "docs/fork/UPSTREAM.md")).text();
    const baseline = loadBaseline();
    expect(decisions).toContain(baseline.reviewed_date);
    expect(upstream).toContain(baseline.reviewed_through);
  });
});

// Whole-tree scans take <1 s alone but >5 s (the default) inside a parallel full-suite batch.
const TREE_SCAN_TIMEOUT_MS = 60_000;

describe("fork Hangul hygiene", () => {
  const read = (file: string) => readTextOrUndefinedAsync(ROOT, file);

  test("product code outside the allowlist contains no Hangul", async () => {
    const files = listTrackedTextFiles(ROOT, HANGUL_ROOTS);
    expect(files.length).toBeGreaterThan(1000);
    expect(await findHangulViolations(files, read)).toEqual([]);
 }, TREE_SCAN_TIMEOUT_MS);

  test("tracks product text and ignores untracked worktree content", async () => {
    const dir = mkdtempSync(join(ROOT, "src", ".hangul-hygiene-"));
    try {
      const untracked = join(dir, ".codex-wt", "other", "src", "sample.txt");
      mkdirSync(dirname(untracked), { recursive: true });
      writeFileSync(untracked, "\uD55C\uAE00", "utf8");
      const rel = relative(ROOT, untracked).replaceAll("\\", "/");
      const tracked = HANGUL_ALLOWLIST[0].file;
      const files = listTrackedTextFiles(ROOT, ["src"]);
      expect(files).toContain(tracked);
      expect(files).not.toContain(rel);
      // Drop the exemptions for this real tracked file to exercise the full read and detection path.
      const problems = await findHangulViolations(files.filter(file => file === tracked || file === rel), read, []);
      expect(problems.length).toBeGreaterThan(0);
      expect(problems.every(problem => problem.startsWith(`${tracked}:`))).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("the guard fails on a Korean UI string and on a stale allowlist line", async () => {
    const sample = new Map([
      ["src/cli/sample.ts", 'console.log("설정을 적용했습니다");'],
      ["src/adapters/cursor/envelope-echo.ts", "// nothing Korean left"],
    ]);
    const problems = await findHangulViolations([...sample.keys()], file => sample.get(file));
    expect(problems.some(p => p.startsWith("src/cli/sample.ts:1:"))).toBe(true);
    expect(problems.some(p => p.includes("stale allowlist line"))).toBe(true);
  });

  test("every allowlisted file keeps a reason and FORK.md documents the rule", async () => {
    for (const entry of HANGUL_ALLOWLIST) {
      expect(entry.reason.length).toBeGreaterThan(20);
      expect(existsSync(join(ROOT, entry.file))).toBe(true);
    }
    const fork = await Bun.file(join(ROOT, "FORK.md")).text();
    expect(fork).toContain("tools/fork-hygiene-guards.ts");
    expect(fork).toContain("Hangul");
  });
});

describe("fork update paths never reach upstream", () => {
  const read = (file: string) => readTextOrUndefined(ROOT, file);
  const expandFiles = () => {
    const out: string[] = [];
    for (const entry of UPDATE_PATH_ROOTS) {
      const full = join(ROOT, entry);
      if (!existsSync(full)) continue;
      if (statSync(full).isFile()) out.push(entry);
      else out.push(...listTextFiles(ROOT, [entry]));
    }
    return out;
  };

  test("runtime update surfaces (src/update, launcher, desktop updater) name no upstream repo", () => {
    const files = expandFiles();
    expect(files.length).toBeGreaterThan(20);
    expect(findUpstreamUpdateRefs(files, read, UPSTREAM_REPO)).toEqual([]);
 }, TREE_SCAN_TIMEOUT_MS);

  test("no product code links or calls upstream releases", () => {
    const files = listTextFiles(ROOT, ["src", "gui/src", "gui/classic/src", "bin", "desktop/ui", "desktop/src-tauri/src", "desktop/scripts"]);
    expect(findUpstreamUpdateRefs(files, read, UPSTREAM_RELEASE_REF)).toEqual([]);
 }, TREE_SCAN_TIMEOUT_MS);

  test("the guard fails on an upstream releases link", () => {
    const sample = new Map([
      ["src/update/x.ts", 'const URL = "https://github.com/lidge-jun/opencodex/releases/latest";'],
      ["gui/src/y.tsx", '<a href="https://api.github.com/repos/lidge-jun/opencodex/releases/latest" />'],
    ]);
    expect(findUpstreamUpdateRefs([...sample.keys()], f => sample.get(f), UPSTREAM_REPO)).toHaveLength(2);
    expect(findUpstreamUpdateRefs([...sample.keys()], f => sample.get(f), UPSTREAM_RELEASE_REF)).toHaveLength(2);
  });

  test("the desktop updater stays disabled and the fork policy gate ships closed", async () => {
    const conf = JSON.parse(await Bun.file(join(ROOT, "desktop/src-tauri/tauri.conf.json")).text());
    expect(conf.plugins.updater.endpoints).toEqual([]);
    expect(conf.bundle.createUpdaterArtifacts).toBe(false);
    const source = await Bun.file(join(ROOT, "src/update/fork-source.mjs")).text();
    // The only opener is test-only: NODE_ENV=test AND the suite's env var (behaviour pinned in
    // tests/update/fork-update-policy.test.ts).
    expect(source).toContain('selfUpdateAllowed: process.env.NODE_ENV === "test" && process.env[FORK_TEST_REGISTRY_UPDATE_ENV] === "1"');
    expect(source).toContain("https://github.com/${FORK_REPO}/releases/latest");
    expect(source).toContain('FORK_REPO = "SanHsien/opencodex"');
  });
});

/**
 * Windows-only at file level (docs/fork/DECISIONS.md, 2026-10-28). The macOS/Linux-only files,
 * directories and CI jobs were deleted whole so that an upstream sync replays the deletion list
 * and nothing returns. In-file platform branches of shared modules are intentionally untouched.
 */
describe("removed macOS/Linux-only files and CI stay removed", () => {
  const workflowsDir = join(ROOT, ".github", "workflows");
  const CR = String.fromCharCode(13);
  const workflowTexts = () => new Map(
    readdirSync(workflowsDir).filter(name => name.endsWith(".yml"))
      .map(name => [name, readFileSync(join(workflowsDir, name), "utf8").replaceAll(CR, "")] as const),
  );

  test("none of the removed paths exists in the tree", () => {
    const problems = findRemovedPaths(path => existsSync(join(ROOT, path)), directory => listTextFiles(ROOT, [directory]));
    expect(problems).toEqual([]);
    expect(REMOVED_FILES.length).toBeGreaterThan(50);
    expect(REMOVED_DIRECTORIES).toEqual(["app", "docker"]);
  });

  test("none of the removed CI jobs is back in a workflow that stays", () => {
    const jobsOf = (workflow: string) => {
      const file = join(workflowsDir, workflow);
      if (!existsSync(file)) return undefined;
      const parsed = Bun.YAML.parse(readFileSync(file, "utf8")) as { jobs?: Record<string, unknown> };
      return Object.keys(parsed.jobs ?? {});
    };
    expect(findRemovedCiJobs(jobsOf)).toEqual([]);
    expect(Object.keys(REMOVED_CI_JOBS).length).toBeGreaterThan(0);
  });

  test("no workflow except upstream-only release.yml names a macOS or Linux gate runner", () => {
    expect(findNonWindowsRunners(workflowTexts())).toEqual([]);
  });

  test("the guards fail on a deliberately re-added sample", () => {
    const present = new Set(["scripts/install.sh", "app", "Dockerfile"]);
    const paths = findRemovedPaths(path => present.has(path), () => ["app/Package.swift"]);
    expect(paths).toHaveLength(3);
    expect(paths.join(NEWLINE)).toContain("scripts/install.sh: removed macOS/Linux-only file is back");
    expect(paths.join(NEWLINE)).toContain("app/: removed macOS/Linux-only directory is back");

    const jobs = findRemovedCiJobs(workflow => workflow === "ci.yml" ? ["gates", "platform-macos", "docker-smoke"] : undefined);
    expect(jobs).toHaveLength(2);
    expect(jobs.join(NEWLINE)).toContain("`platform-macos`");

    const lines = (...rows: string[]) => rows.join(NEWLINE) + NEWLINE;
    const runners = findNonWindowsRunners(new Map([
      ["ci.yml", lines("jobs:", "  x:", "    # runs-on: macos-latest is only a comment", "    runs-on: macos-latest")],
      ["desktop-installed-gate.yml", lines("    runs-on: [self-hosted, opencodex-gate-linux]")],
      ["release.yml", lines("    runs-on: macos-latest")],
    ]));
    expect(runners).toHaveLength(2);
    expect(runners.join(NEWLINE)).toContain("ci.yml:4");
    expect(runners.join(NEWLINE)).toContain("opencodex-gate-linux");
  });
});
