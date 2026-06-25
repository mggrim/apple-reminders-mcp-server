/**
 * Locale-independence regression tests for AppleScript date handling.
 *
 * These run WITHOUT Reminders.app — they assert the generated AppleScript and
 * the component parser never depend on the system locale. This guards the
 * pt-BR / non-en_US bug (AppleScript `date "<English string>"` coercion fails
 * with errors -1728 / -30720 on non-English Macs).
 *
 * Run: npm test  (executes via tsx, exits non-zero on first failure)
 */
import assert from 'node:assert';
import {
  parseDate,
  appleScriptDateBlock,
  parseAppleScriptComponents,
  APPLESCRIPT_DATE_COMPONENTS_HANDLER,
} from './dateUtils.js';

const ENGLISH_NAMES =
  /January|February|March|April|May|June|July|August|September|October|November|December|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday|AM|PM/;

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`PASS: ${name}`);
}

// --- appleScriptDateBlock: write path ---

test('date block emits no English month/weekday/AMPM names', () => {
  const block = appleScriptDateBlock(new Date(2026, 5, 27, 9, 5, 30), 'd');
  assert.ok(!ENGLISH_NAMES.test(block), `block contained a locale word:\n${block}`);
});

test('date block sets numeric components (month is 1-based)', () => {
  const block = appleScriptDateBlock(new Date(2026, 5, 27, 9, 5, 30), 'd');
  assert.ok(block.includes('set year of d to 2026'));
  assert.ok(block.includes('set month of d to 6')); // June -> 6
  assert.ok(block.includes('set day of d to 27'));
  assert.ok(block.includes('set hours of d to 9'));
  assert.ok(block.includes('set minutes of d to 5'));
  assert.ok(block.includes('set seconds of d to 30'));
});

test('date block sets day to 1 before month to avoid rollover overflow', () => {
  // Jan 31 -> February: setting month while day=31 would overflow to March.
  const block = appleScriptDateBlock(new Date(2026, 0, 31, 0, 0, 0), 'd');
  const day1 = block.indexOf('set day of d to 1');
  const month = block.indexOf('set month of d to 1');
  const dayReal = block.lastIndexOf('set day of d to 31');
  assert.ok(day1 >= 0 && month > day1 && dayReal > month,
    'expected order: day->1, then month, then real day');
});

test('all-day flag zeroes the time components', () => {
  const block = appleScriptDateBlock(new Date(2026, 5, 27, 14, 30, 45), 'd', true);
  assert.ok(block.includes('set hours of d to 0'));
  assert.ok(block.includes('set minutes of d to 0'));
  assert.ok(block.includes('set seconds of d to 0'));
});

// --- parseDate: date-only strings must stay on the local calendar day ---

test('date-only string parses as local midnight (no UTC day-shift)', () => {
  // `new Date("2026-06-27")` is UTC midnight, which is Jun 26 21:00 in BRT.
  // parseDate must keep the calendar day, so all-day reminders don't shift.
  const d = parseDate('2026-06-27');
  assert.ok(d instanceof Date);
  assert.strictEqual(d!.getFullYear(), 2026);
  assert.strictEqual(d!.getMonth(), 5); // June
  assert.strictEqual(d!.getDate(), 27); // not 26
  assert.strictEqual(d!.getHours(), 0);
});

test('timed ISO string keeps its time (date-only fix does not interfere)', () => {
  const d = parseDate('2026-06-27T09:00:00');
  assert.strictEqual(d!.getDate(), 27);
  assert.strictEqual(d!.getHours(), 9);
});

// --- parseAppleScriptComponents: read path ---

test('parses numeric components into a Date (month 1-based -> 0-based)', () => {
  const d = parseAppleScriptComponents('2026|6|27|9|5|30');
  assert.ok(d instanceof Date);
  assert.strictEqual(d!.getFullYear(), 2026);
  assert.strictEqual(d!.getMonth(), 5); // June
  assert.strictEqual(d!.getDate(), 27);
  assert.strictEqual(d!.getHours(), 9);
  assert.strictEqual(d!.getMinutes(), 5);
  assert.strictEqual(d!.getSeconds(), 30);
});

test('returns null for missing value and malformed input', () => {
  assert.strictEqual(parseAppleScriptComponents('missing value'), null);
  assert.strictEqual(parseAppleScriptComponents(undefined), null);
  assert.strictEqual(parseAppleScriptComponents(''), null);
  assert.strictEqual(parseAppleScriptComponents('2026|6|27'), null); // too few
  assert.strictEqual(parseAppleScriptComponents('a|b|c|d|e|f'), null); // non-numeric
});

test('write then read round-trips the same wall-clock time', () => {
  const original = new Date(2026, 11, 31, 23, 59, 58);
  // Simulate what AppleScript echoes: the same numeric components.
  const round = parseAppleScriptComponents(
    `${original.getFullYear()}|${original.getMonth() + 1}|${original.getDate()}|` +
    `${original.getHours()}|${original.getMinutes()}|${original.getSeconds()}`
  );
  assert.strictEqual(round!.getTime(), original.getTime());
});

test('components handler defines dateComponents and avoids string coercion', () => {
  assert.ok(APPLESCRIPT_DATE_COMPONENTS_HANDLER.includes('on dateComponents(theDate)'));
  assert.ok(APPLESCRIPT_DATE_COMPONENTS_HANDLER.includes('month of theDate) as integer'));
  assert.ok(!/as string"/.test(APPLESCRIPT_DATE_COMPONENTS_HANDLER));
});

console.log(`\n${passed} checks passed`);
