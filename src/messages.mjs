// Fitting long text into Discord messages without paging.

// Discord allows 2000 characters a message. Splits on line breaks; a single longer line is cut.
export function splitMessage(text, limit = 2000) {
  const messages = [''];
  for (const line of text.split('\n').map(line => line.slice(0, limit))) {
    const last = messages.at(-1);
    if (last && last.length + 1 + line.length > limit) messages.push(line);
    else messages[messages.length - 1] = last ? `${last}\n${line}` : line;
  }
  return messages;
}

// Puts whole sections together into as few messages as fit; a section only splits when it alone
// is too long.
export function packMessages(sections, limit = 2000) {
  const messages = [];
  for (const section of sections) {
    for (const piece of splitMessage(section, limit)) {
      if (messages.length && messages.at(-1).length + 2 + piece.length <= limit) messages[messages.length - 1] += `\n\n${piece}`;
      else messages.push(piece);
    }
  }
  return messages;
}
