// Multi-page posts (leaderboards, goal boards, reminders) and how many pages are already sent.
export function openScheduledPosts(db) {
  const get = db.prepare('SELECT pages, sent FROM scheduled_posts WHERE key = ?');
  const save = db.prepare('INSERT OR IGNORE INTO scheduled_posts (key, pages) VALUES (?, ?)');
  const advance = db.prepare('UPDATE scheduled_posts SET sent = ? WHERE key = ? AND sent < ?');
  return {
    get(key) {
      const entry = get.get(key);
      return entry && { pages: JSON.parse(entry.pages), sent: entry.sent };
    },
    save: (key, pages) => save.run(key, JSON.stringify(pages)),
    advance: (key, sent) => advance.run(sent, key, sent),
  };
}
