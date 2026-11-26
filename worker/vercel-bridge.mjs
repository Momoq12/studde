async function vercelBridge(request, env, url, worker) {
  const secret = env.STUDDE_BRIDGE_KEY;
  const vercel = env.STUDDE_VERCEL_ORIGIN;
  if (!secret || !vercel) return failure(404, 'Page not found.');

  if (url.pathname === '/vercel-auth/start' && request.method === 'GET') {
    const challenge = await bridgeOpen(secret, 'studde-challenge', url.searchParams.get('challenge'));
    if (!challenge) return failure(400, 'This sign-in link expired. Start again in Studde.');
    const id = studentId(request);
    const email = accountEmail(request);
    if (!id || !email) {
      return bridgeRedirect('/signin-with-chatgpt?return_to=' + encodeURIComponent(url.pathname + url.search));
    }
    await rememberLegacyIdentity(env.DB, email, id);
    const ticket = await bridgeSeal(secret, 'studde-ticket', {id, email, state: challenge.state}, 60);
    return bridgeRedirect(vercel + '/vercel-auth/callback?ticket=' + encodeURIComponent(ticket));
  }

  if (url.pathname !== '/vercel-auth/api' || request.method !== 'POST') return failure(404, 'Page not found.');
  const call = await bridgeOpen(secret, 'studde-api', request.headers.get('x-studde-request'));
  if (!call?.id || !call.email) return failure(401, 'Sign in to continue.');
  const target = new URL(call.path, origin);
  if (target.origin !== origin || !bridgeRoute(target.pathname, call.method)) return failure(404, 'Page not found.');

  const email = emailKey(call.email);
  let id = call.id;
  if (call.identity === 'email') {
    const legacy = await env.DB.prepare('SELECT user_id FROM studde_email_identity WHERE email = ?').bind(email).first();
    id = legacy?.user_id ?? id;
  } else if (target.pathname === '/api/account' && call.method === 'GET') {
    await rememberLegacyIdentity(env.DB, email, id);
  }
  const headers = new Headers({'oai-authenticated-user-id': id, 'oai-authenticated-user-email': email});
  let body;
  if (call.method === 'POST') {
    body = await request.text();
    if (await bridgeDigest(body) !== call.digest) return failure(400, 'Invalid request body.');
    headers.set('origin', origin);
    headers.set('content-type', 'application/json');
  }
  const demoEnv = {...env};
  if (demoEnv.ESEWA_MODE === 'live') delete demoEnv.ESEWA_MODE;
  if (demoEnv.KHALTI_MODE === 'live') delete demoEnv.KHALTI_MODE;
  return worker.fetch(new Request(target, {method: call.method, headers, body}), demoEnv);
}

async function rememberLegacyIdentity(db, email, id) {
  if (!db?.prepare) return;
  await db.prepare('INSERT INTO studde_email_identity (email, user_id) VALUES (?, ?) ON CONFLICT DO NOTHING')
    .bind(email, id).run();
}
