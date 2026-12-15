---
title: 路由設定
description: 預設供應商選擇、模型解析順序、combo 別名、目標排序與 effort 預設值。
---

路由將客戶端送出的模型 id 轉為一個具體的供應商與上游模型。

## 頂層路由欄位

| 欄位 | 型別 | 預設值 | 意義 |
| --- | --- | --- | --- |
| `defaultProvider` | `string` | `"openai"` | 當先前的模型規則皆未符合時使用的最終供應商。必須指涉一個已啟用的已設定供應商。 |
| `combos?` | `Record<string, OcxComboConfig>` | `{}` | 由有序 provider/model 目標建構的虛擬 `combo/<id>` 模型。 |
| `routingProfiles?` | `Record<string, OcxRoutingProfileConfig>` | `{}` | 以硬性能力需求與確定性計分，在明確的候選允許清單中選擇的虛擬 `policy/<id>` 模型。 |

### Model alias discovery

Set `preferModelAliasIds: true` to publish configured or enabled built-in model aliases
as the `id` in `GET /v1/models`. The default is `false`. Promoted rows retain their
previous qualified ID in `native_id` and keep `alias_of`; both IDs remain routable.
Models without aliases keep their existing IDs. If a short alias is ambiguous across
providers or is shadowed by another route, the row keeps its qualified ID so selecting
it still reaches the intended model. The qualified ID also stays when a built-in short
alias would produce an unparseable synthetic Fast selector. Codex's own model catalog is unchanged.

### Codex Pool 低額度保護

`codexPool.lowQuotaProtection` 只適用於已儲存的 Codex Pool 帳號。Desktop／主帳號保有它獨立的 98% 硬鎖定。選用的結構如下：

```json
{"codexPool":{"lowQuotaProtection":{"enabled":true,"threshold":80,"actions":{"pause":true,"notify":true},"windows":{"short":true,"weekly":true}}}}
```

缺少或 `enabled: false` 會停用它。`threshold` 是從 1 到 100（含）的有限百分比。啟用的政策需要至少一個為 true 的動作與一個為 true 的視窗。被選取的 5 小時或週視窗在 `usage >= threshold` 時觸發；任一被選取的視窗就足夠。只有全新且被接受的觀測才符合資格：沒有額外的輪詢，而僅點數、快取、已過期、月、僅自訂視窗，以及超出範圍的原始用量觀測，在這個政策中都會被忽略。顯示用的長條仍可能夾限無效的上游百分比。這個政策獨立於主動的帳號切換。

使用 `pause` 時，帳號會在下一個請求之前在記憶體中離開 Pool 選擇。伺服器會在觀測回合之後合併一次設定儲存，並在有限的時間內重試失敗的儲存。正常關閉會短暫等待待處理的儲存。已經在執行、但逾時的儲存會維持 `pending`，直到它實際成功或失敗；排隊中的儲存會被取消。失敗的儲存可在事件歷史中看到。在成功儲存之前重新啟動，無法保留暫停。進行中的請求保有它們已擷取的帳號。手動恢復會在該帳號目前所有偏高的視窗上抑制再次暫停，直到出現低於門檻的讀數或新的重設邊界重新武裝某個視窗。重設絕不會自動恢復帳號。

使用 `notify` 時，伺服器會寫入含視窗與百分比、但不含帳號 id 的本機記錄行，並記錄一個有界的事件。經過認證的 `GET /api/codex-auth/low-quota-events` 只公開該伺服器自己的事件，包括帳號 id、視窗、用量百分比、已知的重設時間、時間戳記與狀態。預設狀態是 `logged`：警示只到達記錄與事件歷史。沒有桌面或 OS 通知。每個帳號／視窗在每個伺服器本機的週期內只記錄一次。如果注入的通知接收端失敗，它的失敗會被記錄，之後符合資格的觀測可以重試；只有成功的接收端才會標記為 `delivered`。

## 模型解析順序

opencodex 依此順序解析請求的模型：

1. 設定中的 `policy/<id>` 或 routing-profile 別名：執行政策評估器並路由所選候選項。無法解析的 `policy/<id>` 會往下落到後續規則。
2. 設定的 `<account-selector>/<native-openai-model>` 命名空間：透過所映射的已儲存 Codex 帳號精確路由。無效或不可用的精確目標會 fail closed。
3. 標準 `combo/<id>` 或設定的 combo 別名。標準 id 先於別名比對。
4. 前綴指名已設定供應商的明確 `<provider>/<model>` 命名空間。
5. 裸的原生 OpenAI 家族 id（如 `gpt-*`、`o1-*`、`o3-*`、`o4-*`）：透過標準啟用的 `openai` 供應商路由。
6. 供應商 `defaultModel` 的精確比對。
7. 已知的供應商家族模型前綴。
8. 供應商設定 `models` 清單中的精確模型。
9. `defaultProvider`，保留請求的模型 id。

已停用的供應商被排除。對已停用供應商的明確命名空間會失敗而非往下落。當規則可符合多個供應商時，供應商項目依其 JSON 插入順序檢查，因此裸模型有歧義時請使用明確命名空間。

### 封鎖模型重新導向

`blockedModelRedirects` 是預設未設定的可選完全比對替換表。裸模型鍵在供應商、帳戶及別名解析後生效。目標未明確指定另一個已設定供應商時，即使值包含 `/`，也只替換一次上游模型 ID，並保留已選供應商和帳戶。只有明確指定另一個已設定供應商的目標才會跨供應商重新路由；此時 `<來源供應商>/<解析後模型>` 鍵優先於裸鍵。鏈式重新導向最多五跳並偵測循環。固定帳戶選擇器不能跨供應商。目標使用自己的憑證和配額，路由原因記為 `blocked-model-redirect`。

```json
{
  "blockedModelRedirects": { "gpt-5.6-terra": "gpt-5.6-luna" }
}
```

## 精確 Codex 帳號選擇器

`codexAccountNamespaces` 將一個公開選擇器（如 `side`）映射到一個已儲存的 Codex 帳號。對 `side/gpt-5.6-sol` 的請求僅使用該帳號——即使在 Direct 模式下標準的 `openai` 供應商亦然——並向上游發送裸的 `gpt-5.6-sol` 模型 id。選擇器之後只有裸的原生 OpenAI 家族 id 有效。

精確選擇繞過池指派策略與一般執行緒親和性。若映射的帳號缺失、暫停、冷卻中、不可用或需要重新認證，請求會 fail closed 而非切換帳號，且不會變更現用的池帳號。當至少設定一個合格選擇器時，Codex 目錄會隱藏裸的原生 picker 列，並為每個選擇器列出獨立的 `<selector>/<native-openai-model>` 列。裸的原生 id 保留一般的池／Direct 路由，且除非明確停用，仍留在原始 `/v1/models` 探索中。映射帳號缺失的選擇器不會被廣告。選擇器驗證、碰撞規則與隱私指引在[供應商設定](/zh-tw/reference/configuration/providers/)中說明。

Codex Auth 頁面將此 picker 行為作為選擇加入功能暴露。停用它會隱藏產生的選擇器限定 picker 列並還原一般 GPT 列，但不會移除映射或變更精確 `<selector>/<model>` 路由。因此重新啟用會還原相同的公開標籤。帳號與設定變更在有界的目錄重新整理前持久化；`ocx sync` 警告僅表示 picker 目錄仍需要收斂，而非路由變更遺失。

## 組合（`config.combos`）

每個 combo key 是符合 `[A-Za-z0-9][A-Za-z0-9._-]{0,63}` 的 id。它恆可直接以 `combo/<id>` 定址，並可暴露一個 `alias`。別名必須唯一、不得佔用 `combo/` 命名空間，且除非 `nativeAlias: true` 明確啟用 Desktop 相容性契約，否則不得使用保留的裸原生家族如 `gpt-*`、`o1-*`、`o3-*`、`o4-*` 或 `codex-*`。

| Key | 型別 | 預設值 | 意義 |
| --- | --- | --- | --- |
| `targets` | `{ provider: string; model: string; weight?: number }[]` | 必填 | 有序的具體路由。`weight` 為 1–10000，預設 `1`。 |
| `strategy?` | `"failover" \| "round-robin" \| "random" \| "least-used" \| "reset-window" \| "jev"` | `"failover"` | 選擇策略。目標順序為 `failover` 優先序；`weight` 塑造 `round-robin` 與 `random` 抽選；`least-used` 依循已記錄的成功次數；`reset-window` 依循最早的配額重設；`jev` 對第一個符合條件的目標與 effort 執行一次有界決策，之後使用一般的順序 fallback。 |
| `stickyLimit?` | `number` | `1` | 在一個 round-robin 批次中保留的成功請求數。範圍 1–100。 |
| `defaultEffort?` | `"low" \| "medium" \| "high" \| "xhigh" \| "max" \| "ultra" \| null` | 未設定 | 當 combo 設定非 null 預設值且目標支援清單已知且非空時，`defaultEffort` 會補入省略的 `reasoning.effort`。目標支援設定值時保留該值，否則選擇不高於設定值的最高支援層級；若沒有更低層級，則使用最低支援層級。未知或空清單不會注入預設值。 |
| `reasoningEffortMode?` | `"strict" \| "adaptive"` | `"strict"` | `"strict"` 對所有已知目標層級清單取交集，包括空清單；`"adaptive"` 排除空清單。未知清單在兩種模式下都不限制目錄交集。傳送時，明確空清單在兩種模式下都會移除 effort/thinking 控制；未知清單只在 adaptive 移除。`reasoning.summary` 保持不變。已知非空目標的 effort 解析、目標選擇及順序不變。 |
| `jevEffortMode?` | `"decide" \| "client"` | `"decide"` | 僅 JEV。`"decide"` 會把決策的 effort 套用到第一個子請求，以及該回合的工具呼叫延續（只要目標仍提供該 effort），並覆寫呼叫方。此模式下 Combo 不會公告任何推理 effort 等級，因此 Codex 模型選擇器會隱藏 effort 控制項。`"client"` 保留決策的目標、公告一般 Combo 的 effort 階梯，並套用一般 Combo 的 effort 政策，包含 `defaultEffort` 與 `defaultEffortMode`（`"force"` 仍會覆寫呼叫方）。只有 `"client"` 會被儲存。請參閱[共用限制、狀態與統計](/zh-tw/guides/combos/#共用限制狀態與統計)。 |
| `alias?` | `string` | — | 可選的公開模型 id，取代標準 picker slug。 |
| `nativeAlias?` | `boolean` | `false` | 讓目前支援的裸原生 id 僅對該未限定 id 取得優先。裸 `gpt-5.6-*` id 使用 Codex 池／Direct 憑證。帳號限定路由保持獨立。供應商限定路由（如 `openai-apikey/gpt-5.6-*`）使用其設定的 API-key 路由，且永不會落到原生別名。 |
| `displayName?` | `string` | — | 僅顯示的目錄標籤，對原生別名為必填且非空。 |

```json
{
  "defaultProvider": "openai",
  "combos": {
    "coding": {
      "targets": [
        { "provider": "anthropic", "model": "claude-sonnet-5" },
        { "provider": "openrouter", "model": "qwen/qwen3-coder-plus" }
      ],
      "strategy": "failover",
      "defaultEffort": "high",
      "alias": "coding-primary"
    }
  }
}
```

關於策略行為、可重試失敗、冷卻、加密 v2 任務限制與管理指令，請見[組合](/zh-tw/guides/combos/)。

### 自架決策模型（例如 Ollama tev1）

`decisionProvider` 可以把 JEV Combo 指向自架的、與 Jev-API 相容的決策模型，例如 Ollama 的 `tev1`（Ollama 0.35+、`POST /v1/systemone`、不需要 API 金鑰）：

```json
{
  "providers": {
    "ollama-tev1": {
      "adapter": "jev-decision",
      "baseUrl": "http://127.0.0.1:11434/v1/systemone",
      "allowPrivateNetwork": true,
      "defaultModel": "tev1:4b",
      "liveModels": false
    }
  },
  "combos": {
    "jev-local": {
      "strategy": "jev",
      "decisionProvider": "ollama-tev1",
      "decisionTimeoutMs": 60000,
      "targets": [
        { "provider": "openai", "model": "gpt-5.6-sol" },
        { "provider": "openai", "model": "gpt-5.6-luna" }
      ]
    }
  }
}
```

該列的 `baseUrl` 是完整的決策端點，且必須以 `/systemone` 結尾；它的模型是 `defaultModel`，否則是 `models[0]`（兩者都沒有的列會 fail open 而不送出請求）。Loopback 需要該列自己明確的 `allowPrivateNetwork: true`，而純 `http:` 只接受 `localhost`，或不經 proxy 連到的 loopback／RFC 1918／ULA 位址字面值。只有該列自己的 `apiKey` 會被送出——未設定時就不送——而參照 TypeSafe 環境變數或另一個供應商 keychain 項目的金鑰會被拒絕，所以 TypeSafe 憑證絕不會到達它。選項會以描述字串送出，這是 Ollama 所要求的。`tev1` 是以 2–24 個選項訓練的，所以請讓目標 × effort 的組合保持在 24 個以內（少於 2 或多於 26 個會 fail open 而不送出請求）；它的有效上下文約 2k token，OpenCodex 會把任務文字截到 500 個字元。請讓模型常駐（`OLLAMA_KEEP_ALIVE=-1`），並為較慢的服務調高 `decisionTimeoutMs`；請見 [System One 相容伺服器](/zh-tw/guides/combos/#system-one-相容伺服器)。在儀表板中，請在 **Models → Combos** 下 JEV Combo 的 **Decision method** 區段選擇 **System One-compatible server**，再挑選該列並設定 **Decision timeout (ms)**。

## 路由政策設定檔（`config.routingProfiles`）

路由政策設定檔是 Router Intelligence 的選擇層：明確請求的 `policy/<id>`（或設定的別名）使用硬性能力需求與確定性、可解釋的計分，在固定候選允許清單中選擇。明確的 `policy/<id>` 請求（或設定的別名）會執行評估器並路由所選候選項。既有模型 id **永不**被隱含地透過設定檔路由：`policy/` 命名空間與設定檔別名是唯一的進入點，且兩者皆針對上述模型解析順序驗證。

每個 key 是符合 `[A-Za-z0-9][A-Za-z0-9._-]{0,63}` 的 id，恆可定址為 `policy/<id>`，附一個可選 `alias`。別名必須唯一，且不得與已設定供應商、`<provider>/<model>` 路由命名空間、combos、codex 帳號命名空間、`policy/` 命名空間或保留的裸原生家族（`gpt-*`、`o1-*`、`o3-*`、`o4-*`、`codex-*`）碰撞。

| Key | 型別 | 預設值 | 意義 |
| --- | --- | --- | --- |
| `candidates` | `{ provider: string; model: string }[]` | 必填 | 明確的 `provider/model` 參考允許清單。無隱含擴充。 |
| `alias?` | `string` | — | 可選的公開模型 id，取代 `policy/<id>`。 |
| `require?` | object | `{}` | 計分前評估的硬性能力需求（見下方）。 |
| `optimize?` | object | latency 0.55, health 0.25, cost 0.10, quota 0.10 | 計分權重，確定性正規化。`health`、`quota` 與 `cost` 有計分維度；設定的優先份額為 `1 - health - quota - cost`（預設 0.55），而 `latency` 併入該優先份額而非獨立計分。 |
| `limits?` | object | — | 硬性限制。`maxEstimatedCostUsd` 在候選項估計成本已知且超過上限時將其排除。設定該上限時，`onUnknownCost`（`"allow"` 預設，或 `"exclude"`）控制未知估計：allow 防止上限專屬排除並記錄 `cost.capOutcome: "unknown-allowed"`；exclude 發出 `cost-limit-unknown` 與 `capOutcome: "unknown-excluded"`。僅 `onUnknownCost`（無上限）為無效。與 `unknownEvidence.cost` 分開，後者仍可透過 `unknown-price`／計分排除或懲罰未知價格。 |
| `unknownEvidence?` | object | capability `exclude`, health/quota/cost `penalize` | 每個維度如何處理未知證據：`allow`、`penalize` 或 `exclude`。未知永不變為零。 |

`require` 支援：`minContextWindow`（正整數）、`minQuotaHeadroom`（0..1 比例），以及布林值 `tools`、`imageInput`、`structuredOutput`、`localOnly`、`remoteAllowed`、`encryptedCodexTasks`；另有 `reasoningEffort` 與 `serviceTier` 字串。

對 `unknownEvidence.capability`，`penalize` 目前行為如同 `allow`：計分在能力計分維度推出前（規劃於 RI-06+）只有設定的優先元件，因此 `penalize` 尚未能變更所選候選項。

請求證據會連同設定檔 `require` 區塊對候選能力評估；候選項必須兩者皆滿足才合格。在即時請求路徑上，代理從請求 body 推導工具與圖片輸入證據；context-window 大小與其餘證據維度在路由時保持未知。請使用 dry-run API／CLI 檢查 context 敏感設定檔的完整證據表面。

CLI dry-run 接受請求證據旗標，但尚無法提供候選能力證據；候選證據透過 API（`POST /api/routing-profiles/dry-run`）提供。

```json
{
  "routingProfiles": {
    "fast": {
      "alias": "ocx/fast",
      "candidates": [
        { "provider": "anthropic", "model": "claude-sonnet-5" },
        { "provider": "openai", "model": "gpt-5.6-sol" }
      ],
      "require": { "tools": true, "minContextWindow": 128000 },
      "optimize": { "latency": 0.55, "health": 0.25, "cost": 0.10, "quota": 0.10 },
      "limits": { "maxEstimatedCostUsd": 0.50, "onUnknownCost": "allow" },
      "unknownEvidence": {
        "capability": "exclude",
        "health": "penalize",
        "quota": "penalize",
        "cost": "penalize"
      }
    }
  }
}
```

CLI：`ocx route policy list [--json]`、`ocx route policy show <id> [--json]` 與
`ocx route policy dry-run <id> [--model-context <tokens>] [--tools] [--image] [--structured-output] [--json]`。
Dry-run 評估候選項而不發送任何上游請求。

配額證據（`optimize.quota`、`require.minQuotaHeadroom`、`unknownEvidence.quota`）來自帳號索引的 Codex 與 Anthropic 配額快取。僅當證據已識別帳號時，runtime 候選項才收到快取配額。未綁定的標準 `openai` 與 Anthropic 候選項在政策評估期間保持未知，因為池選擇、Direct 呼叫者身分、供應商輪換與執行緒親和性是在政策選擇 provider/model 之後才解析；不將行程現用帳號當作替代。
配額證據永不變更帳號選擇、session 親和性、冷卻或切換行為——它僅餵養政策計分。要在 API dry-run 中看到配額感知行為，請在發送給 `POST /api/routing-profiles/dry-run` 的候選證據中提供帳號參考：`candidates[].codexAccountId`（Codex 池，provider `openai`）或 `candidates[].accountRef`（Anthropic）會推導相符的快取帳號配額；明確的 `candidates[].quota` 物件依原樣回顯。CLI dry-run 無法提供這些 per-candidate 帳號欄位。

### 組合 vs 政策設定檔

- **combo** 是使用可選策略的明確目標路由（有序 `failover`、平滑加權 `round-robin` 或 `random` 平衡、`least-used` 或 `reset-window`）：由設定的策略決定，發生可重試失敗時則沿清單前進。
- **政策設定檔** 是在設定候選項中的證據式選擇：硬性能力需求先過濾，再以確定性計分排列倖存者。

兩者皆為附別名與碰撞驗證的虛擬命名空間；差異在所選候選項的**方式**。設定檔計分結合設定優先元件與健康（RI-06）、配額（RI-07）與成本（RI-08）計分維度（有證據時）；`latency` 權重併入優先份額而非獨立計分。成本也透過 `limits.maxEstimatedCostUsd` 上限強制執行：估計成本已知且超過上限的候選項被排除（`cost-limit`）。設定上限且估計未知時，預設 `limits.onUnknownCost: "allow"` 在路由決策軌跡上記錄 `cost.capOutcome: "unknown-allowed"` 而不做上限排除；設定 `onUnknownCost: "exclude"` 以取得 fail-closed 上限（`cost-limit-unknown`）。上限結果不是整體資格——`unknownEvidence.cost: "exclude"` 仍可新增 `unknown-price` 並將候選項標記為不合格。政策設定檔執行時會記錄 per-request 的路由決策軌跡。

### 目錄資格

即使 combo 無法被列出，它仍可直接路由。`ocx sync`、`/v1/models` 與 Codex picker 僅在每個目標暴露可交集的能力時才列出它：

- 正數 `contextWindow`，來自即時中繼資料、registry 提示、供應商 `modelContextWindows`／`contextWindow`、成員列的已知正數 `maxInputTokens`，或——當供應商已知且啟用但每個來源仍省略視窗時——保守的 128,000-token 後備（設定 `providerContextCaps` 時收斂）；以及
- 非空的 `inputModalities` 交集，將省略的成員值視為 `["text"]`。

已停用供應商上的目標（即使有完整探索列）、無探索列的未知供應商目標，或徑向不相容的目標，會將 combo 從目錄移除。Sync 發出摘要警告，儀表板標記為 **Needs attention**。請新增 context 中繼資料、調整整體模態，或目標為具可探索相容能力的模型。

## 請求歷史與路由分析

- `GET /api/request-history` - 從衍生的索引（`routing-history.sqlite`）以 cursor 分頁取得完整歷史，附過濾器（`provider`、`model`、`requestedModel`、`status`、`conversationId`、`surface`、`inboundProtocol`、`apiKeyId`、`profileId`、`fallback`、`from`、`to`）與不透明 `cursor` 分頁。`GET /api/request-history/:requestId` 回傳一個標準列。
- `GET /api/request-history/:requestId/route-decision` - why-this-route 說明：軌跡（候選項、排除、計分元件、設定檔＋修訂）、執行嘗試序列與最終結果。
- `GET /api/routing-analytics` - 成功／失敗／取消／fallback 率、p50/p95/p99 持續時間與 TTFT、不完全串流率、觸發冷卻的失敗、每次成功請求成本、覆蓋、信心度與明確的截斷旗標。
- `GET /api/routing-profiles`、`POST /api/routing-profiles/dry-run` - 設定檔檢視與 dry-run 評估（無上游分派）。

回傳的歷史與路由決策 payload 僅暴露遮罩的請求中繼資料（例如不透明 `apiKeyId` 標籤）。它們不包含憑證、原始 prompt body 或供應商秘密。

CLI：`ocx logs explain <request-id>`、`ocx logs rebuild-index`、`ocx logs index-status`、`ocx route policy list | show | dry-run | evaluate`。

### 索引驗證與復原

既有的歷史索引在首次開啟時，會由唯讀的工作執行緒檢查。歷史查詢會等待這個初始檢查，但不會阻塞代理的服務執行緒。
同步的路由讀取在驗證期間會回報忙碌，所以路由設定檔會套用其 `unknownEvidence.health` 策略。
成功的小型內嵌重建可立即使用；工作執行緒的重建則在發布前先檢查。

在檢查或重建成功之後，至少五分鐘後的下一次讀取會啟動一次背景完整性檢查。來自已驗證索引的讀取在檢查期間繼續進行。
一般的重新整理仍保留結構描述、來源身分與位移的驗證，但不做完整的同步掃描，閒置的索引也不會啟動任何計時器。
暫時性的檢查失敗（例如資料庫忙碌或工作執行緒不可用）會保持索引完好，並在 30 秒退避後的下一次讀取重試。
尚未完成初始驗證的索引在此期間維持不可用。

偵測到損毀時，會自動從 `usage.jsonl` 重建；受影響的非同步歷史或分析讀取會重試一次。
關閉或重建索引時，會捨棄舊的檢查結果，並等掃描器釋放檔案之後才取代它。驗證與復原絕不會改寫正式的帳本。
初始檢查仍需要與索引大小成正比的時間；之後的背景檢查只在索引被使用時才執行。

## 遷移

`routingProfiles` 為可選且附加式：既有設定檔載入不變。舊 `usage.jsonl` 列（無 `routeDecision`）解析不變。歷史索引可拋棄——刪除 `routing-history.sqlite` 會在下一次查詢時從 `usage.jsonl` 自動重建；`ocx logs rebuild-index` 強制執行一次。此系統中沒有任何東西會自動調校權重、預算或候選集。

### Codex 帳戶池專用政策

`codexPool.poolOnly` 為布林值，預設 `false`。啟用後，自動選擇只使用已登記的額外帳戶：原生主登入不參與排序、不保留為現用池帳戶，也不作 caller-main 回退；手動 pin 主帳戶會被忽略。沒有合格帳戶時拒絕請求。帳戶限定模型（含 `__main__`）、Reserve 模型與 Direct 模式是政策外的明確選擇。暫停、重複帳戶、權益與冷卻檢查不變。自動借用 Codex 登入的搜尋與影像 helper 也遵循此規則；只登入主帳戶時視為不可用。

```json
{"codexPool":{"poolOnly":true}}
```
