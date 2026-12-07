# 情勒鳥 Discord Bot

情勒鳥 PUAbird 是一隻嘴很壞的貓頭鷹。

## 每日回報

| 指令 | 用途 |
| --- | --- |
| `/leave` | 退出每日回報。後續榜單會略過你，原有紀錄保留。 |
| `/daily note:` | 公開登記一件完成事項。只有 `note` 一個參數。首次自動登記參與，同一天可以登記多件；用 `/leave` 退出後，再用 `/daily` 回報一筆就會恢復參與。 |
| `/goal add title:` | 公開登記待辦。可選填 `deadline`，格式為台灣時間 `HH:MM` 或 `YYYY-MM-DD HH:MM`，預設今天 22:00。 |
| `/goal done id:` | 把自己的待辦標記完成，公開成一筆每日進度。可選填 `note` 補充做了什麼，省略時用待辦名稱。用 `/remove` 移除這筆回報，待辦會恢復成未完成。 |
| `/remove id:` | 用 ID（例如 `00000001`）移除自己的待辦或每日回報。要完成待辦，使用 `/goal done id:00000001`。 |
| `/my-summary` | 私下查看自己的待辦和完成紀錄。待辦會顯示編號與截止時間，`date:20261207` 可切換完成紀錄的日期。清單太長時會分成多則訊息。 |
| `/leaderboard` | **所有人都能用，只有自己看得到**的即時進度：依今天完成筆數由多到少排名（同筆數同名次），每人標出完成和待辦件數，第一則訊息先列出排名，每個人的「完成」「待辦」接在後面的訊息，太長就分成多則，不分頁。 |
| `/budget` | 私下查看本串這輪還剩幾則 @ 鳥聊天的額度。只有 @ 鳥聊天會扣額度。 |
| `/bird-help` | 查看指令說明。 |
| `/bird-settings time:22:00` | 管理員設定本串每天發布榜單的時間，使用台灣時間 24 小時制。 |
| `/test-leaderboard` | 管理員私下預覽**今晚會公開發布、附 Summary** 的晚間榜單，跟 `/leaderboard` 的即時進度不同。加上 `sample:True` 可用虛構成員測試，包括零回報的情況。 |

每個討論串共用一份 SQLite 資料庫，每日回報按 Discord 使用者 ID 記錄。指令的記錄、查詢和晚間摘要直接使用 SQLite。`/daily` 會把這次回報和本串近期的聊天片段交給模型，準備好後發布一則完整訊息。每日回報也可能被節錄到公開摘要。

`/daily` 和 `/goal add` 貼出後，情勒鳥會在底下接一兩句，只針對那一筆，不會翻你今天的聊天或過去的紀錄。`/daily` 是你做完的事，所以大多是很不爽地誇你，其次情勒你明天再來，偶爾丟一句反問或直接嗆你，目的是讓大家因為好玩越來越想登記；`/goal` 只跟待辦擦邊，用戲劇化的情勒逼你在截止前做完。

每日回報和待辦都存在同一張 `activity_records` 表，用同一種 ID：本串共用的流水號，一律顯示為 8 位數（例如 `00000001`），移除紀錄後也不重發。`/remove` 和 `/goal done` 都填這個 ID，開頭的 0 可省略，可從 `/my-summary` 或 `/leaderboard` 查到。升級時保留既有待辦的編號，舊回報會分配新短 ID，舊版資料表搬完後會刪除。

有人用 `/daily` 或管理員設定發布時間後，每天會自動發布榜單，預設為台灣時間 22:00。榜單按人列出每筆回報和個人 Summary，當天零回報的參與者也會有一段 Summary，第一則訊息先單獨列出排名，後面的訊息才是每個人的回報和認真的個人 Summary；最後一段 **Note** 是一則毒雞湯：開頭像勵志語錄，接著用很現實的結論反轉打臉，主題每晚換，也會避開前一週 Note 用過的主題和句型。啟用每日回報的討論串會停止主動插話。成員仍可 @ 鳥聊天，鳥會在準備回覆時顯示正在輸入。

每天早上 11:00 會按人列出所有還沒完成的待辦，並 @ 每位有待辦的人提醒一次；沒有待辦時不發。公告最後有一段 **Note**：一句毒雞湯，加上貓頭鷹式陰魂不散的超級情勒。用 `/test-reminder` 可以私下預覽下一次 11:00 會發的內容。晚間完成榜單發完後再另貼剩餘待辦。截止前不再個別提醒。

Bot 啟動時會向 Discord 註冊這些指令，請在 `.env` 指定的討論串執行。

## 尚未使用追蹤的討論串

每天台灣時間 **21:00**，情勒鳥在指定 Discord thread 公開 @ 曾在該串發言的人。鳥會在資料庫記下每人每天在串裡發了幾則訊息，點名名單直接從這份紀錄挑，不會回頭翻整串歷史，所以只會點到 Bot 上線後發過言的人。最近三天（台灣日期）至少發兩則且最活躍的前三人固定入選，再從其餘曾發言者抽約一半，每晚最多點名 10 人。

每則點名和回嘴都由模型現寫。點名會參考當事人在近期聊天裡的文字、串裡的聊法和近期點名。對方沒有可接的梗時，模型會從這串的話題現想一句催促。模型出錯時，點名會在當晚的補跑時段內重試。

只有被點名者可以按自己的 **回嘴**。送出後，成員的回嘴和鳥的回答會合成一則訊息發到同一串，能看該 thread 的人都能看到。每人每輪有三次回嘴機會，到隔天 21:00 換輪。

每個討論串每輪預設有 **50 則 @ 鳥聊天**的額度，只有成員 @ 情勒鳥聊天會扣。`/daily` 和 `/goal` 的接話、點名、回嘴、主動插話、榜單 Summary、待辦催促、@ 鳥代下指令，以及額度用完和恢復時的通知都不扣。Codex 模式將上限、使用量和通知狀態保存於該討論串的 SQLite 資料庫，跟著 Codex 回報的額度視窗重置；OpenAI 模式在台灣時間午夜重置。聊天額度用完後，鳥會在串裡說一聲，之後不再回應 @，其他功能照常。Codex 帳號本身的額度用完時，所有功能改用固定的備用文字。模型生成失敗會歸還額度。

模型的聊天上下文以台灣時間午夜切換，只採用當天的討論、引用和回嘴。當天訊息不到 24 則時，會用當天之前最近的訊息補到 24 則。歷史回報仍留在 SQLite，照常可用 `/my-summary` 查詢。晚上 21:00 到 22:00 之間啟動會補跑當晚尚未完成的點名。

## 在 thread 裡叫鳥

- 直接打 `@情勒鳥 @成員`，可以再補一句要吐槽的事。
- 只 @ 情勒鳥並提到紀錄、待辦、完成、刪除、榜單、額度或指令時，鳥會判斷你想執行哪個指令並直接幫你做，例如 `@情勒鳥 記錄`（看自己的紀錄）、`@情勒鳥 幫我新增待辦 寫報告 九點前`、`@情勒鳥 寫報告做完了`、`@情勒鳥 榜單`。結果和斜線指令相同，但會在串裡公開回覆。判斷指令不扣聊天額度，額度用完時也能用。看不出是指令就照常聊天；模型不能用時，只處理看紀錄、榜單、額度和指令說明這幾種查詢。
- 也可以回覆對方那則訊息，再在回覆裡打 `@情勒鳥`，鳥會讀那則。認真提問會得到十句以內的專業回答，可問架構、日文、微積分或程式。閒聊或起鬨時，鳥會接一句吐槽。
- 鳥也會自己看這串的話題，有明確的梗才插話。主動判斷最多每兩分鐘一次，插話成功後休息 15 分鐘。手動標註可以在休息期間使用。

## 安裝

1. 到 [Discord Developer Portal](https://discord.com/developers/applications) 建立 Application 與 Bot。在 Bot 頁啟用 **Message Content Intent**，並取得 Bot Token。
2. 用伺服器安裝連結邀請 Bot。目標 thread 需要 **View Channel**、**Read Message History**、**Send Messages in Threads**。私密 thread 另需把 Bot 加進去。 [Discord Thread 權限](https://docs.discord.com/developers/topics/threads)
3. 在 Discord 開啟開發者模式，對目標 thread 按右鍵複製 ID。
4. 用 Node.js 24 或更新版本，在專案目錄執行下列 PowerShell 指令。

```powershell
npm.cmd install
Copy-Item .env.example .env
```

在 `.env` 填入 `DISCORD_TOKEN` 和 `DISCORD_THREAD_ID`。多個討論串 ID 用逗號分隔，可來自不同伺服器。每個伺服器都要安裝同一隻 Bot，並讓它能讀取和發文到指定討論串。

```dotenv
DISCORD_THREAD_ID=123456789012345678,234567890123456789
```

修改 `.env` 後重新啟動 Bot。正式常駐時請執行單一實例並保留 `data/`。

## 用你的 Codex 額度

預設 `BIRD_BACKEND=codex`。在要常駐執行 Bot 的機器上安裝 Codex CLI，使用同一個 OS 使用者帳號執行 `codex login` 並選擇 ChatGPT 登入。確認 `codex login status` 顯示 ChatGPT 登入後，執行 `npm.cmd start`。若 CLI 不在 PATH，也可在 `.env` 用 `CODEX_BIN` 指定原生執行檔路徑。 [Codex 驗證](https://learn.chatgpt.com/docs/auth) · [Codex 非互動模式](https://learn.chatgpt.com/docs/non-interactive-mode)

`BIRD_BACKEND=openai` 使用獨立的 OpenAI API 額度，需設定 `OPENAI_API_KEY`。

SQLite 會保存當天串裡的成員訊息和鳥的回覆，讓鳥嗆人時能翻當事人今天跟鳥說過的話、他在串裡的其他發言和當天的 /daily 回報。只保留台灣時間當天，午夜後自動刪除；成員在 Discord 刪除或編輯訊息時會同步刪除或更新。模型會收到抽樣的 thread 文字及需要處理的回報或回嘴內容。請先在 thread 告知成員。SQLite 會保存選中者、點名台詞與回嘴對話。

## 專案結構

```
src/
  bot.mjs              進入點：連上 Discord、處理事件、排程（點名、榜單、待辦公告）
  config.mjs           讀取 .env 並檢查必填設定
  commands.mjs         斜線指令的定義與回應（/daily、/goal、/remove…）
  leaderboard.mjs      晚間榜單的排程時間與排版
  goals.mjs            待辦截止時間與待辦公告排版
  intent.mjs           判斷 @ 鳥的話想執行哪個指令，交給斜線指令的程式執行
  chat.mjs             把 Discord 訊息整理成給模型的聊天素材、挑點名名單
  ids.mjs              紀錄 ID 的 8 位數格式
  time.mjs             台灣時間的日期與點名輪次
  db/                  所有讀寫 SQLite 的程式
    index.mjs          打開每個討論串的資料庫，組出各區的 store
    schema.mjs         資料表版本與升級（舊資料搬移）
    checkins.mjs       成員、每日回報、待辦、榜單時間
    posts.mjs          排程發文的發送進度
    rollcall.mjs       點名名單、台詞、回嘴、發言紀錄
    budget.mjs         @ 聊天額度與 Codex 額度視窗
    chatlog.mjs        當天聊天紀錄
  model/               呼叫模型
    bird.mjs           Codex CLI 或 OpenAI API，額度扣除與輸出清理
    codex.mjs          Codex CLI 執行與額度查詢
  persona/             情勒鳥的人設與文案
    moods.mjs          /daily 接話的口氣與比例（不爽地誇、情勒、反問、嗆）
    character.mjs      身分、說話方式、幽默感、互嘴分寸、輸出規則、自我介紹用的事實
    tasks.mjs          各情境的指示（點名、回嘴、被 @、榜單、待辦催促…）
    lines.mjs          不經模型的固定文案與備用文字
    index.mjs          把上面組成送給模型的完整指示
test/                  測試，執行 npm.cmd test
docs/                  ER 圖
```

要調整情勒鳥的個性或說話方式，改 `src/persona/`；要改資料表，改 `src/db/` 並在 `schema.mjs` 加升級步驟。

## 資料庫結構

資料表與關聯見 [docs/database-er.md](docs/database-er.md)。

## 本機驗證

`npm.cmd test` 可驗證時區、聊天採樣、抽籤、額度和模型接線，無需 Token 或 API key。
