import {bridgeDigest, bridgeNonce, bridgeOpen, bridgeRedirect, bridgeRoute, bridgeSeal} from '../shared/sites-bridge.mjs';

const stateCookie = '__Host-studde-state';
const sessionCookie = '__Host-studde-session';
const loginCookie = '__Host-studde-email';
const sessionSeconds = 30 * 24 * 60 * 60;
const loginSeconds = 5 * 60;
const maxBodyBytes = 32 * 1024;
const privateHeaders = {'cache-control': 'private, no-store', 'referrer-policy': 'no-referrer', 'x-content-type-options': 'nosniff'};

const failure = (status, error) => Response.json({error}, {status, headers: privateHeaders});
const cookie = (name, value, seconds) => name + '=' + value + '; Path=/; Max-Age=' + seconds + '; Secure; HttpOnly; SameSite=Lax';

function cookieValue(request, name) {
  const entry = request.headers.get('cookie')?.split(';').find(value => value.trimStart().startsWith(name + '='));
  return entry?.trim().slice(name.length + 1) ?? '';
}

const emailKey = value => typeof value === 'string' ? value.trim().toLowerCase() : '';
const validEmail = email => email.length <= 254 && /^[^@\s]+@[^@\s]+\.[^@\s]+$/u.test(email);

function loginJson(data, ...cookies) {
  const headers = new Headers(privateHeaders);
  for (const value of cookies) headers.append('set-cookie', value);
  return Response.json(data, {headers});
}

async function emailLogin(request, env, send, secret) {
  const project = env.AUTHSTUDD_DESCOPE_PROJECT_ID || env.DESCOPE_PROJECT_ID || env.NEXT_PUBLIC_DESCOPE_PROJECT_ID;
  const endpoint = (env.NEXT_PUBLIC_AUTHSTUDD_DESCOPE_BASE_URL || 'https://api.descope.com').replace(/\/$/, '');
  if (request.method === 'GET') return loginJson({available: Boolean(project)});
  if (request.method !== 'POST') return failure(405, 'Choose a sign-in action.');
  if (!project) return failure(503, 'Email sign-in is temporarily unavailable.');
  if (!/^https:\/\/(?:[a-z0-9-]+\.)+descope\.com$/.test(endpoint)) return failure(503, 'Email sign-in is temporarily unavailable.');
  if (request.headers.get('origin') !== env.STUDDE_VERCEL_ORIGIN || request.headers.get('content-type')?.split(';')[0] !== 'application/json') {
    return failure(403, 'Open Studde to sign in.');
  }
  const text = await readBody(request);
  if (text === null) return failure(413, 'This request is too large.');
  let input;
  try { input = JSON.parse(text); } catch { return failure(400, 'Enter an email address.'); }
  const loginId = emailKey(input?.email);
  if (!validEmail(loginId)) return failure(400, 'Enter a valid email address.');
  const pending = await bridgeOpen(secret, 'studde-email-challenge', cookieValue(request, loginCookie));
  const call = (path, body) => send(endpoint + '/v1/auth/otp/' + path + '/email', {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10000),
    headers: {authorization: 'Bearer ' + project, 'content-type': 'application/json'},
    body: JSON.stringify(body)
  });

  if (input.action === 'send') {
    if (pending?.email === loginId && Date.now() - pending.sentAt < 60_000) {
      return failure(429, 'Wait a minute before requesting another code.');
    }
    const response = await call('signup-in', {loginId});
    if (response.status === 429) return failure(429, 'Too many code requests. Try again later.');
    if (!response.ok) return failure(502, 'Studde couldn’t send the code. Try again shortly.');
    const proof = await bridgeSeal(secret, 'studde-email-challenge', {email: loginId, sentAt: Date.now()}, loginSeconds);
    return loginJson({sent: true}, cookie(loginCookie, proof, loginSeconds));
  }

  if (input.action !== 'verify' || typeof input.code !== 'string' || !/^\d{6}$/.test(input.code)) return failure(400, 'Enter the six-digit code from your email.');
  if (pending?.email !== loginId) return failure(400, 'Request a fresh code for this email address.');
  const response = await call('verify', {loginId, code: input.code});
  if (response.status === 429) return failure(429, 'Too many attempts. Try again later.');
  if (!response.ok) return failure(response.status >= 500 ? 502 : 401, 'The code could not be verified. Check it or request a new one.');
  const data = await response.json();
  const user = data.user;
  if (!data.sessionJwt || user?.test === true || user?.verifiedEmail !== true || emailKey(user.email) !== loginId ||
      typeof user.userId !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(user.userId)) {
    return failure(401, 'The email address could not be verified.');
  }
  const session = await bridgeSeal(secret, 'studde-session', {id: 'email:' + user.userId, email: loginId, identity: 'email'}, sessionSeconds);
  return loginJson({signedIn: true}, cookie(sessionCookie, session, sessionSeconds), cookie(loginCookie, '', 0));
}

async function readBody(request) {
  if (!request.body) return '';
  const input = request.body.getReader();
  const decoder = new TextDecoder();
  let text = '';
  let size = 0;
  try {
    for (;;) {
      const {done, value} = await input.read();
      if (done) return text + decoder.decode();
      size += value.byteLength;
      if (size > maxBodyBytes) {
        await input.cancel();
        return null;
      }
      text += decoder.decode(value, {stream: true});
    }
  } finally {
    input.releaseLock();
  }
}

export function createStuddeHandler(env, send = fetch) {
  const {STUDDE_BRIDGE_KEY: secret, STUDDE_SITES_ORIGIN: sites, STUDDE_VERCEL_ORIGIN: vercel, STUDDE_SITES_SERVICE_TOKEN: serviceToken} = env;
  return async function handle(request) {
    try {
      if (!secret || !sites || !vercel || !serviceToken) return failure(503, 'Studde sign-in is temporarily unavailable.');
      const url = new URL(request.url);
      const path = url.pathname === '/api/studde' ? url.searchParams.get('studde_route') : url.pathname;
      url.searchParams.delete('studde_route');
      if (url.origin !== vercel) {
        if (path === '/signin-with-chatgpt' && request.method === 'GET') return bridgeRedirect(vercel + path);
        return failure(401, 'Sign in from the main Studde address.');
      }
      if (path === '/api/login') return await emailLogin(request, env, send, secret);

      if (request.method === 'GET' && path === '/signin-with-chatgpt') {
        const state = bridgeNonce();
        const challenge = await bridgeSeal(secret, 'studde-challenge', {state}, 300);
        return bridgeRedirect(sites + '/vercel-auth/start?challenge=' + encodeURIComponent(challenge), [cookie(stateCookie, state, 300)]);
      }
      if (request.method === 'GET' && path === '/vercel-auth/callback') {
        const ticket = await bridgeOpen(secret, 'studde-ticket', url.searchParams.get('ticket'));
        if (!ticket?.state || ticket.state !== cookieValue(request, stateCookie)) {
          return failure(400, 'This sign-in link expired. Start again from Studde.');
        }
        const session = await bridgeSeal(secret, 'studde-session', {id: ticket.id, email: ticket.email}, sessionSeconds);
        return bridgeRedirect('/#account', [cookie(sessionCookie, session, sessionSeconds), cookie(stateCookie, '', 0)]);
      }
      if (request.method === 'GET' && path === '/signout-with-chatgpt') {
        return bridgeRedirect('/#account', [cookie(sessionCookie, '', 0), cookie(stateCookie, '', 0)]);
      }
      if (!bridgeRoute(path, request.method)) return failure(404, 'Page not found.');
      const user = await bridgeOpen(secret, 'studde-session', cookieValue(request, sessionCookie));
      if (!user?.id || !user.email) return failure(401, 'Sign in with your email to use Studde.');

      let body;
      if (request.method === 'POST') {
        const contentType = request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase();
        if (request.headers.get('origin') !== vercel || contentType !== 'application/json') {
          return failure(403, 'Open this page in Studde to continue.');
        }
        body = await readBody(request);
        if (body === null) return failure(413, 'This request is too large.');
      }

      const token = await bridgeSeal(secret, 'studde-api', {
        id: user.id, email: user.email, identity: user.identity, method: request.method, path: path + url.search,
        digest: body === undefined ? undefined : await bridgeDigest(body)
      }, 30);
      const upstream = await send(sites + '/vercel-auth/api', {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(20000),
        headers: {'OAI-Sites-Authorization': 'Bearer ' + serviceToken, 'x-studde-request': token, 'content-type': 'application/json'},
        body
      });
      const headers = new Headers(privateHeaders);
      for (const name of ['content-type', 'content-security-policy']) {
        if (upstream.headers.has(name)) headers.set(name, upstream.headers.get(name));
      }
      return new Response(upstream.body, {status: upstream.status, headers});
    } catch {
      return failure(502, 'Studde couldn’t reach its account and booking service. Try again shortly.');
    }
  };
}

export default {fetch: createStuddeHandler(process.env)};
