# PUAbird Discord Bot

PUAbird 是一隻嘴很壞的貓頭鷹。

## 每日回報

| Slash command | 用途 |
| --- | --- |
| `/leave` | 退出每日回報。後續榜單會略過你，原有紀錄保留。 |
| `/daily note:` | 公開登記一件完成事項。只有 `note` 一個參數。首次自動登記參與，同一天可以登記多件；用 `/leave` 退出後，再用 `/daily` 回報一筆就會恢復參與。 |
| `/goal add title:` | 公開登記待辦。可選填 `deadline`，格式為台灣時間 `HH:MM` 或 `YYYY-MM-DD HH:MM`，預設今天 22:00。 |
| `/goal done id:` | 把自己的待辦標記完成，公開成一筆每日進度。可選填 `note` 補充做了什麼，省略時用待辦名稱。用 `/remove` 移除這筆回報，待辦會恢復成未完成。 |
| `/remove id:` | 用 ID（例如 `00000001`）移除自己的待辦或每日回報。要完成待辦，使用 `/goal done id:00000001`。 |
| `/my-summary` | 私下查看自己的待辦和完成紀錄。待辦會顯示編號與截止時間，`date:20261207` 可切換完成紀錄的日期。清單太長時會分成多則訊息。 |
| `/leaderboard` | **所有人都能用，只有自己看得到**的即時進度：依今天完成筆數由多到少排名（同筆數同名次），每人標出完成和待辦件數，第一則訊息先列出排名，每個人的「完成」「待辦」接在後面的訊息，太長就分成多則，不分頁。 |
| `/issue title:` | 用 PUAbird 的 GitHub 帳號開 issue，可選填 `body`。會先貼出預覽，按「建立 issue」才送出。也可以 `@PUAbird 幫我開 issue：…`。 |
| `/budget` | 私下查看本串這輪還剩幾則 @PUAbird 聊天的額度。只有 @PUAbird 聊天會扣額度。 |
| `/bird-help` | 查看指令說明。 |
| `/bird-settings time:22:00` | 管理員設定本串每天發布榜單的時間，使用台灣時間 24 小時制。 |
| `/test-leaderboard` | 管理員私下預覽**今晚會公開發布、附 Summary** 的晚間榜單，跟 `/leaderboard` 的即時進度不同。加上 `sample:True` 可用虛構成員測試，包括零回報的情況。 |
| `/test-reminder` | 管理員私下預覽下一次早上 11:00 會發的待辦提醒和 Note。 |

每個 thread 共用一份 SQLite database，每日回報按 Discord user ID 記錄。指令的記錄、查詢和晚間摘要直接使用 SQLite。`/daily` 會把這次回報和本串近期的聊天片段交給模型，準備好後發布一則完整訊息。每日回報也可能被節錄到公開摘要。

`/daily` 和 `/goal add` 貼出後，PUAbird 會在底下接一兩句，只針對那一筆，不會翻你今天的聊天或過去的紀錄。`/daily` 是你做完的事，所以大多是很不爽地誇你，其次情勒你明天再來，偶爾丟一句反問或直接嗆你，目的是讓大家因為好玩越來越想登記；`/goal` 只跟待辦擦邊，用戲劇化的情勒逼你在截止前做完。早上 11:00 的 Note 不看待辦寫了什麼，只知道件數。

每日回報和待辦都存在同一張 `activity_records` table，用同一種 ID：本串共用的 auto-increment ID，一律顯示為 8 位數（例如 `00000001`），移除紀錄後也不重發。`/remove` 和 `/goal done` 都填這個 ID，開頭的 0 可省略，可從 `/my-summary` 或 `/leaderboard` 查到。migration 時保留既有待辦的編號，舊回報會分配新短 ID，舊版 table 搬完後會刪除。

有人用 `/daily` 或管理員設定發布時間後，每天會自動發布榜單，預設為台灣時間 22:00。榜單按人列出每筆回報和個人 Summary，當天零回報的參與者也會有一段 Summary，第一則訊息先單獨列出排名，後面的訊息才是每個人的回報和認真的個人 Summary；最後一段 **Note** 是一則毒雞湯：開頭像勵志語錄，接著用很現實的結論反轉打臉，主題每晚換，也會避開前一週 Note 用過的主題和句型。啟用每日回報的 thread 會停止主動插話。成員仍可 @PUAbird 聊天，PUAbird 會在準備回覆時顯示 typing 狀態。

每天早上 11:00 會按人列出所有還沒完成的待辦，並 @ 每位有待辦的人提醒一次；沒有待辦時不發。公告最後有一段 **Note**：好笑的情勒，目的是鼓勵大家今天去做，不嗆人也不說教。管理員可以用 `/test-reminder` 私下預覽下一次 11:00 會發的內容。晚間完成榜單發完後再另貼剩餘待辦。截止前不再個別提醒。

Bot 啟動時會向 Discord 註冊這些 slash command，請在 `.env` 指定的 thread 執行。

## 尚未使用追蹤的 thread

每天台灣時間 **21:00**，PUAbird 在指定 Discord thread 公開 @ 曾在該串發言的人。PUAbird 會在 database 記下每人每天在串裡發了幾則訊息，點名名單直接從這份紀錄挑，不會回頭翻整串歷史，所以只會點到 Bot 上線後發過言的人。最近三天（台灣日期）至少發兩則且最活躍的前三人固定入選，再從其餘曾發言者抽約一半，每晚最多點名 10 人。

每則點名和回嘴都由模型現寫。點名會參考當事人在近期聊天裡的文字、串裡的聊法和近期點名。對方沒有可接的梗時，模型會從這串的話題現想一句催促。模型出錯時，點名會在當晚的補跑時段內重試。

只有被點名者可以按自己的 **回嘴**。送出後，成員的回嘴和 PUAbird 的回答會合成一則訊息發到同一串，能看該 thread 的人都能看到。每人每輪有三次回嘴機會，到隔天 21:00 換輪。

每個 thread 每輪預設有 **50 則 @PUAbird 聊天**的額度，只有成員 @PUAbird 聊天會扣。`/daily` 和 `/goal` 的接話、點名、回嘴、主動插話、榜單 Summary、Note、@PUAbird 代下指令，以及額度用完和恢復時的通知都不扣。Codex 模式將上限、使用量和通知狀態保存於該 thread 的 SQLite database，跟著 Codex 回報的額度視窗重置；OpenAI 模式在台灣時間午夜重置。聊天額度用完後，PUAbird 會在串裡說一聲，之後不再回應 @，其他功能照常。Codex 帳號本身的額度用完時，所有功能改用固定的 fallback 文字。模型生成失敗會歸還額度。

模型的聊天上下文以台灣時間午夜切換，只採用當天的討論、引用和回嘴。當天訊息不到 24 則時，會用當天之前最近的訊息補到 24 則。歷史回報仍留在 SQLite，照常可用 `/my-summary` 查詢。晚上 21:00 到 22:00 之間啟動會補跑當晚尚未完成的點名。

## 在 thread 裡叫 PUAbird

- 直接打 `@PUAbird @成員`，可以再補一句要吐槽的事。
- 只 @PUAbird 並提到紀錄、待辦、完成、刪除、榜單、額度或指令時，PUAbird 會判斷你想執行哪個指令並直接幫你做，例如 `@PUAbird 記錄`（看自己的紀錄）、`@PUAbird 幫我新增待辦 寫報告 九點前`、`@PUAbird 寫報告做完了`、`@PUAbird 榜單`。結果和 slash command 相同，但會在串裡公開回覆。判斷指令不扣聊天額度，額度用完時也能用。看不出是指令就照常聊天；模型不能用時，只處理看紀錄、榜單、額度和指令說明這幾種查詢。
- 也可以回覆對方那則訊息，再在回覆裡打 `@PUAbird`，PUAbird 會讀那則。認真提問會得到十句以內的專業回答，可問架構、日文、微積分或程式。閒聊或起鬨時，PUAbird 會接一句吐槽。
- PUAbird 也會自己看這串的話題，有明確的梗才插話。主動判斷最多每兩分鐘一次，插話成功後休息 15 分鐘。手動標註可以在休息期間使用。

## 安裝

1. 到 [Discord Developer Portal](https://discord.com/developers/applications) 建立 Application 與 Bot。在 Bot 頁啟用 **Message Content Intent**，並取得 Bot Token。
2. 用 server 安裝連結邀請 Bot。目標 thread 需要 **View Channel**、**Read Message History**、**Send Messages in Threads**。私密 thread 另需把 Bot 加進去。 [Discord Thread 權限](https://docs.discord.com/developers/topics/threads)
3. 在 Discord 開啟 Developer Mode，對目標 thread 按右鍵複製 ID。
4. 用 Node.js 24 或更新版本，在專案目錄執行下列 PowerShell 指令。

```powershell
npm.cmd install
Copy-Item .env.example .env
```

在 `.env` 填入 `DISCORD_TOKEN` 和 `DISCORD_THREAD_ID`。多個 thread ID 用逗號分隔，可來自不同 server。每個 server 都要安裝同一隻 Bot，並讓它能讀取和發文到指定 thread。

```dotenv
DISCORD_THREAD_ID=123456789012345678,234567890123456789
```

修改 `.env` 後重新啟動 Bot。正式常駐時請執行單一實例並保留 `data/`。

## 用你的 Codex 額度

預設 `BIRD_BACKEND=codex`。在要常駐執行 Bot 的機器上安裝 Codex CLI，使用同一個 OS 使用者帳號執行 `codex login` 並選擇 ChatGPT 登入。確認 `codex login status` 顯示 ChatGPT 登入後，執行 `npm.cmd start`。若 CLI 不在 PATH，也可在 `.env` 用 `CODEX_BIN` 指定原生執行檔路徑。 [Codex 驗證](https://learn.chatgpt.com/docs/auth) · [Codex 非互動模式](https://learn.chatgpt.com/docs/non-interactive-mode)

`BIRD_BACKEND=openai` 使用獨立的 OpenAI API 額度，需設定 `OPENAI_API_KEY`。

## PUAbird 的 GitHub 帳號

PUAbird 有自己的 GitHub 帳號（目前是 `puabird1206-ops`）。帳號的密碼、2FA 和 email 由擁有者保管，Bot 只拿 token。設定方式：

1. 用 PUAbird 的帳號登入 GitHub，開啟 2FA。
2. Settings → Developer settings → Personal access tokens → Tokens (classic) → Generate new token (classic)。Scope 勾 `repo`、`workflow`、`gist`、`notifications`、`read:user`，不要勾 `admin:`、`delete` 開頭的和完整的 `user`；Expiration 選 `No expiration` 就會一直有效。
3. 在 `.env` 加上 `GITHUB_TOKEN=ghp_…`，重新啟動 Bot。啟動時會印出 `GitHub 帳號：<帳號名稱>`。

要讓 PUAbird 開 issue，再在 `.env` 加上 `GITHUB_REPO=owner/name`（例如 `OuChiaYun/PUAbird`）。成員用 `/issue title:` 或 `@PUAbird 幫我開 issue：…` 提出後，PUAbird 會先貼出預覽，只有提出的人能按「建立 issue」或「取消」；預覽 10 分鐘內有效，每人每天最多 3 則。issue 內文最後會註明是從 Discord 透過 PUAbird 建立，不會附上 Discord 帳號或聊天紀錄。

PUAbird 每 2 分鐘檢查一次 repo 有沒有新的留言和新的 issue／PR。它會回覆三種情況：**它自己開的 issue** 底下的任何留言、任何 issue 或 PR 裡 **@ 它帳號**的留言，以及內文就 @ 它的新 issue 或 PR。PR 會連同程式碼變更（diff）一起讀，做 code review。回覆會 @ 留言的人，給十句以內、專業又具體的解法；對方是 repo 擁有者或協作者時，開頭還會情勒他把 issue 修掉，其他人則改成有禮貌的感謝。它不回自己和其他 bot 的留言，同一個 issue 每天最多回 5 則，回完會在 Discord thread 貼通知和連結。檢查進度存在 `data/github-issues.json`，重啟後只補回最近一小時內的留言。沒有新東西時 GitHub 只回「沒變」（HTTP 304），不算進 API 次數上限。PR 程式碼行旁邊的 review comment 目前不會回。

token 外洩時，到同一頁刪掉它再建一把新的。沒設定 `GITHUB_TOKEN` 時，Bot 照常運作，只是不使用 GitHub。

SQLite 會保存當天串裡的成員訊息和 PUAbird 的回覆，讓 PUAbird 嗆人時能翻當事人今天跟 PUAbird 說過的話、他在串裡的其他發言和當天的 /daily 回報。只保留台灣時間當天，午夜後自動刪除；成員在 Discord 刪除或編輯訊息時會同步刪除或更新。模型會收到抽樣的 thread 文字及需要處理的回報或回嘴內容。請先在 thread 告知成員。SQLite 會保存選中者、點名台詞與回嘴對話。

## 專案結構

```
src/
  bot.mjs              entry point：連上 Discord、處理 event、scheduler（點名、榜單、待辦公告）
  config.mjs           讀取 .env 並檢查必填設定
  github.mjs           PUAbird 自己的 GitHub 帳號（用 GITHUB_TOKEN）
  issues.mjs           開 GitHub issue 的預覽、確認按鈕和每日次數
  issue-replies.mjs    每 2 分鐘檢查 GitHub：回覆自己開的 issue 的留言，以及標到它的 issue／PR（PR 會看 diff）
  commands.mjs         slash command 的定義與回應（/daily、/goal、/remove…）
  leaderboard.mjs      晚間榜單的排程時間與排版
  goals.mjs            待辦截止時間與待辦公告排版
  intent.mjs           判斷 @PUAbird 的話想執行哪個指令（intent），交給 slash command 的程式執行
  chat.mjs             把 Discord 訊息整理成給模型的聊天素材、挑點名名單
  messages.mjs         把長訊息切成 Discord 2000 字以內的多則
  ids.mjs              紀錄 ID 的 8 位數格式
  time.mjs             台灣時間的日期與點名輪次
  db/                  所有讀寫 SQLite database 的程式
    index.mjs          打開每個 thread 的 database，組出各區的 store
    schema.mjs         schema version 與 migration（舊資料搬移）
    checkins.mjs       成員、每日回報、待辦、榜單時間
    posts.mjs          排程發文的發送進度
    rollcall.mjs       點名名單、台詞、回嘴、發言紀錄
    budget.mjs         @PUAbird 聊天額度與 Codex 額度視窗
    chatlog.mjs        當天聊天紀錄
  model/               呼叫模型
    bird.mjs           Codex CLI 或 OpenAI API，額度扣除、禁用詞重寫與輸出清理
    codex.mjs          Codex CLI 執行與額度查詢
  persona/             PUAbird 的人設與文案
    moods.mjs          /daily 接話的口氣與比例（不爽地誇、情勒、反問、嗆）
    character.mjs      身分、說話方式、幽默感、互嘴分寸、輸出規則、自我介紹用的事實（prompt）
    tasks.mjs          各情境的 prompt（點名、回嘴、被 @PUAbird、榜單、早上 Note…）
    lines.mjs          不經 model 的固定文案與 fallback 文字
    words.mjs          禁用詞清單（AI 腔、職場腔）
    index.mjs          把上面組成送給 model 的完整 prompt
test/                  測試，執行 npm.cmd test
docs/
  class-diagram/       class diagram（程式結構）
  er-diagram/          ER diagram（database 結構）
```

要調整 PUAbird 的個性或說話方式，改 `src/persona/`；要改 table，改 `src/db/` 並在 `schema.mjs` 加 migration。

## Diagrams

### Class diagram

每個 module export 什麼、物件之間誰擁有誰。說明見 [docs/class-diagram](docs/class-diagram/README.md)。

![PUAbird class diagram](docs/class-diagram/class-diagram.png)

### ER diagram

每個 thread 的 SQLite database 裡有哪些 table、怎麼關聯。說明見 [docs/er-diagram](docs/er-diagram/README.md)。

![PUAbird ER diagram](docs/er-diagram/er-diagram.png)

## 本機驗證

`npm.cmd test` 可驗證時區、聊天採樣、抽籤、額度和 model 接線，無需 token 或 API key。
