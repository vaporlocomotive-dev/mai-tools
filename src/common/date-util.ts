// 540 = 9 * 60 minutes = UTC+9 (Japan Time), 1 minute = 60000 milliseconds
const JAPAN_TIMEZONE_OFFSET_MS = 540 * 60000;

/**
 * Get date with correct timezone. The date displayed on maimai NET is always
 * Japan Time (UTC+9), which can be different from the actual time zone the player
 * is at.
 */
export function fixTimezone(japanDt: Date): Date {
  const utcMs =
    Date.UTC(
      japanDt.getFullYear(),
      japanDt.getMonth(),
      japanDt.getDate(),
      japanDt.getHours(),
      japanDt.getMinutes(),
      japanDt.getSeconds(),
      japanDt.getMilliseconds()
    ) - JAPAN_TIMEZONE_OFFSET_MS;
  return new Date(utcMs);
}

function padNumberWithZeros(n: number, len?: number) {
  len = len || 2;
  return n.toString().padStart(len, '0');
}

export function formatDate(dt: Date, hourMinuteSep = ':') {
  return (
    dt.getFullYear() +
    '-' +
    padNumberWithZeros(dt.getMonth() + 1) +
    '-' +
    padNumberWithZeros(dt.getDate()) +
    ' ' +
    padNumberWithZeros(dt.getHours()) +
    hourMinuteSep +
    padNumberWithZeros(dt.getMinutes())
  );
}
