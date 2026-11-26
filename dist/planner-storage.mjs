const legacyKey = 'studyframe-planner-v1';
export const plannerSessionKey = 'studyframe-active-planner';
const scopedKey = id => legacyKey + ':' + id;
const validScope = key => key === legacyKey || /^studyframe-planner-v1:[a-f0-9]{32}$/.test(key ?? '');

export async function openPlannerStorage(storage = localStorage, request = fetch) {
  let response;
  try {
    response = await request('/api/account', {cache: 'no-store', redirect: 'manual', signal: AbortSignal.timeout(5000)});
  } catch {
    try {
      const scope = storage.getItem(plannerSessionKey);
      return validScope(scope) ? scope : null;
    } catch {
      return null;
    }
  }
  const account = response.ok ? await response.json().catch(() => null) : null;
  const scope = /^[a-f0-9]{32}$/.test(account?.plannerId ?? '') ? scopedKey(account.plannerId) :
    response.status === 404 ? legacyKey : null;
  try {
    if (!scope) {
      storage.removeItem(plannerSessionKey);
      return null;
    }
    if (account?.role === 'admin' && storage.getItem(scope) === null) {
      const prior = storage.getItem(legacyKey);
      if (prior !== null) {
        storage.setItem(scope, prior);
        storage.removeItem(legacyKey);
      }
    }
    storage.setItem(plannerSessionKey, scope);
  } catch {
    // Returning the scope keeps this account separate when storage is unavailable.
  }
  return scope;
}
