// Today's chat in one thread, kept so the bird can roast someone with what they actually said:
// their conversation with the bird and their other messages. Only the current Taipei day is
// kept; older rows are deleted. Messages deleted or edited on Discord are deleted or updated here.
const contentLimit = 1000;
const ownMessagesLimit = 20;
const exchangesLimit = 10;

export function openChatLog(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS chat_messages (
      message_id TEXT PRIMARY KEY,
      author_id TEXT NOT NULL,
      day INTEGER NOT NULL,
      created_at INTEGER NOT NULL,
      content TEXT NOT NULL,
      from_bird INTEGER NOT NULL DEFAULT 0,
      to_bird INTEGER NOT NULL DEFAULT 0,
      reply_to TEXT
    );
    CREATE INDEX IF NOT EXISTS chat_messages_by_author ON chat_messages (author_id, day, created_at);
    CREATE INDEX IF NOT EXISTS chat_messages_by_reply ON chat_messages (reply_to) WHERE from_bird = 1;
  `);
  const insert = db.prepare(`
    INSERT OR IGNORE INTO chat_messages (message_id, author_id, day, created_at, content, from_bird, to_bird, reply_to)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const update = db.prepare('UPDATE chat_messages SET content = ? WHERE message_id = ?');
  const remove = db.prepare('DELETE FROM chat_messages WHERE message_id = ? OR reply_to = ?');
  const purge = db.prepare('DELETE FROM chat_messages WHERE day < ?');
  const own = db.prepare(`
    SELECT content FROM chat_messages
    WHERE author_id = ? AND day = ? AND from_bird = 0 AND to_bird = 0 AND message_id != ?
    ORDER BY created_at DESC LIMIT ${ownMessagesLimit}
  `);
  const exchanges = db.prepare(`
    SELECT said.content AS said, (
      SELECT reply.content FROM chat_messages AS reply
      WHERE reply.reply_to = said.message_id AND reply.from_bird = 1
      ORDER BY reply.created_at LIMIT 1
    ) AS bird
    FROM chat_messages AS said
    WHERE said.author_id = ? AND said.day = ? AND said.to_bird = 1 AND said.message_id != ?
    ORDER BY said.created_at DESC LIMIT ${exchangesLimit}
  `);
  const clip = text => text.trim().slice(0, contentLimit);
  return {
    // A member's message. toBird: it @-mentions the bird, replies to the bird, or is a comeback.
    record({ id, authorId, day, at, content, toBird = false }) {
      if (!content?.trim()) return;
      insert.run(id, authorId, day, at, clip(content), 0, Number(toBird), null);
    },
    // The bird's answer to a member's message, so the pair can be read back as one exchange.
    recordBird({ id, botId, day, at, content, replyTo }) {
      if (!content?.trim()) return;
      insert.run(id, botId, day, at, clip(content), 1, 0, replyTo);
    },
    edit: (id, content) => update.run(clip(content ?? ''), id),
    // Deleting a member's message also drops the bird's answer to it.
    remove: id => remove.run(id, id),
    purgeBefore: day => purge.run(day).changes,
    // What the bird knows about one member today, oldest first. `exclude` leaves out the message
    // being answered right now, which the model already gets as its input.
    about(userId, day, exclude = '') {
      return {
        withBird: exchanges.all(userId, day, exclude).reverse().map(row => ({ said: row.said, bird: row.bird ?? null })),
        ownMessages: own.all(userId, day, exclude).reverse().map(row => row.content),
      };
    },
  };
}
