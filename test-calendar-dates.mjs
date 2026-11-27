import assert from 'node:assert/strict';
import {calendarMonth, civilDay, civilKey, formatNepali, nepaliDate, weekday} from './dist/calendar-dates.mjs';

assert.equal(civilDay('2026-02-29'), null);
assert.equal(civilDay('2026-11-31'), null);
assert.equal(civilKey(civilDay('2028-02-29')), '2028-02-29');
assert.equal(weekday(civilDay('2026-11-27')), 5);

const samples = [
  ['1943-04-14', '१ वैशाख २०००'],
  ['2024-04-13', '१ वैशाख २०८१'],
  ['2025-04-14', '१ वैशाख २०८२'],
  ['2026-04-14', '१ वैशाख २०८३'],
  ['2026-11-17', '१ मंसिर २०८३'],
  ['2026-11-27', '११ मंसिर २०८३'],
  ['2026-12-15', '२९ मंसिर २०८३'],
  ['2026-12-16', '१ पुस २०८३'],
  ['2034-04-13', '३० चैत २०९०']
];
for (const [ad, bs] of samples) assert.equal(formatNepali(nepaliDate(civilDay(ad))), bs);
assert.equal(nepaliDate(civilDay('1943-04-13')), null);
assert.equal(nepaliDate(civilDay('2034-04-14')), null);
assert.equal(calendarMonth(civilDay('1943-04-14'), 'bs').previous, undefined);
assert.equal(calendarMonth(civilDay('2034-04-13'), 'bs').next, undefined);
assert.equal(calendarMonth(civilDay('2028-02-15'), 'ad').end - civilDay('2028-02-01'), 29);

let cursor = civilDay('1943-04-14');
let monthCount = 0;
while (cursor !== undefined) {
  const month = calendarMonth(cursor, 'bs');
  assert.equal(nepaliDate(month.start).date, 1);
  assert.equal(month.start, cursor);
  assert.equal(nepaliDate(month.end - 1).date, month.end - month.start);
  if (month.next !== undefined) assert.equal(calendarMonth(month.next, 'bs').previous, month.start);
  cursor = month.next;
  monthCount += 1;
}
assert.equal(monthCount, 91 * 12);
console.log('PASS AD dates, leap days, known BS anchors, and all 1,092 Nepali month boundaries');
