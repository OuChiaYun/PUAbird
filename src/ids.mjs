// Record IDs are stored as integers and always shown as 8 digits, e.g. 00000001.
const idDigits = 8;

export const formatId = id => String(id).padStart(idDigits, '0');

// Accepts what members type: 00000001, 1 or #00000001. Returns null for anything else.
export function parseId(value) {
  const match = /^#?(\d{1,8})$/.exec(String(value ?? '').trim());
  const id = match ? Number(match[1]) : 0;
  return id > 0 ? id : null;
}
