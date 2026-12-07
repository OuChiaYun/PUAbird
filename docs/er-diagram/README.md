# ER diagram

每個 thread 一份 SQLite 檔案：`data/<thread ID>.sqlite`。下圖是一份檔案裡的結構，schema version（`PRAGMA user_version`）為 2。程式的結構見 [class diagram](../class-diagram/README.md)。

- 實線：database 裡宣告的 foreign key。
- 虛線：程式邏輯上的對應，database 沒有宣告 foreign key。
- `DISCORD_USER` 不是 table，代表 Discord 使用者。使用者沒有另外產生 UUID，一律以 Discord user ID（文字型態的 snowflake，例如 `845573402546929674`）辨識。

![PUAbird ER diagram](er-diagram.png)

原始檔：[er-diagram.drawio](er-diagram.drawio)，用 draw.io 開啟編輯。改完後可用下列指令重新匯出 PNG：

```powershell
& "C:\Program Files\draw.io\draw.io.exe" -x -f png -s 2 -b 20 -o docs/er-diagram/er-diagram.png docs/er-diagram/er-diagram.drawio
```

## 各區塊用途

| 區塊 | Table | 說明 |
| --- | --- | --- |
| 每日回報與待辦 | `checkin_members`、`activity_records` | `/daily`、`/goal add`、`/remove`、`/leaderboard`、`/my-summary` 讀寫這兩張表。刪除只把 `removed` 設為 1，紀錄會保留。 |
| 排程發文 | `scheduled_posts` | 22:00 榜單（key `leaderboard:<日>`）和 11:00 待辦公告（key `morning:<日>`）都先把內容存好再逐頁發送。重啟後從 `sent` 接著發，不會重複貼文。 |
| 設定 | `leaderboard_settings` | `/bird-settings` 設定的榜單時間。 |
| 點名 | `speaker_activity`、`rosters`、`rounds`、`calls` | 名單從 `speaker_activity` 挑出後存進 `rosters`，每人的台詞和回嘴存在 `calls`，全部點完記到 `rounds`。 |
| 當天聊天紀錄 | `chat_messages` | 串裡每則成員訊息和 PUAbird 的回覆，用來在嗆人時翻當事人今天說過的話：他跟 PUAbird 的對話（含回嘴）和他的其他發言。只保留台灣時間當天，午夜後自動刪除；Discord 上刪除或編輯訊息時同步刪除或更新。 |
| 聊天額度 | `message_budget`、`codex_budget` | 只有 @PUAbird 聊天會扣 `message_budget`。Codex 模式由 `codex_budget` 決定目前的額度輪次。 |

`sqlite_sequence` 是 SQLite 內建的 table，負責記錄 `activity_records` 的 auto-increment ID 已發到幾號，不需要手動修改。
