import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFile} from 'node:fs/promises';
import worker from './dist/server/index.js';

const database = new DatabaseSync(':memory:');
database.exec(await readFile(new URL('./drizzle/0003_ranked_lobby.sql', import.meta.url), 'utf8'));
const env = {DB: {
  prepare(sql) {
    const statement = database.prepare(sql);
    return {bind: (...args) => ({
      first: async () => statement.get(...args),
      all: async () => ({results: statement.all(...args)}),
      run: async () => ({meta: statement.run(...args)})
    })};
  },
  async batch(statements) {
    database.exec('BEGIN');
    try {
      const results = [];
      for (const statement of statements) results.push(await statement.run());
      database.exec('COMMIT');
      return results;
    } catch (error) {
      database.exec('ROLLBACK');
      throw error;
    }
  }
}};
const origin = 'https://studde.example';
const day = 86_400_000;
const hour = 3_600_000;
const midnight = Date.parse('2026-11-26T00:00:00+05:45');
const realNow = Date.now;
let now = midnight + 8 * hour;
Date.now = () => now;

async function request(user, input, expected = 200, source = origin) {
  const headers = user ? {'oai-authenticated-user-id': user, 'oai-authenticated-user-email': user + '@example.test'} : {};
  if (input) Object.assign(headers, {origin: source, 'content-type': 'application/json'});
  const response = await worker.fetch(new Request(origin + '/api/ranked', {
    headers, method: input ? 'POST' : 'GET', body: input ? JSON.stringify(input) : undefined
  }), env);
  const result = await response.json();
  assert.equal(response.status, expected, JSON.stringify(result));
  return result;
}

try {
  await request('', undefined, 401);
  await request('reader', {action: 'join'}, 403, 'https://other.example');
  assert.equal((await request('reader')).player, null);
  const joined = await request('reader', {action: 'join'});
  const alias = joined.player.alias;
  assert.equal(joined.player.tier, 'Iron');
  assert.equal(joined.player.division, 1);
  assert.equal((await request('reader', {action: 'join'})).player.alias, alias);
  await request('reader', {action: 'start', minutes: 181}, 400);

  const first = await request('reader', {action: 'start', minutes: 30, points: 999});
  const repeated = await request('reader', {action: 'start', minutes: 120});
  assert.equal(first.session.id, repeated.session.id);
  assert.equal(repeated.player.points, 0);
  now += 15 * 60_000;
  const stopped = await request('reader', {action: 'stop', id: first.session.id});
  assert.equal(stopped.player.carrySeconds, 900);
  now += 1500;
  assert.equal((await request('reader', {action: 'stop', id: first.session.id})).player.carrySeconds, 900);
  assert.equal((await request('another')).player, null);
  await request('reader', {action: 'start', minutes: 45});
  now += 45 * 60_000;
  assert.equal((await request('reader')).player.points, 20);
  assert.equal((await request('reader')).session, null);

  now = midnight + 2 * day;
  assert.equal((await request('reader')).player.points, 5);
  assert.equal((await request('reader')).player.nextMissedCost, 16);
  now = midnight + 3 * day;
  assert.equal((await request('reader')).player.points, 0);
  await request('reader', {action: 'start', minutes: 60});
  now += hour;
  assert.equal((await request('reader')).player.points, 20);
  assert.equal((await request('reader')).player.nextMissedCost, 15);

  now = midnight + 5 * day - 30 * 60_000;
  await request('midnight', {action: 'join'});
  await request('midnight', {action: 'start', minutes: 60});
  now += hour;
  const boundary = (await request('midnight')).player;
  assert.equal(boundary.points, 20);
  assert.equal(boundary.studiedToday, true);

  const addMember = database.prepare('INSERT INTO ranked_members VALUES (?, ?, ?, 1)');
  const addSession = database.prepare('INSERT INTO ranked_sessions VALUES (?, ?, ?, ?, ?)');
  for (const [index, totalHours] of [105, ...Array(11).fill(120)].entries()) {
    const user = 'seed-' + index;
    addMember.run(user, 'Reader-Test-' + index, midnight);
    for (let session = 0; session * 3 < totalHours; session++) {
      const start = midnight + Math.floor(session / 8) * day + (session % 8) * 3 * hour;
      const end = start + Math.min(totalHours - session * 3, 3) * hour;
      addSession.run(user + '-' + session, user, start, end, end);
    }
  }
  now = midnight + 5 * day;
  const leaderboard = (await request('reader')).leaderboard;
  assert.equal(leaderboard.length, 12);
  assert.equal(leaderboard.filter(row => row.tier === 'Immortal').length, 10);
  assert.equal(leaderboard.at(-2).tier, 'Faith');
  assert.equal(leaderboard.at(-2).division, 3);
  assert.equal(leaderboard.at(-1).division, 1);
  assert.equal(leaderboard.at(-1).divisionPoints, 0);
  assert.equal('user_id' in leaderboard[0], false);
  await request('seed-1', {action: 'visibility', listed: false});
  assert.equal((await request('reader')).leaderboard.length, 11);
  console.log('PASS Ranked opt-in, session credit, missed days, Nepal midnight, divisions, Immortal cutoff, and alias visibility');
} finally {
  Date.now = realNow;
  database.close();
}
