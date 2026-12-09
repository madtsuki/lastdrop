// Match logs kept on this device: the last few reports, so a player can hand one over. Logs past
// their age go first, then the oldest, until the rest fit. Nothing here leaves the device unless
// the player saves the file themselves.

const REPORTS_KEY = 'lastdrop.reports';
const MAX_REPORTS = 5;
const MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000;

interface StoredLog {
  savedAt: number;
  text: string;
}

/** Drop logs past their age, then the oldest beyond the count. Pure, so it can be tested. */
export function retain(logs: StoredLog[], now: number): StoredLog[] {
  const fresh = logs.filter((log) => now - log.savedAt <= MAX_AGE_MS);
  fresh.sort((left, right) => right.savedAt - left.savedAt);
  return fresh.slice(0, MAX_REPORTS);
}

/** Keep a reported match's log on the device. */
export function saveReport(text: string): void {
  try {
    const stored = JSON.parse(localStorage.getItem(REPORTS_KEY) ?? '[]') as StoredLog[];
    const now = Date.now();
    stored.push({ savedAt: now, text });
    localStorage.setItem(REPORTS_KEY, JSON.stringify(retain(stored, now)));
  } catch {
    // storage full or blocked: the report marker is still in the match's own log
  }
}

/** Offer a log to the player as a file download. */
export function downloadLog(text: string, name: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/x-ndjson' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}
