// Words PUAbird never says: AI-speak, workplace jargon and words the group finds cringe.
// The prompt lists them, and bird.mjs asks for a rewrite when a reply still uses one.
// Add to this list when another one shows up.
export const bannedWords = [
  // 職場腔、AI 腔
  '跟上', '對齊', '順了', '收掉', '收一收', '一起收', '落地', '拆解', '閉環', '抓手', '賦能', '沉澱',
  '復盤', '梳理', '顆粒度', '打通', '鏈路', '底層邏輯', '心智', '賽道', '痛點', '頂層設計',
  '組合拳', '方法論', '對焦', '拉齊', '同步一下', '穩穩的', '收斂',
  // 尷尬的詞
  '嘖', '梗', '笑點', 'punchline',
];

// The banned words in text, in list order.
export function bannedIn(text) {
  const lower = text.toLowerCase();
  return bannedWords.filter(word => lower.includes(word.toLowerCase()));
}
