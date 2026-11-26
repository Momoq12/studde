import {bridgeDigest, bridgeNonce, bridgeOpen, bridgeRedirect, bridgeRoute, bridgeSeal} from '../shared/sites-bridge.mjs';

const stateCookie = '__Host-studde-state';
const sessionCookie = '__Host-studde-session';
const sessionSeconds = 2 * 60 * 60;
const maxBodyBytes = 32 * 1024;
const privateHeaders = {'cache-control': 'private, no-store', 'referrer-policy': 'no-referrer', 'x-content-type-options': 'nosniff'};

const failure = (status, error) => Response.json({error}, {status, headers: privateHeaders});
const cookie = (name, value, seconds) => name + '=' + value + '; Path=/; Max-Age=' + seconds + '; Secure; HttpOnly; SameSite=Lax';

function cookieValue(request, name) {
  const entry = request.headers.get('cookie')?.split(';').find(value => value.trimStart().startsWith(name + '='));
  return entry?.trim().slice(name.length + 1) ?? '';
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
        id: user.id, email: user.email, method: request.method, path: path + url.search,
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
