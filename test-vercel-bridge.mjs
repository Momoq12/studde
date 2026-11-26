import assert from 'node:assert/strict';
import {createStuddeHandler} from './api/studde.mjs';
import {bridgeNonce, bridgeOpen, bridgeSeal} from './shared/sites-bridge.mjs';
import worker from './dist/server/index.js';

const site = 'https://studyframe-planner.bhattaraiyojan75.chatgpt.site';
const vercel = 'https://studde.example.com';
const env = {
  STUDDE_SITES_ORIGIN: site,
  STUDDE_VERCEL_ORIGIN: vercel,
  STUDDE_BRIDGE_KEY: bridgeNonce(),
  STUDDE_SITES_SERVICE_TOKEN: 'local-test-value',
  STUDDE_ADMIN_EMAIL: 'admin@example.com',
  DB: {}
};
const email = env.STUDDE_ADMIN_EMAIL;
const id = 'test-owner';
const owner = new Headers({'oai-authenticated-user-id': id, 'oai-authenticated-user-email': email});
let calls = 0;
const handle = createStuddeHandler(env, (url, init) => {
  assert.equal(url, site + '/vercel-auth/api');
  assert.equal(init.redirect, 'error');
  const headers = new Headers(init.headers);
  assert.equal(headers.get('oai-sites-authorization'), 'Bearer ' + env.STUDDE_SITES_SERVICE_TOKEN);
  headers.delete('oai-sites-authorization');
  calls += 1;
  return worker.fetch(new Request(url, {...init, headers}), env);
});
const go = (path, options) => handle(new Request(vercel + path, options));

assert.equal((await go('/api/account', {headers: owner})).status, 401);
assert.equal((await go('/api/ranked', {headers: owner})).status, 401);
assert.equal(calls, 0);
assert.equal((await worker.fetch(new Request(site + '/vercel-auth/api', {method: 'POST', headers: owner}), env)).status, 401);
assert.equal((await handle(new Request('https://preview.example.com/api/account'))).status, 401);

const start = await go('/signin-with-chatgpt');
assert.equal(start.status, 303);
const challengeUrl = new URL(start.headers.get('location'));
assert.equal(challengeUrl.origin, site);
const stateHeader = start.headers.get('set-cookie');
assert.match(stateHeader, /Secure; HttpOnly; SameSite=Lax/);
const state = stateHeader.split(';')[0];
const ticket = await worker.fetch(new Request(challengeUrl, {headers: owner}), env);
assert.equal(ticket.status, 303);
const callback = new URL(ticket.headers.get('location'));
assert.equal(callback.origin, vercel);
assert.equal((await handle(new Request(callback))).status, 400);
const signIn = await handle(new Request(callback, {headers: {cookie: state}}));
assert.equal(signIn.status, 303);
const sessionCookies = signIn.headers.getSetCookie();
assert.equal(sessionCookies.length, 2);
const session = sessionCookies[0].split(';')[0];
const account = await go('/api/studde?studde_route=/api/account', {headers: {cookie: session}});
assert.equal(account.status, 200);
assert.equal((await account.json()).role, 'admin');
assert.equal(account.headers.get('cache-control'), 'private, no-store');
assert.equal(calls, 1);

const csrf = await go('/api/account/roles', {method: 'POST', headers: {cookie: session, 'content-type': 'application/json', origin: site}, body: '{}'});
assert.equal(csrf.status, 403);
assert.equal(calls, 1);
const badRole = await go('/api/account/roles', {method: 'POST', headers: {cookie: session, 'content-type': 'application/json', origin: vercel}, body: '{}'});
assert.equal(badRole.status, 400);
assert.equal(calls, 2);
const ranked = await go('/api/studde?studde_route=/api/ranked', {headers: {cookie: session}});
assert.equal(ranked.status, 503);
assert.equal((await ranked.json()).error, 'Ranked lobby couldn’t load. Try again shortly.');
assert.equal(calls, 3);
const signOut = await go('/signout-with-chatgpt', {headers: {cookie: session}});
assert.match(signOut.headers.getSetCookie()[0], /Max-Age=0/);
assert.equal(await bridgeOpen(env.STUDDE_BRIDGE_KEY, 'studde-session', callback.searchParams.get('ticket')), null);
const expired = await bridgeSeal(env.STUDDE_BRIDGE_KEY, 'studde-session', {id, email}, -1);
assert.equal((await go('/api/account', {headers: {cookie: '__Host-studde-session=' + expired}})).status, 401);

console.log('PASS Vercel sign-in, account forwarding, request authorization, and sign-out');
