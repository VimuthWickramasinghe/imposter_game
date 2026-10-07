export function normalizeJoinUrl(value: string): string | null {
  try {
    const url = new URL(value.trim());
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return null;
    return url.pathname === '/' && !url.search && !url.hash ? url.origin : url.toString();
  } catch { return null; }
}

export function resolveJoinUrl(origin: string, configured?: string): string {
  return (configured && normalizeJoinUrl(configured)) || origin;
}

export function joinAddress(value: string): string {
  const normalized = normalizeJoinUrl(value);
  return normalized ? normalized.replace(/^https?:\/\//, '') : '';
}
