const endpoint = '/api/study-community';
const safeText = value => String(value).replace(/[&<>"']/g, char =>
  ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'})[char]);
const groupCode = value => /^[a-z-]{1,35}$/.test(value ?? '') ? value : null;

async function communityRequest(data, {keepalive = false} = {}) {
  const response = await fetch(endpoint, data ? {
    method: 'POST', headers: {'content-type': 'application/json'},
    body: JSON.stringify(data), keepalive, signal: AbortSignal.timeout(12_000)
  } : {cache: 'no-store', signal: AbortSignal.timeout(12_000)});
  const result = await response.json().catch(() => ({}));
  if (response.ok) return result;
  throw Object.assign(new Error(result.error ?? 'The study lobby couldn’t load. Try again shortly.'), {status: response.status});
}

let presence;

function paintSharing() {
  const button = document.querySelector('[data-action="share-focus"]');
  if (!button) return;
  const title = presence?.alias ? 'Stop sharing' : presence ? 'Sharing…' : 'Share this session';
  if (button.textContent !== title) button.textContent = title;
  const disabled = Boolean(presence && !presence.alias);
  if (button.disabled !== disabled) button.disabled = disabled;
  const label = document.querySelector('[data-share-alias]');
  const message = presence?.alias ? 'Visible as ' + presence.alias : '';
  if (label.textContent !== message) label.textContent = message;
}

export function stopStudyPresence() {
  const session = presence;
  if (!session) return;
  presence = null;
  paintSharing();
  const stop = () => communityRequest({action: 'stop', session: session.id}, {keepalive: true});
  void (session.alias ? stop() : session.start.catch(() => {}).then(stop)).catch(() => {});
}

export function syncStudyPresence(timer) {
  if (presence && (timer.id !== presence.timer || !timer.ends || timer.ends <= Date.now())) stopStudyPresence();
  paintSharing();
}

export async function toggleStudyPresence(timer, notify) {
  if (presence) return stopStudyPresence();
  if (!timer.ends || !['focus', 'countdown'].includes(timer.mode)) return;
  const remaining = Math.ceil(timer.ends - Date.now());
  if (remaining < 1) return;
  const id = crypto.randomUUID();
  const group = groupCode(new URLSearchParams(location.hash.split('?')[1]).get('group'));
  const elapsed = Math.max(0, timer.duration * 1000 - remaining);
  const start = communityRequest({action: 'start', session: id, group, remaining, elapsed}, {keepalive: true});
  const session = {id, timer: timer.id, start, alias: null, next: 0, pending: false};
  presence = session;
  paintSharing();
  try {
    const {alias} = await start;
    if (presence === session) {
      session.alias = alias;
      session.next = Date.now() + 25_000;
      paintSharing();
    }
  } catch (error) {
    if (presence === session) {
      stopStudyPresence();
      notify(error.status ? error.message : 'Sharing couldn’t start. Try again shortly.');
    }
  }
}

function refreshPresence() {
  const session = presence;
  if (!session?.alias || session.pending || session.next > Date.now()) return;
  session.pending = true;
  session.next = Date.now() + 25_000;
  void communityRequest({action: 'heartbeat', session: session.id}).catch(error => {
    if (presence !== session) return;
    if (error.status === 404 || error.status === 401) stopStudyPresence();
    else session.next = Date.now() + 5000;
  }).finally(() => { session.pending = false; });
}

window.addEventListener('pagehide', stopStudyPresence);
setInterval(refreshPresence, 5000);

function elapsed(seconds) {
  const minutes = Math.floor(seconds / 60);
  if (!minutes) return '< 1 min';
  if (minutes < 60) return minutes + ' min';
  const remainder = minutes % 60;
  return Math.floor(minutes / 60) + 'h' + (remainder ? ' ' + remainder + 'm' : '');
}

export function renderStudyCommunity(main, showLive) {
  const view = main.querySelector(showLive ? '[data-community-live]' : '[data-community-groups]');
  const lifetime = new AbortController();
  let state;
  let selected = 'all';
  let lastRefresh = 0;
  let requestPending = false;
  let groupQuery = '';
  view.innerHTML = `<div class="page-heading"><div><h1>${showLive ? 'Live sessions' : 'Find groups'}</h1>
    <p class="subtitle">${showLive ? 'See who has chosen to share an active focus session.' : 'Find a study group by subject and focus alongside other members.'}</p></div></div>
    <nav class="community-links" aria-label="Study lobby">
      <a class="button quiet" href="#ranked">Ranked</a>
      <a class="button quiet" href="#groups" ${showLive ? '' : 'aria-current="page"'}>Find groups</a>
      <a class="button quiet" href="#live" ${showLive ? 'aria-current="page"' : ''}>Live sessions</a>
    </nav>
    <p data-lobby-message role="status">Loading the study lobby…</p>
    <div class="community-content" hidden>
      ${showLive ? `<div class="community-toolbar"><label>Show sessions<select data-lobby-filter aria-label="Show sessions"></select></label><a class="button quiet" href="#focus">Open timer</a></div>
        <ul class="community-list" data-lobby-rows aria-label="Active study sessions"></ul>` :
        '<label class="community-search">Search study groups<input type="search" data-group-search placeholder="e.g. Science"></label><ul class="community-list" data-lobby-rows aria-label="Study groups"></ul>'}
    </div>`;
  const status = view.querySelector('[data-lobby-message]');
  const content = view.querySelector('.community-content');
  const rows = view.querySelector('[data-lobby-rows]');
  const filter = view.querySelector('[data-lobby-filter]');

  function paintRows() {
    if (showLive) {
      const sessions = selected === 'all' ? state.sessions : state.sessions.filter(session => session.group === selected);
      rows.innerHTML = sessions.length ? sessions.map(session => {
        const group = state.groups.find(group => group.id === session.group);
        return `<li class="item"><div class="item-main"><h2>${safeText(session.alias)}${session.mine ? ' <small>(you)</small>' : ''}</h2>
          <p>${group ? safeText(group.name) : 'Open study'}</p></div>
          <span class="session-elapsed">${safeText(elapsed(session.elapsedSeconds))}</span></li>`;
      }).join('') : '<li class="community-empty">No shared focus sessions are active here.</li>';
      if (state.hasMore) rows.insertAdjacentHTML('beforeend', '<li class="community-empty">Showing up to 100 active sessions.</li>');
      return;
    }
    const matches = state.groups.filter(group => (group.name + '\\n' + group.description).toLowerCase().includes(groupQuery));
    rows.innerHTML = matches.length ? matches.map(group => `<li class="item">
      <div class="item-main"><h2>${safeText(group.name)}</h2><p>${safeText(group.description)}</p>
        <p>${group.members} ${group.members === 1 ? 'member' : 'members'}${group.joined ? ' · Joined' : ''}</p></div>
      <div class="community-actions">${group.joined ? `<a class="button quiet" href="#live?group=${groupCode(group.id)}" aria-label="See live sessions for ${safeText(group.name)}">Live sessions</a>` : ''}
        <button class="button subdued" type="button" data-group="${groupCode(group.id)}" data-membership="${group.joined ? 'leave' : 'join'}"
          aria-label="${group.joined ? 'Leave' : 'Join'} ${safeText(group.name)}">${group.joined ? 'Leave' : 'Join group'}</button></div></li>`).join('') :
      '<li class="community-empty">No groups match your search.</li>';
  }

  function paint(data) {
    state = data;
    lastRefresh = Date.now();
    content.hidden = false;
    if (showLive) {
      const joined = state.groups.filter(group => group.joined);
      if (!joined.some(group => group.id === selected)) selected = 'all';
      filter.innerHTML = '<option value="all">All visible sessions</option>' + joined.map(group =>
        `<option value="${groupCode(group.id)}">${safeText(group.name)}</option>`).join('');
      filter.value = selected;
      const open = view.querySelector('.community-toolbar a');
      open.href = selected === 'all' ? '#focus' : '#focus?group=' + selected;
      open.textContent = selected === 'all' ? 'Open timer' : 'Open group timer';
    }
    paintRows();
  }

  async function load(data) {
    if (requestPending) return;
    requestPending = true;
    try {
      const result = await communityRequest(data);
      if (lifetime.signal.aborted) return;
      status.textContent = data ? (data.action === 'join' ? 'Group joined.' : 'Group left.') : '';
      paint(result);
      if (data) rows.querySelector('[data-group="' + data.group + '"]')?.focus();
    } catch (error) {
      if (lifetime.signal.aborted) return;
      if (showLive && !data) content.hidden = true;
      status.textContent = error.status ? error.message : 'The study lobby couldn’t load. Try again shortly.';
      if (error.status === 401) {
        content.hidden = true;
        state = undefined;
        status.innerHTML = '<a class="button primary" href="#account">Sign in to open the study lobby</a>';
      } else if (!data && !state) {
        status.insertAdjacentHTML('beforeend', ' <button type="button" class="button quiet" data-lobby-retry>Try again</button>');
      }
    } finally {
      requestPending = false;
    }
  }

  if (showLive) selected = groupCode(new URLSearchParams(location.hash.split('?')[1]).get('group')) ?? 'all';
  view.addEventListener('click', event => {
    const retry = event.target.closest('[data-lobby-retry]');
    if (retry) return void load();
    const button = event.target.closest('[data-membership]');
    if (!button || requestPending) return;
    button.disabled = true;
    void load({action: button.dataset.membership, group: button.dataset.group}).finally(() => { button.disabled = false; });
  }, {signal: lifetime.signal});
  view.addEventListener('input', event => {
    if (!state || !event.target.matches('[data-group-search]')) return;
    groupQuery = event.target.value.trim().toLowerCase();
    paintRows();
  }, {signal: lifetime.signal});
  filter?.addEventListener('change', () => {
    selected = filter.value;
    paint(state);
  }, {signal: lifetime.signal});
  void load();
  const interval = showLive ? setInterval(() => {
    if (!document.hidden && state && Date.now() - lastRefresh >= 10_000) void load();
  }, 10_000) : null;
  return () => {
    lifetime.abort();
    if (interval) clearInterval(interval);
  };
}
