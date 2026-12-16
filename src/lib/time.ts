// Time helpers. All times inside the app are plain numbers in seconds;
// these functions convert them to and from the "hh:mm:ss.mmm" display format.

function pad(value: number, length = 2): string {
  return String(value).padStart(length, "0");
}

/** Formats seconds as `hh:mm:ss.mmm`, rounded to the nearest millisecond. */
export function formatTime(seconds: number): string {
  const safe = Number.isFinite(seconds) && seconds > 0 ? seconds : 0;
  const totalMs = Math.round(safe * 1000);
  const ms = totalMs % 1000;
  const totalSeconds = Math.floor(totalMs / 1000);
  const s = totalSeconds % 60;
  const m = Math.floor(totalSeconds / 60) % 60;
  const h = Math.floor(totalSeconds / 3600);
  return `${pad(h)}:${pad(m)}:${pad(s)}.${pad(ms, 3)}`;
}

// Accepts "ss", "mm:ss" or "hh:mm:ss", optionally followed by ".mmm" (";mmm" and ",mmm" also work).
const TIME_PATTERN = /^(?:(?:(\d+):)?(\d{1,2}):)?(\d{1,2})(?:[;.,](\d{1,3}))?$/;

/**
 * Parses a user-typed time into seconds. Returns `null` when the text is not
 * a valid time, so callers never act on malformed input.
 */
export function parseTime(text: string): number | null {
  const match = TIME_PATTERN.exec(text.trim());
  if (!match) return null;

  const [, hText, mText, sText, msText] = match;
  const h = hText ? Number(hText) : 0;
  const m = mText ? Number(mText) : 0;
  const s = Number(sText);
  // A fraction like ".5" means 500 ms, the same as a decimal fraction.
  const ms = msText ? Number(msText.padEnd(3, "0")) : 0;

  if (mText !== undefined && s >= 60) return null;
  if (hText !== undefined && m >= 60) return null;

  return h * 3600 + m * 60 + s + ms / 1000;
}
