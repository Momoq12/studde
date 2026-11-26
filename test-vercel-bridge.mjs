import assert from 'node:assert/strict';
import {createStuddeHandler} from './api/studde.mjs';
import {bridgeNonce, bridgeOpen, bridgeSeal} from './shared/sites-bridge.mjs';
import worker from './dist/server/index.js';

const site = 'https://studyframe-planner.bhattaraiyojan75.chatgpt.site';
const vercel = 'https://studde.example.com';
const identities = new Map();
const env = {
  STUDDE_SITES_ORIGIN: site,
  STUDDE_VERCEL_ORIGIN: vercel,
  STUDDE_BRIDGE_KEY: bridgeNonce(),
  STUDDE_SITES_SERVICE_TOKEN: 'local-test-value',
  STUDDE_ADMIN_EMAIL: 'admin@example.com',
  AUTHSTUDD_DESCOPE_PROJECT_ID: 'local-descope-project',
  DB: {prepare: sql => ({bind: (email, id) => ({
    run: async () => {
      assert.match(sql, /INSERT INTO studde_email_identity/);
      if (!identities.has(email)) identities.set(email, id);
    },
    first: async () => {
      if (sql.includes('studde_email_identity')) return {user_id: identities.get(email)};
      return null;
    }
  })})}
};
const email = env.STUDDE_ADMIN_EMAIL;
const id = 'test-owner';
const owner = new Headers({'oai-authenticated-user-id': id, 'oai-authenticated-user-email': email});
let calls = 0;
let codeIssued = false;
const handle = createStuddeHandler(env, (url, init) => {
  if (url.startsWith('https://api.descope.com/')) {
    assert.equal(new Headers(init.headers).get('authorization'), 'Bearer local-descope-project');
    const {loginId, code} = JSON.parse(init.body);
    assert.equal(loginId, email);
    if (url.endsWith('/signup-in/email')) {
      codeIssued = true;
      return Response.json({});
    }
    assert.match(url, /verify\/email$/);
    if (!codeIssued || code !== '352413') return Response.json({}, {status: 400});
    codeIssued = false;
    return Response.json({sessionJwt: 'provider-session', user: {test: false, verifiedEmail: true, email, userId: 'new-id'}});
  }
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
assert.match(sessionCookies[0], /; Max-Age=2592000; Secure; HttpOnly; SameSite=Lax$/);
const session = sessionCookies[0].split(';')[0];
const account = await go('/api/studde?studde_route=/api/account', {headers: {cookie: session}});
assert.equal(account.status, 200);
const legacyAccount = await account.json();
assert.equal(legacyAccount.role, 'admin');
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

assert.equal((await (await go('/api/login')).json()).available, true);
const auth = (action, address, code, proof, source = vercel) => go('/api/login', {
  method: 'POST', headers: {origin: source, 'content-type': 'application/json', cookie: proof ?? ''},
  body: JSON.stringify({action, email: address, code})
});
assert.equal((await auth('send', email, null, '', site)).status, 403);
assert.equal((await auth('verify', email, '352413')).status, 400);
const sent = await auth('send', email.toUpperCase());
assert.equal(sent.status, 200);
assert.deepEqual(await sent.json(), {sent: true});
const proof = sent.headers.getSetCookie()[0].split(';')[0];
assert.match(sent.headers.getSetCookie()[0], /; Max-Age=300;/);
assert.equal((await auth('send', email, null, proof)).status, 429);
assert.equal((await auth('verify', 'someone@example.test', '352413', proof)).status, 400);
assert.equal((await auth('verify', email, '123456', proof)).status, 401);
const verified = await auth('verify', email, '352413', proof);
assert.equal(verified.status, 200);
assert.match(verified.headers.getSetCookie()[0], /; Max-Age=2592000; Secure; HttpOnly; SameSite=Lax$/);
const newSession = verified.headers.getSetCookie()[0].split(';')[0];
const signedIn = await go('/api/account', {headers: {cookie: newSession}});
assert.deepEqual(await signedIn.json(), legacyAccount);
assert.equal((await auth('verify', email, '352413', proof)).status, 401);

const realNow = Date.now;
const issuedAt = realNow();
try {
  Date.now = () => issuedAt + 24 * 60 * 60 * 1000;
  assert.equal((await go('/api/account', {headers: {cookie: newSession}})).status, 200);
  Date.now = () => issuedAt + 30 * 24 * 60 * 60 * 1000;
  assert.equal((await go('/api/account', {headers: {cookie: newSession}})).status, 401);
} finally {
  Date.now = realNow;
}

console.log('PASS Email OTP, persistent sign-in, session expiry, request authorization, and sign-out');
