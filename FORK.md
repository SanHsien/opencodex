# Fork 維護說明

本 repo fork 自 [`lidge-jun/opencodex`](https://github.com/lidge-jun/opencodex)，
沿用 MIT License，保留原作者與貢獻者署名。這是**可管理多個 ChatGPT / Codex 帳號**的那一個 OpenCodex：本機 proxy + dashboard 的 account pool，不是遠端桌面中介，也不是 OpenCode 的改名 fork。

## 為什麼維護 fork

- 在 Windows 11 本機跑 `ocx`：把 Claude、Gemini、Grok、DeepSeek、Ollama 等接到 Codex / Claude Code。
- 使用並審查 **ChatGPT account pool**（多帳號、配額、thread affinity）。
- 本線獨立開發，優先審查上游的安全、Windows 與正確性修正。
- 不當成第二個官方產品站，也不在本 fork 發 `@bitkyc08/opencodex`。

**上游回貢須由維護者在當次對話明確同意。**

## 與上游的差異

| 項目 | 說明 |
|---|---|
| `README.md` | 繁體中文產品說明（主文件）；英文在 `README.en.md` |
| GUI / docs-site 語系 | 只保留英文與繁體中文；其餘語系刪除 |
| `AGENTS.md` 開頭 overlay | 指向本檔；下文仍是上游產品規則 |
| `FORK.md` / `NOTICE.md` / `SKILL.md` / `REVIEW.md` | 本 fork 的維護入口 |
| `docs/fork/` | Windows 開發、上游審查、決策 |
| `tools/dev_check.ps1` | Windows 本機一鍵 fork gate |
| `.github/workflows/fork-maintenance.yml` | fork 文件與連結檢查 |
| `.github/workflows/bun-audit.yml` | 每週查三份 `bun.lock` 的已知漏洞 |
| 上游遙測（`src/telemetry/`、`services/telemetry-collector/`） | 程式碼整份採用，但 fork 建置**預設不詢問、不送出**：`src/telemetry/fork-policy.ts` 的 `forkTelemetryBlocked()` 預設為 `true`，只有 `NODE_ENV=test` 加專用環境變數的測試才放行；MSI 不連結 `telemetry-choice.wxs`。`tests/usage/usage-telemetry-fork-policy.test.ts` 釘住預設（`docs/fork/DECISIONS.md` D1） |
| `.github/workflows/upstream-check.yml` | 每週從上游 stable tag、未合併關閉的 PR 與 platform issue 列出選擇性審查項目。待審時發出警告，資料抓取或列舉失敗仍使 workflow 失敗。基準見 `tools/upstream_baseline.json` |
| 上游 `release.yml` / `deploy-docs.yml` / issue·PR 治理 workflow | 加上只在官方 `lidge-jun/opencodex` 執行的 guard |
| 桌面 app 的接管提示（`ocx resolve` 的 `service-managed`、app 內 `guest_choice.rs`） | 有已註冊的背景服務（Windows 的 `opencodex-proxy` 排程）監管同一個 runtime 時，`ocx resolve --json` 的 `takeover` 回 `blocked`／`service-managed`，app 以訪客附著、不問、不停任何東西；使用者在提示按 **Stay a guest** 會被記住（`guest-choice.json`，依設定目錄與擁有者宣告），不再每次啟動重問。改動檔：`src/cli/resolve.ts`、`desktop/src-tauri/src/{ownership,startup,guest_choice,lib}.rs`、`structure/ops/desktop-supervision.md`、`docs-site/.../guides/desktop-app.md`（en／zh-tw）；理由與重放注意見 [`docs/fork/DECISIONS.md`](docs/fork/DECISIONS.md) 2026-11-11 |
| Windows wrapper 殘留清理 | 停止路徑採 checked stop；殘留清理不終止行程，可讀 wrapper 仍在、行程表不可讀或候選不可讀時回 failed 並留檔，無 wrapper 才具名清檔。WinSW ownership 在刪除前確認（`docs/fork/DECISIONS.md` 2026-11-15 D2） |
| 上游 `ci.yml` | **保留並在本 fork 跑**，這是產品回歸；macOS 與 Linux 專屬 job（Ubuntu 測試分片、macOS 分片／control／widget、docker、npm-global、Linux 桌面打包）已移除，完整測試只留 Windows 14 分片（排程與手動 dispatch） |
| Windows-only 檔案層級移除 | 2026-10-28 起只支援 Windows：`app/`、`docker/`、`Dockerfile`／`compose.yaml`、macOS／Linux 打包與安裝腳本、只在非 Windows 跑的測試與 docs 頁整檔刪除（清單：`tools/fork-hygiene-guards.ts` 的 `REMOVED_DIRECTORIES`／`REMOVED_FILES`／`REMOVED_CI_JOBS`）。**檔案內的平台分支一律保留**（`process.platform === "win32" ? … : …`、POSIX 程式路徑、混合測試檔的 `skipIf`），藉此保留仍用於共用測試的跨平台行為。`release.yml` 原樣保留（官方 repo 專用）。`tests/ci-workflows/fork-hygiene.test.ts` 在被刪路徑／job／非 Windows runner 標籤回來時失敗；同步時的處理見 [`docs/fork/UPSTREAM.md`](docs/fork/UPSTREAM.md) 的「Windows-only 刪除清單」，理由見 [`docs/fork/DECISIONS.md`](docs/fork/DECISIONS.md) |
| `.github/workflows/fork-release-windows.yml` | 只在 `SanHsien/opencodex` 執行：tag（`fork/v*`）或手動觸發，建置未簽章 Windows MSI 並附到本 fork 的 GitHub release；不使用上游簽章／updater 祕鑰 |
| 桌面自動更新 | `tauri.conf.json` 的 `createUpdaterArtifacts` 為 false、`plugins.updater.endpoints` 為空，不會檢查上游 release |
| 更新路徑 | 本 fork 沒有 npm 套件，registry 只會回上游版本，所以 `ocx update`、dashboard 更新工作、版本查詢全部關閉（`src/update/fork-source.mjs`，預設 `selfUpdateAllowed: false`）；release notes 與下載連結一律指向 `SanHsien/opencodex` releases。`tests/ci-workflows/fork-hygiene.test.ts` 擋 `src/update`、launcher、桌面 updater 出現 `lidge-jun/opencodex`，以及任何產品碼連到上游 releases |
| Hangul（韓文）檢查 | 本 fork 只留英文與繁中。檢查 `src/`、`gui/src/`、`gui/classic/src/`、`scripts/`、`desktop/`、`bin/` 內 Git 已追蹤的文字檔，讀取工作樹中的內容，涵蓋尚未暫存的編輯。唯一例外是 `tools/fork-hygiene-guards.ts` 的 `HANGUL_ALLOWLIST`（逐檔、逐行完全比對，用來比對使用者／模型產生的韓文，如 Cursor 工具敘述偵測、prompt-lint 的韓文身分規則）。新增例外必須附理由。allowlist 的行不存在了也會失敗（防過期） |

本 fork 以本機主線的產品行為與維護規則為準，採用的上游修正須記錄來源及驗證。

## 分支與 remote

- `origin/main`：SanHsien 獨立開發主線。上游最後一次整版整合是 `v2.100.3`，來源記於 `tools/upstream_baseline.json` 的 `integrated_tag`／`integrated_through`。
- 上游發版線：以 stable release tag（`vX.Y.Z`）為準。上游已於 2026-11-08 刪除 `main`，遠端 HEAD 為 `dev`（PR 整合線，含尚未發版的 commit，不追蹤）；上游 tag 抓進 `refs/upstream-tags/`，見 [`docs/fork/UPSTREAM.md`](docs/fork/UPSTREAM.md)。
- 本 fork 維持壓縮歷史，與上游沒有共同祖先。個別上游修正依 [審查清冊](docs/fork/UPSTREAM.md) 判讀、適配與驗證。
- 本 fork 的一般修改**直接推 `origin/main`**，不開功能分支、不開維護 PR（維護者 2026-08-22 指示，與其他 repo 一致）。
  只有在需要他人審查、或改動風險高到值得先讓 CI 在 PR 上跑一輪時，才退回 branch → PR → CI → squash merge。
- **合併任何 PR 前必須讀完整 diff**（`gh pr diff <編號>`），包含 Dependabot 開的。CI 綠燈證明的是
  「測試沒紅」，不是「改了什麼、該不該進 main」；核准或合併訊息要寫出讀到什麼、為什麼可接受。
- 不要把 fork-only 的維護差異送到 upstream。上游的 `dev` 整合政策只適用於回貢，不適用本 fork 的日常 PR。

### 開 PR 的硬規則

日常 PR **只能**打進 `SanHsien/opencodex`：

根因是機制不是粗心：`gh` 在 fork clone 的**預設 repo 就是上游**，所以第一件事是把它釘住。

```powershell
gh repo set-default SanHsien/opencodex   # 每個 clone 先跑一次
gh repo set-default --view               # 必須回 SanHsien/opencodex
git remote -v
gh pr create --repo SanHsien/opencodex --base main --head <分支>
```

建完後核對印出的 URL 必須是 `https://github.com/SanHsien/opencodex/pull/...`。
裸跑 `gh pr create`（不加 `--repo`）會打到上游 `lidge-jun/opencodex`——2026-08-22 一天內兩個工具階段
各誤開一次（本 repo 的 `#2373`、另一個 fork 的 `hamanpaul/paulsha-cortex#787`，皆已關閉），禁止再犯。
兩次都是「指令成功了」的錯覺：開錯的 owner 就寫在輸出的 URL 裡。本機另有 `PreToolUse` hook
（Claude Code／Codex／Cursor 三者皆已安裝）攔截沒帶 `--repo SanHsien/...` 的 `gh ... create`。

對上游開 PR 的**唯一例外**：維護者在這次對話明確同意回貢。下列都不是例外：fork、建置開發環境、開 PR、比照其他 repo、合併回 main。

不要 `git push upstream`。審查方式見 [`docs/fork/UPSTREAM.md`](docs/fork/UPSTREAM.md)。

## Fork 發版

新發版只使用 `fork/vX.Y.Z` tag。首個預定版為 `fork/v2.100.15`；安裝檔和產品版本仍是數字 SemVer，例如 `OpenCodex-2.100.15-windows-x64.msi`。Windows Installer 為 X、Y 保留 0–255，Z 為 0–65535。既有 `v2.100.8` 至 `v2.100.14` 與上游同名 tag 內容不同，下載請選本 fork 的 release。

1. 確認本機有完整的 `origin` fork tags，執行 `bun scripts/fork-release-version.ts`。它輸出候選 tag：四個版本來源一致，且本線預備版本高於已用 fork 版號時就沿用，否則從最大的 `fork/v*` 版號加一個 patch。用完 patch 時，先備妥更高的 minor 或 major。
2. 若要前推版本，以 `bun scripts/release-version-sources.ts sync X.Y.Z` 同步四個來源，再跑 `bun scripts/release-version-sources.ts check X.Y.Z` 與發版驗證。在已驗證的 fork 主線提交打對應的 `fork/vX.Y.Z` tag，由 Windows MSI workflow 驗證來源版本及主線 ancestry。
3. 使用者從本 fork 的 GitHub releases 下載新版 MSI 覆蓋安裝。桌面自動更新、`ocx update` 與儀表板版本查詢維持停用。

## 換一台電腦怎麼開發

```powershell
git clone https://github.com/SanHsien/opencodex.git
cd opencodex
bun install --frozen-lockfile
pwsh -NoProfile -File tools\dev_check.ps1
```

完整產品回歸（較久）：

```powershell
bun run typecheck
bun run test
```

只想當使用者跑 proxy、不開發時：到 [本 fork 的 releases](https://github.com/SanHsien/opencodex/releases/latest) 安裝 Windows MSI（本 fork 不發 npm 套件，`ocx update` 已關閉），然後打開 http://localhost:10100 設定 provider 與 ChatGPT 帳號池。

## 相鄰的維護中 repo

opencodex 決定 agent **背後跑哪個 LLM**，不約束 agent 做什麼。約束行為的是另外四個 repo，各治理一層：

| 層 | Repo | 做什麼 |
| --- | --- | --- |
| 派工決策 | [agent-advisor](https://github.com/SanHsien/agent-advisor) | 風險分流路由 `solo`／`delegate`／`audit`／`full` |
| 動作攔截 | [harness-guard](https://github.com/SanHsien/harness-guard) | agent runtime hook，實際攔截危險指令、無證據宣稱、紅燈提交 |
| 產出品質 | [ai-quality-gates](https://github.com/SanHsien/ai-quality-gates) | 覆蓋率、突變測試、圈複雜度、依賴結構、有界 loop policy |
| 交付流程 | [paulsha-cortex](https://github.com/SanHsien/paulsha-cortex) | Candidate → Verify → Independent Review → Delivery → CompletionRecord |

這一節寫在 `FORK.md` 而不是 `README.md`：README 保留給產品與安裝說明。
