const studyGroups = [
  {id: 'maths', name: 'Maths', description: 'Work through problems, proofs and practice sets.'},
  {id: 'science', name: 'Science', description: 'Study biology, chemistry, physics or computer science.'},
  {id: 'languages', name: 'Languages', description: 'Make time for reading, writing and vocabulary practice.'},
  {id: 'exam-prep', name: 'Exam prep', description: 'Settle in with past papers, flashcards or a revision plan.'},
  {id: 'general-study', name: 'General study', description: 'An open study group for any subject.'}
];
const studyPresenceWindow = 95_000;
const studyPresenceLimit = 24 * 60 * 60 * 1000;
const studySessionId = /^[a-f0-9-]{36}$/i;

async function studyCommunityState(db, user, now) {
  const groups = await db.prepare(
    'SELECT group_id, COUNT(*) AS member_count, MAX(user_id = ?) AS joined FROM study_group_members GROUP BY group_id'
  ).bind(user).all();
  const lookup = new Map(groups.results.map(row => [row.group_id, row]));
  const live = await db.prepare(
    'SELECT alias, group_id, started_at, user_id = ? AS own FROM study_presence ' +
    'WHERE seen_at > ? AND ends_at > ? ' +
    'AND (group_id IS NULL OR group_id IN (SELECT group_id FROM study_group_members WHERE user_id = ?)) ' +
    'ORDER BY started_at ASC, alias ASC LIMIT 101'
  ).bind(user, now - studyPresenceWindow, now, user).all();
  return {
    groups: studyGroups.map(group => ({
      ...group, joined: Boolean(lookup.get(group.id)?.joined), members: lookup.get(group.id)?.member_count ?? 0
    })),
    sessions: live.results.slice(0, 100).map(row => ({
      alias: row.alias, group: row.group_id, mine: Boolean(row.own),
      elapsedSeconds: Math.max(0, Math.floor((now - row.started_at) / 1000))
    })),
    hasMore: live.results.length > 100
  };
}

async function studyCommunityApi(request, env, url) {
  const user = studentId(request);
  if (!user || !accountEmail(request)) return failure(401, 'Sign in to open the study lobby.');
  const db = env.DB;
  if (!db) return failure(503, 'The study lobby is temporarily unavailable.');
  const now = Date.now();
  if (request.method === 'GET') return json(await studyCommunityState(db, user, now));
  if (request.method !== 'POST') return failure(405, 'Choose a study lobby action.');
  if (!isSameOriginJson(request, url)) return failure(403, 'Open the study lobby in Studde to continue.');

  const data = await request.json().catch(() => null);
  const group = data?.group;
  const action = data?.action;
  const knownGroup = studyGroups.some(item => item.id === group);
  if (action === 'join' || action === 'leave') {
    if (!knownGroup) return failure(400, 'Choose a study group from the directory.');
    if (action === 'join') {
      await db.prepare('INSERT INTO study_group_members (group_id, user_id) VALUES (?, ?) ON CONFLICT DO NOTHING')
        .bind(group, user).run();
    } else {
      await db.batch([
        db.prepare('DELETE FROM study_group_members WHERE group_id = ? AND user_id = ?').bind(group, user),
        db.prepare('DELETE FROM study_presence WHERE group_id = ? AND user_id = ?').bind(group, user)
      ]);
    }
    return json(await studyCommunityState(db, user, now));
  }

  const session = data?.session;
  if (typeof session !== 'string' || !studySessionId.test(session)) return failure(400, 'Choose a timer session to share.');
  if (action === 'start') {
    const remaining = data.remaining;
    const elapsed = data.elapsed;
    if (!Number.isSafeInteger(remaining) || remaining < 1 || remaining > studyPresenceLimit ||
        !Number.isSafeInteger(elapsed) || elapsed < 0 || elapsed + remaining > studyPresenceLimit ||
        (group !== null && !knownGroup)) return failure(400, 'This focus session can’t be shared.');
    const alias = 'Student ' + crypto.randomUUID().slice(0, 8).toUpperCase();
    const rows = await db.batch([
      db.prepare('DELETE FROM study_presence WHERE seen_at <= ? OR ends_at <= ?').bind(now - studyPresenceWindow, now),
      db.prepare(
        'INSERT INTO study_presence (user_id, session_id, alias, group_id, started_at, ends_at, seen_at) ' +
        'SELECT ?, ?, ?, ?, ?, ?, ? WHERE (? IS NULL OR EXISTS ' +
        '(SELECT 1 FROM study_group_members WHERE group_id = ? AND user_id = ?)) ' +
        'ON CONFLICT(user_id) DO UPDATE SET session_id = excluded.session_id, alias = excluded.alias, ' +
        'group_id = excluded.group_id, started_at = excluded.started_at, ends_at = excluded.ends_at, seen_at = excluded.seen_at ' +
        'WHERE study_presence.session_id != excluded.session_id RETURNING alias'
      ).bind(user, session, alias, group, now - elapsed, now + remaining, now, group, group, user)
    ]);
    const saved = rows[1].results?.[0] ?? await db.prepare(
      'SELECT alias FROM study_presence WHERE user_id = ? AND session_id = ?'
    ).bind(user, session).first();
    if (!saved) return failure(403, 'Join this study group before sharing a session there.');
    return json({alias: saved.alias});
  }
  if (action === 'heartbeat') {
    const active = await db.prepare(
      'UPDATE study_presence SET seen_at = ? WHERE user_id = ? AND session_id = ? AND ends_at > ? AND seen_at > ? RETURNING alias'
    ).bind(now, user, session, now, now - studyPresenceWindow).first();
    return active ? json({active: true}) : failure(404, 'This shared session has ended.');
  }
  if (action === 'stop') {
    await db.prepare('DELETE FROM study_presence WHERE user_id = ? AND session_id = ?').bind(user, session).run();
    return json({active: false});
  }
  return failure(400, 'Choose a study lobby action.');
}
