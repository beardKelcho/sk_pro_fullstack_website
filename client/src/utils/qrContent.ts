// Older inventory stickers contain JSON. Never trust the embedded name or stock.
export function parseQRContent(raw: string): string {
  const value = raw.trim();
  if (!value.startsWith('{')) return value;
  try {
    const parsed = JSON.parse(value);
    const id = parsed.id ?? parsed._id ?? parsed.equipmentId;
    return typeof id === 'string' ? id.trim() : '';
  } catch {
    return '';
  }
}
