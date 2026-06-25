/**
 * Date utilities for parsing natural language dates
 */

import * as chrono from 'chrono-node';

/**
 * Parse a date from various formats
 * Supports ISO strings, natural language, and Date objects
 *
 * @param input - Date string (ISO or natural language) or Date object
 * @returns Date object or null if invalid
 */
export function parseDate(input: string | Date | null | undefined): Date | null {
  if (!input) {
    return null;
  }

  // If already a Date object, return it
  if (input instanceof Date) {
    return isNaN(input.getTime()) ? null : input;
  }

  // Date-only strings ("YYYY-MM-DD") are parsed as UTC midnight by `new Date()`,
  // which shifts back a calendar day in negative-UTC timezones (e.g. BRT -03:00
  // turns 2026-06-27 into 2026-06-26 21:00 local). All-day reminders are
  // date-only, so construct local midnight to keep the calendar day intact.
  const dateOnlyMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(input.trim());
  if (dateOnlyMatch) {
    const [, y, m, d] = dateOnlyMatch;
    return new Date(Number(y), Number(m) - 1, Number(d));
  }

  // Try parsing as ISO string first
  const isoDate = new Date(input);
  if (!isNaN(isoDate.getTime())) {
    return isoDate;
  }

  // Try natural language parsing with chrono-node
  const parsed = chrono.parseDate(input);
  if (parsed) {
    return parsed;
  }

  return null;
}

/**
 * Build a locale-independent AppleScript snippet that constructs a date value
 * from numeric components into the variable named `varName`.
 *
 * AppleScript's `date "<string>"` coercion is locale-dependent: it only parses
 * strings formatted in the current macOS locale. Interpolating an English date
 * string fails on non-en_US systems (errors -1728 / -30720). Setting the date
 * components numerically never touches locale parsing, so it works everywhere.
 *
 * `day` is set to 1 before `month` to avoid month-rollover overflow (e.g.
 * setting month to February while day is still 31), then the real day is set
 * last.
 *
 * @param date - The date to encode
 * @param varName - AppleScript variable name to assign the date to
 * @param allDay - If true, zero the time components (all-day reminder)
 * @returns AppleScript statements (one per line) ending with a newline
 */
export function appleScriptDateBlock(date: Date, varName: string, allDay = false): string {
  const year = date.getFullYear();
  const month = date.getMonth() + 1; // JS months are 0-based; AppleScript is 1-12
  const day = date.getDate();
  const hours = allDay ? 0 : date.getHours();
  const minutes = allDay ? 0 : date.getMinutes();
  const seconds = allDay ? 0 : date.getSeconds();

  return `  set ${varName} to (current date)
  set year of ${varName} to ${year}
  set day of ${varName} to 1
  set month of ${varName} to ${month}
  set day of ${varName} to ${day}
  set hours of ${varName} to ${hours}
  set minutes of ${varName} to ${minutes}
  set seconds of ${varName} to ${seconds}
`;
}

/**
 * AppleScript handler that serializes a date into locale-independent numeric
 * components "year|month|day|hours|minutes|seconds". Prepend this to any read
 * script and call it as `my dateComponents(theDate)`.
 *
 * Coercing an AppleScript date to a string (`theDate as string`) yields the
 * current macOS locale's format (e.g. "Saturday, 27 June 2026 at 09:00:00" on
 * a BR system), which `new Date()` cannot parse. Emitting integers avoids that.
 */
export const APPLESCRIPT_DATE_COMPONENTS_HANDLER = `on dateComponents(theDate)
	return ((year of theDate) as string) & "|" & ((month of theDate) as integer) & "|" & ((day of theDate) as integer) & "|" & ((hours of theDate) as integer) & "|" & ((minutes of theDate) as integer) & "|" & ((seconds of theDate) as integer)
end dateComponents
`;

/**
 * Parse the "year|month|day|hours|minutes|seconds" string produced by the
 * dateComponents AppleScript handler into a JS Date. Returns null for the
 * sentinel "missing value" or any malformed input.
 */
export function parseAppleScriptComponents(value: string | undefined): Date | null {
  if (!value || value === 'missing value') {
    return null;
  }

  const parts = value.split('|').map((p) => parseInt(p.trim(), 10));
  if (parts.length !== 6 || parts.some((n) => isNaN(n))) {
    return null;
  }

  const [year, month, day, hours, minutes, seconds] = parts;
  // AppleScript month is 1-12; JS Date month is 0-based.
  return new Date(year, month - 1, day, hours, minutes, seconds);
}

/**
 * Map priority string to AppleScript priority number
 */
export function mapPriority(priority: number | 'none' | 'high' | 'medium' | 'low'): number {
  if (typeof priority === 'number') {
    return Math.max(0, Math.min(9, priority));
  }

  switch (priority) {
    case 'high':
      return 1;
    case 'medium':
      return 5;
    case 'low':
      return 9;
    case 'none':
    default:
      return 0;
  }
}

/**
 * Map AppleScript priority number to user-friendly string
 */
export function priorityToString(priority: number): string {
  if (priority === 0) return 'none';
  if (priority >= 1 && priority <= 4) return 'high';
  if (priority === 5) return 'medium';
  if (priority >= 6 && priority <= 9) return 'low';
  return 'none';
}
