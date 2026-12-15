---
title: opencode
description: 在 opencode 使用任何由 opencodex 路由的模型——opencodex 會注入執行時 provider 區塊，不更動你自己的 opencode 設定。
---

opencode 從合併的 JSON 設定層讀取它的 provider，而不是環境變數，因此沒有可注入的
`ANTHROPIC_BASE_URL` 這類插槽。`ocx opencode` 補上這個缺口：它會確保 proxy 正在執行、依
可見目錄組出 provider 區塊，並透過 OpenCode 的內嵌 runtime 層（`OPENCODE_CONFIG_CONTENT`）
注入。

## 快速入門

```bash
ocx opencode
```

這會確保 proxy 正在執行，並以產生的 `provider.opencodex` 與 `providers.opencodex` 區塊啟動
該次 opencode 程序——前者是 opencode V1 讀取的舊拼法，後者是帶有 reasoning-effort 變體的
V2 拼法。額外引數會原樣傳遞：`ocx opencode run "hello"`。

路由模型會出現在選擇器的 `opencodex` provider 底下：

```text
opencodex/kiro/glm-5
opencodex/gpt-5.6-sol      # native slugs stay unprefixed
```

## 各模型的協定

兩個區塊預設都把請求送往 `/v1/responses`：V1 經由 `@ai-sdk/openai`，V2 經由
`@opencode/ai/providers/openai-compatible-responses`。直接路由到使用金鑰或本機驗證的
Chat Completions 供應商的模型，會有逐模型覆寫回 `/v1/chat/completions`（V1 為 `provider.npm`，
V2 為 `package`），讓它的回合維持該供應商自己的線路格式。原生 OpenAI 模型、combo、路由政策，
以及無法解析路由的模型則使用 Responses。要套用協定變更，請重新整理受管理的整合，或重新匯出手動快照。

## Reasoning effort

opencode 把 reasoning effort 呈現為模型的*變體（variants）*。對每個宣告了階梯的模型，
opencodex 會為每個宣告的 effort 各寫一個變體——`none` 會被略過，因為 chat ingress 沒有對應
它的 wire effort——這樣 effort 就能在 opencode 的模型選擇器中選取，而不是被 proxy 釘死。

為此會產生兩個 provider 區塊：

| 區塊 | 由誰讀取 | 是否帶變體 |
|---|---|---|
| `provider.opencodex` | opencode V1（`npm` + `options`） | 否 |
| `providers.opencodex` | opencode V2（`package` + `settings`） | 是 |

只有 V2 拼法會套用 `variants`；寫在舊區塊底下的變體會被解析後捨棄，這就是兩個區塊都要
發出的原因。它們指名相同的 provider 與 model id，opencode V2 會把它們合併成一個 provider
項目，所以選擇器裡不會出現重複的模型。沒有宣告 effort 階梯的模型完全不會帶 `variants` 鍵。

不會寫入 model 層級的預設 effort。只要請求沒有帶 effort，proxy 就會持續套用自己設定的
預設值，所以你在 opencodex 裡變更的預設值會持續生效，而不是被凍結進設定裡。

## 圖像與附件

opencode 是從 model 項目本身判斷一個模型是否接受圖像，它無法向 models.dev 查詢
`opencodex`——這個 provider 不在那裡。因此產生的區塊會帶有 opencode 自己的逐模型能力
欄位 `attachment` 與 `modalities`，這些值取自 proxy 在 `GET /api/models` 回報的中繼資料：

```json
"gpt-5.6-luna": {
  "name": "gpt-5.6-luna (native)",
  "limit": { "context": 272000, "output": 32000 },
  "attachment": true,
  "modalities": { "input": ["text", "image"], "output": ["text"] }
}
```

沒有這些欄位時，opencode 會假設該模型是純文字，並在用戶端就拒絕貼上圖片，圖像因此永遠
不會到達 proxy。這對純文字模型同樣適用：當目錄回報某個由 vision 邊車涵蓋的模型支援圖像
輸入時，opencode 會放行附件，讓邊車在上游呼叫之前先描述它。

寫入的內容來自 `GET /api/models` 中每一列宣告的輸入模態。對於已發現的模型，目錄會為邊車
情境自行加上 `image`；自訂列則依它自己儲存的模態寫入，所以一個宣告純文字的自訂項目，即使
邊車原本會涵蓋它，仍會維持純文字。沒有宣告任何模態的列——例如一個未宣告的自訂模型——只會
保留純粹的項目（`name`，以及在 context window 已知時的 `limit`），opencode 會把它當成純
文字處理。

## 你自己的設定絕不會被修改

啟動器不會複製或改寫 `~/.config/opencode/opencode.json`、專案的 `opencode.json` / `opencode.jsonc`，或任何其他磁碟上的設定層。它可能會讀取全域或專案設定以偵測 `provider.opencodex` 或 `providers.opencodex` 覆寫，而你既有的供應商、agents、keybinds、MCP 項目，以及相對路徑的 `{file:…}` 參考，仍會從原本的檔案解析。

僅就此啟動，opencodex 會透過 OpenCode 的內嵌 runtime 層加入產生的 `provider.opencodex` 與 `providers.opencodex` 區塊。該層在全域／自訂／專案設定之後合併，且只覆寫子程序中衝突的鍵。

| 層 | 搭配 `ocx opencode` 的行為 |
| --- | --- |
| 全域／自訂／專案設定 | 磁碟上維持你寫下的原樣 |
| 內嵌 runtime（`OPENCODE_CONFIG_CONTENT`） | 接收產生的 `provider.opencodex` 與 `providers.opencodex` 兩個區塊（與繼承的內嵌設定合併） |
| 相對 `{file:…}` 路徑 | 仍相對於原本定義它們的設定檔解析 |

若全域或專案設定也定義了 `provider.opencodex` 或 `providers.opencodex`，啟動器會印出資訊提示：該次啟動由 `ocx opencode` 提供的 runtime 層會覆寫它。

## 把區塊放進你自己的設定

`ocx opencode` 只針對單次啟動注入 provider 區塊，意思是普通的 `opencode` 仍然不知道 proxy 的存在。
當你想要一般的 `opencode`——或從不經過啟動器的編輯器擴充功能——也能使用路由模型時，`ocx export`
會為你印出相同的 provider 區塊，讓你合併進自己的設定：

```bash
ocx export --client opencode
```

代理程式必須正在執行。該命令會印出設定內容、規範目的地
（`~/.config/opencode/opencode.json`，或設定 `XDG_CONFIG_HOME` 時位於其下）、合併警告，以及
env 匯出指令。它永遠不會碰那個檔案——前面一節仍然成立，把區塊放進你的設定是你自己的明確行為。

:::caution[合併，不要取代]
把 `provider.opencodex` 與 `providers.opencodex` 兩個區塊都合併進你既有的設定。用匯出的內容取代整個檔案會摧毀你的其他供應商、
agents、keybinds 與 MCP 項目。`ocx export --out` 正是為了這個原因拒絕覆寫既有檔案，所以請把
`--out` 指向暫存路徑，再把這兩個區塊複製過去：

```bash
ocx export --client opencode --out ~/opencodex-opencode.json
```
:::

與啟動器的 runtime 區塊不同，合併後的區塊是靜態快照：它不會跟著你的目錄變動。新增供應商或變更
模型可見度之後，請重新執行 `ocx export`。

合併完成後，在啟動 opencode 之前先匯出 admission key——除非 proxy 在 loopback 上，此時不需要：

```bash
export OPENCODEX_OPENCODE_API_KEY=<your key>
```

## Admission key 不會寫入磁碟

當代理程式要求 API 金鑰時，內嵌 runtime 設定承載的是 opencode 的 `{env:…}` 參考，而不是金鑰本身。Loopback 綁定把該參考用作 `apiKey`；非 loopback 綁定則只透過 `x-opencodex-api-key` 傳送，讓代理 admission 與任何上游 `Authorization` 標頭保持分離。

Loopback 範例：

```json
"options": {
  "baseURL": "http://127.0.0.1:10100/v1",
  "apiKey": "{env:OPENCODEX_OPENCODE_API_KEY}"
}
```

非 loopback 範例：

這是遠端用戶端的手動設定範例。請先設定 TLS 前端，再使用其 HTTPS URL；OpenCodex 本身不終止 TLS，`ocx opencode` 也不會自動探索該 URL。即使在區域網路中，明文 HTTP 也會在傳輸時暴露准入憑證。另一種方式是讓代理繫結回環位址，並使用本機 SSH 通道。請參閱[資料監聽器的 TLS](/zh-tw/guides/remote-hub/#giving-the-data-listener-tls)。

```json
"options": {
  "baseURL": "https://proxy.example.com/v1",
  "headers": {
    "x-opencodex-api-key": "{env:OPENCODEX_OPENCODE_API_KEY}"
  }
}
```

真實值只會經由子程序環境傳遞。優先順序為 `OPENCODEX_API_AUTH_TOKEN`，再來是 hardened service token 檔，然後才是已設定的 API 金鑰——非 loopback 綁定需要後者。

Loopback 綁定（預設的 `127.0.0.1`）不會驗證任何東西，所以 `{env:…}` 這個參考是無作用的，你可以讓這個變數保持未設定。它只有在 `hostname` 設定到 loopback 之外時才重要；見[遠端存取](/zh-tw/reference/configuration/server/#遠端存取)。這把 admission key 是 opencodex 自己的，與
[Providers](/zh-tw/guides/providers/) 底下設定的上游 provider key 無關。

## 還原

沒有需要還原的東西——`~/.opencodex` 下不會寫入產生的設定檔。直接執行 `opencode`，就會完全照你自己的設定讀取。

## 模型限制

只有在目錄回報具權威性的 context window 時，才會寫入 `limit.context`；若沒有，會省略整個 `limit` 區塊，opencode 沿用自己的預設值。

輸出上限使用目錄或產生的中繼資料中已知的模型上限，僅在未知時回退到 `32000`。輸出上限始終不超過 context window；已知低於 `32000` 的上限也會保留。

`opencodex` provider 區塊每次啟動都會重新產生，因此在裡面做的 per-model 調整不會保留。請把自訂項目放在你自己的 provider 鍵底下。

## 慢速本機模型（prefill 逾時）

opencode 會限時等待供應商的第一個回應標頭（目前的 V2 預設為五分鐘），以及另一個較長的串流區塊間隔限制。
在 `opencodex` 供應商之後，本機模型（LM Studio、vLLM、Ollama 或任何自架端點）處理大型提示詞時，
可能在提示詞 *prefill*（在產生第一個 token 之前先處理提示詞）花上比這更久的時間。
在非串流的回合中，代理在上游完成之前不會送任何東西給 opencode，所以 opencode 自己的標頭等待會先觸發，
即使模型仍在運作，該回合也會以 `Timed out waiting for response headers` 失敗。

由於產生出的 `opencodex` 供應商把所有路由上游多工到同一個區塊下，而 opencode 的逾時是供應商層級的，
請在 opencodex 設定中用 `opencodeClientExport` 提高或停用整個供應商的等待。它預設為省略，
所以除非你主動選用，opencode 會保留原生的等待（標頭與較長的區塊限制）：

```json
{
  "opencodeClientExport": {
    "headerTimeoutMs": false,
    "chunkTimeoutMs": 1800000
  }
}
```

| 欄位 | opencode 設定 | 意義 |
| --- | --- | --- |
| `headerTimeoutMs` | `settings.headerTimeout` | 等待代理的第一個回應標頭。毫秒數，或用 `false` 停用。 |
| `chunkTimeoutMs` | `settings.chunkTimeout` | 串流回應區塊之間的等待。毫秒數，或用 `false` 停用。 |
| `timeoutMs` | `settings.timeout` | 整個請求的上限。毫秒數，或 `false`。opencode 沒有預設值。 |

每個值都會原樣寫入 `provider.opencodex`（`options`）與 `providers.opencodex`（`settings`）兩個區塊。
停用 `headerTimeout` 會移除 opencode 對真正卡住的代理的安全網，且影響所有經由它路由的模型，
所以除非你確實想要不設上限，請優先使用較大的明確值（例如 `1800000`，即三十分鐘）。
格式錯誤的值會被捨棄，opencode 會保留其原生預設值，而不是載入失敗。

## 需求

opencode 必須已安裝並位於 `PATH`：

```bash
npm install -g opencode-ai
```

啟動器會用來自環境變數或執行中 proxy home 的本機 admin token 讀取模型目錄。它會直接連往
loopback 管理監聽器，並拒絕重新導向。僅繫結在非本機位址上的 hub，需要啟用它的 loopback
`hub.managementIngress`。這個 admin token 不會傳入 OpenCode 子程序；推論仍會使用它自己獨立
的資料金鑰。如果本機 admin token 遺失，啟動器會回報問題，而不是改用資料金鑰重試。
</content>
