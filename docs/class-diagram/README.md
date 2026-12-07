# Class diagram

PUAbird 用 ES module 和 factory function 寫成，沒有 JavaScript `class`。這張圖把每個 module 畫成一個 «module» 方塊，列出它 export 的常數和函式；factory function 回傳的物件（database store、`Bird`、`Thread`）則畫成 class，標上建立它的函式，例如 «openCheckins(db)»。

![PUAbird class diagram](class-diagram.png)

## 怎麼看

- **◆── composition**：左邊的物件建立並擁有右邊的物件。例如 `ThreadState` 由 `openState(path)` 建立，裡面有五個 store。
- **- - -> dependency**：import 或呼叫對方。
- `bot.mjs` 也 import Features 裡的每個 module，圖上省略這些線。

## 各區塊

| 區塊 | 內容 |
| --- | --- |
| Entry point | `bot.mjs` 連上 Discord、處理 event 和 scheduler。每個 thread 有一個 `Thread`，裡面有它的 `ThreadState` 和最近的接話。 |
| Model | `createBird()` 建立 `Bird`：`bird(task, context)` 寫 PUAbird 的台詞，`bird.command(context)` 判斷 @PUAbird 的話想執行哪個 slash command。 |
| Persona | PUAbird 的人設、各情境的 prompt、fallback 文案和禁用詞清單。`persona/index.mjs` 把它們組成送給 model 的 `instructions`。 |
| Database | 每個 thread 一份 SQLite 檔案，`openState()` 打開它並組出各個 store。資料表見 [ER diagram](../er-diagram/README.md)。 |
| Features | slash command、@PUAbird 的 intent 判斷、晚間榜單、11:00 待辦公告，以及訊息切頁、ID 格式和台灣時間這些小工具。 |

## 修改這張圖

圖是用 [generate.py](generate.py) 產生的。改了 module 或 export 之後，更新 `generate.py` 裡的 `CLASSES`、`ROWS` 和 `EDGES`，在專案根目錄執行：

```powershell
python docs/class-diagram/generate.py
& "C:\Program Files\draw.io\draw.io.exe" -x -f png -s 1.5 -b 20 -o docs/class-diagram/class-diagram.png docs/class-diagram/class-diagram.drawio
```

也可以直接用 draw.io 打開 [class-diagram.drawio](class-diagram.drawio) 手動調整，但下次執行 `generate.py` 會覆蓋手動的修改。
