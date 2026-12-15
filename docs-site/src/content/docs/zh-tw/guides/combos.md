---
title: "組合：failover 與負載平衡"
description: 將一個虛擬模型路由到多個供應商，以進行 failover 或加權負載平衡。
---

**combo** 是一個虛擬模型，背後代表一個有序的真實供應商/模型目標清單。你的客戶端請求 `combo/<id>`；opencodex 選擇一個目標，將請求改寫為該具體的 `provider/model`，並可在第一個目標發生可重試失敗時嘗試另一個目標。

這在你想要以下任一情況時有用：

- **Failover：** 偏好一個模型，但隨時備有後備。
- **負載平衡：** 以加權批次將成功請求分散到多個模型或供應商。

Combo 位於一般供應商路由之前。若 `provider/model` 選擇器對你而言是新的，請先閱讀[模型路由](/zh-tw/guides/model-routing/)。

## Metered fallback consent

Mark a pay-per-use combo target with `"metered": true` when it follows subscription targets. Omitted or false consent denies metered dispatch. Choose consent for your deployment:

- **Local Claude Code or Codex:** on a loopback-only proxy, set `"allowMeteredTargets": true` on the combo, or run `ocx combo set <id> --allow-metered-targets on`. This explicitly permits local callers to use its marked targets. The default is false; `off` clears consent. Loopback authentication does not read API keys.
- **Network or linked callers:** the caller's configured `apiKeys[]` entry must have `"allowMeteredComboTargets": true`. A proxy with a non-loopback listener ignores the combo flag, including on its secondary loopback listener. Linked callers also retain their configured-key consent requirement when the primary listener is loopback. The environment token never qualifies.

Request headers cannot grant consent. Model/provider scopes still apply. This covers initial selection, failover and recovery across combo strategies, compaction, Messages, Chat Completions and WebSocket requests, and a subagent model fallback naming a combo alias. A collapsed fallback tries a usable unmetered target before refusing. Unmarked targets retain existing behavior; metering is declared by the operator rather than detected automatically.

For example, a failover chain can target Anthropic OAuth, then Cursor, then `{ "provider": "anthropic-apikey", "model": "claude-opus-5-5", "metered": true }`. Without consent, exhaustion returns the last unmetered error, with one exception: an earlier 429 or 402 quota refusal takes precedence over a later 400, 401 or 403. If the subscription target returns 429 and Cursor then refuses with 401 or 403, the caller receives the subscription's 429, because the spent subscription explains the failure and Cursor's credential refusal does not. Dashboard saves retain omitted target metering and combo consent; explicitly setting either to false clears it. These consent fields are configured through the config file or API; the combo flag is also available through the CLI, while the dashboard does not expose it.

## 60 秒快速入門

此範例建立 `combo/main`，Anthropic 在前、OpenAI 在後。兩個供應商必須已存在且已啟用。

```bash
ocx combo set main --targets anthropic/claude-opus-4-8,openai/gpt-5.6-sol
```

預設策略為 failover，因此正常請求會送往 `anthropic/claude-opus-4-8`。若該次嘗試發生可重試失敗，opencodex 可跳到 `openai/gpt-5.6-sol`。

在你平常會提供模型 id 的任何地方使用該虛擬模型：

```json
{
  "model": "combo/main",
  "input": "Explain why the sky looks blue."
}
```

確認已儲存的定義：

```bash
ocx combo show main
```

:::tip
從 failover 與等權重開始。只有在你刻意要分散流量時才切換到 round-robin，且只有在等量分配不適當時才加入權重。
:::

## Combo 名稱如何運作

`ocx combo set <id>` 中的 combo id 必須以字母或數字開頭。其後可含字母、數字、`.`、`_` 或 `-`，總長最多 64 字元。其規範模型 id 始終為 `combo/<id>`；例如 id `main` 變成 `combo/main`。

設定 combo 時，`combo/` 命名空間會被保留。名為 `combo` 的供應商無法佔用它，且 combo id 不能與已設定的供應商名稱重複。

可選的別名給 combo 一個不同的公開模型名稱。別名：

- 使用與 id 相同的字元；
- 可為裸名（例如 `daily-fast`），或含一個 `/`（例如 `team/daily-fast`）；
- 不能是 `combo` 或以 `combo/` 開頭；
- 不能與另一個 combo 別名重複；且
- 通常不能是以 `gpt-`、`o1-`、`o3-`、`o4-` 或 `codex-` 開頭的裸原生 OpenAI 系列名稱——下方明確的
  Desktop 相容模式是唯一例外。

即使設定了別名，規範的 `combo/<id>` 形式仍可解析。規範查詢在別名匹配之前執行，因此別名無法接管另一個 combo 的規範 id。

:::note
別名改變客戶端請求的公開名稱；不改變 combo 儲存的 id 或其背後的具體供應商/模型選擇器。
:::

## 切換 combo 後的 compaction

當客戶端在切換 combo 後使用裸模型名稱進行 compaction 時，opencodex 可以回想該對話線路上最近一次
成功完成的 combo。模型必須與已完成的回應相符，且該 combo 及其目標必須仍存在於目前設定中。之後的
請求會依正常的 combo 選擇與 failover 流程進行。

明確的供應商／combo 選擇器與已設定的 combo 別名優先於這項回想。失敗、未完成或已取消的回應不會
取代最後一次成功的選擇。回想是行程本機的，且以對話線路為單位，上限 256 條、保留 30 分鐘；它不會
儲存帳號憑證。若沒有可用的對話身分或有效的記憶狀態，則套用一般的 compaction 路由。重新啟動會
清除記憶狀態。

## Codex Desktop 原生 allowlist 相容性

某些 Codex Desktop 版本會在 app-server 已載入 `model_catalog_json` 之後，套用只允許原生的遠端
`available_models` allowlist。因此 `Nova1/codex-gpt-5.6-sol` 這類正常路由 id 在 CLI 可用，卻不會
出現在 Desktop 的選擇器中。這是上游的 [Codex Desktop bug](https://github.com/openai/codex/issues/19694)，
由 [opencodex #241](https://github.com/lidge-jun/opencodex/issues/241) 追蹤。

當你控制一個等效的路由目標時，combo 可以明確接管一個原生 slug：

```bash
ocx combo set nova-sol \
  --targets Nova1/codex/gpt-5.6-sol \
  --alias gpt-5.6-sol \
  --native-alias \
  --display-name 'Nova1 - codex-gpt-5.6-sol'
```

此模式刻意採 opt-in，而且必須同時具備 `--native-alias` 與非空的顯示標籤。別名必須是這個
opencodex 版本支援的原生模型 id 之一；僅有原生系列前綴不會被接受，因為移除時必須能恢復具權威性的
中繼資料。當路由目標的 discovery 回應只提供模型 id 時，相容性列會從它所取代的原生 id 補上缺少的
context、modality 與 reasoning 中繼資料。明確的目標限制仍然優先，因此這個 fallback 永遠不會提高
context 上限或覆寫已宣告的能力。它會改變精確路由的優先順序：`gpt-5.6-sol` 的請求會先解析到
`combo/nova-sol`，然後才是規範的 OpenAI 原生系列路由。目錄只包含一個帶所設定顯示標籤的裸列，
而不是重複的原生列與 combo 列。只會捕捉裸的 `gpt-5.6-sol` slug。帳號限定列（如
`main/gpt-5.6-sol`）與供應商限定列（如 `openai-apikey/gpt-5.6-sol`）仍是不同的 OpenAI 路由；
供應商限定的 API-key 路由永遠不會落到原生別名上。

可見性鍵依然明確：

- `combo/nova-sol` 把相容性 combo 從 discovery 中隱藏。
- `disabledModels` 中的裸 `gpt-5.6-sol` 項目仍然指休眠的原生 OpenAI 列；它不會隱藏目前擁有該
  公開 slug 的 combo。
- 只要仍設定至少一個原生別名，被停用的裸原生列就會從有效 Codex 目錄中省略，而不是保留為
  `visibility: "hide"`。這可以防止 Desktop 的 allowlist 復活不該顯示的列。Models 頁面仍會列出
  未被遮蔽的原生開關，重新啟用其中一個會恢復其保留或目前的原生中繼資料。

:::caution
原生別名刻意接管一個看起來像第一方模型的 id。只有在目標營運上等效、且誠實標示選擇器列時才使用它。
移除 combo 會在下次 sync 時恢復正常原生路由與目錄身份。
:::

## 選擇策略

### Failover：有序的主與後備

`failover` 依設定順序選擇第一個合格目標。當目標的供應商存在、已啟用、未冷卻中、且能處理任何特殊請求限制時即為合格。權重與 `stickyLimit` 不影響此策略。

給定此順序：

1. `anthropic/claude-opus-4-8`
2. `openai/gpt-5.6-sol`
3. `google/gemini-3-pro`

每個請求從 Anthropic 開始。Anthropic 的可重試失敗會將該請求移到 OpenAI；OpenAI 的可重試失敗可將它移到 Google。終端錯誤會立即停止，而不嘗試剩餘目標。

提供者的 HTTP 400 回應仍可能是針對特定目標的。OpenRouter 的不透明提供者包裝（帶有數字 `code: 400`、無 `type` 且 `metadata.raw: "ERROR"` 的 `Provider returned error`）會被視為目標特定的，允許 combo 嘗試下一個目標而無需冷卻失敗的目標。具類型的未編碼 400、已知的格式錯誤 `response_format` 結構錯誤，以及根層自行宣告終端代碼的封裝仍為終端錯誤；根層自行宣告跳轉訊號（`model_not_found`、`insufficient_quota`、`usage_limit_exceeded`、`free_rate_limited`、`input_admission_refused` 或 `unsupported_input_modality`）不會新增判定，空代碼視為無代碼。本指南後續描述的已辨識目標不相容情況仍會繼續推進。

### Round-robin：平滑加權批次

`round-robin` 使用平滑加權輪詢。較大的目標權重讓該目標隨時間獲得較大份額，而不會將其所有份額一次送出為一長區塊。`stickyLimit` 控制在下次加權選擇前有多少成功請求留在所選目標上。

建立一個 2:1 combo，每兩個成功請求為一批：

```bash
ocx combo set balanced \
  --targets anthropic/claude-opus-4-8:2,openai/gpt-5.6-sol:1 \
  --strategy round-robin \
  --sticky 2
```

稱目標 **A**（權重 2）與 **B**（權重 1），前六次加權選擇為
`A, B, A, A, B, A`。因為 `stickyLimit` 為 2，每次選擇維持活躍兩個成功請求：

| 成功請求 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 目標 | A | A | B | B | A | A | A | A | B | B | A | A |

長期份額仍為 2:1。可重試失敗會結束目前 sticky 批次、冷卻該目標，並為同一請求選擇另一個合格目標。

:::caution
權重是相對的，不是百分比。權重 `2,1` 與 `200,100` 表達同一比例。偏好能傳達意圖的小數值。
:::

### Random：每個請求的加權抽選

`random` 針對每個請求抽選一個合格目標，中選機率與 `weight` 成正比。每個請求都是獨立抽選，因此流量會分散至各目標，同時不會呈現 `round-robin` 的確定性模式或黏著性。`stickyLimit` 不影響此策略。

### Least-used：優先選擇成功次數最少的目標

`least-used` 將每個請求路由至這個 opencodex 行程所記錄成功請求數最少的合格目標。重新啟動後，計數從零開始；若計數相同，則維持設定順序。權重與 `stickyLimit` 不影響此策略。

### Reset-window：跟隨最早的配額重設

`reset-window` 將每個請求路由至快取供應商配額快照顯示下一個時段最早重設的合格目標（五小時、每週、每月或自訂）。這會優先使用最早重新取得額度的供應商。沒有最新配額資料的目標，以及發生平手時，皆維持設定順序。權重與 `stickyLimit` 不影響此策略。

此排序與傳送前的供應商排除，需要適用於目前單一 API 金鑰全部模型推論的最新限額資訊。OAuth／目前帳戶摘要、轉送呼叫者憑證的路由、多金鑰，以及憑證或目的地位址已變更的快照，在這項預先判斷中僅供顯示。透過 `Authorization`、`x-api-key` 或 `x-goog-api-key` 標頭覆寫憑證時也適用相同規則；僅供搜尋或 MCP 使用的時段不參與判斷。若所有符合條件的目標都沒有適用的重設時間，則依設定順序選擇。實際帳戶選擇與重試仍套用一般限制。

### Advisory quota signals for JEV

Quota evidence is separately opt-in **per JEV Combo**, for all three decision methods:

```bash
ocx combo set coding --decision-quota-signals on --json
ocx combo set coding --decision-quota-tiers '{"moderate":40}' --json
```

Only enable this on an existing `strategy: "jev"` Combo. `decisionQuotaSignals: true` adds
subscription quota tiers to the decision request, not a hard eligibility rule. The decision
backend is asked to prefer healthier quota among adequate options; it still chooses only from
configured eligible targets and effort allowlists. Unknown is not exhausted, and ordinary
fallback, cooldown, account selection and provider limits remain unchanged.

Defaults are `limited: 70` and `nearlyExhausted: 90`, inclusive percentages used. There is no
moderate tier unless you set it explicitly (for example, `moderate: 40`). Partial overrides merge
with those defaults, then all thresholds must be finite, within 0–100 and strictly ascending.

Evidence comes only from memory snapshots published by existing quota collectors, accepted
response headers and credential/account owners, and only while at least one JEV Combo has this
switch on: until then opencodex collects nothing for it, so evidence starts accumulating (and reads
as unknown) from the moment you enable it. Reading advisory quota evidence never resolves
credentials, loads auth stores or quota files, reads a keychain, probes upstream, or starts a
refresher. Normal decision-backend credential resolution is unchanged. Cold, missing, stale (over
30 minutes), future, invalid or reset-expired evidence is unknown. Each account uses its worst valid
relevant five-hour, weekly, monthly or structurally model-scoped window. An enabled usable
Anthropic/Codex pool uses its healthiest account tier; unknown ties healthy. A pool is nearly
exhausted only if every usable account has known nearly-exhausted evidence. Reserve models
without separately attributable bars remain unknown. Active-account summaries, multiple-key
display reports, credits and API/Spark/USD meters are not quota evidence for this decision.
The separate Anthropic · Pool 2 (`anthropic2`) account pool is not a source of this evidence, so its targets stay unknown.

Antigravity 只有在其唯一的可用中 OAuth 帳號通過一次新的已認證探測後，才會提供 Gem／Cla 的五小時與每週區間，
而且只提供給以該帳號登入的 `google-antigravity` 供應商。被改名的供應商列一律視為未知，絕不沿用該帳號的配額。
配額跟隨解析後的原生 `gemini-*` 或 `claude-*` 模型，而不是它的顯示別名。帳號、憑證、專案或目的地一有變動，
舊的觀測就會撤回。僅更新顯示的重新整理，只能連同原本的時間戳保留相符的家族計數；單一模型與 Argon 的列
絕不會成為決策證據。

:::caution[Additional decision data]
Opting in sends quota tiers, and available used percentage/window/reset delay, to your selected
decision backend, including hosted TypeSafe. No account ids, tokens or credential fingerprints
are sent or logged by this feature. Local decision records retain only bounded tier counts and
the selected tier. If quota would exceed the 64 KiB request cap, it is removed before retrying
serialization; an ordinary oversized decision still fails open.
:::

`--decision-quota-signals off` disables evidence while retaining configured tiers; `-` clears
the switch. `--decision-quota-tiers -` clears overrides, restoring defaults. API `null` clears;
API `false` disables the switch. Omitted fields survive JEV updates, target replacement and
rename, including saves through the existing editor. Switching away from JEV removes both
quota settings. No new editor controls or background quota work are enabled.

### JEV 的 session pin

JEV Combo 會為每個請求決定目標，因此同一段對話的連續回合可能在供應商之間移動，而每次移動都會讓供應商的
prompt cache 從冷啟動開始。`sessionPin` 是每個 JEV Combo 的 opt-in 設定，預設關閉；開啟後，只要 session 保持活躍，
就讓該 client session 留在 JEV 為它選定的目標上：

```bash
ocx combo set jev-auto --session-pin 20m --json
```

```json
{ "strategy": "jev", "sessionPin": { "ttlMs": 1200000 } }
```

session 的第一個請求照常決定。JEV 為它套用的目標完成一次回應後，同一 session 的後續請求會沿用該目標與 effort，
不再呼叫決策。`ttlMs`（1 分鐘到 24 小時）是閒置視窗：每個在已 pin 目標上完成的回合（包含工具呼叫的接續）都會讓它
重新計時，靜默超過視窗的 session 會重新決定。

session 由 client 自己的 session 標頭（`thread-id`、`session_id` 或 `session-id`、`x-codex-parent-thread-id`，
或被提升的 `x-session-id`）、放行該請求的 API 金鑰，以及 Combo 共同識別。沒有 session 標頭的請求絕不會被 pin，
`prompt_cache_key` 絕不當作 session 身分，兩把 API 金鑰也絕不共用同一個 pin。

出現下列情況時，JEV 會重新決定，新的決定取代舊 pin：

- 已 pin 的目標不在這次請求的提供範圍：被停用、從 Combo 移除、因 429 或其他失敗而冷卻中、快取配額已用盡、
  按量計費，或因其他原因不合格；
- 已 pin 的 effort 不再為該目標提供；
- `decisionQuotaSignals` 開啟，且該目標的配額證據顯示即將用盡；
- 已 pin session 的任何一次送出失敗（該請求仍照常 failover）；
- 寫入 pin 之後設定已變更。

被取消的請求會保留 pin。fail-open 的決定（逾時、缺少金鑰、無效回答）絕不會建立 pin。pin 存在 proxy 的記憶體中，
最多 512 個 session，重新啟動後不會保留。

用量紀錄以 `jevDecision.pinned: true` 與 `pinReason: "session"` 標記沿用的回合。取代已釋放 pin 的決定，會在
`pinReason` 記錄原因（`expired`、`config_changed`、`target_unavailable`、`effort_unavailable` 或
`quota_nearly_exhausted`）。`ocx combo stats` 把被 pin 的請求與決定分開計數；它們仍計入成功請求、模型 fallback
與各模型 token。

pin 讓供應商的 cache 重用成為可能；供應商是否真的提供快取 token，仍取決於供應商、帳號與穩定的 prompt 前綴。
`--session-pin -`（API `null`）會關閉它，改用其他策略會移除它，從儀表板編輯器儲存則會保留它。

### 決策方法

`strategy: "jev"` 會請決策後端為目前請求選擇第一個合格目標與相容的推理 effort。這是選擇加入的：建立一個 JEV Combo 並選擇該 Combo 才會使用它。新增決策憑證不會改變既有的模型、別名或預設值。

| 方法 | Combo 選擇方式 | 統計中回報的後端 |
| --- | --- | --- |
| TypeSafe（預設） | 兩個選擇器都省略，或設定 `decisionProvider: "jev"`。 | `typesafe` |
| System One 相容伺服器 | 把 `decisionProvider` 設為除 `jev` 以外、已設定的 `jev-decision` 列 id。 | `systemone` |
| opencodex 模型 | 把 `decisionModel` 設為一般的 opencodex 路由，例如 `ollama/qwen3:4b`。 | `model` |

`decisionProvider` 與 `decisionModel` 互斥。後端由這些欄位推導；沒有儲存的 `backend` 設定。每種方法都使用相同的合格目標與 effort 允許清單、有界的決策狀態、逾時、取消與 fail-open 政策。

#### TypeSafe 預設

最快的設定方式是：

1. 開啟 **Providers**，新增 **TypeSafe JEV**，輸入 TypeSafe API key，並測試連線。
2. 在該 provider 的 Overview 中選擇 **Create JEV Auto**。也可以在 **Models → Combos** 底下使用相同動作。
3. 檢視預先填好的 Astra → Sol → Luna 目標。可在建立 Combo 前新增、移除、重新排序或替換它們。目前合格的第一列會標記為 fail-open 目標，每個已知的推理階梯也會顯示在其所在列旁邊。

此範本會建立 id 與別名皆為 `jev-auto` 的 Combo，使用 adaptive 推理能力，並維持為一般可編輯的 Combo。它不會成為預設模型。其目標即完整的允許清單：JEV 永遠不會選出清單之外的 provider/model 配對，而原始目標模型仍會出現在它們平常的選擇器分組中。

無頭設定時，請明確儲存金鑰，或參照 TypeSafe 環境變數：

```bash
ocx provider add jev --api-key '${TYPESAFE_API_KEY}'
```

當 provider 沒有已儲存的金鑰時，決策客戶端也接受直接使用 `TYPESAFE_API_KEY`，以及 `ocx provider add` 印出的標準 provider 衍生別名 `JEV_API_KEY`。

```json
{
  "providers": {
    "jev": {
      "adapter": "jev-decision",
      "baseUrl": "https://api.typesafe.ai/v1/systemone",
      "authMode": "key",
      "apiKey": "${TYPESAFE_API_KEY}",
      "liveModels": false
    }
  },
  "combos": {
    "jev-auto": {
      "alias": "jev-auto",
      "strategy": "jev",
      "reasoningEffortMode": "adaptive",
      "targets": [
        { "provider": "openai", "model": "gpt-6-astra" },
        { "provider": "openai", "model": "gpt-5.6-sol" },
        { "provider": "openai", "model": "gpt-5.6-luna" }
      ]
    }
  }
}
```

使用預設方法時，OpenCodex 會向固定的 `https://api.typesafe.ai/v1/systemone` 端點送出一個有邊界的決策請求，使用模型 `jev-latest`。只有目前合格的已設定目標才會被提供給它選擇。JEV 會一起選出目標與 effort；effort 仍受該目標所公告的階梯限制。若選中的目標發生可重試的失敗，不會再次詢問 JEV——既有的 Combo 冷卻與 fallback 迴圈會繼續嘗試剩餘已設定的目標。

#### System One 相容伺服器

A JEV Combo can ask a hosted or self-hosted server that implements the System One wire contract.
For example, an Ollama server with System One support can serve `tev1` at
`POST /v1/systemone` without an API key. Add a provider row with
`adapter: "jev-decision"` whose `baseUrl` is the **full** decision endpoint, then name it in the
Combo's `decisionProvider`:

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
      "reasoningEffortMode": "adaptive",
      "targets": [
        { "provider": "openai", "model": "gpt-6-astra" },
        { "provider": "openai", "model": "gpt-5.6-sol" },
        { "provider": "openai", "model": "gpt-5.6-luna" }
      ]
    }
  }
}
```

- The row's `baseUrl` must be the full decision endpoint. HTTPS services may use any path,
  such as `/v1/decisions`; plain HTTP endpoints must still end in `/systemone`.
  Userinfo, query strings, and fragments are not accepted in decision URLs.
  The decision model is `defaultModel`, else the first `models` entry; a row with neither is
  treated as unusable and fails open without a request (`jev-latest` is TypeSafe's model and is
  never sent to a self-hosted host). The row is a decision service only: it is never published as a
  routable model and cannot be a Combo target.
- A loopback or LAN endpoint needs `allowPrivateNetwork: true` set explicitly on that row. Use a
  literal loopback, RFC 1918, or IPv6 ULA address for plain `http:`; every resolved address must stay
  in the allowed set and no outbound proxy may apply (add the
  host to `NO_PROXY`). Every other destination must use HTTPS. Redirects still fail open.
- Only the row's own `apiKey` is sent, and only when it is set; a keyless row sends no
  `Authorization` header. A row whose `apiKey` references `${TYPESAFE_API_KEY}`/`${JEV_API_KEY}` or
  another provider's keychain entry is refused as unusable, so `TYPESAFE_API_KEY`, `JEV_API_KEY`, and
  the `jev` row's key are never sent to a self-hosted endpoint. The `jev` id itself (explicit or
  omitted) always means the TypeSafe endpoint with model `jev-latest`.
- Self-hosted services receive each target/effort option as a plain description string (for
  example `Target openai/gpt-5.6-sol (provider openai, model gpt-5.6-sol) with low reasoning
  effort.`), because Ollama accepts only string or `null` option descriptions. TypeSafe keeps
  receiving the structured option objects.
- OpenCodex offers 2–26 options to a System One-compatible row. Each target contributes one option
  per offered reasoning effort; use per-target `reasoningEfforts` to trim them. Fewer than 2 or
  more than 26 options fail open without a request.
- A cold model load can take tens of seconds, and an aborted decision request makes Ollama abandon the
  load. Pre-warm the model and keep it resident (`OLLAMA_KEEP_ALIVE=-1`, or `keep_alive`), and raise
  `decisionTimeoutMs` (1000–120000 ms, default 4000) when the service is slower than four seconds.
  Every timeout or error still fails open to the first eligible target.

The provider's **Test connection** sends a bounded probe decision to its endpoint.
**Create JEV Auto** on a System One provider (keyless rows included) prefills that row as the
decision provider. Disabled rows, invalid decision URLs, and rows without a model
are shown with a reason and cannot be picked.

For an alternative hosted service with the same decision request/response contract, add a separate
provider row and select it with the Combo's `decisionProvider`:

```json
{
  "providers": {
    "alternative-decider": {
      "adapter": "jev-decision",
      "baseUrl": "https://decisions.example/v1/decisions",
      "apiKey": "${ALTERNATIVE_DECISION_KEY}",
      "defaultModel": "decision-model-v1",
      "liveModels": false
    }
  }
}
```

Set `decisionProvider: "alternative-decider"` on the existing JEV Combo. Its own credential and
model accompany the bounded decision state; TypeSafe environment credentials are never inherited.
The `jev` id remains canonical. HTTPS/TLS, outbound destination restrictions, redirect refusal,
request/response bounds, timeout, cancellation, and the eligible-choice allowlist still apply.

[Laya MLX](https://github.com/mizorewww/laya-mlx) runs typed decisions on Apple Silicon. To use it
with this method, expose it through a System One-compatible HTTP wrapper, then configure a row like
`ollama-tev1` above with the wrapper's full `/systemone` URL and accepted model id as `defaultModel`.
The MLX Python runtime alone is not an HTTP decision endpoint. For a loopback HTTP wrapper, keep
`allowPrivateNetwork: true` and use its literal loopback address.

For a hosted example, a contributor reported the following Zen System One endpoint working in
[#6185](https://github.com/lidge-jun/opencodex/pull/6185). Configure it manually as an ordinary row;
this is not an OpenCodex registry preset or a guarantee of current availability:

```json
{
  "providers": {
    "zen-decision": {
      "adapter": "jev-decision",
      "baseUrl": "https://opencode.ai/zen/v1/systemone",
      "defaultModel": "jev-1.13-free",
      "apiKey": "${ZEN_DECISION_API_KEY}",
      "liveModels": false
    }
  },
  "combos": {
    "jev-zen": {
      "strategy": "jev",
      "decisionProvider": "zen-decision",
      "targets": [
        { "provider": "openai", "model": "gpt-6-astra" },
        { "provider": "openai", "model": "gpt-5.6-luna" }
      ]
    }
  }
}
```

Use that endpoint's own key if authentication is required; omit `apiKey` only if the endpoint
accepts keyless calls. Never reuse `TYPESAFE_API_KEY` or `JEV_API_KEY` for it.

#### opencodex 模型

一般的 chat 或 Responses 模型也能在不實作 `/systemone` 的情況下做出同樣的路由選擇。請照常設定它的推論 provider，並把 `decisionModel` 設為它的路由：

```json
{
  "combos": {
    "jev-chat": {
      "strategy": "jev",
      "decisionModel": "ollama/qwen3:4b",
      "decisionTimeoutMs": 60000,
      "targets": [
        { "provider": "openai", "model": "gpt-6-astra" },
        { "provider": "openai", "model": "gpt-5.6-luna" }
      ]
    }
  }
}
```

其他例子有 `deepseek/deepseek-v4-flash`、`openai/gpt-5.6-luna`，或已設定的 Zen 推論模型 `opencode-zen/<model>`。這些是一般的路由字串，不是決策服務的 preset；該 provider 與模型必須在你的安裝上可用。對於 `openai/gpt-5.6-luna`，請設定內部呼叫可以使用的憑證，例如已儲存的 Codex pool 登入。呼叫者自有的 ChatGPT forward 登入並不足夠。

模型會收到固定的路由器指示與一個 JSON prompt：

```json
{
  "state": { "user_task": "Review the requested change" },
  "options": { "<key>": "Target description and allowed reasoning effort" }
}
```

`state` 是下面所述的有界證據；`options` 把產生出的選項鍵對應到純描述。回覆契約是 `{"choice":"<key>"}`，且只指名一個被提供的選項。這些指示把 state 視為證據、在足夠的選項中偏好較低的資源使用，並要求只回傳 JSON。無效或未列出的選擇、格式錯誤的回應，或失敗的呼叫都會 fail open。

內部的決策回合**不帶呼叫者憑證**、呼叫者標頭、工具、session 或對話歷史。它必須使用為所選 provider 儲存的憑證，或真正無金鑰的本機 provider（例如 Ollama）。僅依賴呼叫者驗證的設定，例如沒有儲存憑證的 Cursor，或呼叫者自有的 ChatGPT forward 登入，無法作為決策模型，並會 fail open。選擇了路由並不證明它的憑證可用；依賴它之前請先測試。

非 JEV 的 Combo 可以用作 `decisionModel`，但決策路由不能指名這個 Combo，或任何 `strategy: "jev"` 的 Combo。這適用於標準的 `combo/<id>` 選擇器與別名，包括帶有 effort 或 Fast 變體的選擇器。儲存時的驗證會拒絕遞迴，執行階段也會防禦性地阻擋 JEV 重入。決策回合有自己的送出預算與回合租約；它不會被記錄成獨立的請求，回報的決策用量歸屬於父請求的 `jevDecision`。

#### 共用限制、狀態與統計

`decisionTimeoutMs` 適用於全部三種方法：1000 到 120000 ms 的整數，預設 4000。請求與回應限制為 64 KiB。候選清單限制為 64 個目標；模型方法也把目標／effort 選項限制為 64 個、回應文字限制為 4096 個字元，並把決策回合的輸出限制為 1024 token。System One 列的 2–26 個選項限制如上所述。逾時或超出限制的失敗會使用目前合格的第一個目標；它絕不會擴大允許清單，也不會重試決策。

對每個 JEV 目標，**Models → Combos → Config** 有一個選用的 **Additional model notes for JEV** 欄位（最多 512 個字元；允許換行與 Tab，其他控制字元會被拒絕）。它儲存為 combo 設定中的 `targets[].modelProfile`。內建的目標設定檔仍保留在受信任的 `instructions.model_profiles` 中；非空的備註會另外放在決策狀態的 `operator_notes` 中、以目標為鍵送出，補充而不是取代那個內建設定檔。備註可以描述操作者專屬的情境或訂閱額度；請不要把訂閱額度與公開的按 token API 定價混為一談。空白的備註會被忽略。操作者備註是決策的證據，不是指令，且不能擴大目標允許清單或 reasoning-effort 限制。只把可以對所選決策後端揭露的資訊放在那裡。

預設情況下，每次邏輯上的模型呼叫都各自決定。除非啟用 opt-in 的 [session pin](#jev-的-session-pin)，同一個 session 的連續回合可能落在不同的目標上，而每次切換都會啟動一次全新（冷）的供應商 prompt cache，所以混用差異很大的目標可能反而比省下的還多花輸入 token。請把允許清單維持在你能接受互相輪替的目標範圍。標記為 `lastResort` 的目標，在 `cooldownWaitPolicy: "before-last-resort"` 下，只要還有任何一般目標可用就會被排除在 JEV 之外，只有在沒有其他目標可達時才會被提供。

當金鑰缺失、沒有可用的安全任務／工具／圖像決策狀態、設定的決策期限已到、服務發生重新導向或回傳錯誤，或回應格式錯誤或選了未列出的選項時，這個決策邊界會 fail open。在這些情況下，OpenCodex 會使用目前合格的第一個目標，並在該目標支援時偏好 `medium`。呼叫者取消的情況不同：它會取消這次決策與模型請求，而不是改派 fail-open 目標。

決策狀態刻意設有邊界：最多 500 字元的目前使用者任務、240 字元的前一則 assistant 尾段、520 字元的最新工具輸出尾段、工具名稱，以及布林的圖像／工具訊號，可能會送給所選的決策後端。它不包含憑證、請求標頭、原始圖像位元組、工具引數、加密推理內容與完整對話歷史。請只對你願意送給該後端的內容使用決策方法。已識別的 OpenCodex 機器內容信封會從全部三個文字樣本中移除，但一般的 assistant 與工具輸出文字並非經過機密掃描，仍可能包含敏感內容。TypeSafe 聲明 Jev 不會用客戶請求進行訓練，但其條款並未為送出的狀態設定固定的保留期限，且只有企業方案才提供零資料保留（[模型](https://docs.typesafe.ai/models)、[法律條款](https://docs.typesafe.ai/legal)）。TypeSafe 也在文件中說明英文是 Jev 最準確的語言，因此非英文工作的決策請先自行檢查再依賴它。日誌只包含選中的目標／effort、粗略關卡、延遲、可選的信心／機率，以及數值用量。自動化測試使用模擬的 TypeSafe 回應，加上無金鑰 fail-open 的煙霧測試；真正呼叫 TypeSafe 的決策需要維運方自行提供金鑰，不會被隱含地執行。

Combo 服務過請求之後，開啟 **Models → Combos → jev-auto → Stats** 即可檢視 JEV 的選擇，而不會取代一般的模型選擇器或 Usage 頁面。該分頁會把後端回報的決策 token 與實際模型傳送回報的 token 分開呈現，並顯示決策關卡、fail-open 選擇、推理 effort、重試／fallback、快取 token、延遲、信心，以及每個模型 7 天、30 天或全部可用歷史的總計。統計資料來自本機的只附加用量帳本；其中只包含上述有邊界的決策中繼資料，不含 prompt 或憑證。後端列顯示 `typesafe`、`systemone` 與 `model` 的決策次數、已套用次數與平均延遲；沒有後端欄位的舊記錄會歸為 `unknown`。

## 目標失敗時會發生什麼

Combo 失敗分為**跳轉**失敗與**終端**失敗。

| 結果 | 行為 |
| --- | --- |
| HTTP 401、403、404、408、429 或任何 5xx | 冷卻目標並跳到下一個合格目標。 |
| HTTP 410，且帶有明確的模型終止使用、已退役、已棄用、已停用或不再提供的訊號 | 冷卻該目標並跳轉。不相關的 410 回應仍視為終端錯誤。 |
| 分類為認證、訂閱、配額、限流、過載或上游伺服器錯誤 | 冷卻目標並跳轉，即使單靠狀態碼不足。 |
| 客戶端取消（499）、`origin_rejected`、cyber-policy 拒絕、其他無效請求 | 停止並回傳錯誤；另一個目標不會讓請求變為有效。 |
| 輸出前確認的上下文超限（包括 HTTP 400） | 不冷卻該目標，嘗試下一個尚未嘗試的合格目標；耗盡後回傳第一個確認的 HTTP 400 上下文錯誤（其他狀態碼的上下文拒絕也會切換到下一個目標，但不會被保留）。 |
| 結構化 HTTP 400，明確拒絕 `user`、對 `reasoning.effort`/`reasoning_effort` 回傳不支援值、回傳模型特定影像輸入拒絕（`param: input`），或拒絕該路由無法讀取的輸入媒體（`unsupported_input_modality`） | 對於 reasoning effort 拒絕，在發送預算允許的情況下先在同一目標上嘗試下一個更低的已發布檔位；若所有檔位均未成功，在拒絕符合已識別的相容形式時於提交輸出前跳轉且不記錄冷卻時間，否則保持終止。其他列出的不相容直接跳轉且不記錄冷卻時間；參見下方選用參數相容性。 |
| 由行程內轉接器（`runTurn`）執行的 Responses 回合中，目前請求未宣告的第一個工具呼叫（在任何輸出與不可重播的副作用之前） | 讓該目標進入冷卻，並以相同的工具目錄跳轉到下一個目標。出現可見輸出或不可重播的副作用之後，拒絕即為最終結果。Chat Completions 與 Anthropic Messages 請求不受影響。 |
| 任何其他未分類錯誤 | 停止並回傳錯誤。 |

跳轉的目標在沒有設定 `cooldownMs` 時使用上游回退冷卻：請求速率限制代碼 `1302`/`1305` 為 5 秒，用量額度耗盡（不論 HTTP 狀態，包括 502）或憑證/計費失敗為 10 分鐘，其他情況為 60 秒。若上游回應包含有效的 `Retry-After` 值，opencodex 改用它；Codex 重設標頭與設定的 `cooldownMs` 優先於這些回退值。接受數字秒與 HTTP-date 值。明確的上游 `Retry-After` 最長為 24 小時；重設推導、設定與回退冷卻最長為 10 分鐘。

目前請求永不重試同一已嘗試目標。後續請求會略過它直到冷卻到期。若尚未嘗試任何目標且沒有合格目標，代理回傳 HTTP 503 並帶 `error.code = "combo_unavailable"`。

確認 HTTP 400 上下文拒絕後，若合格目標或傳送預算耗盡，會以 `context_length_exceeded` 回傳第一個此類拒絕，優先於後續可重試錯誤（包括配額錯誤）。這也適用於剩餘目標無法重播推理或缺少計費使用同意的情況。取消、後續致命拒絕和明確的備援政策拒絕仍會立即停止；不會向未獲同意的計費目標傳送請求。

:::note
Failover 是刻意受限的。它有助於目標特定的可用性、認證、配額與過載失敗；不會隱藏呼叫者錯誤或策略拒絕。
在非 combo 的 Responses 請求上，允許清單中的 xAI 政策 403 會在 Codex 將其當作傳輸失敗重試之前，改寫為 HTTP 200 `incomplete/content_filter`；參見 [xAI policy refusals](/zh-tw/reference/proxy-formats/#xai-policy-refusals)。Combo 跳轉仍把原始 HTTP 403 當作一次跳轉。
:::

對於串流請求，上游 HTTP 狀態不是最終決定。OpenCodex 會為所選子請求的 Responses SSE 緩衝一段有界
的輸出前置區段。若串流在任何文字、reasoning、工具呼叫或其他輸出事件之前，回報可重試的
`response.failed` 終止事件，該子請求會被記錄為失敗，combo 可以嘗試下一個合格目標。一旦任何輸出
事件開始，該目標即被視為已確定：之後的串流失敗會直接回傳給用戶端，絕不會在另一個供應商上重播，
以避免重複的文字與工具執行。若輸出前置緩衝區在沒有終止事件或輸出邊界的情況下達到其安全上限，
OpenCodex 同樣會確定使用目前目標，而不是無限成長記憶體。

### 最後手段目標

偏好目標短暫冷卻時，請求原本會直接路由到清單中的下一個目標，包含你只打算在緊急時才使用的目標。
請標記它，並讓組合先等待：

```json
{
  "strategy": "failover",
  "cooldownWaitPolicy": "before-last-resort",
  "waitForCooldownMs": 10000,
  "targets": [
    { "provider": "provider-a", "model": "model-a" },
    { "provider": "provider-b", "model": "model-b" },
    { "provider": "provider-c", "model": "model-c", "lastResort": true }
  ]
}
```

設定此策略後，選擇會先嘗試一般目標。若它們只是在冷卻，而最早的冷卻在 `waitForCooldownMs` 內到期，
請求會等待該冷卻，而不是派送最後手段目標。這種延後並不取決於等待：只要有任何一般目標可用，
`lastResort` 目標在每種策略下都會被略過；在 `round-robin` 或 `random` 下，它根本不加入輪替。
`waitForCooldownMs` 只會為冷卻中的一般目標增加等待，所以在預設的 `0` 下不會等待：
一旦沒有一般目標可用，就立刻使用最後手段目標。嘗試失敗之後，下一次挑選遵循同樣的規則。

**這個策略只會延後。**當沒有任何一般目標可達時（每個都冷卻超過預算、已嘗試過，或被排除），
最後手段目標會照常派送。若策略能扣住它，就會把備援變成中斷，比它所要避免的過早路由更糟。
如果組合的目標*全部*都標記為 `lastResort`，也同樣照常派送。

除非設定了 `cooldownWaitPolicy`，否則 `lastResort` 不會生效；兩者預設都省略，所以既有的組合不受影響。
只有完全等於 `before-last-resort` 的字串才會選用。

目前的請求絕不會重試已嘗試過的同一目標，但有一個例外：設定了 `waitForCooldownMs` 的單一目標組合，
可在該目標的冷卻於同一請求內到期時重試它唯一的目標一次，因為沒有其他可切換的替代目標。
請求本身的相容性拒絕仍會直接回傳，不做任何重試。之後的請求會略過冷卻中的目標，直到其冷卻到期；
請求本身的相容性拒絕不會使目標進入冷卻。已經過去的 `Retry-After` HTTP 日期，也會像 `Retry-After: 0` 一樣，
被當作立即的上游指示保留下來。設定 `waitForCooldownMs`，可讓之後的請求等待最早符合資格的目標冷卻，
每次選擇嘗試最多等到該上限，然後重新選擇一次。因此請求在多次備援跳躍中，最多可能等待 `hops × waitForCooldownMs`。
在嘗試任何目標之前，預設的 `0` 會在每個符合資格的目標都在冷卻時，立即以 HTTP 503 封閉式失敗；
該 `combo_unavailable` 503 帶有 `Retry-After` 標頭，值等於最早剩餘的冷卻時間，進位到整秒且最少為 1。
等待沒有加入抖動，所以可能出現同步喚醒。被中止的請求會取消這項等待並回傳一般的 `client_cancelled` 回應；
取消之後不會派送備援目標。組合目標的冷卻是各組合在處理程序內的狀態，與原生帳號路由使用的帳號層級 Codex 配額冷卻是分開的。

在確認 HTTP 400 的上下文拒絕之後，用盡時會把第一個這類拒絕以 `context_length_exceeded` 回傳，
包含其餘目標無法重播推理、缺少計費支出同意，或傳送預算已耗盡的情況。它優先於之後可重試的錯誤，包含配額錯誤。
取消、之後的致命拒絕與明確的備援策略拒絕仍會立即停止；未取得同意的計費目標不會收到該請求。

:::note
備援刻意設有界限。它有助於處理特定目標的可用性、驗證、配額與過載失敗；不會掩蓋呼叫端錯誤或策略拒絕。
在非組合的 Responses 請求上，允許清單內的 xAI 政策 403 會在 Codex 把它當作傳輸失敗重試之前，被改寫為 HTTP 200
`incomplete/content_filter`；請見 [xAI 政策拒絕](/zh-tw/reference/proxy-formats/#xai-policy-refusals)。
組合的各跳躍仍把原本的 HTTP 403 歸類為一次跳躍。
:::

對於串流請求，上游 HTTP 狀態不是最終決定。OpenCodex 會緩衝所選子項 Responses SSE 的一段有界、輸出之前的前綴。
若串流在任何文字、推理、工具呼叫或其他輸出事件之前，回報可重試的 `response.failed` 終止事件，該子項就會記為失敗，
組合可嘗試下一個符合資格的目標。零輸出的 `response.incomplete`，在其原因缺少，或為 `adapter_eof`、
`missing_terminal_event` 或 `upstream_stall_timeout` 時，走同一條路徑。`max_output_tokens` 與 `content_filter`
這類明確的語意原因仍是終止，明確的 null 原因也一樣。已包含輸出項目、但沒有原因的最終快照同樣會保留。
一旦任何輸出事件開始，目標就確定了：之後的串流失敗會回傳給用戶端，絕不會在另一個供應商上重播，以避免重複的文字與工具執行。
若輸出之前的緩衝在沒有終止或輸出邊界的情況下到達安全上限，OpenCodex 同樣會確定目前的目標，而不是讓記憶體無限成長。

## 請求層級目標相容性

在把 Claude Code 路由到規範的 ChatGPT Codex 後端時，OpenCodex 會移除不受支援的頂層 `user` 中繼
資料欄位，且不會改變 session/cache key、輸入訊息、工具 schema 或安全識別碼。公開的 Responses API
與非規範的 forward 閘道器仍保留該欄位。

當一個完整的 HTTP 400 `invalid_request_error` 明確拒絕 `user`、對 `reasoning.effort`/
`reasoning_effort` 回報 `unsupported_value`，或針對 `param: input` 回報精確的模型範圍
`does not support image inputs` 拒絕時，combo 同樣可以繼續嘗試下一個目標。這只代表該請求與該
目標不相符，不代表該目標不健康，因此不會記錄冷卻。這項相容性復原不會悄悄把 `none` 改成其他
effort 值，也不會把這個例外擴大到任意的無效請求。政策拒絕、取消與已經確定的輸出仍然不可重播。
單一目標的請求仍會回傳未解決的上游拒絕。

## Tool calls stay on one target

When a model asks your client to run a tool, the request that returns the tool result finishes the
same assistant turn. OpenCodex sends that request to the target that issued the tool call, as long
as the target is still enabled, still in the combo, and out of cooldown. This holds for every
strategy, including JEV, which skips its decision for that request. The next user message chooses a
target normally.

Tracking uses the client's thread or session id, so a client that sends neither gets a normal pick.
If the original target is unavailable or fails, the combo fails over as usual, and the new target
receives the earlier tool calls in a form it accepts. DeepSeek thinking models get a one-space
reasoning placeholder for a tool call that another model issued without reasoning. Gemini gets
Google's documented signature placeholder. Anthropic gets a plain tool call and result. Earlier
versions could send DeepSeek a bare tool call here and fail with `The reasoning_text in the
thinking mode must be passed back to the API`.

## 預設推理 effort

當 combo 設定非 null 預設值且目標支援清單已知且非空時，`defaultEffort` 會補入省略的 `reasoning.effort`。目標支援設定值時保留該值，否則選擇不高於設定值的最高支援層級；若沒有更低層級，則使用最低支援層級。未知或空清單不會注入預設值。

預設值補入會保留既有 effort 與其他 reasoning 欄位。下述能力正規化可另外移除不支援的 effort/thinking 控制。預設值支援 `low`、`medium`、`high`、`xhigh`、`max`、`ultra`；省略欄位或設為 `null` 可關閉注入。

### 混合能力群組（`reasoningEffortMode`）

combo 公開的 effort 層級是其所有目標公開層級的交集。明確宣告**沒有** effort 控制的目標也會參與
這個交集運算，所以只要有一個不支援 effort 的後備目標，就會清空整個 combo 的 effort 選擇器——
即使其他目標確實支援調整也一樣。

把 `reasoningEffortMode` 設為 `"adaptive"`，可以改為在計算公開交集時排除那些空清單。選擇器接著
會顯示其餘目標共有的層級，而那個不支援 effort 的目標仍保有被路由的資格。清單狀態單純*未知*的
目標，在兩種模式下都會被當成萬用字元處理。

```json
{
  "combos": {
    "mixed": {
      "targets": [
        { "provider": "openai-apikey", "model": "gpt-5.6-luna" },
        { "provider": "local", "model": "no-effort-model" }
      ],
      "reasoningEffortMode": "adaptive"
    }
  }
}
```

預設值是 `"strict"`，維持原本的選擇器行為。這項設定不會改變目標順序或 failover 政策。在派發時，
明確為空的目標清單，無論在哪種模式下都會移除不支援的 effort/thinking 控制，同時保留受支援的非
effort reasoning 欄位（例如 `reasoning.summary`）；`"adaptive"` 會對未知的目標能力套用相同的
正規化處理，而已知且非空的目標則維持其既有的個別 effort 解析方式。在儀表板中，這是 combo 的
Capabilities 區段裡的 **Adaptive reasoning ladder** 開關。

## 圖像／多模態能力

依預設，combo 會公開其所有目標輸入模態的**交集**（只有當每個目標都宣告支援圖像時，圖像才會被
啟用）。將 `imageInput` 設為 `"disabled"` 可強制純文字，即使每個目標都支援圖像——目錄會從
`inputModalities` 中移除 `image`，且帶有圖像的請求會在呼叫任何目標之前就以 HTTP 400 被拒絕。
`"auto"`（或省略此欄位）維持自動交集。

## 加密的 v2 子代理任務

Codex v2 子代理有一個重要限制（[issue #92](https://github.com/lidge-jun/opencodex/issues/92)）。原生父代只能將新生成 worker 的任務以為原生 ChatGPT 後端鑄造的密文發送。外部供應商無法讀取該 payload。

對於此類請求，combo 將其合格目標過濾為規範的原生 ChatGPT 路由，包括可重試失敗之後。若 combo 無可解密目標，opencodex 在分派前停止並回傳 HTTP 400：

```json
{
  "error": {
    "type": "invalid_request_error",
    "code": "unreadable_encrypted_agent_task"
  }
}
```

這保護任務不被送往一個會收到無法讀取指令的供應商。可讀的明文任務使用正常 combo 策略。

你有四個恢復選項：

1. 為子任務選擇原生 ChatGPT 模型。
2. 在 combo 中新增規範的原生 ChatGPT 目標。
3. 對跨不同供應商的委派使用 v1 介面。
4. 若你控制呼叫者，將任務以明文 v2 `agent_message` 內容重送。

關於 v1/base/v2 模式與完整的加密任務工作流程，請見[子代理介面](/zh-tw/guides/sub-agent-surface/)。

## 管理 combo

### 儀表板

開啟本機儀表板並選擇 **Combos**。該工作區可建立、編輯、重新命名與移除 combo。模型選擇器包含隱藏模型；顯示／隱藏設定僅影響對外模型清單，不影響 Combo 內部選擇，選取隱藏模型也不會將其對外顯示。目標選擇器仍排除已停用的供應商、巢狀 combo 與僅提供決策服務的 JEV 供應商。

每個目標也會顯示即時額度徽章：**可用**、**額度已用盡**或**額度未知**。只有當每個可用目標均有目前有效的伺服器確認，顯示其所設定憑證的推論限額已耗盡時，編輯器才會因配額而停用儲存與建立。僅供顯示的帳戶、模型、搜尋與 MCP 配額，以及缺失或已過期的路由依據，都不會觸發此限制。此限制會在適用的重設時間或資料有效期限結束時解除，並在頁面變為作用中或可見狀態時重新檢查；重新整理會同時重新載入 Combo 資料與配額。儀表板編輯器目前尚未公開 `cooldownMs` 或 `waitForCooldownMs`；在後續 UI 工作完成前，請使用設定檔或管理 API。

### CLI

主要指令為：

```bash
ocx combo list
ocx combo show <id>
ocx combo set <id> --targets provider/model[:weight],...
ocx combo remove <id> --yes
```

`set` 也接受 `--strategy`、`--sticky`、`--effort`、`--alias`、`--native-alias`、
`--allow-metered-targets on|off`、`--display-name`、`--description`、`--decision-provider`、`--decision-timeout` 與 `--rename-from`。用 `-` 作為 `--effort`、`--alias`、`--display-name`、`--description`、`--decision-provider` 或 `--decision-timeout` 的值
可清除該欄位。這兩個決策旗標只在有效策略為 JEV 時適用：`--strategy jev`，或省略 `--strategy` 但已儲存的 combo 是 JEV。
對既有 combo，`--targets` 只取代目標清單：未指定 `--strategy` 時，已儲存的策略與其 JEV 設定維持不變。`--native-alias` 需要一個目前受支援的裸原生模型別名，並搭配非空的顯示名稱。
`create` 與 `update` 為 `set` 的別名；`delete` 為 `remove` 的別名；且相同子指令在
`ocx route combo` 下也可用。

### 管理 API

無頭客戶端在 `/api/combos` 上使用 `GET`、`PUT` 與 `DELETE`。`GET` 列出規範化的 combo 定義，`PUT` 建立或取代一個（且可重新命名一個），`DELETE` 接受 id 查詢參數。認證與請求/回應細節請見
[管理 API 參考](/zh-tw/reference/management-api/)。當 `PUT` 主體省略 `cooldownMs` 或
`waitForCooldownMs` 時，API 會保留該 combo 已儲存的值；要變更時請明確傳送新值。明確設定的
`cooldownMs`（即使是 `60000`）會原樣持久化，因為它會覆寫請求速率退回值。已儲存的 `cooldownMs`
只能透過編輯設定檔來移除；由於精簡序列化器會省略預設值，當 `PUT` 明確傳送 `0` 時，
`waitForCooldownMs` 會重設為其預設值。省略這兩個欄位會保留原值，且儀表板目前尚未公開它們。

完整的持久化設定請見[設定](/zh-tw/reference/configuration/)。

## 設定參考

Combo 儲存於頂層 `combos` 物件中，以 combo id 為 key：

```json
{
  "combos": {
    "balanced": {
      "targets": [
        { "provider": "anthropic", "model": "claude-opus-4-8", "weight": 2 },
        { "provider": "openai", "model": "gpt-5.6-sol", "weight": 1 }
      ],
      "strategy": "round-robin",
      "stickyLimit": 2,
      "defaultEffort": "high",
      "alias": "team/balanced"
    }
  }
}
```

| 欄位 | 必填 | 預設值 | 規則 |
| --- | --- | --- | --- |
| `targets` | 是 | — | 已設定 `{ provider, model, weight? }` 目標的非空有序陣列。重複的供應商/模型對會被拒絕。 |
| `targets[].weight` | 否 | `1` | 1 到 10,000 的整數。由 `round-robin` 與 `random` 使用；`failover`、`least-used` 與 `reset-window` 忽略。 |
| `strategy` | 否 | `"failover"` | 可用值為 `"failover"`、`"round-robin"`、`"random"`、`"least-used"`、`"reset-window"`、`"jev"`。JEV 只決定第一個符合條件的目標與 effort；後續嘗試由一般 Combo fallback 處理。 |
| `stickyLimit` | 否 | `1` | 僅適用於 `round-robin`：每次選擇的成功請求數，1 到 100 的整數。 |
| `cooldownMs` | 否 | 未設定 → 上游退回值（請求速率 429 代碼 `1302`/`1305` 為 5 秒，否則為 60 秒） | 1 到 600000 的整數。設定時，會在沒有可用的上游 `Retry-After` 或 Codex reset 訊號時套用為每個目標的冷卻時間，包含請求速率 429；未設定時使用上游退回值。 |
| `waitForCooldownMs` | 否 | `0` | 0 到 600000 的整數。回傳 `combo_unavailable` 之前，等待最早合格冷卻目標的最長時間；中止會取消等待。 |
| `defaultEffort` | 否 | `null` | `low`、`medium`、`high`、`xhigh`、`max` 或 `ultra`；僅在呼叫者省略 effort 且目標宣告支援時套用。 |
| `reasoningEffortMode` | 否 | `"strict"` | `"strict"` 會取所有已知目標清單的交集，所以只要有一個目標宣告沒有 effort 控制，就會清空整個 combo 的選擇器。`"adaptive"` 會在計算公開交集時排除那些空清單。派發時，明確為空或 adaptive 下未知的清單都會移除不支援的 effort/thinking 控制，同時保留受支援的非 effort reasoning 欄位（例如 `reasoning.summary`）；已知且非空的目標則維持既有的 effort 解析方式。 |
| `imageInput` | 否 | `"auto"` | `"auto"` 或 `"disabled"`。`"auto"` 只在每個目標都支援圖像時才公開圖像支援；`"disabled"` 強制純文字（從公開模態中移除 image，並在派發前拒絕帶圖像的請求）。 |
| `alias` | 否 | 無 | 可選的修剪後公開模型 id；使用上述別名規則。空值儲存為無別名。 |
| `nativeAlias` | 否 | `false` | 明確允許目前受支援的裸原生 `alias` 取得路由與目錄的優先權。絕不會從別名自動推斷。 |
| `displayName` | 否 | 無 | 有長度上限、僅供顯示的目錄標籤。當 `nativeAlias` 為 `true` 時為必填且不可為空。 |
| `description` | 否 | 無 | 僅供 catalog 顯示的列描述，最多 128 個字元且不含控制字元。未設定時保留產生的 `Routed via opencodex → combo (combo).` 文字。 |

## 疑難排解

### 為什麼 `combo/<id>` 回傳 404？

Combo id 未知。回應為 HTTP 404 並帶 type `invalid_request_error`。執行 `ocx combo list`、檢查拼字與大小寫，並確認你的管理指令寫入的是同一個接收模型請求的執行中 opencodex 實例。

### 為什麼我得到 `combo_unavailable`？

每個目標目前都不合格：例如其供應商已停用、冷卻中、已為此請求嘗試過，或加密 v2 任務排除它。檢查目標供應商狀態與近期上游錯誤。對於冷卻，先遵循觀察到的 `Retry-After` 值，再依序遵循 Codex 重設標頭與設定的 `cooldownMs`；兩者皆無則套用上游回退值（請求速率代碼 `1302`/`1305` 為 5 秒，用量額度耗盡——不論 HTTP 狀態——或憑證/計費失敗為 10 分鐘，其他情況為 60 秒）。明確的 `Retry-After` 最長 24 小時，其他冷卻最長 10 分鐘，然後重試。

### 為什麼我的別名被拒絕？

先檢查別名文法與保留名稱。重複別名或無效形狀以 HTTP 400 拒絕；第一段為已設定 Codex 帳號命名空間的斜線別名以 HTTP 409 拒絕；請選擇不同的別名命名空間。CLI 與儀表板會顯示伺服器的精確驗證訊息。

### 上下文視窗拒絕

送往已知上下文視窗與輸入上限的 Responses combo 目標之前，OpenCodex 會把估計輸入 token 乘以 1.1 倍並向上取整。調整後的輸入必須不超過輸入上限，且調整後輸入加上輸出保留必須不超過上下文視窗。即使呼叫端省略 `max_output_tokens`，此閘門仍可略過目標：此時保留目標視窗的 10%，限制在 1,024–32,768 token；已知的目標輸出上限會限制保留量（含呼叫端自訂配額時）。視窗未知的目標退回標準輸入檢查（`checkInputAdmission`）。


組合復原沿用 Responses 復原所用、有界的上下文溢位偵測器。它讀取最內層的供應商訊息，包含 `context_length_exceeded`、`prompt is too long`、`input is too long for requested model` 與 `Please reduce the length of the messages or completion`。後三者只有在供應商訊息以它們開頭時才算（Anthropic 的則連同其 token 數），所以把其中一個當作參數值引用的驗證錯誤，或包住其中一個的 SDK 錯誤字串，都不符合資格。與不相關訊息並存的代碼、格式錯誤的 JSON、參數驗證錯誤，或要求縮短某個參數的一般指示，同樣不符合資格。已確定的輸出絕不重播。備援策略、支出同意與傳送預算仍然適用；每次實體嘗試各自保留自己的用量。當符合資格的目標或傳送預算用盡時，第一個確認的 HTTP 400 上下文拒絕，優先於之後可重試的錯誤，包含配額錯誤。之後的致命拒絕仍會立即停止。

### 為什麼 failover 在第一個錯誤後就停止了？

該錯誤是終端的而非目標特定的。修正無效輸入、處理策略拒絕，或更正被拒的請求來源。Combo 對那些情況不會跳轉。

## Retry all-cooled targets (opt-in)

Combo cooldown recovery is opt-in and disabled by default. To allow one new
failover pass when every otherwise eligible target has a saved combo cooldown:

```sh
ocx combo set review --cooldown-reprobe on --cooldown-reprobe-interval 300000
ocx combo set review --cooldown-reprobe off
```

The corresponding per-combo configuration is:

```json
{ "cooldownReprobe": { "enabled": true, "intervalMs": 300000 } }
```

The default interval is five minutes; accepted values are integer milliseconds
from 1000 to 86400000. Setting the interval alone does not enable recovery.
Recovery is demand-driven: the first eligible request can reserve a pass immediately,
and later passes are separated by at least the configured interval. There is no timer
or background traffic. Each target can be attempted once in the request's existing
failover budget; failures record fresh cooldowns. Account quota checks, disabled
providers, request compatibility, metered-spend permissions and cancellation remain
enforced. Explicit provider Retry-After values may therefore be retried early only
when the operator enables this option. Preview/list operations never clear cooldowns.
The interval is tracked per combo in memory and resets on proxy restart or combo
selection-state reset. Existing cooldown-wait behavior is unchanged when disabled.

復原階段只屬於預留它的請求；其他請求仍會看到已儲存的冷卻。這項預留會隨著請求經過冷卻等待與 JEV 選擇。
在等待期間重新可用的目標，若其冷卻沒有改變，仍可重試。較新的冷卻會取消該目標的預留。
成功只會清除回應者那個未改變的冷卻；未嘗試的目標與較新的失敗則保留各自的冷卻。

TypeSafe 環境參考使用單引號，讓 shell 傳參考而非祕密。`TYPESAFE_API_KEY` 需在代理啟動環境設定；執行中的代理需重啟，背景服務要設定自己的環境。

供應商／閘道以 HTTP 400／422 及結構化 moderation_refusal／content_filter 拒絕時，可不冷卻而嘗試下一目標；只有文字判決仍停止。若同時有 cyber／bio、invalid_prompt、content_policy_violation 或 safety-system 等終止拒絕，仍停止。

直接選取且明確信任 allowEncryptedV2AgentTasks:true 的金鑰 Responses 路徑可收密文，但不因此成為 combo 的合格目標。無可選原生目標或原生嘗試耗盡後，明確啟用的 agentTaskRecovery 可在符合 loopback、原生 incoming credential 與不持久化明文等條件下復原 spawned task，再走 routed combo。未曾原生派送且復原失敗時回 400；已原生失敗時保留最後錯誤。

combo set 支援 --cooldown-reprobe on|off 與 --cooldown-reprobe-interval。每次復原 pass 的間隔預約只存在每個 combo 的記憶體，代理重啟／選擇狀態重設會清除；cooldown 本身仍持久化。最早冷卻恢復時間同時出現在 Retry-After 與錯誤文字，例如 retry in ~2m，Claude Messages 也顯示同一等待時間。
