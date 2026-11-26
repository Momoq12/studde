const applicationFor = (env, user) =>
  env.DB.prepare('SELECT * FROM tutor_applications WHERE user_id = ?').bind(user).first();

function projectApplication(profile) {
  if (!profile) return null;
  const {id, name, subject, bio, amount, minutes, status} = profile;
  return {id, name, subject, bio, amount, minutes, status: profile.removed_at ? 'removed' : status};
}

async function readApplication(env, request, user) {
  const profile = await applicationFor(env, user);
  const role = await studdeRole(env, request, profile);
  const reviewer = canReviewTutors(role);
  const canRemove = role === 'admin';
  const canTeach = profile?.status === 'approved' && !profile.removed_at && Boolean(role) && role !== 'student';
  const [slots, reviews, managed] = await Promise.all([
    canTeach ? env.DB.prepare('SELECT id, starts_at FROM tutor_availability WHERE tutor_id = ? AND withdrawn_at IS NULL AND starts_at >= ? ORDER BY starts_at LIMIT 100')
      .bind(profile.id, Date.now()).all() : {results: []},
    reviewer ? env.DB.prepare("SELECT id, name, subject, bio, amount, minutes, status FROM tutor_applications WHERE status = 'submitted' ORDER BY updated_at LIMIT 100")
      .all() : {results: []},
    canRemove ? env.DB.prepare("SELECT id, name, subject FROM tutor_applications WHERE status = 'approved' AND removed_at IS NULL ORDER BY name COLLATE NOCASE, id")
      .all() : {results: []}
  ]);
  return json({
    profile: projectApplication(profile),
    slots: slots.results.map(row => ({id: row.id, startsAt: row.starts_at})),
    reviews: reviews.results.map(projectApplication),
    managed: managed.results,
    reviewer,
    canRemove,
    canTeach
  });
}

async function submitApplication(env, request, user, data) {
  const name = typeof data.name === 'string' && data.name.trim();
  const subject = typeof data.subject === 'string' && data.subject.trim();
  const bio = typeof data.bio === 'string' && data.bio.trim();
  const {amount, minutes} = data;
  if (!name || name.length > 75 || !subject || subject.length > 65 || !bio || bio.length > 500 ||
    !Number.isSafeInteger(amount) || amount < 1000 || amount > 10000000 || ![30, 45, 60, 90].includes(minutes)) {
    return failure(400, 'Enter your display name, subject, tutoring description, and a rate between NPR 10 and NPR 100,000.');
  }
  const email = accountEmail(request);
  if (!email) return failure(401, 'Sign in with your Studde account before applying.');
  const result = await env.DB.prepare(
    "INSERT INTO tutor_applications (id, user_id, account_email, name, subject, bio, amount, minutes, status, updated_at) " +
    "VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'submitted', ?) " +
    "ON CONFLICT(user_id) DO UPDATE SET account_email = excluded.account_email, name = excluded.name, subject = excluded.subject, " +
    "bio = excluded.bio, amount = excluded.amount, minutes = excluded.minutes, status = 'submitted', updated_at = excluded.updated_at, removed_at = NULL " +
    "WHERE tutor_applications.status != 'approved' OR tutor_applications.removed_at IS NOT NULL"
  ).bind('tutor-' + crypto.randomUUID(), user, email, name, subject, bio, amount, minutes, Date.now()).run();
  if (!result.meta.changes) return failure(409, 'Your tutor profile is already approved.');
  return readApplication(env, request, user);
}

async function removeTutor(env, request, user, data) {
  if (await studdeRole(env, request) !== 'admin') return failure(403, 'Only the Studde admin can remove a tutor.');
  if (typeof data.id !== 'string' || !data.id) return failure(400, 'Choose a tutor to remove.');
  const now = Date.now();
  const [, , removed] = await env.DB.batch([
    env.DB.prepare(
      "UPDATE tutor_availability SET withdrawn_at = ? WHERE tutor_id = ? AND withdrawn_at IS NULL AND EXISTS (" +
      "SELECT 1 FROM tutor_applications WHERE id = tutor_availability.tutor_id AND status = 'approved' AND removed_at IS NULL)"
    ).bind(now, data.id),
    env.DB.prepare(
      "UPDATE studde_roles SET role = 'student', updated_at = ? WHERE role = 'tutor' AND email != ? AND email = (" +
      "SELECT account_email FROM tutor_applications WHERE id = ? AND status = 'approved' AND removed_at IS NULL) AND NOT EXISTS (" +
      "SELECT 1 FROM tutor_applications WHERE id != ? AND account_email = studde_roles.email AND status = 'approved' AND removed_at IS NULL)"
    ).bind(now, configuredAdmin(env), data.id, data.id),
    env.DB.prepare("UPDATE tutor_applications SET removed_at = ?, updated_at = ? WHERE id = ? AND status = 'approved' AND removed_at IS NULL")
      .bind(now, now, data.id)
  ]);
  if (!removed.meta.changes) return failure(409, 'This tutor is already removed or no longer approved.');
  return readApplication(env, request, user);
}

async function changeAvailability(env, request, user, data, removing) {
  const profile = await applicationFor(env, user);
  if (profile?.status !== 'approved' || profile.removed_at) return failure(403, 'Tutors can manage availability once their profile is approved.');
  const role = await studdeRole(env, request, profile);
  if (!role || role === 'student') return failure(403, 'This account needs Tutor access to manage availability.');
  const now = Date.now();
  if (removing) {
    if (typeof data.id !== 'string') return failure(400, 'Choose a time to remove.');
    const result = await env.DB.prepare(
      "DELETE FROM tutor_availability WHERE id = ? AND tutor_id = ? AND withdrawn_at IS NULL AND starts_at >= ? AND EXISTS (" +
      "SELECT 1 FROM tutor_applications a WHERE a.id = tutor_availability.tutor_id AND a.status = 'approved' AND a.removed_at IS NULL) AND NOT EXISTS (" +
      "SELECT 1 FROM tutor_bookings WHERE tutor_id = ? AND starts_at = tutor_availability.starts_at AND mode = 'live' AND status IN ('pending', 'confirmed'))"
    ).bind(data.id, profile.id, now, profile.id).run();
    if (!result.meta.changes) return failure(409, 'That time has a booking or is no longer available to remove.');
    return readApplication(env, request, user);
  }
  const {startsAt} = data;
  let link;
  try {
    link = typeof data.meetingUrl === 'string' && data.meetingUrl.length <= 500 && secureLink(data.meetingUrl);
  } catch {}
  if (!link || !Number.isSafeInteger(startsAt) || startsAt < now + leadTime || startsAt > now + 90 * 86400000) {
    return failure(400, 'Choose a time between two hours and 90 days from now, and add a valid HTTPS meeting link.');
  }
  const result = await env.DB.prepare(
    "INSERT INTO tutor_availability (id, tutor_id, starts_at, meeting_url) SELECT ?, ?, ?, ? WHERE EXISTS (" +
    "SELECT 1 FROM tutor_applications WHERE id = ? AND status = 'approved' AND removed_at IS NULL) AND NOT EXISTS (" +
    "SELECT 1 FROM tutor_availability WHERE tutor_id = ? AND withdrawn_at IS NULL AND starts_at < ? AND starts_at > ?)" +
    " AND (SELECT COUNT(*) FROM tutor_availability WHERE tutor_id = ? AND withdrawn_at IS NULL AND starts_at > ?) < 100 " +
    "ON CONFLICT(tutor_id, starts_at) DO UPDATE SET meeting_url = excluded.meeting_url, withdrawn_at = NULL " +
    "WHERE tutor_availability.withdrawn_at IS NOT NULL"
  ).bind(crypto.randomUUID(), profile.id, startsAt, link, profile.id, profile.id, startsAt + profile.minutes * 60000,
    startsAt - profile.minutes * 60000, profile.id, now).run();
  if (!result.meta.changes) return failure(409, 'That time overlaps an existing session, or your schedule has reached 100 times.');
  return readApplication(env, request, user);
}

async function applicationApi(env, request, path, user, data) {
  if (request.method === 'GET' && path === '/api/tutors/application') return readApplication(env, request, user);
  if (request.method !== 'POST') return failure(404, 'This tutor page does not exist.');
  if (path === '/api/tutors/application') return submitApplication(env, request, user, data);
  if (path === '/api/tutors/application/availability') return changeAvailability(env, request, user, data, false);
  if (path === '/api/tutors/application/remove-slot') return changeAvailability(env, request, user, data, true);
  if (path === '/api/tutors/application/remove-tutor') return removeTutor(env, request, user, data);
  if (path === '/api/tutors/application/review') {
    if (!canReviewTutors(await studdeRole(env, request))) return failure(403, 'Only a Studde Manager or Admin can review profiles.');
    if (typeof data.id !== 'string' || !['approved', 'declined'].includes(data.status)) return failure(400, 'Choose a review decision.');
    const now = Date.now();
    const decision = env.DB.prepare("UPDATE tutor_applications SET status = ?, updated_at = ? WHERE id = ? AND status = 'submitted'")
      .bind(data.status, now, data.id);
    let result;
    if (data.status === 'approved') {
      const promote = env.DB.prepare(
        "INSERT INTO studde_roles (email, role, updated_at) " +
        "SELECT account_email, 'tutor', ? FROM tutor_applications WHERE id = ? AND status = 'submitted' " +
        "AND account_email != ? AND (account_email != ? OR EXISTS (" +
        "SELECT 1 FROM studde_roles r WHERE r.email = tutor_applications.account_email)) " +
        "ON CONFLICT(email) DO UPDATE SET role = excluded.role, updated_at = excluded.updated_at " +
        "WHERE studde_roles.role = 'student'"
      ).bind(now, data.id, configuredAdmin(env), emailKey(env.TUTOR_REVIEWER_EMAIL));
      [, result] = await env.DB.batch([promote, decision]);
    } else {
      result = await decision.run();
    }
    if (!result.meta.changes) return failure(409, 'This application was already reviewed.');
    return readApplication(env, request, user);
  }
  return failure(404, 'This tutor page does not exist.');
}

async function approvedTutors(env, now) {
  const rows = await env.DB.prepare(
    "SELECT a.id, a.account_email, a.name, a.subject, a.bio, a.amount, a.minutes, v.id AS slot_id, v.starts_at, v.meeting_url " +
    "FROM tutor_applications a LEFT JOIN tutor_availability v ON a.id = v.tutor_id AND v.withdrawn_at IS NULL AND v.starts_at >= ? " +
    "WHERE a.status = 'approved' AND a.removed_at IS NULL AND NOT EXISTS (" +
    "SELECT 1 FROM studde_roles r WHERE r.email = a.account_email AND r.role = 'student') " +
    "ORDER BY a.name COLLATE NOCASE, a.id, v.starts_at"
  ).bind(now + leadTime).all();
  const tutors = new Map();
  for (const row of rows.results) {
    if (!tutors.has(row.id)) tutors.set(row.id, {
      id: row.id, accountEmail: row.account_email, name: row.name, subject: row.subject,
      bio: row.bio, amount: row.amount, minutes: row.minutes, slots: []
    });
    if (row.slot_id) tutors.get(row.id).slots.push({
      availabilityId: row.slot_id, startsAt: row.starts_at, meetingLabel: 'Online tutoring session', meetingUrl: row.meeting_url
    });
  }
  return [...tutors.values()];
}
