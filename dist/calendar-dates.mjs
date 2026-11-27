import {nepaliMonthLengths} from './calendar-bs-data.mjs';

const dayMs = 86_400_000;
const epoch = Date.parse('1943-04-14T00:00:00Z') / dayMs;
const firstYear = 2000;
const months = ['वैशाख', 'जेठ', 'असार', 'साउन', 'भदौ', 'असोज', 'कात्तिक', 'मंसिर', 'पुस', 'माघ', 'फागुन', 'चैत'];
const englishDate = new Intl.DateTimeFormat('en-GB', {weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC'});
const englishMonth = new Intl.DateTimeFormat('en-GB', {month: 'long', year: 'numeric', timeZone: 'UTC'});
const shortEnglish = new Intl.DateTimeFormat('en-GB', {day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC'});

const starts = [epoch];
for (const year of nepaliMonthLengths) {
  for (const length of year) starts.push(starts.at(-1) + length);
}

export function civilDay(iso) {
  if (!/^(?!0000)\d{4}-\d{2}-\d{2}$/.test(iso ?? '')) return null;
  const number = Date.parse(iso + 'T00:00:00Z') / dayMs;
  return Number.isFinite(number) && civilKey(number) === iso ? number : null;
}

export const civilKey = day => new Date(day * dayMs).toISOString().slice(0, 10);
export const weekday = day => new Date(day * dayMs).getUTCDay();
export const formatEnglish = day => englishDate.format(day * dayMs);
export const nepaliDigits = value => String(value).replace(/\d/g, digit => '०१२३४५६७८९'[Number(digit)]);

export function nepaliDate(day) {
  if (!Number.isInteger(day) || day < epoch || day >= starts.at(-1)) return null;
  let first = 0;
  let last = starts.length - 1;
  while (last - first > 1) {
    const middle = (first + last) >> 1;
    if (starts[middle] <= day) first = middle;
    else last = middle;
  }
  return {year: firstYear + Math.floor(first / 12), month: first % 12, date: day - starts[first] + 1, index: first};
}

export function formatNepali(date) {
  return date ? `${nepaliDigits(date.date)} ${months[date.month]} ${nepaliDigits(date.year)}` : '';
}

export function calendarMonth(day, mode) {
  const bs = mode === 'bs' ? nepaliDate(day) : null;
  if (bs) {
    const start = starts[bs.index];
    const end = starts[bs.index + 1];
    return {
      start, end,
      previous: starts[bs.index - 1],
      next: bs.index + 2 < starts.length ? end : undefined,
      title: `${months[bs.month]} ${nepaliDigits(bs.year)}`,
      range: shortEnglish.formatRange?.(start * dayMs, (end - 1) * dayMs) ??
        `${shortEnglish.format(start * dayMs)} – ${shortEnglish.format((end - 1) * dayMs)}`
    };
  }
  const date = new Date(day * dayMs);
  const first = new Date(date);
  first.setUTCDate(1);
  const next = new Date(first);
  next.setUTCMonth(next.getUTCMonth() + 1);
  const previous = new Date(first);
  previous.setUTCMonth(previous.getUTCMonth() - 1);
  const start = first.getTime() / dayMs;
  const end = next.getTime() / dayMs;
  const firstNepali = nepaliDate(start);
  const lastNepali = nepaliDate(end - 1);
  return {
    start, end,
    previous: previous.getUTCFullYear() >= 1 ? previous.getTime() / dayMs : undefined,
    next: next.getUTCFullYear() <= 9999 ? end : undefined,
    title: englishMonth.format(first),
    range: firstNepali && lastNepali ? `${formatNepali(firstNepali)} – ${formatNepali(lastNepali)}` : ''
  };
}
