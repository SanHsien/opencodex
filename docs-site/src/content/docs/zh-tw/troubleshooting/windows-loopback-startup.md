---
title: Windows 啟動與本機迴路逾時
description: 對未使用的 Windows 本機迴路連接埠連線逾時時，OpenCodex 如何檢查所有權。
---

部分 Windows 主機上，連到未使用的本機連接埠（例如 `127.0.0.1:10100`）可能逾時。較舊的
OpenCodex 版本會因此拒絕啟動，並回報「Proxy ownership is unverified」或「Shared-client owner
could not be verified」，工作排程器服務隨後反覆重試並結束。

啟動時的連線嘗試逾時後，OpenCodex 可以短暫以獨占方式綁定同一個位址與連接埠，並檢查是否有
綁定在該位址家族所有位址上的監聽器（它可能與 Windows 的本機迴路綁定重疊）。只有所有權檢查
都允許時才會繼續啟動；連接埠忙碌、綁定結果無法判定，或有既有擁有者的證據，仍會阻止啟動。

已連線的用戶端，在自己的 `OPENCODEX_HOME` 沒有 PID 或 runtime 紀錄、且 OpenCodex 驗證設定
連接埠上的監聽器屬於另一個 home 時，可以在另一個明確指定的 `--port` 上啟動。

用 `ocx service status` 與 `ocx status` 檢查已註冊的服務與 proxy。若啟動仍回報所有權衝突，
請查明誰佔用回報的連接埠，待該擁有者停止或復原後再重試。請保留 PID 紀錄與復原日誌，供下次
所有權檢查使用。
