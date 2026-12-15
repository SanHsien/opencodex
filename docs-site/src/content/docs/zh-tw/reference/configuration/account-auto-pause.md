---
title: 帳戶自動暫停
description: 選用功能：帳戶收到明確的永久拒絕後，自動暫停使用。
---

## 自動暫停遭永久拒絕的帳戶

`providers.<provider>.accountAutoPause` 預設關閉，需主動啟用（下方 Cloud Code Assist 例外除外）。它適用於該供應商的 OAuth
帳戶、Codex 帳戶池（包含池模式下的主帳戶），以及已設定的 API 金鑰池項目。例如：

```sh
ocx config set providers.anthropic.accountAutoPause.enabled true
ocx config set providers.anthropic.accountAutoPause.consecutiveFailures 2
```

Google Cloud Code Assist 供應商（`adapter: google`、`googleMode: cloud-code-assist`，例如
`google-antigravity`）若完全沒有 `accountAutoPause` 設定，是唯一的例外：遇到**第一次**違反服務條款
的帳戶停用，就暫停送出請求的帳戶；這是 Google 自己標示為永久且作用於整個帳戶的拒絕
（`This service has been disabled in this account for violation of Terms of Service.`）。
沒有明確啟用時，其他拒絕都不計入。這個預設只適用於送往 Google 自家 Cloud Code Assist 主機
（HTTPS 的 `cloudcode-pa.googleapis.com` 或 `daily-cloudcode-pa.googleapis.com`）的 OAuth 帳戶；
使用自訂 `baseUrl` 時中介者可能轉送拒絕，因此該供應商需要 `enabled: true`。任何
`accountAutoPause` 值（包含空物件）都會取代這個預設：設 `enabled` 為 `false`，帳戶遭停用後仍可被選取；
設為 `true` 則把下列每一種拒絕都計入 `consecutiveFailures`。申訴成功後，依下方方式恢復帳戶。

`consecutiveFailures` 是 1 至 100 的整數，省略時使用 2。只有明確且屬於帳戶範圍的 HTTP
401/403 拒絕才計入：組織禁止 OAuth、訂閱未啟用或已到期、帳戶被禁止使用 API／Claude Code、
Google 因違反服務條款停用帳戶，或降為沒有點數的免費方案。模型權限錯誤、過期的 access token、
額度視窗、429、5xx、格式錯誤的回應與網路失敗都不會暫停帳戶。

計數器只存在目前程序內，按帳戶序列化處理。成功的 HTTP 回應、明確恢復或重新登入會清零；
單獨更新 token 不會清除 OAuth 帳戶的連續失敗次數。暫時錯誤不改變計數。重啟代理會清除計數，
但已完成的暫停、固定原因碼及時間戳會保存。不同代理程序各自計數。變更、停用或重新啟用政策、
停用供應商或變更端點，都會丟棄處理中的拒絕觀察，因此舊政策下送出的請求不會事後觸發暫停。
只計入實際送達上游的憑證；本機外掛若改寫憑證或目的地，該次傳送不計入。Codex 帳戶池還會
比對請求送出時的工作區（`chatgpt-account-id`）。

達到門檻時，OpenCodex 透過既有暫停機制排除該帳戶，並在既有重試／傳送預算內，為目前請求
嘗試其他合格帳戶。固定的 Codex 帳戶選擇器與綁定帳戶的上傳檔案仍受原有限制。
暫停不會取消已送出的工作或變更憑證，只輸出一行不含帳戶識別資訊與上游錯誤文字的一般日誌。

`ocx account list <provider>` 顯示暫停原因。儀表板的 Paused 標記會顯示原因與時間。
自動暫停的 OAuth 帳戶，帳戶清單 API 也會在 `pauseEvidence` 回傳拒絕的 HTTP 狀態與最多 300 字元、已遮罩的訊息；已確認的第一方 Cloud Code Assist 停權若附有核可的 Google 申訴網址，儀表板會在該暫停帳戶旁顯示申訴連結，清單 API 以 `pauseEvidence.appealUrl` 提供。
使用 `ocx account resume <provider> <account-id-or-alias>` 清除原因並允許再次選取；
在 API 金鑰列按 Resume 也會啟用該金鑰。此政策不會自動恢復帳戶；明確登入會清除它記錄的暫停，
而 [`resume --if-healthy`](/zh-tw/reference/cli/providers-accounts/#健康時恢復) 會先讀取健康狀態再恢復。
