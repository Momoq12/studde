import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFile} from 'node:fs/promises';
import {createStuddeHandler} from './api/studde.mjs';
import {bridgeNonce, bridgeSeal} from './shared/sites-bridge.mjs';
import worker from './dist/server/index.js';

const database = new DatabaseSync(':memory:');
for (const file of ['0004_email_identity.sql', '0006_study_community.sql']) {
  database.exec(await readFile(new URL('./drizzle/' + file, import.meta.url), 'utf8'));
}
const origin = 'https://studde.example.test';
const site = 'https://studyframe-planner.bhattaraiyojan75.chatgpt.site';
const env = {
  STUDDE_VERCEL_ORIGIN: origin,
  STUDDE_SITES_ORIGIN: site,
  STUDDE_BRIDGE_KEY: bridgeNonce(),
  STUDDE_SITES_SERVICE_TOKEN: 'local-test-token',
  DB: {
    prepare(sql) {
      const statement = database.prepare(sql);
      return {bind: (...args) => ({
        first: async () => statement.get(...args),
        all: async () => ({results: statement.all(...args)}),
        run: async () => ({results: statement.all(...args)})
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
  }
};
const handle = createStuddeHandler(env, (url, init) => worker.fetch(new Request(url, init), env));
const realNow = Date.now;
let now = realNow();
Date.now = () => now;

async function request(user, input, expected = 200, source = origin) {
  const headers = new Headers();
  if (user) {
    const ticket = await bridgeSeal(env.STUDDE_BRIDGE_KEY, 'studde-session', {id: user, email: user + '@example.test'}, 3600);
    headers.set('cookie', '__Host-studde-session=' + ticket);
  }
  if (input) {
    headers.set('origin', source);
    headers.set('content-type', 'application/json');
  }
  const response = await handle(new Request(origin + '/api/study-community', {
    headers, method: input ? 'POST' : 'GET', body: input ? JSON.stringify(input) : undefined
  }));
  const result = await response.json();
  assert.equal(response.status, expected, JSON.stringify(result));
  return result;
}

try {
  await request('', undefined, 401);
  await request('alex', {action: 'join', group: 'maths'}, 403, site);
  const first = await request('alex', {action: 'join', group: 'maths'});
  assert.deepEqual(first.groups.find(group => group.id === 'maths'), {
    id: 'maths', name: 'Maths', description: 'Work through problems, proofs and practice sets.', members: 1, joined: true
  });
  await request('alex', {action: 'join', group: 'maths'});
  await request('bea', {action: 'join', group: 'unknown'}, 400);
  const session = crypto.randomUUID();
  const start = {action: 'start', session, group: 'maths', remaining: 300_000, elapsed: 65_000};
  await request('bea', start, 403);
  const {alias} = await request('alex', start);
  assert.match(alias, /^Student [0-9A-F]{8}$/);
  assert.deepEqual(await request('alex', start), {alias});
  assert.equal((await request('bea')).sessions.length, 0);
  await request('bea', {action: 'join', group: 'maths'});
  assert.deepEqual((await request('bea')).sessions, [{alias, group: 'maths', mine: false, elapsedSeconds: 65}]);
  assert.equal((await request('alex')).sessions[0].mine, true);
  await request('bea', {action: 'stop', session});
  assert.equal((await request('alex')).sessions.length, 1);

  now += 80_000;
  await request('alex', {action: 'heartbeat', session});
  now += 80_000;
  assert.equal((await request('bea')).sessions[0].elapsedSeconds, 225);
  await request('alex', {action: 'leave', group: 'maths'});
  assert.equal((await request('bea')).sessions.length, 0);
  await request('alex', {action: 'heartbeat', session}, 404);

  const open = crypto.randomUUID();
  await request('alex', {...start, group: null, session: open});
  assert.equal((await request('bea')).sessions.length, 1);
  now += 95_000;
  assert.equal((await request('bea')).sessions.length, 0);
  await request('alex', {action: 'heartbeat', session: open}, 404);

  const short = crypto.randomUUID();
  await request('alex', {...start, group: null, session: short, remaining: 1000, elapsed: 0});
  now += 1000;
  assert.equal((await request('bea')).sessions.length, 0);
  console.log('PASS Signed-in study lobby, idempotent membership, alias-only presence, group isolation, heartbeats and expiry');
} finally {
  Date.now = realNow;
  database.close();
}
