const assignableRoles = ['student', 'manager', 'tutor'];
const emailKey = value => typeof value === 'string' ? value.trim().toLowerCase() : '';
const configuredAdmin = env => emailKey(env.STUDDE_ADMIN_EMAIL);
const canReviewTutors = role => role === 'admin' || role === 'manager';

async function studdeRole(env, request, profile) {
  const email = accountEmail(request);
  const user = studentId(request);
  if (!email || !user) return null;
  if (email === configuredAdmin(env)) return 'admin';

  const assignment = await env.DB.prepare('SELECT role FROM studde_roles WHERE email = ?').bind(email).first();
  if (assignment) return assignment.role;
  if (email === emailKey(env.TUTOR_REVIEWER_EMAIL)) return 'manager';
  const application = profile === undefined ? await applicationFor(env, user) : profile;
  return application?.status === 'approved' && !application.removed_at ? 'tutor' : 'student';
}

async function accountApi(request, env, url) {
  const email = accountEmail(request);
  if (!studentId(request) || !email) return failure(401, 'Sign in with your email to use Studde.');
  if (!env.DB) return failure(503, 'Account settings are temporarily unavailable.');
  const role = await studdeRole(env, request);
  if (request.method === 'GET' && url.pathname === '/api/account') {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(studentId(request)));
    const plannerId = Array.from(new Uint8Array(digest, 0, 16), byte => byte.toString(16).padStart(2, '0')).join('');
    return json({email, role, plannerId});
  }
  if (url.pathname !== '/api/account/roles') return failure(404, 'This account page does not exist.');
  if (role !== 'admin') return failure(403, 'Only the Studde admin can manage account roles.');
  if (request.method === 'GET') {
    const rows = await env.DB.prepare(
      "SELECT email, role FROM studde_roles WHERE email != ? UNION ALL " +
      "SELECT DISTINCT a.account_email AS email, 'tutor' AS role FROM tutor_applications a " +
      "WHERE a.status = 'approved' AND a.removed_at IS NULL AND a.account_email NOT IN (?, ?) AND NOT EXISTS (" +
      "SELECT 1 FROM studde_roles r WHERE r.email = a.account_email) ORDER BY email"
    ).bind(configuredAdmin(env), configuredAdmin(env), emailKey(env.TUTOR_REVIEWER_EMAIL)).all();
    return json({assignments: rows.results});
  }
  if (request.method !== 'POST') return failure(405, 'Choose an account action.');
  if (!isSameOriginJson(request, url)) return failure(403, 'Open Account in Studde to continue.');

  const data = await request.json().catch(() => null);
  const target = emailKey(data?.email);
  if (target.length > 254 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/u.test(target) || !assignableRoles.includes(data?.role)) {
    return failure(400, 'Enter an email and choose Student, Manager, or Tutor.');
  }
  if (target === configuredAdmin(env)) return failure(409, 'The configured Admin account keeps its Admin role.');
  await env.DB.prepare(
    'INSERT INTO studde_roles (email, role, updated_at) VALUES (?, ?, ?) ' +
    'ON CONFLICT(email) DO UPDATE SET role = excluded.role, updated_at = excluded.updated_at'
  ).bind(target, data.role, Date.now()).run();
  return json({email: target, role: data.role});
}
