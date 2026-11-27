import {renderTutors} from './tutors.mjs';
import {renderAccount} from './account.mjs';
import {renderRanked} from './ranked.mjs';
import {openPlannerStorage, plannerSessionKey} from './planner-storage.mjs';
import {dateKey as dayInput, studyProgress, studyWeek} from './study-progress.mjs';
import {renderStudyCommunity, stopStudyPresence, syncStudyPresence, toggleStudyPresence} from './study-community.mjs';
import {calendarMonth, civilDay, civilKey, formatEnglish, formatNepali, nepaliDate, nepaliDigits, weekday} from './calendar-dates.mjs';

const paths = {
  overview: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 10h18"/>',
  notes: '<path d="M5 3h10l4 4v14H5zM14 3v5h5M8 12h8m-8 4h6"/>',
  planner: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="m7 8 1 1 2-2m2 1h5m-10 6 1 1 2-2m2 1h5"/>',
  timer: '<circle cx="12" cy="14" r="7"/><path d="M12 10v4l2 1m-5-13h6m-3 0v3m5.5 3 2-2"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  tutors: '<path d="m2 9 10-5 10 5-10 5L2 9Zm4 2v5c4 3 8 3 12 0v-5m4-2v6"/>',
  ranked: '<path d="M4 20h16M6 20v-6h4v6m0 0V9h4v11m0 0V4h4v16"/>',
  groups: '<circle cx="9" cy="8" r="3"/><path d="M3 20v-2a6 6 0 0 1 12 0v2m1-15a3 3 0 0 1 0 6m1 3a5 5 0 0 1 4 5v1"/>',
  account: '<circle cx="12" cy="8" r="3.5"/><path d="M5 21v-2a7 7 0 0 1 14 0v2"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  play: '<path d="m8 5 11 7-11 7z"/>',
  pause: '<path d="M9 5v14m6-14v14"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  download: '<path d="M12 3v12m-4-4 4 4 4-4M5 16v4h14v-4"/>',
  edit: '<path d="m13 6 5 5M5 19l4-.8L20 7l-3-3L6 15z"/>',
  arrowLeft: '<path d="M19 12H5m6-6-6 6 6 6"/>',
  arrowRight: '<path d="M5 12h14m-6-6 6 6-6 6"/>'
};
const icon = name => '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + paths[name] + '</svg>';
const sections = {
  overview: ['Overview', 'overview'],
  planner: ['Planner', 'planner'],
  calendar: ['Calendar', 'calendar'],
  classes: ['Classes', 'calendar'],
  notes: ['Notes', 'notes'],
  focus: ['Pomodoro', 'timer'],
  time: ['Time log', 'clock'],
  ranked: ['Ranked', 'ranked'],
  groups: ['Find Groups', 'groups'],
  live: ['Live sessions', 'groups'],
  tutors: ['Tutors', 'tutors'],
  account: ['Account', 'account']
};
const modes = {focus: 'Focus', short: 'Short break', long: 'Long break'};
const timerLabels = {...modes, countdown: 'Countdown'};
const logKinds = {focus: 'Pomodoro', countdown: 'Countdown', watch: 'Stopwatch', manual: 'Manual'};
const colors = {lilac: '#7a6b8f', green: '#438262', blue: '#4b7185', coral: '#a25948'};
const mobileLabels = {overview: 'Home', focus: 'Focus', time: 'Time', groups: 'Groups'};
const base = {
  notes: [], classes: [], logs: [], subjects: [], tasks: [], habits: [],
  calendarColors: {},
  settings: {focus: 25, short: 5, long: 15, countdown: 45, autoBreaks: false, weeklyMinutes: 0, calendarMode: 'ad'},
  timer: {mode: 'focus', duration: 1500, left: 1500, ends: null, id: null, started: null, finished: false, subject: null},
  watch: {started: null, label: '', subject: null},
  cycle: 0
};
const weekdays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const calendarWeekdays = {
  ad: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
  bs: ['आइत', 'सोम', 'मङ्गल', 'बुध', 'बिही', 'शुक्र', 'शनि']
};
const dateWith = (date, options) => new Intl.DateTimeFormat(undefined, options).format(date);
const localDay = (date = new Date()) => (date.getDay() + 6) % 7;
const dateTime = date => dateWith(new Date(date), {month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'});
const clockTime = time => {
  const [hours, minutes] = time.split(':').map(Number);
  return dateWith(new Date(2000, 0, 1, hours, minutes), {hour: 'numeric', minute: '2-digit'});
};
const html = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'})[char]);
const $ = (selector, root = document) => root.querySelector(selector);
const main = $('#main');
const dialog = $('#editor');
const nav = $('#nav');
let storageKey = null;
let state = structuredClone(base);
let ready = false;
let page = route();
let selectedDay = localDay();
let search = '';
let installPrompt;
let toastTimeout;
let displayedDay;
let editContext;
let saveFailed = false;
let unmountView;
let progressRange = 7;
let selectedCalendarDay;

function load(raw) {
  const defaults = structuredClone(base);
  try {
    const value = JSON.parse(raw ?? (storageKey ? localStorage.getItem(storageKey) : null));
    if (!value) return defaults;
    return {
      ...defaults, ...value,
      settings: {...defaults.settings, ...value.settings},
      timer: {...defaults.timer, ...value.timer},
      watch: {...defaults.watch, ...value.watch}
    };
  } catch {
    return defaults;
  }
}

function save() {
  if (!storageKey) {
    saveFailed = true;
    toast('Sign in to save planner changes on this device.');
    return;
  }
  try {
    localStorage.setItem(storageKey, JSON.stringify(state));
    saveFailed = false;
  } catch {
    saveFailed = true;
    toast('Storage is unavailable or full. Recent changes may be lost on reload.');
  }
}

function changed(message) {
  save();
  render();
  if (message && !saveFailed) toast(message);
}

function toast(message) {
  const element = $('#toast');
  element.textContent = message;
  clearTimeout(toastTimeout);
  toastTimeout = setTimeout(() => { element.textContent = ''; }, 4200);
}

function route() {
  const hash = location.hash.slice(1).split('?')[0];
  return Object.hasOwn(sections, hash) ? hash : 'overview';
}

function setPage(next) {
  if (route() === next) {
    page = next;
    render();
  } else {
    location.hash = next;
  }
}

function button(label, action, {style = 'subdued', glyph, data = '', disabled = false} = {}) {
  return `<button type="button" class="button ${style}" data-action="${action}" ${data} ${disabled ? 'disabled' : ''}>${glyph ? icon(glyph) : ''}${label}</button>`;
}

function link(label, next) {
  return `<a class="button quiet" href="#${next}">${label}</a>`;
}

function heading(title, subtitle, action = '', eyebrow = '') {
  return `<div class="page-heading"><div>${eyebrow ? `<p class="eyebrow">${eyebrow}</p>` : ''}<h1>${title}</h1><p class="subtitle">${subtitle}</p></div>${action}</div>`;
}

function cardHead(title, action = '') {
  return `<div class="card-heading"><h2>${title}</h2>${action}</div>`;
}

function empty(title, detail = '', action = '') {
  return `<div class="empty"><h3>${title}</h3>${detail ? `<p>${detail}</p>` : ''}${action}</div>`;
}

function render() {
  if (!ready) return;
  const now = new Date();
  displayedDay = dayInput(now);
  const active = {calendar: 'planner', classes: 'planner', live: 'groups'}[page] ?? page;
  nav.innerHTML = Object.entries(sections).filter(([name]) => !['account', 'calendar', 'classes', 'live'].includes(name)).map(([name, [label, glyph]]) =>
    `<a class="nav-link" href="#${name}" aria-label="${label}" ${active === name ? 'aria-current="page"' : ''}>${icon(glyph)}<span class="nav-desktop-label">${label}</span><span class="nav-mobile-label">${mobileLabels[name] ?? label}</span></a>`).join('');
  $('#today-date').innerHTML = icon('calendar') + '<span>' + dateWith(now, {month: 'short', day: 'numeric'}) + '</span>';
  $('#today-date').setAttribute('aria-label', 'Open today’s calendar');
  const accountLink = $('#account-link');
  $('.local-state').hidden = !storageKey;
  accountLink.innerHTML = icon('account') + '<span>Account</span>';
  if (page === 'account') accountLink.setAttribute('aria-current', 'page');
  else accountLink.removeAttribute('aria-current');
  document.title = page === 'overview' ? 'Studde' : sections[page][0] + ' • Studde';
  const views = {overview, calendar, classes, notes, focus, time, planner};
  const dynamicViews = {tutors: ['data-tutor-view', renderTutors], account: ['data-account-view', renderAccount], ranked: ['data-ranked-view', renderRanked],
    groups: ['data-community-groups', root => renderStudyCommunity(root, false)], live: ['data-community-live', root => renderStudyCommunity(root, true)]};
  const dynamic = dynamicViews[page];
  if (!dynamic || !main.querySelector('[' + dynamic[0] + ']')) {
    unmountView?.();
    if (dynamic) {
      const [marker, mount] = dynamic;
      main.innerHTML = '<div ' + marker + '></div>';
      unmountView = mount(main);
    } else {
      unmountView = undefined;
      main.innerHTML = views[page](now);
    }
  }
  updateInstall();
  updateClocks();
  syncStudyPresence(state.timer);
}

function hourglass() {
  return `<div class="hourglass glyph-field" data-hourglass><canvas class="hourglass-art" width="768" height="704" aria-hidden="true"></canvas><div class="hourglass-reading"><span class="dial-time" role="timer" data-pomodoro></span><span class="hourglass-mode">${timerLabels[state.timer.mode]}</span></div></div>`;
}

function classesFor(day, date) {
  return state.classes.filter(item => item.date ? item.date === date : item.day === day)
    .sort((a, b) => a.start.localeCompare(b.start) || a.name.localeCompare(b.name));
}

function classRow(item, editable = true) {
  const color = colors[item.color] || colors.lilac;
  const schedule = clockTime(item.start) + ' – ' + clockTime(item.end);
  return `<div class="item class-item" style="--class-color:${color}"><div class="item-main"><h3>${html(item.name)}</h3><p>${schedule}${item.room ? ' · ' + html(item.room) : ''}</p></div>${editable ? button('Edit', 'edit-class', {style: 'quiet', data: `data-id="${html(item.id)}" aria-label="Edit ${html(item.name)}"`}) : ''}</div>`;
}

function sortedNotes() {
  return [...state.notes].sort((a, b) => b.updated - a.updated);
}

function overview(now) {
  const items = classesFor(localDay(now), dayInput(now));
  const recent = sortedNotes().slice(0, 3);
  const timer = state.timer;
  const status = timer.ends ? 'In progress' : timer.finished ? 'Complete' : timer.id ? 'Paused' : 'Ready to start';
  const start = timer.ends || timer.finished || timer.id
    ? link('Open timer', 'focus')
    : button('Start session', 'start-from-home', {style: 'primary', glyph: 'play'});
  const progress = studyProgress(state.logs, now, 7);
  const today = progress.days.at(-1).seconds;
  return `<div class="study-spread">
    <header class="spread-heading">
      <time class="eyebrow" datetime="${dayInput(now)}">${dateWith(now, {weekday: 'long', month: 'long', day: 'numeric'})}</time>
      <h1>Study <span>overview</span></h1>
    </header>
    <section class="focus-plate" aria-labelledby="overview-focus">
      <div class="plate-header"><h2 id="overview-focus">${timer.mode === 'countdown' ? 'Countdown' : 'Pomodoro'}</h2><p>${status}</p></div>
      ${hourglass()}
      <div class="plate-actions">${start}${link('Live sessions', 'live')}</div>
    </section>
    <div class="study-ledger">
      <section class="card">${cardHead('Today’s classes', link('Calendar', 'calendar'))}
        ${items.length ? `<div class="class-list">${items.map(item => classRow(item, false)).join('')}</div>` : empty('No classes scheduled today', '', button('Add class', 'new-class', {style: 'quiet', glyph: 'plus'}))}
      </section>
      <section class="card">${cardHead('Recent notes', link('All notes', 'notes'))}
        ${recent.length ? `<div class="note-list">${recent.map(note => `<div class="item"><div class="item-main"><h3>${html(note.title)}</h3><p>${dateTime(note.updated)}</p></div>${button('Open', 'edit-note', {style: 'quiet', data: `data-id="${html(note.id)}" aria-label="Open ${html(note.title)}"`})}</div>`).join('')}</div>` : empty('No notes yet')}
        ${button('New note', 'new-note', {style: 'quiet', glyph: 'plus'})}
      </section>
      <section class="card study-metric">${cardHead('Study time', link('Time log', 'time'))}
        <p class="metric-reading"><span class="metric-number">${duration(today)}</span><span class="metric-caption">Recorded today · ${progress.streak}-day study streak</span></p>${chart(progress.days)}
      </section>
    </div>
  </div>`;
}

function chart(days) {
  const dense = days.length > 7;
  const max = Math.max(60, ...days.map(item => item.seconds));
  const bars = days.map(({date, seconds}, index) => {
    const label = dateWith(date, {weekday: 'short'});
    const accessible = dateWith(date, {weekday: 'long', month: 'short', day: 'numeric'}) + ', ' + duration(seconds);
    const percent = seconds ? Math.max(5, seconds / max * 100) : 0;
    return `<div class="chart-day ${index === days.length - 1 ? 'today' : ''}" role="listitem" aria-label="${accessible}" title="${accessible}"><div class="bar-track" aria-hidden="true"><div class="bar" style="height:${percent}%"></div></div>${dense ? '' : `<span aria-hidden="true">${label}</span>`}</div>`;
  }).join('');
  const shortDate = ({date}) => dateWith(date, {month: 'short', day: 'numeric'});
  return `<div class="chart${dense ? ' chart-dense' : ''}" style="--chart-columns:${days.length}" role="list" aria-label="Study time over the last ${days.length} days">${bars}</div>
    ${dense ? `<div class="chart-labels" aria-hidden="true"><span>${shortDate(days[0])}</span><span>${shortDate(days.at(-1))}</span></div>` : ''}`;
}

function classes() {
  const items = classesFor(selectedDay);
  return heading('Class timetable', 'Plan your recurring classes for each day of the week.',
    `<div class="calendar-links">${link('Calendar', 'calendar')}${button('Add class', 'new-class', {style: 'primary', glyph: 'plus'})}</div>`) +
    `<section class="card"><div class="week-tabs" aria-label="Day of the week">${weekdays.map((day, index) =>
      `<button class="week-tab" type="button" data-action="day" data-index="${index}" aria-label="${day}" aria-pressed="${index === selectedDay}">${day.slice(0, 3)}</button>`).join('')}</div>
     ${cardHead(weekdays[selectedDay])}${items.length ? `<div class="class-list">${items.map(item => classRow(item)).join('')}</div>` : empty('No classes scheduled', 'Add a class to this day.')}</section>`;
}

function notes() {
  return heading('Notes', 'Write and find your class notes and ideas.', button('New note', 'new-note', {style: 'primary', glyph: 'plus'})) +
    `<div class="search"><label>Search notes<input type="search" id="note-search" placeholder="Search titles and text" value="${html(search)}"></label></div><div id="note-results">${noteResults()}</div>`;
}

function noteResults() {
  const query = search.trim().toLocaleLowerCase();
  const results = sortedNotes().filter(note => (note.title + '\n' + note.body).toLocaleLowerCase().includes(query));
  if (!results.length) {
    return `<section class="card">${query ? empty('No matching notes', 'Try a different title or keyword.') :
      empty('No notes yet', 'Create a note for your next class.', button('Create note', 'new-note', {style: 'quiet', glyph: 'plus'}))}</section>`;
  }
  return `<div class="note-grid">${results.map(note => `<button type="button" class="card note-tile" data-action="edit-note" data-id="${html(note.id)}"><h3>${html(note.title)}</h3>${note.body ? `<p>${html(note.body)}</p>` : ''}<small>${dateTime(note.updated)}</small></button>`).join('')}</div>`;
}

function subjectSelect(subject, {disabled = false, attributes = ''} = {}) {
  return `<label>Subject<select name="subject" aria-label="Subject" ${attributes} ${disabled ? 'disabled' : ''}><option value="">Unassigned</option>
    ${subject && !state.subjects.some(item => item.id === subject.id) ? `<option value="${html(subject.id)}" selected>${html(subject.name)}</option>` : ''}
    ${state.subjects.map(item => `<option value="${html(item.id)}" ${item.id === subject?.id ? 'selected' : ''}>${html(item.name)}</option>`).join('')}</select></label>`;
}

function subjectFrom(subjectId, previous) {
  const subject = state.subjects.find(item => item.id === subjectId);
  if (subject) return {id: subject.id, name: subject.name};
  return previous?.id === subjectId ? previous : null;
}

const taskType = task => task.type === 'assignment' ? 'Assignment' : 'Work';
const validDayColor = color => typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color);

function dayColorInk(color) {
  const channels = [1, 3, 5].map(index => parseInt(color.slice(index, index + 2), 16) / 255);
  const [red, green, blue] = channels.map(channel => channel <= .04045 ? channel / 12.92 : ((channel + .055) / 1.055) ** 2.4);
  return .2126 * red + .7152 * green + .0722 * blue > .179 ? '#000' : '#fff';
}

function taskRow(task, detail = '') {
  return `<div class="item">
    <label class="task-check ${task.done ? 'task-done' : ''}"><input type="checkbox" data-task="${html(task.id)}" ${task.done ? 'checked' : ''}>
      <span>${html(task.name)}<small>${taskType(task)}${detail ? ' · ' + detail : ''}</small></span></label>
    ${button('Edit', 'edit-task', {style: 'quiet', data: `data-id="${html(task.id)}" aria-label="Edit task ${html(task.name)}"`})}
  </div>`;
}

function calendar(now) {
  const today = civilDay(dayInput(now));
  const selected = selectedCalendarDay ?? today;
  const bs = nepaliDate(selected);
  const mode = state.settings.calendarMode === 'bs' && bs ? 'bs' : 'ad';
  const month = calendarMonth(selected, mode);
  const due = new Map();
  for (const task of state.tasks) {
    if (!task.due) continue;
    if (!due.has(task.due)) due.set(task.due, []);
    due.get(task.due).push(task);
  }
  const getEntries = day => {
    const date = civilKey(day);
    return {classes: classesFor((weekday(day) + 6) % 7, date), tasks: due.get(date) ?? []};
  };
  const cells = Array.from({length: month.end - month.start}, (_, index) => {
    const day = month.start + index;
    const date = civilKey(day);
    const {classes, tasks} = getEntries(day);
    const customColor = state.calendarColors?.[date];
    const colored = validDayColor(customColor);
    const nepali = nepaliDate(day);
    const adDate = Number(date.slice(-2));
    const bsDate = nepali ? nepaliDigits(nepali.date) : '';
    const counts = [['class', classes.length], ['assignment', tasks.filter(task => taskType(task) === 'Assignment').length],
      ['work', tasks.filter(task => taskType(task) === 'Work').length]];
    const titles = [...tasks.map(task => task.name), ...classes.map(item => item.name)];
    const countLabel = counts.filter(([, count]) => count).map(([kind, count]) =>
      `${count} ${kind}${count > 1 && kind === 'class' ? 'es' : count > 1 && kind === 'assignment' ? 's' : ''}`).join(', ');
    return `<button class="calendar-day${colored ? ' is-colored' : ''}" type="button" data-action="calendar-day" data-date="${day}" tabindex="${day === selected ? 0 : -1}"
      ${colored ? `style="--day-color:${customColor};--day-ink:${dayColorInk(customColor)}"` : ''}
      aria-pressed="${day === selected}" ${day === today ? 'aria-current="date"' : ''}
      aria-label="${formatEnglish(day)}${countLabel ? ', ' + countLabel : ''}" ${titles.length ? `title="${html(titles.join('\n'))}"` : ''}>
      <span class="calendar-number" aria-hidden="true">${mode === 'bs' ? `<b lang="ne">${bsDate}</b><small>${adDate}</small>` :
        `<b>${adDate}</b>${bsDate ? `<small lang="ne">${bsDate}</small>` : ''}`}</span>
      <span class="calendar-markers" aria-hidden="true">${counts.filter(([, count]) => count).map(([kind]) => `<i class="calendar-marker is-${kind}"></i>`).join('')}</span>
      ${titles.length ? `<span class="calendar-preview" aria-hidden="true">${html(titles[0])}${titles.length > 1 ? ' +' + (titles.length - 1) : ''}</span>` : ''}
    </button>`;
  }).join('');
  const agenda = getEntries(selected);
  const hasItems = agenda.classes.length || agenda.tasks.length;
  const selectedDate = civilKey(selected);
  const selectedColor = state.calendarColors?.[selectedDate];
  const hasColor = validDayColor(selectedColor);
  return heading('Calendar', 'See your classes, assignments and work by date.',
    `<div class="calendar-links">${link('Study planner', 'planner')}${link('Class timetable', 'classes')}</div>`) +
    `<div class="split calendar-layout"><section class="calendar-month" aria-labelledby="calendar-month-title">
      <div class="calendar-modes" role="group" aria-label="Calendar system">
        ${button('English (AD)', 'calendar-mode', {data: `data-mode="ad" aria-pressed="${mode === 'ad'}"`})}
        ${button('Nepali (BS)', 'calendar-mode', {data: `data-mode="bs" aria-pressed="${mode === 'bs'}"`, disabled: !bs})}
      </div>
      <div class="calendar-navigation" role="group" aria-label="Month navigation">
        ${button('', 'calendar-previous', {glyph: 'arrowLeft', data: `data-date="${month.previous ?? ''}" aria-label="Previous month" aria-describedby="calendar-month-title"`, disabled: month.previous === undefined})}
        <h2 id="calendar-month-title" ${mode === 'bs' ? 'lang="ne"' : ''}>${month.title}</h2>
        ${button('', 'calendar-next', {glyph: 'arrowRight', data: `data-date="${month.next ?? ''}" aria-label="Next month" aria-describedby="calendar-month-title"`, disabled: month.next === undefined})}
      </div>
      <p class="calendar-range" ${mode === 'ad' && month.range ? 'lang="ne"' : ''}>${month.range || 'Nepali dates are available from 2000 to 2090 BS.'}</p>
      <div class="calendar-weekdays" aria-hidden="true" ${mode === 'bs' ? 'lang="ne"' : ''}>${calendarWeekdays[mode].map(label => `<span>${label}</span>`).join('')}</div>
      <div class="calendar-grid" role="group" aria-labelledby="calendar-month-title" aria-describedby="calendar-day-keys"
        style="--first-day:${weekday(month.start) + 1}">${cells}</div>
      <p class="calendar-help" id="calendar-day-keys">Use arrow keys to move between dates.</p>
      <ul class="calendar-key" aria-label="Calendar markers">
        <li><i class="calendar-marker is-class"></i> Class</li><li><i class="calendar-marker is-assignment"></i> Assignment</li><li><i class="calendar-marker is-work"></i> Work</li>
      </ul>
    </section><section class="card calendar-agenda" aria-labelledby="calendar-agenda-title">
      <h2 id="calendar-agenda-title">${formatEnglish(selected)}</h2>
      ${bs ? `<p class="muted" lang="ne">${formatNepali(bs)}</p>` : ''}
      <div class="calendar-links">
        ${button('Add class', 'new-class', {glyph: 'plus'})}
        ${button('Add task', 'new-task', {glyph: 'plus', style: 'primary'})}
      </div>
      <div class="calendar-day-colors">
        <label class="calendar-color-label">Day color<input type="color" data-calendar-color="${selectedDate}" value="${hasColor ? selectedColor : '#ececf4'}"></label>
        ${hasColor ? button('Reset color', 'calendar-clear-color', {style: 'quiet', data: `data-date="${selectedDate}"`}) : ''}
      </div>
      ${hasItems ? `<div class="calendar-agenda-items">
        ${agenda.classes.map(item => classRow(item)).join('')}${agenda.tasks.map(task => taskRow(task)).join('')}</div>` :
        empty('Nothing scheduled for this date')}
    </section></div>`;
}

function planner(now) {
  const tasks = [...state.tasks].sort((a, b) => Number(Boolean(a.done)) - Number(Boolean(b.done)) ||
    (a.due || '9999').localeCompare(b.due || '9999'));
  const week = studyWeek(now);
  const today = dayInput(now);
  return heading('Study planner', 'Keep assignments, habits and subjects in one place.',
    `<div class="calendar-links">${link('Class timetable', 'classes')}<a class="button primary" href="#calendar">Open calendar</a></div>`) +
    `<div class="split"><section class="card">${cardHead('Tasks', button('Add task', 'new-task', {glyph: 'plus'}))}
      ${tasks.length ? tasks.map(task => taskRow(task, task.due ?
        `${task.due < today && !task.done ? 'Overdue' : 'Due'} ${dateWith(new Date(task.due + 'T12:00:00'), {month: 'short', day: 'numeric'})}` : '')).join('') :
        empty('No tasks yet', 'Add an assignment, exam or study task.')}</section>
      <section class="card">${cardHead('Subjects', button('Add subject', 'new-subject', {glyph: 'plus'}))}
        ${state.subjects.length ? state.subjects.map(subject => `<div class="item"><div class="item-main subject-name"><span class="subject-dot" style="--subject-color:${colors[subject.color] || colors.green}" aria-hidden="true"></span><h3>${html(subject.name)}</h3></div>
          ${button('Edit', 'edit-subject', {style: 'quiet', data: `data-id="${html(subject.id)}" aria-label="Edit subject ${html(subject.name)}"`})}</div>`).join('') : empty('No subjects yet', 'Add subjects to label timer sessions and time entries.')}</section></div>
    <section class="card session-history">${cardHead('Weekly habits', button('Add habit', 'new-habit', {glyph: 'plus'}))}
      ${state.habits.length ? state.habits.map(habit => {
        const done = week.filter(date => habit.days.includes(dayInput(date))).length;
        return `<div class="habit-row"><div class="item habit-heading"><div class="item-main"><h3>${html(habit.name)}</h3><p>${done} / ${habit.target} days this week</p></div>
          ${button('Edit', 'edit-habit', {style: 'quiet', data: `data-id="${html(habit.id)}" aria-label="Edit habit ${html(habit.name)}"`})}</div>
          <div class="habit-week" role="group" aria-label="${html(habit.name)} habit days">${week.map(date => {
            const key = dayInput(date);
            return button(dateWith(date, {weekday: 'short'}), 'check-habit', {disabled: key > today,
              data: `data-id="${html(habit.id)}" data-date="${key}" aria-label="${dateWith(date, {weekday: 'long', month: 'short', day: 'numeric'})}" aria-pressed="${habit.days.includes(key)}"`});
          }).join('')}</div></div>`;
      }).join('') : empty('No habits yet', 'Create a habit and choose how many days a week to do it.')}</section>`;
}

function focus() {
  const timer = state.timer;
  const countdown = timer.mode === 'countdown';
  const suggested = timer.mode === 'focus' ? nextBreak() : countdown ? 'countdown' : 'focus';
  const locked = Boolean(timer.id && !timer.finished);
  const action = timer.finished ? button(countdown ? 'New countdown' : modes[suggested], 'mode', {style: 'primary', data: `data-mode="${suggested}"`}) :
    button(timer.ends ? 'Pause' : timer.id ? 'Resume' : 'Start', timer.ends ? 'pause-focus' : 'start-focus', {style: 'primary', glyph: timer.ends ? 'pause' : 'play'});
  const full = main.classList.contains('timer-fullscreen');
  const status = timer.finished ? (timer.mode === 'focus' || countdown ? 'Session added to your time log.' : 'Break complete.') :
    timer.ends ? 'Session in progress' : timer.id ? 'Paused' : 'Ready to start';
  const group = new URLSearchParams(location.hash.split('?')[1]).has('group');
  return heading('Pomodoro', 'Set a focus interval, take a break or run a standalone countdown.',
    `<div class="timer-links">${link('Ranked focus', 'ranked')}${link('Live sessions', 'live')}</div>`) +
    `<div class="split focus-layout"><section class="card focus-page" aria-label="Session timer">
      <div class="mode-tabs" role="group" aria-label="Timer mode">${Object.entries(timerLabels).map(([mode, label]) =>
        button(label, 'mode', {data: `data-mode="${mode}" aria-pressed="${timer.mode === mode}"`, disabled: locked && timer.mode !== mode})).join('')}</div>
      ${hourglass()}<p class="muted timer-status">${status}</p>
      <div class="action-row">${action}${button('Reset', 'reset-focus', {disabled: !timer.id && !timer.finished})}${button(full ? 'Exit fullscreen' : 'Fullscreen', 'fullscreen', {style: 'quiet'})}</div>
    </section><section class="card timer-config">${cardHead(countdown ? 'Countdown length' : 'Session lengths')}
      ${countdown ? `<form class="form-grid" data-form="countdown">
        <div class="countdown-presets" role="group" aria-label="Countdown presets">${[15, 25, 45, 60, 120].map(minutes =>
          button(minutes >= 60 ? minutes / 60 + 'h' : minutes + 'm', 'countdown-preset', {data: `data-minutes="${minutes}" aria-pressed="${state.settings.countdown === minutes}"`, disabled: locked})).join('')}</div>
        <label>Minutes<input type="number" name="minutes" min="1" max="1440" value="${state.settings.countdown}" ${locked ? 'disabled' : ''} required></label>
        <div><button class="button subdued" type="submit" ${locked ? 'disabled' : ''}>Set countdown</button></div></form>` : `
      <form class="form-grid" data-form="settings"><div class="focus-settings">${Object.entries(modes).map(([mode, label]) =>
        `<label>${label} (min)<input type="number" min="1" max="180" name="${mode}" value="${state.settings[mode]}" required></label>`).join('')}</div>
        <label class="inline-check"><input type="checkbox" name="autoBreaks" ${state.settings.autoBreaks ? 'checked' : ''}>Start breaks automatically</label>
        <div><button class="button subdued" type="submit">Save durations</button></div></form>
      <p class="notice">Every fourth focus session is followed by a long break.</p>`}
      <div class="timer-subject">${subjectSelect(timer.subject, {disabled: locked, attributes: 'id="timer-subject"'})}
        ${state.subjects.length ? '' : link('Add subjects in Planner', 'planner')}</div>
      ${(timer.mode === 'focus' || countdown) ? `<div class="timer-sharing"><h2>Live sessions</h2>
        <p class="muted">${group ? 'Share an alias and elapsed time with this group.' : 'Share an alias and elapsed time in the study lobby.'}</p>
        ${!storageKey ? link('Sign in to share', 'account') : timer.ends ?
          button('Share this session', 'share-focus') + '<p class="muted" data-share-alias role="status"></p>' : '<p class="muted">Start the timer to share a session.</p>'}</div>` : ''}
    </section></div>`;
}

function time(now) {
  const logs = [...state.logs].sort((a, b) => b.started - a.started);
  const watch = state.watch;
  return heading('Time log', 'Track a study session or add time you already spent.', button('Log time', 'new-log', {style: 'primary', glyph: 'plus'})) +
    `<div class="split"><section class="card stopwatch">${cardHead('Study stopwatch')}
      <div class="fields watch-fields"><label>Activity<input id="watch-label" maxlength="90" placeholder="e.g. Chemistry revision" value="${html(watch.label)}" ${watch.started ? 'readonly' : ''}></label>
        ${subjectSelect(watch.subject, {disabled: Boolean(watch.started), attributes: 'id="watch-subject"'})}</div>
      <div class="stopwatch-time" data-watch></div>
      <div class="action-row">${button(watch.started ? 'Stop and save' : 'Start tracking', watch.started ? 'stop-watch' : 'start-watch', {style: 'primary', glyph: watch.started ? 'clock' : 'play'})}</div>
    </section>${progressPanel(now)}</div>
    <section class="card session-history">${cardHead('Session history')}
      ${logs.length ? `<div class="log-list">${logs.map(log => `<div class="item"><div class="item-main"><h3>${html(log.label)}</h3><p>${dateTime(log.started)} · ${logKinds[log.kind] ?? 'Manual'} · ${duration(log.seconds)}${log.subject ? ' · ' + html(log.subject.name) : ''}</p></div>${button('Details', 'view-log', {style: 'quiet', data: `data-id="${html(log.id)}" aria-label="Details for ${html(log.label)}"`})}</div>`).join('')}</div>` :
        empty('No time recorded yet', 'Start a timer, use the stopwatch or log time manually.')}</section>`;
}

function progressPanel(now) {
  const progress = studyProgress(state.logs, now, progressRange);
  const goal = state.settings.weeklyMinutes * 60;
  return `<section class="card progress-panel">${cardHead('Study progress')}
    <div class="progress-range" role="group" aria-label="Study progress date range">${[7, 30].map(days =>
      button(days + ' days', 'progress-range', {data: `data-days="${days}" aria-pressed="${days === progressRange}"`})).join('')}</div>
    <p><strong>${duration(progress.rangeSeconds)}</strong> logged · <strong>${progress.streak}</strong>-day streak</p>
    ${chart(progress.days)}
    <h3>Time by subject</h3>
    ${progress.subjects.length ? `<dl class="subject-totals">${progress.subjects.map(([subject, seconds]) =>
      `<div><dt>${html(subject)}</dt><dd>${duration(seconds)}</dd></div>`).join('')}</dl>` : '<p class="muted">No study time in this range.</p>'}
    <h3>Weekly goal</h3>
    ${goal ? `<p>${duration(progress.weekSeconds)} of ${duration(goal)} ${progress.weekSeconds >= goal ? '· Goal reached' : ''}</p>
      <progress aria-label="Weekly study goal progress" max="${goal}" value="${Math.min(goal, progress.weekSeconds)}"></progress>` : ''}
    <form class="goal-form" data-form="study-goal"><label>Minutes per week<input type="number" name="minutes" min="0" max="10080" value="${state.settings.weeklyMinutes}" required></label>
      <button type="submit" class="button subdued">Save goal</button></form>${goal ? '' : '<p class="notice">Enter a weekly target in minutes. Use 0 to clear it.</p>'}
  </section>`;
}
function duration(seconds) {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor(seconds % 3600 / 60);
  if (hours) return hours + 'h' + (minutes ? ' ' + minutes + 'm' : '');
  if (minutes) return minutes + 'm';
  return seconds ? seconds + 's' : '0m';
}

function clockString(seconds, withHours = false) {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor(seconds / 60) % (withHours ? 60 : Infinity);
  const pad = number => String(number).padStart(2, '0');
  return (withHours ? pad(hours) + ':' : '') + pad(minutes) + ':' + pad(seconds % 60);
}

function remaining(timer = state.timer, at = Date.now()) {
  return timer.ends ? Math.max(0, (timer.ends - at) / 1000) : timer.left;
}

const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
let glassOutline;
let sandLevels;
let hourglassFrame = 0;

function makeSandLevels() {
  const widths = [];
  for (let sample = 0; sample <= 288; sample++) {
    const t = sample / 288;
    const s = 1 - t;
    const y = 32 * s ** 3 + 336 * s ** 2 * t + 435 * s * t ** 2 + 176 * t ** 3;
    const radius = 76 * (s ** 3 + 3 * s ** 2 * t) + 4 * (3 * s * t ** 2 + t ** 3);
    widths[Math.round(y) - 32] = radius;
  }
  let previous = 0;
  for (let height = 1; height < widths.length; height++) {
    if (widths[height] === undefined) continue;
    for (let step = previous + 1; step < height; step++) {
      widths[step] = widths[previous] + (widths[height] - widths[previous]) * (step - previous) / (height - previous);
    }
    previous = height;
  }
  const upper = [0];
  const lower = [0];
  // Use circular cross-sections, integrating from the neck and from the floor.
  for (let height = 1; height <= 144; height++) {
    upper.push(upper[height - 1] + widths[144 - height] ** 2);
    let pile = 0;
    for (let depth = 0; depth < height; depth++) {
      const radius = Math.min(widths[depth], (height - depth) / .42);
      pile += radius ** 2;
    }
    lower.push(pile);
  }
  return {upper, lower, capacity: Math.min(upper[134], lower[144])};
}

function sandHeight(levels, volume) {
  const high = levels.findIndex(level => level >= volume);
  if (high <= 0) return 0;
  return high - 1 + (volume - levels[high - 1]) / (levels[high] - levels[high - 1]);
}

function paintHourglass(canvas, progress, flowTime) {
  const phase = reducedMotion.matches ? null : flowTime;
  const frame = Math.round(progress * 10000) + '/' + (phase ?? 'still');
  if (canvas.dataset.frame === frame) return;
  const context = canvas.getContext('2d');
  if (!context) return;
  glassOutline ??= new Path2D(
    'M116 32 H268 C268 112 196 145 196 176 C196 207 268 240 268 320 H116 ' +
    'C116 240 188 207 188 176 C188 145 116 112 116 32 Z'
  );
  sandLevels ??= makeSandLevels();
  canvas.dataset.frame = frame;
  context.setTransform(2, 0, 0, 2, 0, 0);
  context.clearRect(0, 0, 384, 352);
  context.fillStyle = '#f8f7fd';
  context.fill(glassOutline);

  const {upper, lower, capacity} = sandLevels;
  const upperSurface = 176 - sandHeight(upper, (1 - progress) * capacity);
  const peak = 320 - sandHeight(lower, progress * capacity);
  context.save();
  context.clip(glassOutline);
  context.fillStyle = '#806bd7';
  if (progress < 1) {
    const funnel = Math.min(6, (176 - upperSurface) * .25);
    context.beginPath();
    context.moveTo(116, upperSurface);
    context.quadraticCurveTo(165, upperSurface, 192, upperSurface + funnel);
    context.quadraticCurveTo(219, upperSurface, 268, upperSurface);
    context.lineTo(268, 176);
    context.lineTo(116, 176);
    context.closePath();
    context.fill();
  }
  if (progress > 0) {
    context.beginPath();
    context.moveTo(116, peak + 32);
    context.quadraticCurveTo(174, peak + 8, 192, peak);
    context.quadraticCurveTo(210, peak + 8, 268, peak + 32);
    context.lineTo(268, 320);
    context.lineTo(116, 320);
    context.closePath();
    context.fill();
  }
  if (phase !== null) {
    context.fillStyle = '#5b44bd';
    context.beginPath();
    for (let grain = 0; grain < 12; grain++) {
      const age = (grain * .055 + phase) % .66;
      const y = 176 + 26 * age + 310 * age ** 2;
      if (y >= peak) continue;
      const x = 192 + Math.sin(grain * 2.4) * Math.min(3, age * 7);
      context.moveTo(x + 1.15, y);
      context.arc(x, y, 1.15, 0, 2 * Math.PI);
    }
    context.fill();
  }
  context.restore();

  context.strokeStyle = '#4d4281';
  context.lineWidth = 2;
  context.stroke(glassOutline);
  context.strokeStyle = '#c7bee9';
  context.lineWidth = 1.75;
  context.lineCap = 'round';
  context.beginPath();
  context.moveTo(128, 47);
  context.quadraticCurveTo(131, 80, 153, 107);
  context.moveTo(231, 247);
  context.quadraticCurveTo(252, 272, 255, 304);
  context.stroke();

  for (const y of [23, 320]) {
    context.fillStyle = '#251b57';
    context.beginPath();
    context.roundRect(103, y, 178, 10, 2);
    context.fill();
    context.fillStyle = '#665a94';
    context.fillRect(109, y + 2, 166, 1);
  }
}

function animateHourglass(canvas) {
  if (hourglassFrame || reducedMotion.matches || document.hidden) return;
  let lastFrame = 0;
  function frame(at) {
    hourglassFrame = 0;
    const timer = state.timer;
    const left = remaining(timer);
    if (!canvas.isConnected || !timer.ends || !left || document.hidden || reducedMotion.matches) return;
    if (at - lastFrame >= 32) {
      lastFrame = at;
      const elapsed = timer.duration - left;
      paintHourglass(canvas, elapsed / timer.duration, elapsed);
    }
    hourglassFrame = requestAnimationFrame(frame);
  }
  hourglassFrame = requestAnimationFrame(frame);
}

function updateClocks() {
  const timer = state.timer;
  const left = remaining();
  const elapsed = Math.min(timer.duration, Math.max(0, timer.duration - left));
  const running = Boolean(timer.ends && left > 0);
  for (const glass of document.querySelectorAll('[data-hourglass]')) {
    const time = $('[data-pomodoro]', glass);
    const next = clockString(Math.ceil(left), timer.mode === 'countdown' && timer.duration >= 3600);
    if (time.textContent !== next) time.textContent = next;
    const canvas = $('.hourglass-art', glass);
    paintHourglass(canvas, elapsed / timer.duration, running ? elapsed : null);
    if (running) animateHourglass(canvas);
  }
  const watchElement = $('[data-watch]');
  if (watchElement) watchElement.textContent = clockString(state.watch.started ? Math.floor(Math.max(0, Date.now() - state.watch.started) / 1000) : 0, true);
}

function id() {
  return globalThis.crypto?.randomUUID?.() ?? Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
}

function selectMode(mode) {
  const duration = state.settings[mode] * 60;
  state.timer = {...base.timer, mode, duration, left: duration, subject: state.timer.subject};
}

function nextBreak() {
  return state.cycle % 4 === 0 ? 'long' : 'short';
}

function setCountdown(minutes) {
  if (state.timer.mode !== 'countdown' || (state.timer.id && !state.timer.finished)) return;
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > 1440) return;
  state.settings.countdown = minutes;
  selectMode('countdown');
  changed('Countdown set.');
}

async function fullscreen(open) {
  const toggle = $('[data-action="fullscreen"]');
  for (const sibling of main.parentElement.children) {
    if (sibling !== main && !sibling.matches('dialog')) sibling.inert = open;
  }
  if (open) {
    main.classList.add('timer-fullscreen');
    toggle.textContent = 'Exit fullscreen';
    try { await main.requestFullscreen?.(); } catch {}
    return;
  }
  main.classList.remove('timer-fullscreen');
  if (toggle) toggle.textContent = 'Fullscreen';
  if (document.fullscreenElement === main) await document.exitFullscreen().catch(() => {});
}

function startFocus(at = Date.now()) {
  const timer = state.timer;
  if (timer.ends || timer.finished) return;
  timer.id ||= id();
  timer.started ||= at;
  timer.ends = at + timer.left * 1000;
}

function tick() {
  const timer = state.timer;
  syncStudyPresence(timer);
  if (timer.ends && timer.ends <= Date.now()) {
    const ended = timer.ends;
    timer.ends = null;
    timer.left = 0;
    timer.finished = true;
    const studied = timer.mode === 'focus' || timer.mode === 'countdown';
    if (studied && !state.logs.some(log => log.id === timer.id)) {
      state.logs.push({id: timer.id, kind: timer.mode, label: timer.mode === 'focus' ? 'Focus session' : 'Countdown session',
        started: timer.started, seconds: timer.duration, subject: timer.subject});
      if (timer.mode === 'focus') state.cycle += 1;
    }
    if (timer.mode === 'focus' && state.settings.autoBreaks) {
      selectMode(nextBreak());
      if (ended + state.timer.duration * 1000 > Date.now()) {
        startFocus(ended);
      } else {
        state.timer.left = 0;
        state.timer.finished = true;
      }
    }
    changed(studied ? 'Study session complete.' : 'Break complete.');
  } else if (displayedDay !== dayInput()) {
    render();
  } else {
    updateClocks();
  }
}
function plannerDateField(label, name, value, {required = false, disabled = false} = {}) {
  const translated = formatNepali(nepaliDate(civilDay(value)));
  return `<label>${label}<input type="date" name="${name}" data-planner-date value="${html(value)}"
    aria-describedby="planner-date-nepali" ${required ? 'required' : ''} ${disabled ? 'disabled' : ''}></label>
    <p id="planner-date-nepali" class="muted" lang="ne" ${translated ? '' : 'hidden'}>${translated}</p>`;
}

function edit(kind, item) {
  const colorsHTML = Object.keys(colors).map(color => `<option value="${color}" ${(item?.color ?? (kind === 'subject' ? 'green' : 'lilac')) === color ? 'selected' : ''}>${color[0].toUpperCase() + color.slice(1)}</option>`).join('');
  const calendarDay = page === 'calendar' ? (selectedCalendarDay ?? civilDay(dayInput())) : null;
  const calendarDate = calendarDay === null ? '' : civilKey(calendarDay);
  const day = calendarDay !== null ? (weekday(calendarDay) + 6) % 7 : page === 'classes' ? selectedDay : localDay();
  const once = Boolean(item ? item.date : calendarDate);
  const daysHTML = weekdays.map((label, index) => `<option value="${index}" ${(item?.day ?? day) === index ? 'selected' : ''}>${label}</option>`).join('');
  const designs = {
    note: [item ? 'Edit note' : 'New note', `<label>Title<input name="title" maxlength="110" placeholder="e.g. Physics lab notes" value="${html(item?.title)}" required autofocus></label>
      <label>Note<textarea name="body" maxlength="30000" placeholder="Write your notes here…">${html(item?.body)}</textarea></label>`, 'Save note'],
    class: [item ? 'Edit class' : 'Add class', `<label>Class name<input name="name" maxlength="90" placeholder="e.g. Mathematics" value="${html(item?.name)}" required autofocus></label>
      <div class="fields"><label>Schedule<select name="repeat" aria-label="Schedule" data-class-repeat><option value="weekly" ${once ? '' : 'selected'}>Weekly</option><option value="once" ${once ? 'selected' : ''}>One date</option></select></label>
        <label>Color<select name="color">${colorsHTML}</select></label></div>
      <label data-class-schedule="weekly" ${once ? 'hidden' : ''}>Day<select name="day" aria-label="Day" ${once ? 'disabled' : ''}>${daysHTML}</select></label>
      <div class="calendar-date-field" data-class-schedule="once" ${once ? '' : 'hidden'}>${plannerDateField('Class date (AD)', 'date',
        item?.date || calendarDate || dayInput(), {required: true, disabled: !once})}</div>
      <div class="fields"><label>Starts<input type="time" name="start" value="${html(item?.start ?? '09:00')}" required></label><label>Ends<input type="time" name="end" value="${html(item?.end ?? '10:00')}" required></label></div>
      <label>Room or location<input name="room" maxlength="90" placeholder="Optional" value="${html(item?.room)}"></label>`, 'Save class'],
    task: [item ? 'Edit task' : 'Add task', `<label>Task<input name="name" maxlength="120" value="${html(item?.name)}" required autofocus></label>
      <label>Type<select name="type" aria-label="Type"><option value="work">Work</option><option value="assignment" ${item?.type === 'assignment' ? 'selected' : ''}>Assignment</option></select></label>
      ${plannerDateField('Due date', 'due', item ? item.due : calendarDate)}`, 'Save task'],
    habit: [item ? 'Edit habit' : 'Add habit', `<label>Habit<input name="name" maxlength="90" value="${html(item?.name)}" required autofocus></label>
      <label>Days per week<input type="number" name="target" min="1" max="7" value="${item?.target ?? 5}" required></label>`, 'Save habit'],
    subject: [item ? 'Edit subject' : 'Add subject', `<label>Subject name<input name="name" maxlength="60" value="${html(item?.name)}" required autofocus></label>
      <label>Color<select name="color">${colorsHTML}</select></label>`, 'Save subject'],
    log: ['Log study time', `<label>Activity<input name="label" maxlength="90" placeholder="e.g. Chemistry revision" required autofocus></label>${subjectSelect(null)}
      <div class="fields"><label>Date<input type="date" name="date" value="${dayInput()}" max="${dayInput()}" required></label><label>Minutes<input type="number" name="minutes" min="1" max="1440" placeholder="30" required></label></div>`, 'Save time']
  };
  const [title, fields, submit] = designs[kind];
  const destroy = item ? button('Delete', 'delete-item', {style: 'quiet danger'}) : '';
  openDialog(title, `<form class="form-grid" data-form="edit">${fields}<p class="form-error" role="alert" hidden></p>
    <div class="dialog-actions">${destroy}<button class="button primary" type="submit">${submit}</button></div></form>`, {kind, item});
}

function openDialog(title, content, context) {
  editContext = context;
  dialog.innerHTML = `<div class="dialog-heading"><h2 id="dialog-title">${title}</h2>${button('', 'close', {glyph: 'close', data: 'aria-label="Close"'})}</div>${content}`;
  if (!dialog.open) dialog.showModal();
}

function closeDialog() {
  dialog.close();
  editContext = null;
}

function showLog(log) {
  openDialog('Session details', `<form class="form-grid" data-form="log-subject"><h3>${html(log.label)}</h3><p class="muted">${dateTime(log.started)} · ${duration(log.seconds)}</p>
    ${subjectSelect(log.subject)}<div class="dialog-actions">${button('Delete entry', 'delete-item', {style: 'quiet danger'})}
    <button type="submit" class="button primary">Save subject</button></div></form>`, {kind: 'log', item: log});
}

function formError(form, message) {
  const error = $('.form-error', form);
  error.textContent = message;
  error.hidden = false;
}

function submitEdit(form) {
  const {kind, item} = editContext;
  const data = Object.fromEntries(new FormData(form));
  let openCalendar = false;
  if (kind === 'note') {
    const title = data.title.trim();
    if (!title) return formError(form, 'Enter a title for your note.');
    const note = {id: item?.id ?? id(), title, body: data.body, updated: Date.now()};
    state.notes = [...state.notes.filter(entry => entry.id !== note.id), note];
  }
  if (kind === 'class') {
    const name = data.name.trim();
    if (!name) return formError(form, 'Enter a class name.');
    if (data.start >= data.end) return formError(form, 'Choose an end time after the start time.');
    const singleDay = data.repeat === 'once' ? civilDay(data.date) : null;
    if (data.repeat === 'once' && singleDay === null) return formError(form, 'Choose a valid class date.');
    const entry = {id: item?.id ?? id(), name, room: data.room.trim(), start: data.start, end: data.end,
      day: singleDay === null ? Number(data.day) : (weekday(singleDay) + 6) % 7, color: data.color};
    if (singleDay !== null) {
      entry.date = civilKey(singleDay);
      selectedCalendarDay = singleDay;
      openCalendar = page !== 'calendar';
    }
    state.classes = [...state.classes.filter(other => other.id !== entry.id), entry];
    selectedDay = entry.day;
  }
  if (kind === 'log') {
    const label = data.label.trim();
    if (!label) return formError(form, 'Enter an activity.');
    const [year, month, day] = data.date.split('-').map(Number);
    const now = new Date();
    const started = dayInput(now) === data.date ? now.getTime() : new Date(year, month - 1, day, 12).getTime();
    state.logs.push({id: id(), kind: 'manual', label, started, seconds: Number(data.minutes) * 60, subject: subjectFrom(data.subject)});
  }
  if (kind === 'task' || kind === 'subject' || kind === 'habit') {
    const name = data.name.trim();
    if (!name) return formError(form, 'Enter a ' + kind + ' name.');
    const entryId = item?.id ?? id();
    if (kind === 'task') {
      const dueDay = civilDay(data.due);
      if (data.due && dueDay === null) return formError(form, 'Choose a valid due date.');
      const entry = {id: entryId, name, due: data.due, type: data.type === 'assignment' ? 'assignment' : 'work', done: item?.done ?? false};
      state.tasks = [...state.tasks.filter(other => other.id !== entryId), entry];
      if (page === 'calendar' && dueDay !== null) selectedCalendarDay = dueDay;
    } else if (kind === 'habit') {
      const entry = {id: entryId, name, target: Number(data.target), days: item?.days ?? []};
      state.habits = [...state.habits.filter(other => other.id !== entryId), entry];
    } else {
      if (state.subjects.some(subject => subject.id !== entryId && subject.name.toLocaleLowerCase() === name.toLocaleLowerCase())) {
        return formError(form, 'A subject with this name already exists.');
      }
      const entry = {id: entryId, name, color: data.color};
      state.subjects = [...state.subjects.filter(other => other.id !== entryId), entry];
      for (const record of [...state.logs, state.timer, state.watch]) {
        if (record.subject?.id === entryId) record.subject = {id: entryId, name};
      }
    }
  }
  closeDialog();
  changed({note: 'Note saved.', class: 'Class saved.', log: 'Study time saved.', task: 'Task saved.', habit: 'Habit saved.', subject: 'Subject saved.'}[kind]);
  if (openCalendar) setPage('calendar');
}

function updateInstall() {
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  for (const element of document.querySelectorAll('[data-action="install"]')) {
    element.hidden = Boolean(standalone);
    element.innerHTML = icon('download');
  }
}

async function install() {
  if (installPrompt) {
    const prompt = installPrompt;
    installPrompt = null;
    try {
      await prompt.prompt();
      return;
    } catch {
      // Browser menus remain available if the native prompt expires.
    }
  }
  openDialog('Install Studde', `<div class="form-grid">
    <p><strong>iPhone or iPad</strong><br>Open Studde in Safari, tap Share, then Add to Home Screen.</p>
    <p><strong>Android</strong><br>Open Chrome’s menu and choose Install app or Add to Home screen.</p>
    <p><strong>Desktop</strong><br>Look for the install icon in Chrome or Edge’s address bar.</p>
    <p class="muted">Your planner is saved on the device you use.</p>
  </div>`);
}

function selectCalendarDay(day, monthAction) {
  selectedCalendarDay = day;
  render();
  const monthButton = monthAction && $(`[data-action="${monthAction}"]:not(:disabled)`);
  (monthButton || $(`[data-action="calendar-day"][data-date="${day}"]`))?.focus({preventScroll: true});
}

document.addEventListener('click', event => {
  if (event.target.closest('[data-sign-out]')) {
    stopStudyPresence();
    try { localStorage.removeItem(plannerSessionKey); } catch {}
    storageKey = null;
    state = structuredClone(base);
  }
  const target = event.target.closest('[data-action]');
  if (!target) return;
  const {action, id: itemId, mode, index} = target.dataset;
  if (action === 'calendar-mode') {
    state.settings.calendarMode = mode;
    if (storageKey) save();
    render();
    $(`[data-action="calendar-mode"][data-mode="${mode}"]`)?.focus({preventScroll: true});
    return;
  }
  if (action === 'calendar-clear-color') {
    delete state.calendarColors[target.dataset.date];
    changed('Day color reset.');
    $('[data-calendar-color]')?.focus({preventScroll: true});
    return;
  }
  if (['calendar-day', 'calendar-previous', 'calendar-next'].includes(action)) {
    const date = Number(target.dataset.date);
    if (target.dataset.date && Number.isInteger(date)) selectCalendarDay(date, action === 'calendar-day' ? undefined : action);
    return;
  }
  if (action === 'new-note') edit('note');
  if (action === 'new-class') edit('class');
  if (action === 'new-log') edit('log');
  for (const [kind, list] of Object.entries({task: 'tasks', habit: 'habits', subject: 'subjects'})) {
    if (action === 'new-' + kind) edit(kind);
    if (action === 'edit-' + kind) {
      const entry = state[list].find(item => item.id === itemId);
      if (entry) edit(kind, entry);
    }
  }
  if (action === 'close') closeDialog();
  if (action === 'install') void install();
  if (action === 'edit-note') {
    const note = state.notes.find(entry => entry.id === itemId);
    if (note) edit('note', note);
  }
  if (action === 'edit-class') {
    const entry = state.classes.find(item => item.id === itemId);
    if (entry) edit('class', entry);
  }
  if (action === 'view-log') {
    const entry = state.logs.find(item => item.id === itemId);
    if (entry) showLog(entry);
  }
  if (action === 'delete-item') {
    const label = editContext.kind === 'log' ? 'time entry' : editContext.kind;
    openDialog('Delete this ' + label + '?', `<div class="dialog-actions">${button('Cancel', 'cancel-delete')}${button('Delete', 'confirm-delete', {style: 'subdued danger'})}</div>`, editContext);
  }
  if (action === 'cancel-delete') {
    const {kind, item} = editContext;
    if (kind === 'log') showLog(item);
    else edit(kind, item);
  }
  if (action === 'confirm-delete') {
    const {kind, item} = editContext;
    const key = {class: 'classes', note: 'notes', log: 'logs', task: 'tasks', habit: 'habits', subject: 'subjects'}[kind];
    state[key] = state[key].filter(entry => entry.id !== item.id);
    closeDialog();
    changed('Deleted.');
  }
  if (action === 'day') {
    selectedDay = Number(index);
    render();
    $('[data-index="' + selectedDay + '"]').focus();
  }
  if (action === 'start-from-home') {
    startFocus();
    save();
    setPage('focus');
  }
  if (action === 'start-focus') {
    startFocus();
    changed();
  }
  if (action === 'share-focus') void toggleStudyPresence(state.timer, toast);
  if (action === 'pause-focus') {
    const timer = state.timer;
    const left = remaining(timer);
    if (!left) return tick();
    timer.left = left;
    timer.ends = null;
    changed();
  }
  if (action === 'mode' && (!state.timer.id || state.timer.finished) && Object.hasOwn(timerLabels, mode)) {
    selectMode(mode);
    changed();
  }
  if (action === 'reset-focus') {
    selectMode(state.timer.mode);
    changed();
  }
  if (action === 'countdown-preset') {
    setCountdown(Number(target.dataset.minutes));
    $('[data-action="countdown-preset"][aria-pressed="true"]')?.focus();
  }
  if (action === 'fullscreen') void fullscreen(!main.classList.contains('timer-fullscreen'));
  if (action === 'progress-range') {
    progressRange = Number(target.dataset.days);
    const panel = $('.progress-panel');
    panel.outerHTML = progressPanel(new Date());
    $('[data-action="progress-range"][aria-pressed="true"]').focus();
  }
  if (action === 'check-habit') {
    const habit = state.habits.find(item => item.id === itemId);
    const date = target.dataset.date;
    if (!habit || date > dayInput()) return;
    habit.days = habit.days.includes(date) ? habit.days.filter(day => day !== date) : [...habit.days, date];
    changed();
    $(`[data-action="check-habit"][data-id="${CSS.escape(itemId)}"][data-date="${date}"]`)?.focus();
  }
  if (action === 'start-watch' && !state.watch.started) {
    state.watch = {started: Date.now(), label: $('#watch-label').value.trim(), subject: subjectFrom($('#watch-subject').value)};
    changed();
  }
  if (action === 'stop-watch' && state.watch.started) {
    const {started, label, subject} = state.watch;
    const seconds = Math.max(1, Math.round((Date.now() - started) / 1000));
    state.logs.push({id: id(), kind: 'watch', label: label || 'Study session', started, seconds, subject});
    state.watch = {...base.watch};
    changed('Study session saved.');
  }
});

document.addEventListener('submit', event => {
  const form = event.target;
  if (!form.dataset.form) return;
  event.preventDefault();
  if (form.dataset.form === 'edit') submitEdit(form);
  if (form.dataset.form === 'settings') {
    const data = new FormData(form);
    for (const mode of Object.keys(modes)) state.settings[mode] = Number(data.get(mode));
    state.settings.autoBreaks = data.has('autoBreaks');
    if (!state.timer.id && !state.timer.finished) selectMode(state.timer.mode);
    changed('Session lengths saved.');
  }
  if (form.dataset.form === 'countdown') setCountdown(Number(form.elements.minutes.value));
  if (form.dataset.form === 'study-goal') {
    state.settings.weeklyMinutes = Number(form.elements.minutes.value);
    changed('Weekly study goal saved.');
  }
  if (form.dataset.form === 'log-subject') {
    const log = state.logs.find(item => item.id === editContext?.item?.id);
    if (!log) return closeDialog();
    log.subject = subjectFrom(form.elements.subject.value, log.subject);
    closeDialog();
    changed('Session subject saved.');
  }
});

document.addEventListener('change', event => {
  const target = event.target;
  const calendarDate = target.dataset.calendarColor;
  if (calendarDate && civilDay(calendarDate) !== null && validDayColor(target.value)) {
    state.calendarColors ??= {};
    state.calendarColors[calendarDate] = target.value;
    changed('Day color saved.');
    $('[data-calendar-color]')?.focus({preventScroll: true});
    return;
  }
  if (target.matches('[data-class-repeat]')) {
    for (const field of target.form.querySelectorAll('[data-class-schedule]')) {
      field.hidden = field.dataset.classSchedule !== target.value;
      field.querySelector('input, select').disabled = field.hidden;
    }
  }
  if (target.id === 'timer-subject') {
    state.timer.subject = subjectFrom(target.value, state.timer.subject);
    save();
  }
  if (target.dataset.task) {
    const task = state.tasks.find(item => item.id === target.dataset.task);
    if (!task) return;
    task.done = target.checked;
    changed();
    $(`[data-task="${CSS.escape(task.id)}"]`)?.focus();
  }
});

document.addEventListener('fullscreenchange', () => {
  if (document.fullscreenElement !== main && main.classList.contains('timer-fullscreen')) void fullscreen(false);
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && main.classList.contains('timer-fullscreen')) void fullscreen(false);
  const calendarDay = event.target.closest?.('[data-action="calendar-day"]');
  const step = {ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7}[event.key];
  if (!calendarDay || !step) return;
  event.preventDefault();
  const target = Number(calendarDay.dataset.date) + step;
  if (civilDay(civilKey(target)) !== target || (state.settings.calendarMode === 'bs' &&
      nepaliDate(Number(calendarDay.dataset.date)) && !nepaliDate(target))) return;
  selectCalendarDay(target);
});

document.addEventListener('input', event => {
  if (event.target.matches('[data-planner-date]')) {
    const translation = $('#planner-date-nepali', dialog);
    translation.textContent = formatNepali(nepaliDate(civilDay(event.target.value)));
    translation.hidden = !translation.textContent;
  }
  if (event.target.id === 'note-search') {
    search = event.target.value;
    $('#note-results').innerHTML = noteResults();
  }
});

$('#today-date').addEventListener('click', () => {
  selectedCalendarDay = civilDay(dayInput());
  setPage('calendar');
});

window.addEventListener('hashchange', () => {
  if (location.hash === '#main') return;
  page = route();
  if (page === 'live') {
    unmountView?.();
    unmountView = undefined;
    main.replaceChildren();
  }
  if (page !== 'focus' && main.classList.contains('timer-fullscreen')) void fullscreen(false);
  if (dialog.open) closeDialog();
  render();
  main.focus({preventScroll: true});
  window.scrollTo(0, 0);
});
window.addEventListener('storage', event => {
  if (!ready || event.storageArea !== localStorage) return;
  if (event.key === plannerSessionKey && storageKey && event.newValue !== storageKey) {
    storageKey = null;
    state = structuredClone(base);
    search = '';
    if (dialog.open) closeDialog();
    unmountView?.();
    unmountView = undefined;
    main.replaceChildren();
    render();
    toast('Account changed. Reopen Studde to load your planner.');
  } else if (storageKey && (event.key === storageKey || event.key === null)) {
    state = load(event.newValue);
    render();
    tick();
  }
});
window.addEventListener('beforeinstallprompt', event => {
  event.preventDefault();
  installPrompt = event;
  updateInstall();
});
window.addEventListener('appinstalled', () => {
  for (const element of document.querySelectorAll('[data-action="install"]')) element.hidden = true;
  installPrompt = null;
  toast('Studde installed.');
});
document.addEventListener('visibilitychange', () => {
  if (ready && !document.hidden) tick();
});

storageKey = await openPlannerStorage();
state = load();
ready = true;
render();
tick();
setInterval(tick, 250);
if ('serviceWorker' in navigator && window.isSecureContext) {
  navigator.serviceWorker.register('./sw.js').catch(error => console.warn('Offline setup failed:', error));
}
