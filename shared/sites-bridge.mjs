const bridgeEncoder = new TextEncoder();
const bridgeDecoder = new TextDecoder();

function bridgeBase64(bytes) {
  let value = '';
  for (const byte of bytes) value += String.fromCharCode(byte);
  return btoa(value).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

function bridgeBytes(value) {
  return Uint8Array.from(atob(value.replaceAll('-', '+').replaceAll('_', '/')), byte => byte.charCodeAt(0));
}

export function bridgeNonce() {
  return bridgeBase64(crypto.getRandomValues(new Uint8Array(32)));
}

function bridgeKey(secret, usage) {
  return crypto.subtle.importKey('raw', bridgeBytes(secret), 'AES-GCM', false, [usage]);
}

export async function bridgeSeal(secret, kind, claims, seconds) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await bridgeKey(secret, 'encrypt');
  const data = bridgeEncoder.encode(JSON.stringify({...claims, expiresAt: Date.now() + seconds * 1000}));
  const cipher = await crypto.subtle.encrypt({name: 'AES-GCM', iv, additionalData: bridgeEncoder.encode(kind)}, key, data);
  return bridgeBase64(iv) + '.' + bridgeBase64(new Uint8Array(cipher));
}

export async function bridgeOpen(secret, kind, value) {
  if (!/^[\w-]{16}\.[\w-]{22,6000}$/.test(value ?? '')) return null;
  try {
    const [iv, cipher] = value.split('.').map(bridgeBytes);
    const key = await bridgeKey(secret, 'decrypt');
    const data = await crypto.subtle.decrypt({name: 'AES-GCM', iv, additionalData: bridgeEncoder.encode(kind)}, key, cipher);
    const claims = JSON.parse(bridgeDecoder.decode(data));
    return claims.expiresAt > Date.now() ? claims : null;
  } catch {
    return null;
  }
}

export async function bridgeDigest(text) {
  const digest = await crypto.subtle.digest('SHA-256', bridgeEncoder.encode(text));
  return bridgeBase64(new Uint8Array(digest));
}

export function bridgeRoute(path, method) {
  if (path === '/tutor-payment/esewa/start') return method === 'GET';
  if (path === '/api/ranked' || path === '/api/study-community') return method === 'GET' || method === 'POST';
  return (method === 'GET' || method === 'POST') && /^\/api\/(account|tutors)(\/[a-z-]+)*$/.test(path);
}

export function bridgeRedirect(location, cookies = []) {
  const headers = new Headers({location, 'cache-control': 'no-store', 'referrer-policy': 'no-referrer'});
  for (const cookie of cookies) headers.append('set-cookie', cookie);
  return new Response(null, {status: 303, headers});
}
