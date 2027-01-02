# 路線圖

> 本 repo 後續工作的單一真相源。做完一項，就在同一個 commit 刪掉那一列；新工作只加在這裡。
> 現況段的數字是 2026-10-29 依 `main` `12c5057c3882` 查的快照，開工前先重查 GitHub。

## 現況

2026-12 全量上游審查：第 1–7 批（第 1–175 筆）已判定並整合，7 批都在 `main`。2026-12-27 起不再逐批審，只挑安全、Windows 與資料遺失類修正，第 176 筆以後沒有審過；延後條件見[決策清冊](docs/fork/DECISIONS.md#2026-12-full-upstream-review-batch-6)。

2026-12-26 起 CI 只在 Windows 跑；`main` 的 Windows 全量 14 片與 `ci` 在 run 51898713107（`b6245c5b9`）全綠，open 告警 0。

`opencodex` 是 `lidge-jun/opencodex` 的 Windows-only 維護 fork（本機 provider proxy＋ChatGPT／Codex 帳號池），產品基底為上游 `v2.100.3`（fork 版本 2.100.3，2026-11-15 整合）加 fork overlay（`FORK.md`、`tools/upstream_baseline.json`）。自 2026-12-12 起獨立開發，選擇性採用上游修正。最後一次整版整合的依據為分支 `ci/tagdiff-v2.100.3` 在 `9a3cc8dbb` 的 Windows 全量 CI run `43638705529`（14 片）；首輪 run `43617213956` 的五項紅燈與判定見 `docs/fork/UPSTREAM.md` 本輪 CI 後續修正表。上游已無 `main`，`Upstream check` 追 stable tag。D2 剩餘實機驗收見中期表；排程已刪除但仍是已驗明代理祖先的 bound wrapper，可由 uninstall 的 checked stop 停止。
健康（歷史快照）：open PR 0、Dependabot 與 code scanning 告警 0，CodeQL、Fork maintenance、Upstream check 曾於 2026-10-29 查為 success；issues 在 GitHub 上已停用，open issue 數是「未查到」，不是 0。Cross-platform CI 夜間排程（2026-11-07 查）：2026-11-02／03 的修正（job 名單、故障注入、npm 預算）由 2026-11-05 的 schedule run 42130890278 驗收，HEAD `abca9cb0d`，11 個 Windows shard 與 aggregate `ci` 全部 success；隔晚 run 42309802238 只有 `windows 2/11` 的 `cli-start-owner-absence` 逾時（同一 HEAD、前一晚該檔每案例約 1 秒，紅燈時 47.7 秒），判為執行器暫停，補暖機與可讀的子行程界限，判定與再次發生時的讀法見 `docs/fork/DECISIONS.md` 2026-11-07 條目；補丁已由 run 51898713107 驗收。同日（2026-11-07）對 HEAD `2c6d8fa4a` 手動觸發的 run 42376149161 只有 `windows 7/11` 的 `main-quota-provenance` 首案例紅燈（`Expected: true / Received: false`），判為無法重現的暫時性失敗，不是日期相依也不是回歸；只補失敗輸出，判定與再次紅燈的讀法見 `docs/fork/DECISIONS.md` 同日第一條，後續見中期表「`main-quota-provenance` 首案例再次紅燈」。同一 HEAD 的 Upstream check run 42376151305 為 failure：56 筆待審 commit、0 筆待審 closed-unmerged PR、5 筆新 platform issue（#8246、#8260、#8262、#8280、#8281）。2026-11-07 已分類 5 筆 issue（水位 8281）並審完 commit 軸前 49 筆；2026-11-08 以 `v2.97.0..v2.98.0` 全版 tag diff（868 檔，清冊 `docs/fork/upstream-v2.97.0-v2.98.0-files.tsv`）重放 `v2.98.0`（`36aa9e8f7`）的內容：剩下 7 筆 commit 與 8 筆延後項（Messages 錯誤正規化叢集、GUI design system v2、Cargo、Rust 測試）已逐項結案；水位已隨 Windows 全量 CI run 42424520793 推進至 `36aa9e8f7`（`v2.98.0`），5 筆新關閉未合併 PR（#7608、#7619、#8224、#8314、#8315）與 1 筆新 platform issue（#8336，水位推至 8336）已全數分類；`#8181` 由上游 `250ef01` 的採用修掉。與上游「No common ancestor」是 2026-09-27 刻意壓縮歷史的結果，不是缺陷（`FORK.md`「分支與 remote」）。

上游分類（2026-11-15）：`v2.100.2..v2.100.3` 的 170 筆 commit、1684 檔已整合（採用 1247、適配 156、不適用 281、已等價 0），`reviewed_through`／`integrated_through` 推進到 `873ec9b3b`，`reviewed_date` 為 2026-11-15；清冊見 `docs/fork/upstream-v2.100.2-v2.100.3-files.tsv`。PR 清單維持 26 筆，issue 水位維持 8545（`70e0ee262` 判定）；#7771 採 checked stop，#8246、#8318、#8545 保留追蹤。`#8299`、`#8276` 隨本版重新合入；遙測預設關閉與更新閘門保留。
上游分類（2026-11-09）：整合 `v2.98.0..v2.99.0` 完成，`reviewed_through`／`integrated_through` 推進到 `667662903`（`v2.99.0`）、`reviewed_date` 為 2026-11-09；依據是分支 `ci/tagdiff-v2.99.0` 的 Windows 全量 CI（run 42631654245、run 42637255094）全綠，與逐檔清冊 `docs/fork/upstream-v2.98.0-v2.99.0-files.tsv`（410 檔：已等價 1、採用 330、適配 42、不適用 37）。PR 軸 22 → 23 筆（加入 #8252），issue 水位維持 8336。同日把 `Upstream check` 改成追 stable release tag（上游已刪 `main`），判定見 `docs/fork/DECISIONS.md` 2026-11-09。
上游分類（2026-11-06）：整合 `v2.93.0..v2.97.0` 完成，`reviewed_through`／`integrated_through` 推進到 `cab7eb7d0`、`reviewed_date` 為 2026-11-06；依據是分支 `ci/tagdiff-v2.97.0` 的 Windows 全量 CI run 42063145190（2026-11-06）全綠，以及逐檔清冊 `docs/fork/upstream-v2.93.0-v2.97.0-files.tsv`（1980 檔：已等價 76、採用 1556、適配 157、不適用 191）。PR 軸 17 筆 `reviewed_pr_numbers` 不變；issue 水位 8161 → 8181，`#8181`（desktop takeover 在預設 bind 時 hostname 缺欄位造成 `approvalChanged`）判適用但延後，見中期列。判定見 `docs/fork/UPSTREAM.md` 與 `DECISIONS.md`。
獨立整合區段（2026-11-03）：`42549ba1b` 的 Runcrate 目錄資料與英／繁中說明已採用；`f94e95ce5` 的 structural tool turns 已於 2026-11-05 整筆重放（預設關閉的 opt-in 功能，逐檔判定見 `DECISIONS.md`）。產品整合 tag 與 commit scalar 水位保持原值，整版 stable 驗收尚未達標。（2026-11-06 起已併入 v2.97.0 全版整合。）
獨立修正（2026-11-13）：Codex 寫入鎖的 claim-init 暫存檔改以實際父目錄與完整 entry 證據清理，取得鎖前以本機 host 與 processStart 證據保守回收死 PID 殘留，掃描錯誤不阻擋取鎖；聚焦回歸 218 pass、typecheck 與 Windows dev check 通過。既有 symlink 案例受本機 EPERM 限制，test:changed 因與 dev 無 merge-base 未執行；決策見 docs/fork/DECISIONS.md 同日條目。

安全告警：2026-10-31 查 Dependabot 0（#10、#11、#12 已由 `f314d92c5` 修復並關閉）。2026-11-14 整合上游 v2.100.3 新增的 CodeQL 29 筆已於 2026-11-19 逐筆處理：修 5 筆（`js/redos` #647 #648、`js/file-system-race` #645 #656 #662）、dismiss 24 筆；修正推送（`d662b5f6a`）後 CodeQL 重掃把這 5 筆標為 fixed，`code-scanning/alerts?state=open` 為 0；判定與理由見 `docs/fork/DECISIONS.md` 2026-11-19 條目（此前 2026-11-04、2026-11-09 條目同理）。

分類清冊（2026-11-03）：當時的 205 筆分類盤點已被 2026-11-06 的全版 tag 整合取代，逐筆證據改以上述 TSV 與 `docs/fork/UPSTREAM.md`「CI 後續修正」表為準。

`86b72a689` 的 bigint file identity 已擴展到 86 個 caller、`95cfa30ec` 長路徑修正已採用（2026-11-03，基準 `d8b305993199`）；更廣的 caller 測試與 main 比對後無新增失敗，其餘既有失敗見同一審查記錄，逐案證據見 REVIEW.md 2026-11-03 段。

獨立修正（2026-11-03；fork 基準 `06aa61fb01e6`）：已採用 `2f7f1d113` 的 rejected reasoning toggle 清理與 `f4eef7b23` 的 Responses EOF 尾列解析；逐筆 fork 證據見 `docs/fork/UPSTREAM.md`。整版 stable 與其餘逐筆審查仍有缺口，當時水位保持原值，已於 2026-11-06 隨 v2.97.0 整合推進。

持久化相容性（2026-11-03；fork 基準 `c81a0113cbd4`）：舊式 Unix migration journal 的時間比較只容許 numeric／bigint 轉換捨入差，執行中觀察仍嚴格相等；十進位 identity 的降版限制與 history index 一次性重建影響見 `docs/fork/DECISIONS.md` 同日決策。

PR 追蹤（2026-11-03；fork 基準 `13e0f0e453fb`）：以 `reviewed_pr_closed_before = 2026-10-28`（UTC）搭配 PR 水位 8086，截止日後關閉的舊編號 PR 仍回報；已有判定的 17 筆（2026-11-04 加入 #7614、#7618）保留在 `reviewed_pr_numbers`。2026-11-04 實跑 strict：開工時待審 PR 2 筆（#7614、#7618）、新 platform issue 1 筆（#8161），皆已分類、254 筆待審 commit，exit 1；沒有截斷或未檢查的 PR 軸。PR／issue 分類仍由中期分類列追蹤。

獨立修正（2026-11-05；fork 基準 `6f7bfbe46999`）：已採用 `c7f3928a2` 的 Windows 原子寫入 ACL timeout 復原與 `d42b9b1b2` 的 Responses CR／LF／CRLF 分隔解析。逐檔判定與驗收見 `docs/fork/UPSTREAM.md`、`DECISIONS.md` 及 `REVIEW.md` 同日節；當時 integrated／reviewed 水位保持原值。

獨立修正（2026-11-05；fork 基準 `688b04a0e3a0`）：`d9e0c057881` 的 additional_tools／回放權限隔離已逐檔適配，判定見 `docs/fork/DECISIONS.md`、`UPSTREAM.md` 同日節。當時其餘 defer 項保留，integrated／reviewed 水位不變。

2027-01-02，說明網站將 `js-yaml` 從 4.3.2 修補至 4.3.3，處理 [GHSA-2xrw-5p2q-h55j](https://github.com/advisories/GHSA-2xrw-5p2q-h55j)。僅更新 `docs-site/bun.lock` 中這一項套件，保留原本的相容範圍。

2027-01-02，CI 在 `gui/bun.lock` 發現四項 `ws` 警示。依原範圍將 8.23.0 更新到 8.23.4，完成 GUI 建置及三份鎖檔稽核。

## 近期：可以直接動手

GUI 負載回歸已連過三輪。安裝程式別名問題的重現條件移至中期，詳見 [REVIEW.md](REVIEW.md)。

## 中期：等條件成立再做

| 項目 | 觸發條件 | 驗收方式 | 建議執行者 | 證據 |
| --- | --- | --- | --- | --- |
| Windows 原生安裝程式復原後的 junction 別名探測 | 同一回合再現 `config` 已復原但 `probe(alias)` 拒絕，或有同症狀的 CI 紀錄 | 保留原始路徑與別名兩次探測的狀態及時序，先區分 ACL、別名解析與復原鎖競態。不加重試。 | 維護者 | [2026-12-28 複驗](REVIEW.md) 正常與高負載均未重現，原 run `44840597638` |
| 觀察 Windows 服務 ACL hardening 逾時 | 2026-11-16 在 `v2.100.7` 仍出現：`service install` 失敗於 `/remove:g`（`elapsedMs` 8083、`budgetMs` 8072），`service stop` 失敗於 `/remove:g`（`elapsedMs` 581、`budgetMs` 424）；兩次都發生在 Codex 執行中、ensure 剛拉起代理且 Codex 沙箱把 `CodexSandboxUsers` ACE 加回設定目錄根時，移除 ACE 並先 `ocx stop` 後 install 成功。30 秒共用預算在最後一步前已用掉 22–29.5 秒，表示前面每一步都慢到 7–10 秒，但只有失敗那一步有紀錄。量測重現不出來：999 項假樹（含檔案占用、2000 項）三步 icacls 整串 ≤1 秒；repo 的 `hardenSecretDir` 在同一假樹 4 行程並行與邊寫新檔邊 harden 共 966 次 0 失敗、最長 1.4 秒；真實設定目錄根（446 項、代理執行中）20 次 0 失敗、最長 0.6 秒、ACL 前後相同；子行程被外部終止時 `Bun.spawnSync` 回報 `exitedDueToTimeout:false`，不會變成 ETIMEDOUT。模擬沙箱同時對整棵樹寫 ACE、假樹 harden 期間啟動真正的 Codex 沙箱，也都沒有變慢 2026-11-16 以 `v2.100.8` 在同樣條件（ACE 在、Codex 執行中、ensure 拉起代理）連跑 26 次 install／stop，ACL 逾時 0 次；期間沒有出現 `codex-windows-sandbox-setup.exe`，先前 ACE 被加回時正好有新 Codex 觸發 sandbox-setup，推測要與它同時才會撞到（未證實）。觸發條件改為：自然再發生一次 | 再發生時取 `aclFailure.timeline`（`2.100.8` 起自動附上）與當下的 icacls／codex／sandbox-setup 行程，依時間線找出變慢的步驟與同時發生的事再修正。不為了重現而刪 Codex 沙箱快取；不以合規跳過或增加預算代替根因調查 | 艦隊維運長 | `docs/fork/DECISIONS.md` 2026-11-16 撤回決策與「ACL 失敗診斷加上整條時間線」；`REVIEW.md` 同日回註 |
| 上游 #8697：loopback 未監聽連接埠逾時時，服務啟動被擁有權檢查拒絕 | 上游合入修正，或維護者機器的 `ocx service start` 出現同症狀（`observeProxyLiveness` 回 `unknown`／`findCrossHomeOwnerDetailed` 回 `indeterminate`、排程反覆重啟；2026-11-16 實測未監聽連接埠立即 `ECONNREFUSED`，目前未觸發） | 採用上游修正或依其方向實作：unknown 時在同一位址與連接埠做有時限的獨佔 bind，成功才判定沒有擁有者，bind 失敗或有擁有者證據仍拒絕；測試涵蓋逾時＋bind 成功、bind 失敗、有監聽者三案 | 艦隊規劃長 | `docs/fork/UPSTREAM.md` 2026-11-16 #8697 |
| 清理 2026-11-15 留下的 `catalog-backup-*.json` | 設定目錄有 241 個 `catalog-backup-<路徑雜湊>.json`（約 180 MB），239 個寫於 2026-11-15 18:57–19:20，對應當時 codex shim 遞迴產生的大量不同 catalog 路徑（`10c8bfa79` 已修遞迴） | 確認哪些雜湊對應的 catalog 路徑已不存在，判斷是否該由程式清掉沒有對應 catalog 的備份；加上限或清理前，先確認沒有讀取端仍依賴舊備份 | 艦隊維運長 | `src/codex/catalog/parsing.ts` `catalogBackupPathFor` |
| MSI 升級例外路徑實機驗收 | 下次發 fork release 或維護者遇到其中一種情況：舊版 `ocx service stop` 失敗、舊執行檔缺失、`/qn REINSTALL=ALL REINSTALLMODE=amus`、MSI 回 3010、升級前沒有排程或排程停用 | 停止失敗或舊執行檔缺失時升級仍繼續且不自動重新開機；3010 由人工重開後確認版本；沒有排程或排程停用時升級後不啟動；解除安裝不留恢復動作；結果記入 REVIEW.md | 維護者 | 一般 major upgrade（`/qn REBOOT=ReallySuppress`）與 D2 第 3–5 項已於 2026-11-16 在 `v2.100.7` 通過，見 `REVIEW.md` 同日回註 |
| 釐清 responses-state-spill 的 751 個項目 | 維護者機器觀察到 spill 目錄累積 751 個項目 | 以 `ocx doctor` 的 spill 報告與檔案 metadata 區分有效引用、15 分鐘內檔案、過期孤兒及清理失敗，對照首次載入與每 60 秒清理；只在確認清理缺陷後修正，不直接刪除有效 state | 維護者 | `src/responses/state.ts`、`src/responses/spill-store.ts`；`docs/fork/DECISIONS.md` 2026-11-15「阻斷 Codex shim 遞迴」決策 |
| Windows 14 片 shard 的餘裕偏薄 | 正常全量 CI 任一片逼近或超過 30 分鐘 | 依 job log 更新權重並檢查負載；若仍超時，再決定調整片數或 batch 預算，不放寬斷言；下一次正常全量 CI 記錄最長片 | 艦隊維運長 | run `43638705529` 最長 4/14 為 28.8 分鐘，餘裕約 1.2 分鐘；3258 檔權重已刷新，刷新後耗時由下一次正常 run 觀察 |
| `/responses/compact` 也剝除 canonical 不支援的參數 | 使用者回報 compact 呼叫收到 400「Unsupported parameter」（`metadata`、`max_output_tokens`、`safety_identifier` 等） | `src/server/responses/compact.ts` 組 `compactBody` 時改走 `stripUnsupportedForwardParams`；先寫帶這些欄位的 compact 測試確認舊碼原樣轉送 | Claude Sonnet | `src/server/responses/compact.ts:994` 只拿掉 `reasoning`（2026-11-15 對照 `v2.100.3`，仍保留追蹤，`550d0d669` 只加格式檢查、沒有剝除參數；原 `:956-974`）；上游 `67bdeb03a` 也沒處理 compact（2026-11-05 審查） |
| 選擇性審查上游修正 | 下一批（第 176 筆起），或收到安全通報 | 依序逐筆記錄上游 SHA、PR、fork 證據與重查條件。整合第 2 批後，依第 56 筆條件核對搜尋續段終止碼。採用項跑聚焦回歸及 fork gate | 維護者 | `docs/fork/UPSTREAM.md`、`docs/fork/DECISIONS.md` 第 6 批 |
| 處理 Windows 以本機 Tailscale IP 當 `hostname` 時 Desktop 不啟動 runtime（上游 `#8318`） | 上游出修正，或在 Windows 以自己的 Tailscale IP 當 `hostname` 遇到 Desktop 不啟動 | 先在該主機量 refused 延遲；再決定把 refused 與逾時分開（refused 視為 dead）或讓探測預算可設定，且不破壞 `resolve` 的「unknown 不當 absent」契約（#5004）；`resolve`、`proxy-liveness` 相關測試全過 | Claude Opus | `docs/fork/UPSTREAM.md` 2026-11-08 issue 軸；`src/cli/resolve.ts`、`src/server/proxy-liveness.ts`（v2.100.3 仍未針對本題修復；行號：`MAX_PROBE_TIMEOUT_MS` :145、`DEFAULT_PROBE_TIMEOUT_MS` :164、refused 判定 :377-384、基礎逾時 :453）；上游 `0c3fd3fbb` 已帶入，但回報者量到調 `OCX_PROBE_TIMEOUT_MS` 不影響耗時，不能認定已修（`docs/fork/UPSTREAM.md` 2026-11-14（續）） |
| 釐清只在合併程序失敗的測試 | `bun test` 把多個測試檔放同一程序時，下列案例失敗而單檔通過：`tests/clients/client-link-connect.test.ts` 的「cancellation during catalog download …」、`tests/adapters`／`tests/providers/kiro/kiro-adapter.test.ts` 的「an account with no stored Kiro metadata never borrows …」、`tests/server/anthropic2-management.test.ts:109`（審查者回報，本輪未獨立重現）。另有 `client-link-connect`「link disconnect restores the prior catalog …」在乾淨基底 `fa81b4d4f` 與移植後各 3 次中 2 次同樣以 `Config mutation already in progress`／`EBUSY` 失敗，屬既有不穩 | 逐檔以專案實際的分片方式（`bun scripts/test.ts`）跑，確認是跨檔環境殘留還是真實缺陷；既有不穩的那一案找出鎖未釋放的原因（`Config mutation already in progress` 後 `EBUSY` 的暫存樹），不放寬逾時 | Claude Sonnet | `REVIEW.md` 2026-11-07 節 C 與合併程序清單（清單不完整） |
| 處理新出現的安全告警 | 查詢出現 open 項目：`gh api "repos/SanHsien/opencodex/dependabot/alerts?state=open"`、`gh api "repos/SanHsien/opencodex/code-scanning/alerts?state=open"` | 逐筆修正或附可在程式碼驗證的理由 dismiss，不批量關閉；對照 `docs/fork/DECISIONS.md` 2026-10-28 與 2026-11-04 條目（CodeQL 對「lstat→open→fstat 身分比對」寫法的重複標記已判 false positive；新告警先查 fd 上是否有身分比對或 O_EXCL）；兩個查詢 state=open 皆無輸出；Cargo.lock 項目由維護者逐筆確認 | Claude Opus | `docs/fork/DECISIONS.md:702-710`；`.github/dependabot.yml` 的 `fleet-waiver: security_fixes` 註解 |
| 重新評估 `fork-release-windows.yml` 是否改鎖 Bun 版本 | 上游對 `#7207`（防毒誤判 bun）得出「Bun 1.4.4 本身被誤判」的結論 | 在 `docs/fork/DECISIONS.md` 新增決定；若改鎖，`fork-release-windows.yml` 以該版 Bun 在 Windows 建出 MSI 並通過 `dev_check.ps1` | Claude Opus | `docs/fork/DECISIONS.md:629`（決定三）；`.github/workflows/fork-release-windows.yml` |
| 停用夜間排程 | 夜間 `Cross-platform CI` 改測 main 之後仍連續紅燈，且失敗原因與本 fork 無關（`docs/fork/DECISIONS.md` 決定四已記此觸發條件） | `ci.yml` 的 `schedule` 在本 fork 不再執行；`DECISIONS.md` 記停用理由與重新啟用條件；下一輪 Actions 沒有新的 schedule 紅燈 | Claude Sonnet | `docs/fork/DECISIONS.md:631`；`.github/workflows/ci.yml:415-430` |
| app 內提供重新詢問入口（「Stay a guest」記住後，不必刪檔就能重新被詢問） | 目前只能刪 `%APPDATA%\com.opencodex.desktop\guest-choice.json`（已寫進 docs-site 的 desktop-app 頁，en／zh-tw）；刪檔會一次忘記所有代理的選擇。觸發：有使用者回報刪檔不便，或要在設定頁重設時 | 設定頁或系統匣有一個操作，清除本家目錄的記住選擇；清除後下次啟動再次詢問。`guest_choice::forget` 補測試，desktop-app 頁的復原段同步改寫 | fork 維護者（Rust 與 GUI 兩處都要動） | 2026-11-12 獨立覆核 M2（`b94d6ac61..08927752d`）：使用者文件已先寫出刪檔復原法；本列是刪檔之外的 app 內入口 |
| 重新評估 fork 的遙測預設（目前預設關閉、不詢問、不送出） | 維護者要讓 fork 版本參與上游統計，或 fork 有自己的 collector 與可負責的資料處理方式 | 在 `docs/fork/DECISIONS.md` 新增決定；若改成開啟：`src/telemetry/fork-policy.ts` 的 `forkTelemetryBlocked()` 預設改掉、`desktop/src-tauri/tauri.conf.json` 連結 wix fragment（`componentGroupRefs`／`fragmentPaths`）、`tests/usage/usage-telemetry-fork-policy.test.ts` 與 `tests/clients/desktop-telemetry-installer.test.ts` 的 fork 斷言一起改，`guides/telemetry.md`（en、zh-tw）與 `FORK.md` 差異表同步；若有自己的 collector，上游 collector URL 是寫死常數，要先決定如何改 | Claude Opus | `docs/fork/DECISIONS.md` 2026-11-14（續）決定三；`src/telemetry/fork-policy.ts` |
| `codex-launcher-diagnostics.test.ts:105` 在 CI 偶發回 `systemNamespace` 而不是 `systemNamespaceWritable` | 該案例再次在 Windows CI 失敗（`expect(namespaceReason).toBe("systemNamespaceWritable")` 收到 `systemNamespace`）。已知一次：`main` 的 run 43571594696 shard 6，重跑即綠，沒有改程式碼，原因未查 | 先在失敗的 job log 讀 ProgramData 目錄的建立狀態與 `codexLaunchSystemNamespaceIsSafe` 的判斷順序，區分「目錄尚未存在」與「存在但可寫」兩個競態（`existing` 迴圈的兩輪都要看）；找出原因再改，不放寬斷言、不加重試 | Claude Sonnet | `tests/codex-integration/codex-launcher-diagnostics.test.ts:105`；run 43571594696（shard 6 紅，重跑綠）；run `43638705529` 對應檔案通過，保留再次失敗時的條件追蹤 |

## 刻意不做

| 不做什麼 | 理由 | 什麼情況下重新考慮 |
| --- | --- | --- |
| 推送、PR 或 issue 到上游 `lidge-jun/opencodex`；在本 fork 發 npm 套件或部署 docs-site | fork-only 維護差異不回貢；日常 PR 只能打 `SanHsien/opencodex`（`FORK.md` 開 PR 的硬規則） | 維護者在當次對話明確同意回貢某個上游 bug 修正 |
| 改寫或接回上游歷史、建立 ancestry bridge、對 fork 做 `git merge upstream/main` | 壓縮歷史是 2026-10-06 維護者確認的決定；與上游沒有共同祖先是已知事實，上游修正依個案審查（`FORK.md`「分支與 remote」） | 維護者明確撤銷該決定 |
| 恢復 macOS／Linux 專屬檔案與 CI，或為它們維護平台分支以外的支援 | 2026-10-28 起只支援 Windows，檔案層級移除並由 `tests/ci-workflows/fork-hygiene.test.ts` 擋回歸（`FORK.md` 差異表） | 維護者改為需要其他平台 |
| 啟用桌面自動更新、`ocx update` 或指向上游 release 的更新路徑 | fork 沒有 npm 套件，registry 只會回上游版本；MSI 未簽署且 updater `endpoints` 為空（`FORK.md` 差異表） | fork 取得簽章憑證與自己的更新通道 |

## 維護方式

fork：直接推 `main`，不開分支與 PR（`FORK.md`）。上游每週一由 `Upstream check` 檢查，紅燈就走上面的分類或整合；整合只在上游出新 stable 時做一次，不跟 dev／preview。Dependabot 只追蹤 workflow 的 actions pin，安全告警逐筆處理。
