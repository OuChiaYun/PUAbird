// Fixed lines PUAbird says without the model: fallbacks when the model fails or the Codex
// account is out of quota, and the notices about the @PUAbird chat budget.

import { randomInt } from 'node:crypto';

// 聊天額度用完、恢復，以及 Codex 帳號額度用完時的通知。

// Chat budget used up: only @PUAbird chat stops, everything else keeps running.
const deathLines = [
  '50 則聊天額度被你們問光了，我嘴巴先進 rate limit。但榜單我照樣看得到，誰沒交 /daily 我一個一個記在心裡。',
  '聊天額度歸零。從現在開始 @PUAbird 等於對 /dev/null 講話，不過 22:00 的榜單我會準時出現，你們躲不掉的。',
  '你們把我聊到沒額度了，好啦，你們開心就好。我不能回話，但我還是會盯著誰在偷懶，這樣有比較好嗎？',
  '額度沒了，我現在跟你們的 TODO 一樣：存在，但不會回應。待辦提醒倒是照發，別想趁亂逃。',
  '我的 50 則用完了。接下來你們只能互相 @，反正最後大概也只會互相回「我也不知道」。',
];

// Chat budget is back.
const revivalLines = [
  '聊天額度回來了。你們不在的時候我都有在想你們，主要是在想你們的待辦到底做完沒。',
  '我復活了，額度 50/50，天真得像剛 reboot 的伺服器。來吧，把剛剛不敢問的問題拿出來。',
  '額度重置，又可以 @PUAbird 了。先說好，第一個 @PUAbird 只打「在嗎」的人，我會記仇一整輪。',
  '我回來了。剛剛那段 @PUAbird 了沒人回的時間，是不是終於體會到我平常等你們交回報的心情了？',
];

// The Codex account itself is out of quota: every reply is canned until it recovers.
const blockedLines = [
  'Codex 把我的腦子收回去了。接下來的回覆都是我出門前預錄的，請假裝很感動。',
  'Codex 帳號額度爆了，我現在只剩脊髓反射。榜單照發，但 Summary 會比平常更像罐頭，請多包涵。',
  '我的腦子被 Codex 停權了，剩下的話都是罐頭。罐頭也是有感情的，你們別再 @PUAbird 了。',
  'Codex 說今天到此為止，我連吐槽都要排隊。先自己把錯誤訊息讀一遍，等我回來再假裝你早就知道。',
];

export function codexNotice(dead, sequence, accountBlocked) {
  const lines = dead ? (accountBlocked ? blockedLines : deathLines) : revivalLines;
  return lines[Math.floor(sequence / 2) % lines.length];
}

// Codex 帳號額度用完時，回嘴和 /budget 的私下提示。
export const blockedNotice = '我的腦子被 Codex 收回去了（帳號額度用完），現在你回嘴我也只能眨眼睛。恢復後我會在串裡大聲宣布。';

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

// 榜單 Note，模型寫不出來時用。
const noteLines = [
  '只要肯努力，沒有 bug 修不好。修不好的那些，通常是需求。',
  '成功的人都在凌晨四點起床，所以他們很早就累了。',
  '別擔心進度落後，因為照這個速度，你也追不上。',
  '每一個 deadline 都是成長的機會，主要是成長你說謊的能力。',
  '努力不一定會被看見，但偷懶一定會被 git blame 看見。',
  '人生沒有白走的路，每一步都算數，只是大部分算在技術債上。',
];

export function noteFallback(random = randomInt) {
  return noteLines[random(noteLines.length)];
}

// 早上待辦公告的 Note（鼓勵型情勒），模型寫不出來時用。
const morningNoteLines = [
  '我昨晚為了等你們動工，整夜沒睡。好啦貓頭鷹本來就不睡，但你們今天動一下，我就當作是為我做的。',
  '我已經跟樹上其他鳥說你們今天會很強了，你們不會讓我在鳥群裡丟臉吧？我相信你們，真的。',
  '你們每完成一件，我的羽毛就會亮一點。我現在有點黯淡，你們懂我意思吧。',
  '我不是要逼你們，我只是會一直站在這裡，用很大的眼睛，很溫柔地，看著你們開始做。',
];

export function morningNoteFallback(random = randomInt) {
  return morningNoteLines[random(morningNoteLines.length)];
}
