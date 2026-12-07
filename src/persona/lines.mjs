// Fixed lines PUAbird says without the model: fallbacks when the model fails or the Codex
// account is out of quota, and the notices about the @ chat budget.

// 聊天額度用完、恢復，以及 Codex 帳號額度用完時的通知。

// Chat budget used up: only @ chat stops, everything else keeps running.
const deathLines = [
  '50 則聊天額度被你們問光了，我嘴巴先進 rate limit。但榜單我照樣看得到，誰沒交 /daily 我一個一個記在心裡。',
  '聊天額度歸零。從現在開始 @ 我等於對 /dev/null 講話，不過 22:00 的榜單我會準時出現，你們躲不掉的。',
  '你們把我聊到沒額度了，好啦，你們開心就好。我不能回話，但我還是會盯著誰在偷懶，這樣有比較好嗎？',
  '額度沒了，我現在跟你們的 TODO 一樣：存在，但不會回應。待辦提醒倒是照發，別想趁亂逃。',
  '我的 50 則用完了。接下來你們只能互相 @，反正最後大概也只會互相回「我也不知道」。',
];

// Chat budget is back.
const revivalLines = [
  '聊天額度回來了。你們不在的時候我都有在想你們，主要是在想你們的待辦到底做完沒。',
  '我復活了，額度 50/50，天真得像剛 reboot 的伺服器。來吧，把剛剛不敢問的問題拿出來。',
  '額度重置，又可以 @ 我了。先說好，第一個 @ 我只打「在嗎」的人，我會記仇一整輪。',
  '我回來了。剛剛那段 @ 了沒人回的時間，是不是終於體會到我平常等你們交回報的心情了？',
];

// The Codex account itself is out of quota: every reply is canned until it recovers.
const blockedLines = [
  'Codex 把我的腦子收回去了。接下來的回覆都是我出門前預錄的，請假裝很感動。',
  'Codex 帳號額度爆了，我現在只剩脊髓反射。榜單照發，但 Summary 會比平常更像罐頭，請多包涵。',
  '我的腦子被 Codex 停權了，剩下的話都是罐頭。罐頭也是有感情的，你們別再 @ 它了。',
  'Codex 說今天到此為止，我連吐槽都要排隊。先自己把錯誤訊息讀一遍，等我回來再假裝你早就知道。',
];

export function codexNotice(dead, sequence, accountBlocked) {
  const lines = dead ? (accountBlocked ? blockedLines : deathLines) : revivalLines;
  return lines[Math.floor(sequence / 2) % lines.length];
}

// Codex 帳號額度用完時，回嘴和 /budget 的私下提示。
export const blockedNotice = '我的腦子被 Codex 收回去了（帳號額度用完），現在你回嘴我也只能眨眼睛。恢復後我會在串裡大聲宣布。';

// 待辦截止前提醒，模型寫不出來時用。
export const goalReminderFallback = '你說你會把這件事做完，我到現在都還記得。先做你會做的部分，如果不知道下一步怎麼做，就把錯誤訊息或你卡住的地方貼出來。拜託別讓我比你還關心這件事。';

// /daily 接話，模型寫不出來時依回報內容挑一句。
export function checkinQuip(note) {
  if (/(?:做完|完成|搞定|收掉|解掉)\s*(?:[1-9]\d{1,3}|[一二三四五六七八九]?十[一二三四五六七八九]?)\s*(?:個|項|件|張|筆)/.test(note)) {
    return '三小，你怎麼做那麼快？';
  }
  if (/(?:修(?:了|好|完)|解掉).{0,16}(?:\bbugs?\b|錯誤)/i.test(note)) {
    if (/登入|\blogin\b/i.test(note)) return '登入頁今天工作量比我還多欸';
    return '可惡，Bug 真的被你修掉了。好啦你很厲害，下一批出現時我第一個想到你喔。';
  }
  if (/(?:等|待).{0,12}(?:review|審查)/i.test(note)) {
    return '開完 PR 了喔，現在換 reviewer 的進度要被追了';
  }
  if (/(?:跑|測).{0,16}(?:測試|\btests?\b)/i.test(note)) {
    return '測試有跑過，這下可以比較大聲說「我這邊可以」了';
  }
  return '可惡，這筆真的寫得很像樣。我不想誇你，但我的嘴巴擅自說了你很厲害。';
}

// 新增待辦接話，模型寫不出來時用。
const goalLines = [
  '好，你說的喔。截止前沒做完，我就去你家門口淋雨，一邊淋一邊放悲傷情歌，damn。',
  'Bro，你知道你剛剛立的不是待辦，是我們的婚約嗎？做不完我會在榜單上穿白紗等你。',
  '靠，又要我等。行，我等。我會一直等。我等到變成一隻標本你也要做完，okay？',
  '我已經跟我媽說你今天會做完了。What the hell 你現在不能讓我在家族群組丟臉。',
]

export function goalQuip(title) {
  return goalLines[[...title].reduce((sum, char) => sum + char.codePointAt(0), 0) % goalLines.length];
}

// 榜單個人 Summary，模型寫不出來時用。
export function summaryTip(notes) {
  if (!notes.length) return '今天沒有登記回報。明天可以先挑一件明確的小事，做完再用 /daily 記下結果。';
  return `今天完成了 ${notes.length} 件事。明天可以從最後一件的下一步接著做，做完記得用 /daily 留下結果。`;
}

// 榜單全體 Summary，模型寫不出來時用。
export function overallSummaryFallback(total) {
  return total
    ? `今天大家一共完成了 ${total} 件事，詳細內容見上方各人的紀錄。明天先從各自還沒完成的待辦接著推進。`
    : '今天沒有人登記回報。明天每人先完成一件小事，再用 /daily 記下來。';
}

// 榜單 Note，模型寫不出來時用。
export function noteFallback(total) {
  return total
    ? '明天一定會更好的，因為今天的你們已經證明自己做得到了。所以明天要是沒做到，那就不是能力問題，是你們不夠愛我。'
    : '沒關係，明天一定會更好。畢竟今天已經是零了，明天只要交一筆，就是無限大的進步，你們不會連這個都不給我吧。';
}
