// Authoritative Asia/Karachi (UTC+05:00) business timezone & SQLite UTC range helpers.

export const BUSINESS_TIMEZONE = 'Asia/Karachi';
export const PKT_OFFSET_MINUTES = 300; // UTC+05:00 (fixed; Pakistan does not observe DST)
const PKT_OFFSET_MS = PKT_OFFSET_MINUTES * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

function pad2(n) {
  return String(n).padStart(2, '0');
}

function formatUtcSqliteTimestamp(date) {
  return (
    `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}-${pad2(date.getUTCDate())} ` +
    `${pad2(date.getUTCHours())}:${pad2(date.getUTCMinutes())}:${pad2(date.getUTCSeconds())}`
  );
}

/**
 * Returns the business calendar date ('YYYY-MM-DD') in Asia/Karachi for a given instant.
 * Independent of host OS timezone.
 */
export function getBusinessDateString(now = new Date()) {
  const instant = now instanceof Date ? now : new Date(now);
  const shifted = new Date(instant.getTime() + PKT_OFFSET_MS);
  return `${shifted.getUTCFullYear()}-${pad2(shifted.getUTCMonth() + 1)}-${pad2(shifted.getUTCDate())}`;
}

export function getBusinessDateCompact(now = new Date()) {
  return getBusinessDateString(now).replaceAll('-', '');
}

/**
 * Shifts a valid 'YYYY-MM-DD' date string by deltaDays using pure UTC calendar math.
 */
export function addCalendarDays(dateStr, deltaDays) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const utc = Date.UTC(y, m - 1, d) + deltaDays * DAY_MS;
  const target = new Date(utc);
  return `${target.getUTCFullYear()}-${pad2(target.getUTCMonth() + 1)}-${pad2(target.getUTCDate())}`;
}

/**
 * Converts a business calendar date ('YYYY-MM-DD' in Asia/Karachi) to the exact
 * UTC SQLite timestamp range [startUtc, endUtc) covering 00:00:00 PKT through 23:59:59.999 PKT.
 */
export function getBusinessDayUtcRange(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const startUtcMs = Date.UTC(y, m - 1, d, 0, 0, 0) - PKT_OFFSET_MS;
  const endUtcMs = startUtcMs + DAY_MS;
  return {
    startUtc: formatUtcSqliteTimestamp(new Date(startUtcMs)),
    endUtc: formatUtcSqliteTimestamp(new Date(endUtcMs))
  };
}

/**
 * Computes the UTC range [startUtc, endUtc) for a rolling window of `days` business days
 * inclusive of today in Asia/Karachi (e.g., 7 days = today-6 through today).
 */
export function getRollingPeriodUtcRange(days, now = new Date()) {
  const todayStr = getBusinessDateString(now);
  const startDateStr = addCalendarDays(todayStr, -(days - 1));
  const tomorrowStr = addCalendarDays(todayStr, 1);
  return {
    startDate: startDateStr,
    endDate: todayStr,
    startUtc: getBusinessDayUtcRange(startDateStr).startUtc,
    endUtc: getBusinessDayUtcRange(tomorrowStr).startUtc
  };
}

/**
 * Computes the immediately preceding rolling window of `days` business days for comparison.
 */
export function getPreviousRollingPeriodUtcRange(days, now = new Date()) {
  const todayStr = getBusinessDateString(now);
  const currentStartStr = addCalendarDays(todayStr, -(days - 1));
  const prevStartStr = addCalendarDays(currentStartStr, -days);
  return {
    startDate: prevStartStr,
    endDate: addCalendarDays(currentStartStr, -1),
    startUtc: getBusinessDayUtcRange(prevStartStr).startUtc,
    endUtc: getBusinessDayUtcRange(currentStartStr).startUtc
  };
}

export const FILTER_DAYS_MAP = Object.freeze({
  week: 7,
  month: 30,
  year: 365
});

export function getFilterUtcRange(filter, now = new Date()) {
  if (filter === 'all') return null;
  const days = FILTER_DAYS_MAP[filter];
  if (!days) return null;
  return getRollingPeriodUtcRange(days, now);
}
