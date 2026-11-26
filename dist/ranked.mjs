const rankNames = ['Iron', 'Bronze', 'Silver', 'Gold', 'Platinum', 'Diamond', 'Ruby', 'Faith', 'Immortal'];
const number = new Intl.NumberFormat();
const points = value => number.format(value) + ' SP';
const title = player => player.tier + (player.division ? ' ' + ['I', 'II', 'III'][player.division - 1] : '');
const escape = value => String(value).replace(/[&<>"']/g, char => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'})[char]);
const clock = seconds => [Math.floor(seconds / 60), seconds % 60].map(part => String(part).padStart(2, '0')).join(':');

function rankLadder() {
  return '<ol class="rank-ladder">' + rankNames.map((tier, index) => {
    const start = index * 300;
    const range = index === 8 ? 'Top 10 with at least 300 Faith SP' :
      index === 7 ? 'I 0 · II 100 · III 200 Faith SP' : `${start}–${start + 299} total SP · I–III`;
    return `<li><strong>${tier}</strong><span>${range}</span></li>`;
  }).join('') + '</ol>';
}

function boardMarkup(entries) {
  if (!entries.length) return '<p class="muted">No eligible aliases are listed yet.</p>';
  return `<table class="rank-board"><thead><tr><th scope="col">Place</th><th scope="col">Player</th><th scope="col">SP</th></tr></thead><tbody>${
    entries.map(entry => `<tr><td>${entry.place}</td><th scope="row">${escape(entry.alias)}<small>${title(entry)}</small></th><td>${number.format(entry.points)}</td></tr>`).join('')
  }</tbody></table>`;
}

export function renderRanked(main) {
  const view = main.querySelector('[data-ranked-view]');
  const lifecycle = new AbortController();
  const {signal} = lifecycle;
  let busy = false;
  let snapshot;
  let serverOffset = 0;
  let timerKey;
  let duration = 25;
  let nextRefresh = 0;
  view.innerHTML = `<header class="page-heading"><div><h1>Ranked</h1><p class="subtitle">Study for points and climb the ranks.</p></div></header>
    <nav class="community-links" aria-label="Study lobby"><a class="button quiet" href="#ranked" aria-current="page">Ranked</a>
      <a class="button quiet" href="#groups">Find groups</a><a class="button quiet" href="#live">Live sessions</a></nav>
    <p class="rank-feedback muted" data-rank-status role="status">Loading Ranked…</p>
    <div class="split ranked-spread" data-rank-spread hidden>
      <section class="card"><div data-rank-profile></div><div data-rank-timer></div></section>
      <section class="card rank-leaderboard" aria-labelledby="rank-board-heading">
        <div class="card-heading"><h2 id="rank-board-heading">Nepal leaderboard</h2><button type="button" class="button quiet" data-rank-refresh>Refresh</button></div>
        <p class="muted">Faith and Immortal · Top 100</p><div data-rank-board></div>
      </section>
    </div>
    <details class="card rank-rules"><summary>Ranks and scoring</summary>
      <p>Ranked focus earns 20 SP for every hour. Unfinished hours carry forward. Start focus from this lobby to earn points.</p>
      <p>After joining, each full day without ranked focus costs 15 SP, then 16, up to 20 SP per day. The rate resets when you study and your balance stays at or above zero. Days follow Nepal time.</p>
      <p>At 2,100 total SP you enter Faith with 0 Faith SP. Faith SP has no cap. The top 10 listed players with 300 or more Faith SP reach Immortal.</p>
      ${rankLadder()}
    </details>`;

  const status = view.querySelector('[data-rank-status]');
  const spread = view.querySelector('[data-rank-spread]');
  const profile = view.querySelector('[data-rank-profile]');
  const timer = view.querySelector('[data-rank-timer]');
  const board = view.querySelector('[data-rank-board]');

  function updateCountdown() {
    const entry = snapshot?.session;
    if (!entry) return;
    const left = Math.max(0, entry.deadline - (Date.now() + serverOffset));
    const display = timer.querySelector('[data-rank-countdown]');
    const value = clock(Math.ceil(left / 1000));
    if (display && display.textContent !== value) display.textContent = value;
    if (!left && !busy && Date.now() >= nextRefresh) void load();
  }

  function render(data, requestedAt) {
    snapshot = data;
    serverOffset = data.now - (requestedAt + Date.now()) / 2;
    const player = data.player;
    spread.hidden = false;
    board.innerHTML = boardMarkup(data.leaderboard);
    if (!player) {
      profile.innerHTML = `<h2>Join Ranked</h2><p class="muted">Start in Iron I. Studde gives you an alias for the leaderboard, and you can hide it at any time.</p>
        <form data-rank-action="join"><button class="button primary" type="submit">Join Ranked</button></form>`;
      timer.replaceChildren();
      timerKey = undefined;
      return;
    }
    const progress = player.tier === 'Faith' ? points(player.divisionPoints) + ' in Faith' :
      player.nextAt ? points(player.nextAt - player.points) + ' to the next rank' : 'Nepal leaderboard';
    const hourMinutes = Math.floor(player.carrySeconds / 60);
    profile.innerHTML = `<div class="rank-personal"><div><p class="eyebrow muted">Your rank</p><h2>${title(player)}</h2></div><p class="rank-total">${points(player.points)}</p></div>
      <p class="muted">${progress}${player.place ? ' · Place ' + player.place : ''}</p>
      <p class="rank-hour"><label for="rank-hour-progress">Next +20 SP <span>${hourMinutes} / 60 min</span></label>
      <progress id="rank-hour-progress" max="3600" value="${player.carrySeconds}"></progress></p>
      <p class="muted">${player.studiedToday ? 'Ranked focus logged today' : 'No ranked focus yet today'} · Next missed day costs ${points(player.nextMissedCost)}</p>
      <form class="rank-visibility" data-rank-action="visibility">
        <span class="muted">${escape(player.alias)}${player.listed ? '' : ' · Hidden'}</span>
        <button class="button quiet" type="submit">${player.listed ? 'Hide my alias' : 'List my alias'}</button>
      </form>`;
    const sessionKey = data.session?.id ?? 'idle';
    if (timerKey !== sessionKey) {
      timerKey = sessionKey;
      timer.innerHTML = `<section class="rank-session" aria-labelledby="rank-session-heading"><h2 id="rank-session-heading">Ranked focus</h2>${
        data.session
          ? '<p class="stopwatch-time" data-rank-countdown></p><form data-rank-action="stop"><button class="button subdued" type="submit">End and save</button></form>'
          : `<form class="rank-start" data-rank-action="start"><label>Duration (min)<input type="number" name="minutes" min="1" max="180" required value="${duration}"></label>
            <button class="button primary" type="submit">Start ranked focus</button></form>`
      }</section>`;
    }
    updateCountdown();
  }

  async function load(input) {
    if (busy || signal.aborted) return;
    busy = true;
    const requestedAt = Date.now();
    nextRefresh = requestedAt + 20_000;
    try {
      const response = await fetch('/api/ranked', {
        signal, method: input ? 'POST' : 'GET',
        headers: input ? {'content-type': 'application/json'} : undefined,
        body: input ? JSON.stringify(input) : undefined
      });
      const data = await response.json().catch(() => null);
      if (signal.aborted) return;
      if (response.status === 401) {
        spread.hidden = true;
        snapshot = undefined;
        status.innerHTML = '<a class="button primary" href="#account">Sign in to open Ranked</a>';
        return;
      }
      if (!response.ok || !data) throw new Error(data?.error || 'Ranked is unavailable. Try again.');
      render(data, requestedAt);
      status.textContent = data.message ?? '';
      if (input) {
        const target = input.action === 'start' ? 'stop' : input.action === 'visibility' ? 'visibility' : 'start';
        view.querySelector('[data-rank-action="' + target + '"] button')?.focus({preventScroll: true});
      }
    } catch (error) {
      if (!signal.aborted) status.textContent = error.message;
    } finally {
      busy = false;
    }
  }

  view.addEventListener('submit', event => {
    const form = event.target;
    const action = form.dataset.rankAction;
    if (!action) return;
    event.preventDefault();
    if (busy) return;
    if (action === 'start') duration = Number(new FormData(form).get('minutes'));
    void load({action, minutes: duration, id: snapshot?.session?.id, listed: !snapshot?.player?.listed});
  }, {signal});
  view.addEventListener('click', event => {
    if (event.target.closest('[data-rank-refresh]')) void load();
  }, {signal});
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) void load();
  }, {signal});
  const interval = setInterval(() => {
    updateCountdown();
    if (!document.hidden && Date.now() >= nextRefresh) void load();
  }, 250);
  void load();
  return () => { lifecycle.abort(); clearInterval(interval); };
}
