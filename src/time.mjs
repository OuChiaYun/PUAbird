// Taipei calendar helpers. Days start at 00:00 and roll-call rounds at 21:00, Taipei time.

export const DAY = 24 * 60 * 60 * 1000;

export const timeZone = 'Asia/Taipei';

const formatter = new Intl.DateTimeFormat('en-CA', {
  timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
});

export function roundAt(now = Date.now()) {
  const today = taipeiDayAt(now) + 21 * 60 * 60 * 1000;
  return now >= today ? today : today - DAY;
}

export function taipeiDayAt(now = Date.now()) {
  return Date.parse(`${formatter.format(now)}T00:00:00+08:00`);
}
