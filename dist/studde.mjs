import {renderTutors} from './tutors.mjs';
import {renderAccount} from './account.mjs';
import {openPlannerStorage, plannerSessionKey} from './planner-storage.mjs';

const paths = {
  overview: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 10h18"/>',
  notes: '<path d="M5 3h10l4 4v14H5zM14 3v5h5M8 12h8m-8 4h6"/>',
  timer: '<circle cx="12" cy="14" r="7"/><path d="M12 10v4l2 1m-5-13h6m-3 0v3m5.5 3 2-2"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  tutors: '<path d="m2 9 10-5 10 5-10 5L2 9Zm4 2v5c4 3 8 3 12 0v-5m4-2v6"/>',
  account: '<circle cx="12" cy="8" r="3.5"/><path d="M5 21v-2a7 7 0 0 1 14 0v2"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  play: '<path d="m8 5 11 7-11 7z"/>',
  pause: '<path d="M9 5v14m6-14v14"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  download: '<path d="M12 3v12m-4-4 4 4 4-4M5 16v4h14v-4"/>',
  edit: '<path d="m13 6 5 5M5 19l4-.8L20 7l-3-3L6 15z"/>'
};
const icon = name => '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + paths[name] + '</svg>';
const sections = {
  overview: ['Overview', 'overview'],
  classes: ['Classes', 'calendar'],
  notes: ['Notes', 'notes'],
  focus: ['Pomodoro', 'timer'],
  time: ['Time log', 'clock'],
  tutors: ['Tutors', 'tutors'],
  account: ['Account', 'account']
};
const modes = {focus: 'Focus', short: 'Short break', long: 'Long break'};
const colors = {lilac: '#7a6b8f', green: '#438262', blue: '#4b7185', coral: '#a25948'};
const mobileLabels = {focus: 'Focus', time: 'Time'};
const base = {
  notes: [], classes: [], logs: [],
  settings: {focus: 25, short: 5, long: 15},
  timer: {mode: 'focus', duration: 1500, left: 1500, ends: null, id: null, started: null, finished: false},
  watch: {started: null, label: ''},
  cycle: 0
};
const weekdays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const dateWith = (date, options) => new Intl.DateTimeFormat(undefined, options).format(date);
const localDay = (date = new Date()) => (date.getDay() + 6) % 7;
const dayKey = date => [date.getFullYear(), date.getMonth() + 1, date.getDate()].join('-');
const dayInput = (date = new Date()) => [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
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
  displayedDay = dayKey(now);
  nav.innerHTML = Object.entries(sections).filter(([name]) => name !== 'account').map(([name, [label, glyph]]) =>
    `<a class="nav-link" href="#${name}" aria-label="${label}" ${page === name ? 'aria-current="page"' : ''}>${icon(glyph)}<span class="nav-desktop-label">${label}</span><span class="nav-mobile-label">${mobileLabels[name] ?? label}</span></a>`).join('');
  $('#today-date').innerHTML = icon('calendar') + '<span>' + dateWith(now, {month: 'short', day: 'numeric'}) + '</span>';
  $('#today-date').setAttribute('aria-label', 'Open today’s class schedule');
  const accountLink = $('#account-link');
  $('.local-state').hidden = !storageKey;
  accountLink.innerHTML = icon('account') + '<span>Account</span>';
  if (page === 'account') accountLink.setAttribute('aria-current', 'page');
  else accountLink.removeAttribute('aria-current');
  document.title = page === 'overview' ? 'Studde' : sections[page][0] + ' • Studde';
  const views = {overview, classes, notes, focus, time};
  const dynamicViews = {tutors: ['data-tutor-view', renderTutors], account: ['data-account-view', renderAccount]};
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
}

function dial() {
  return `<div class="orbital-dial" data-dial><canvas class="orbit-art" width="640" height="640" aria-hidden="true"></canvas><div class="dial-inner"><span class="dial-time" data-pomodoro></span><span class="dial-label">${modes[state.timer.mode]}</span><span class="dial-minutes" data-minutes></span></div></div>`;
}

function classesFor(day) {
  return state.classes.filter(item => item.day === day).sort((a, b) => a.start.localeCompare(b.start) || a.name.localeCompare(b.name));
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
  const items = classesFor(localDay(now));
  const recent = sortedNotes().slice(0, 3);
  const timer = state.timer;
  const status = timer.ends ? 'In progress' : timer.finished ? 'Complete' : timer.id ? 'Paused' : 'Ready to start';
  const start = timer.ends || timer.finished || timer.id
    ? link('Open timer', 'focus')
    : button('Start session', 'start-from-home', {style: 'primary', glyph: 'play'});
  const today = state.logs.filter(log => dayKey(new Date(log.started)) === dayKey(now)).reduce((sum, log) => sum + log.seconds, 0);
  return `<div class="study-spread">
    <header class="spread-heading">
      <time class="eyebrow" datetime="${dayInput(now)}">${dateWith(now, {weekday: 'long', month: 'long', day: 'numeric'})}</time>
      <h1>Study <span>overview</span></h1>
    </header>
    <section class="focus-plate" aria-labelledby="overview-focus">
      <div class="plate-header"><h2 id="overview-focus">Pomodoro</h2><p>${status}</p></div>
      ${dial()}
      <div class="plate-actions">${start}</div>
    </section>
    <div class="study-ledger">
      <section class="card">${cardHead('Today’s classes', link('Timetable', 'classes'))}
        ${items.length ? `<div class="class-list">${items.map(item => classRow(item, false)).join('')}</div>` : empty('No classes scheduled today', '', button('Add class', 'new-class', {style: 'quiet', glyph: 'plus'}))}
      </section>
      <section class="card">${cardHead('Recent notes', link('All notes', 'notes'))}
        ${recent.length ? `<div class="note-list">${recent.map(note => `<div class="item"><div class="item-main"><h3>${html(note.title)}</h3><p>${dateTime(note.updated)}</p></div>${button('Open', 'edit-note', {style: 'quiet', data: `data-id="${html(note.id)}" aria-label="Open ${html(note.title)}"`})}</div>`).join('')}</div>` : empty('No notes yet')}
        ${button('New note', 'new-note', {style: 'quiet', glyph: 'plus'})}
      </section>
      <section class="card study-metric">${cardHead('Study time', link('Time log', 'time'))}
        <p class="metric-reading"><span class="metric-number">${duration(today)}</span><span class="metric-caption">Recorded today</span></p>${chart(now)}
      </section>
    </div>
  </div>`;
}

function chart(now) {
  const days = Array.from({length: 7}, (_, index) => {
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6 + index);
    const key = dayKey(date);
    const total = state.logs.filter(log => dayKey(new Date(log.started)) === key).reduce((sum, log) => sum + log.seconds, 0);
    return {date, total};
  });
  const max = Math.max(60, ...days.map(item => item.total));
  return `<div class="chart" role="list" aria-label="Study time over the last seven days">${days.map(({date, total}, index) => {
    const label = dateWith(date, {weekday: 'short'});
    const percent = total ? Math.max(5, total / max * 100) : 0;
    return `<div class="chart-day ${index === 6 ? 'today' : ''}" role="listitem" aria-label="${label}, ${duration(total)}" title="${label}, ${duration(total)}"><div class="bar-track" aria-hidden="true"><div class="bar" style="height:${percent}%"></div></div><span aria-hidden="true">${label}</span></div>`;
  }).join('')}</div>`;
}

function classes() {
  const items = classesFor(selectedDay);
  return heading('Class timetable', 'Plan your recurring classes for each day of the week.', button('Add class', 'new-class', {style: 'primary', glyph: 'plus'})) +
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

function focus() {
  const timer = state.timer;
  const suggested = timer.mode === 'focus' ? (state.cycle % 4 === 0 ? 'long' : 'short') : 'focus';
  const action = timer.finished ? button(modes[suggested], 'mode', {style: 'primary', data: `data-mode="${suggested}"`}) :
    button(timer.ends ? 'Pause' : timer.id ? 'Resume' : 'Start', timer.ends ? 'pause-focus' : 'start-focus', {style: 'primary', glyph: timer.ends ? 'pause' : 'play'});
  return heading('Pomodoro', 'Work in sessions with short and long breaks.') +
    `<div class="split focus-layout"><section class="card focus-page" aria-label="Session timer">
      <div class="mode-tabs" role="group" aria-label="Timer mode">${Object.entries(modes).map(([mode, label]) =>
        button(label, 'mode', {data: `data-mode="${mode}" aria-pressed="${timer.mode === mode}"`, disabled: Boolean(timer.id && !timer.finished && timer.mode !== mode)})).join('')}</div>
      ${dial()}<p class="muted timer-status">${timer.finished ? (timer.mode === 'focus' ? 'Focus session added to your time log.' : 'Break complete.') : timer.ends ? 'Session in progress' : timer.id ? 'Paused' : 'Ready to start'}</p>
      <div class="action-row">${action}${button('Reset', 'reset-focus', {disabled: !timer.id && !timer.finished})}</div>
    </section><section class="card">${cardHead('Session lengths')}
      <form class="form-grid" data-form="settings"><div class="focus-settings">${Object.entries(modes).map(([mode, label]) =>
        `<label>${label} (min)<input type="number" min="1" max="180" name="${mode}" value="${state.settings[mode]}" required></label>`).join('')}</div>
        <div><button class="button subdued" type="submit">Save durations</button></div></form>
      <p class="notice">After four focus sessions, the timer suggests a long break. Completed focus sessions count toward study time.</p>
    </section></div>`;
}

function time(now) {
  const logs = [...state.logs].sort((a, b) => b.started - a.started);
  const watch = state.watch;
  return heading('Time log', 'Track a study session or add time you already spent.', button('Log time', 'new-log', {style: 'primary', glyph: 'plus'})) +
    `<div class="split"><section class="card stopwatch">${cardHead('Study stopwatch')}
      <label>Activity<input id="watch-label" maxlength="90" placeholder="e.g. Chemistry revision" value="${html(watch.label)}" ${watch.started ? 'readonly' : ''}></label>
      <div class="stopwatch-time" data-watch></div>
      <div class="action-row">${button(watch.started ? 'Stop and save' : 'Start tracking', watch.started ? 'stop-watch' : 'start-watch', {style: 'primary', glyph: watch.started ? 'clock' : 'play'})}</div>
    </section><section class="card">${cardHead('Last seven days')}${chart(now)}</section></div>
    <section class="card session-history">${cardHead('Session history')}
      ${logs.length ? `<div class="log-list">${logs.map(log => `<div class="item"><div class="item-main"><h3>${html(log.label)}</h3><p>${dateTime(log.started)} · ${log.kind === 'focus' ? 'Pomodoro' : log.kind === 'watch' ? 'Stopwatch' : 'Manual'} · ${duration(log.seconds)}</p></div>${button('Details', 'view-log', {style: 'quiet', data: `data-id="${html(log.id)}" aria-label="Details for ${html(log.label)}"`})}</div>`).join('')}</div>` :
        empty('No time recorded yet', 'Start the stopwatch, finish a Pomodoro, or add time manually.')}</section>`;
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

let orbitPaths;

function paintOrbit(canvas, minutes, complete, fraction) {
  const frame = minutes + '/' + complete + '/' + Math.floor(fraction * 240);
  if (canvas.dataset.frame === frame) return;
  const context = canvas.getContext('2d');
  if (!context) return;
  if (orbitPaths?.minutes !== minutes) {
    const base = new Path2D();
    const arms = Array.from({length: minutes}, (_, minute) => {
      const arm = new Path2D();
      traceSpiral(arm, minute, minutes);
      base.addPath(arm);
      return arm;
    });
    orbitPaths = {minutes, base, arms, complete: -1};
  }
  if (orbitPaths.complete !== complete) {
    const lit = new Path2D();
    for (const arm of orbitPaths.arms.slice(0, complete)) lit.addPath(arm);
    Object.assign(orbitPaths, {complete, lit});
  }
  canvas.dataset.frame = frame;
  context.clearRect(0, 0, 640, 640);
  context.save();
  context.translate(320, 320);
  context.lineCap = 'round';
  const width = Math.min(2.4, 68 / minutes);
  context.lineWidth = width;
  context.strokeStyle = '#9aaba3';
  context.stroke(orbitPaths.base);

  // Both paths use the same glow, so an arm keeps its appearance at the minute boundary.
  const current = orbitPaths.arms[complete];
  const layers = [
    ['#48bb8e', width * 3.8, .24],
    ['#237a5c', width * 1.5, 1],
    ['#baf5d5', width * .65, 1]
  ];
  for (const [color, strokeWidth, opacity] of layers) {
    context.strokeStyle = color;
    context.lineWidth = strokeWidth;
    if (complete > 0) {
      context.globalAlpha = opacity;
      context.stroke(orbitPaths.lit);
    }
    if (current && fraction > 0) {
      context.globalAlpha = opacity * fraction;
      context.stroke(current);
    }
  }
  context.restore();
}

function traceSpiral(context, minute, minutes) {
  const start = 2 * Math.PI * minute / minutes - Math.PI / 2;
  for (let point = 0; point <= 48; point += 1) {
    const fraction = point / 48;
    const radius = 151 + 145 * fraction;
    const angle = start + 4.1 * fraction;
    const x = radius * Math.cos(angle);
    const y = radius * Math.sin(angle);
    if (point === 0) {
      context.moveTo(x, y);
    } else {
      context.lineTo(x, y);
    }
  }
}

function updateClocks() {
  const timer = state.timer;
  const left = remaining();
  const minutes = Math.ceil(timer.duration / 60);
  const elapsed = Math.min(minutes, Math.max(0, (timer.duration - left) / 60));
  const complete = Math.floor(elapsed);
  for (const dialElement of document.querySelectorAll('[data-dial]')) {
    const time = $('[data-pomodoro]', dialElement);
    const next = clockString(Math.ceil(left));
    if (time.textContent !== next) time.textContent = next;
    const minuteLabel = $('[data-minutes]', dialElement);
    const progressLabel = `${complete} / ${minutes} min`;
    if (minuteLabel.textContent !== progressLabel) minuteLabel.textContent = progressLabel;
    paintOrbit($('.orbit-art', dialElement), minutes, complete, elapsed - complete);
  }
  const watchElement = $('[data-watch]');
  if (watchElement) watchElement.textContent = clockString(state.watch.started ? Math.floor(Math.max(0, Date.now() - state.watch.started) / 1000) : 0, true);
}

function id() {
  return globalThis.crypto?.randomUUID?.() ?? Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
}

function selectMode(mode) {
  const duration = state.settings[mode] * 60;
  state.timer = {...base.timer, mode, duration, left: duration};
}

function startFocus() {
  const timer = state.timer;
  if (timer.ends || timer.finished) return;
  const now = Date.now();
  timer.id ||= id();
  timer.started ||= now;
  timer.ends = now + timer.left * 1000;
  changed();
}

function tick() {
  const timer = state.timer;
  if (timer.ends && timer.ends <= Date.now()) {
    timer.ends = null;
    timer.left = 0;
    timer.finished = true;
    if (timer.mode === 'focus' && !state.logs.some(log => log.id === timer.id)) {
      state.logs.push({id: timer.id, kind: 'focus', label: 'Focus session', started: timer.started, seconds: timer.duration});
      state.cycle += 1;
    }
    changed(timer.mode === 'focus' ? 'Focus session complete.' : 'Break complete.');
  } else if (displayedDay !== dayKey(new Date())) {
    render();
  } else {
    updateClocks();
  }
}
function edit(kind, item) {
  const colorsHTML = Object.keys(colors).map(color => `<option value="${color}" ${(item?.color ?? 'lilac') === color ? 'selected' : ''}>${color[0].toUpperCase() + color.slice(1)}</option>`).join('');
  const day = page === 'classes' ? selectedDay : localDay();
  const daysHTML = weekdays.map((label, index) => `<option value="${index}" ${(item?.day ?? day) === index ? 'selected' : ''}>${label}</option>`).join('');
  const designs = {
    note: [item ? 'Edit note' : 'New note', `<label>Title<input name="title" maxlength="110" placeholder="e.g. Physics lab notes" value="${html(item?.title)}" required autofocus></label>
      <label>Note<textarea name="body" maxlength="30000" placeholder="Write your notes here…">${html(item?.body)}</textarea></label>`, 'Save note'],
    class: [item ? 'Edit class' : 'Add class', `<label>Class name<input name="name" maxlength="90" placeholder="e.g. Mathematics" value="${html(item?.name)}" required autofocus></label>
      <div class="fields"><label>Day<select name="day">${daysHTML}</select></label><label>Color<select name="color">${colorsHTML}</select></label></div>
      <div class="fields"><label>Starts<input type="time" name="start" value="${html(item?.start ?? '09:00')}" required></label><label>Ends<input type="time" name="end" value="${html(item?.end ?? '10:00')}" required></label></div>
      <label>Room or location<input name="room" maxlength="90" placeholder="Optional" value="${html(item?.room)}"></label>`, 'Save class'],
    log: ['Log study time', `<label>Activity<input name="label" maxlength="90" placeholder="e.g. Chemistry revision" required autofocus></label>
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
  openDialog('Session details', `<div class="form-grid"><h3>${html(log.label)}</h3><p class="muted">${dateTime(log.started)} · ${duration(log.seconds)}</p>
    <div>${button('Delete entry', 'delete-item', {style: 'quiet danger'})}</div></div>`, {kind: 'log', item: log});
}

function formError(form, message) {
  const error = $('.form-error', form);
  error.textContent = message;
  error.hidden = false;
}

function submitEdit(form) {
  const {kind, item} = editContext;
  const data = Object.fromEntries(new FormData(form));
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
    const entry = {id: item?.id ?? id(), name, room: data.room.trim(), start: data.start, end: data.end, day: Number(data.day), color: data.color};
    state.classes = [...state.classes.filter(other => other.id !== entry.id), entry];
    selectedDay = entry.day;
  }
  if (kind === 'log') {
    const label = data.label.trim();
    if (!label) return formError(form, 'Enter an activity.');
    const [year, month, day] = data.date.split('-').map(Number);
    const now = new Date();
    const started = dayInput(now) === data.date ? now.getTime() : new Date(year, month - 1, day, 12).getTime();
    state.logs.push({id: id(), kind: 'manual', label, started, seconds: Number(data.minutes) * 60});
  }
  closeDialog();
  changed({note: 'Note saved.', class: 'Class saved.', log: 'Study time saved.'}[kind]);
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

document.addEventListener('click', event => {
  if (event.target.closest('[data-sign-out]')) {
    try { localStorage.removeItem(plannerSessionKey); } catch {}
    storageKey = null;
    state = structuredClone(base);
  }
  const target = event.target.closest('[data-action]');
  if (!target) return;
  const {action, id: itemId, mode, index} = target.dataset;
  if (action === 'new-note') edit('note');
  if (action === 'new-class') edit('class');
  if (action === 'new-log') edit('log');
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
    const label = {class: 'class', note: 'note', log: 'time entry'}[editContext.kind];
    openDialog('Delete this ' + label + '?', `<div class="dialog-actions">${button('Cancel', 'cancel-delete')}${button('Delete', 'confirm-delete', {style: 'subdued danger'})}</div>`, editContext);
  }
  if (action === 'cancel-delete') {
    const {kind, item} = editContext;
    if (kind === 'log') showLog(item);
    else edit(kind, item);
  }
  if (action === 'confirm-delete') {
    const {kind, item} = editContext;
    const key = {class: 'classes', note: 'notes', log: 'logs'}[kind];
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
    setPage('focus');
  }
  if (action === 'start-focus') startFocus();
  if (action === 'pause-focus') {
    const timer = state.timer;
    const left = remaining(timer);
    if (!left) return tick();
    timer.left = left;
    timer.ends = null;
    changed();
  }
  if (action === 'mode' && (!state.timer.id || state.timer.finished) && Object.hasOwn(modes, mode)) {
    selectMode(mode);
    changed();
  }
  if (action === 'reset-focus') {
    selectMode(state.timer.mode);
    changed();
  }
  if (action === 'start-watch' && !state.watch.started) {
    state.watch = {started: Date.now(), label: $('#watch-label').value.trim()};
    changed();
  }
  if (action === 'stop-watch' && state.watch.started) {
    const {started, label} = state.watch;
    const seconds = Math.max(1, Math.round((Date.now() - started) / 1000));
    state.logs.push({id: id(), kind: 'watch', label: label || 'Study session', started, seconds});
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
    state.settings = Object.fromEntries([...new FormData(form)].map(([key, value]) => [key, Number(value)]));
    if (!state.timer.id && !state.timer.finished) selectMode(state.timer.mode);
    changed('Session lengths saved.');
  }
});

document.addEventListener('input', event => {
  if (event.target.id === 'note-search') {
    search = event.target.value;
    $('#note-results').innerHTML = noteResults();
  }
});

$('#today-date').addEventListener('click', () => {
  selectedDay = localDay();
  setPage('classes');
});

window.addEventListener('hashchange', () => {
  if (location.hash === '#main') return;
  page = route();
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
