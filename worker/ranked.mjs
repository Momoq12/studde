const rankDayMs = 86400000;
const rankNepalOffset = 20700000;
const rankFaithStart = 2100;
const rankImmortalMinimum = 300;
const rankImmortalPlaces = 10;
const rankTiers = ['Iron', 'Bronze', 'Silver', 'Gold', 'Platinum', 'Diamond', 'Ruby', 'Faith'];
const rankDay = timestamp => Math.floor((timestamp + rankNepalOffset) / rankDayMs);

// Deduct 15, 16, 17, 18, 19, then 20 per missed day.
const rankMissedCost = days => `CASE WHEN ${days} <= 5 THEN 15 * ${days} + ${days} * (${days} - 1) / 2 ELSE 20 * ${days} - 15 END`;
const rankScoreQuery = `
  WITH parameters AS (
    SELECT CAST(? AS INTEGER) AS now, CAST(? AS INTEGER) AS today, ? AS viewer
  ), timed AS (
    SELECT user_id, started_at, MIN(deadline, COALESCE(stopped_at, now), now) AS ended_at
    FROM ranked_sessions CROSS JOIN parameters
  ), dated AS (
    SELECT user_id, started_at, ended_at,
      (started_at + ${rankNepalOffset}) / ${rankDayMs} AS start_day,
      (ended_at - 1 + ${rankNepalOffset}) / ${rankDayMs} AS end_day
    FROM timed WHERE ended_at > started_at
  ), pieces AS (
    SELECT user_id, start_day AS day,
      MIN(ended_at, (start_day + 1) * ${rankDayMs} - ${rankNepalOffset}) - started_at AS focus_ms
    FROM dated
    UNION ALL
    SELECT user_id, end_day AS day, ended_at - (end_day * ${rankDayMs} - ${rankNepalOffset}) AS focus_ms
    FROM dated WHERE end_day > start_day
  ), days AS (
    SELECT user_id, day, SUM(focus_ms) AS focus_ms FROM pieces GROUP BY user_id, day
  ), study AS (
    SELECT d.user_id, day, focus_ms,
      SUM(focus_ms) OVER history AS total_ms,
      MAX(0, day - LAG(day, 1, (m.joined_at + ${rankNepalOffset}) / ${rankDayMs}) OVER history - 1) AS missed
    FROM days d JOIN ranked_members m USING (user_id)
    WINDOW history AS (PARTITION BY d.user_id ORDER BY day ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW)
  ), awards AS (
    SELECT user_id, day, total_ms,
      20 * (CAST(total_ms / 3600000 AS INTEGER) - CAST((total_ms - focus_ms) / 3600000 AS INTEGER)) AS earned,
      ${rankMissedCost('missed')} AS loss
    FROM study
  ), journal AS (
    SELECT user_id, day, total_ms, earned, SUM(earned - loss) OVER
      (PARTITION BY user_id ORDER BY day ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW) AS balance
    FROM awards
  ), balances AS (
    SELECT user_id, day, total_ms, balance,
      MIN(0, MIN(balance - earned) OVER (PARTITION BY user_id)) AS lowest,
      ROW_NUMBER() OVER (PARTITION BY user_id ORDER BY day DESC) AS recent
    FROM journal
  ), snapshots AS (
    SELECT m.*, COALESCE(b.total_ms, 0) AS focus_ms, COALESCE(b.balance, 0) AS balance,
      COALESCE(b.lowest, 0) AS lowest, b.day AS last_day,
      MAX(0, today - COALESCE(b.day, (m.joined_at + ${rankNepalOffset}) / ${rankDayMs}) - 1) AS missed
    FROM ranked_members m LEFT JOIN balances b ON b.user_id = m.user_id AND b.recent = 1 CROSS JOIN parameters
  ), scored AS (
    SELECT *, MAX(0, balance - lowest - (${rankMissedCost('missed')})) AS points FROM snapshots
  ), places AS (
    SELECT user_id, ROW_NUMBER() OVER
      (ORDER BY points DESC, focus_ms DESC, joined_at, alias) AS place
    FROM scored WHERE listed = 1 AND points >= ${rankFaithStart}
  )
  SELECT s.*, p.place FROM scored s LEFT JOIN places p USING (user_id) CROSS JOIN parameters
  WHERE s.user_id = viewer OR p.place <= 100 ORDER BY p.place
`;

function rankedDivision(points, place) {
  if (place && place <= rankImmortalPlaces && points >= rankFaithStart + rankImmortalMinimum) {
    return {tier: 'Immortal', division: null, divisionPoints: null, nextAt: null};
  }
  const tierIndex = Math.min(7, Math.floor(points / 300));
  const tierPoints = points - tierIndex * 300;
  const division = Math.min(3, 1 + Math.floor(tierPoints / 100));
  const nextAt = tierIndex === 7 && division === 3 ? null : tierIndex * 300 + division * 100;
  return {tier: rankTiers[tierIndex], division, divisionPoints: tierPoints, nextAt};
}

function projectRanked(row) {
  return {alias: row.alias, points: row.points, place: row.place, ...rankedDivision(row.points, row.place)};
}

async function rankedSnapshot(db, user, now, message) {
  const today = rankDay(now);
  const [scores, active] = await Promise.all([
    db.prepare(rankScoreQuery).bind(now, today, user).all(),
    db.prepare('SELECT id, started_at, deadline FROM ranked_sessions WHERE user_id = ? AND stopped_at IS NULL AND deadline > ?')
      .bind(user, now).first()
  ]);
  const self = scores.results.find(row => row.user_id === user);
  return json({
    now, message,
    player: self ? {
      ...projectRanked(self),
      listed: Boolean(self.listed),
      focusSeconds: Math.floor(self.focus_ms / 1000),
      carrySeconds: Math.floor((self.focus_ms % 3600000) / 1000),
      studiedToday: self.last_day === today,
      nextMissedCost: Math.min(20, 15 + self.missed)
    } : null,
    session: active ? {id: active.id, startedAt: active.started_at, deadline: active.deadline} : null,
    leaderboard: scores.results.filter(row => row.place && row.place <= 100).map(projectRanked)
  });
}

async function rankedApi(request, env, url) {
  const user = studentId(request);
  if (!user || !accountEmail(request)) return failure(401, 'Sign in to open the ranked lobby.');
  const db = env.DB;
  if (!db) return failure(503, 'Ranked lobby is temporarily unavailable.');
  const now = Date.now();
  if (request.method === 'GET') return rankedSnapshot(db, user, now);
  if (request.method !== 'POST') return failure(405, 'Choose a ranked action.');
  if (!isSameOriginJson(request, url)) return failure(403, 'Open Ranked in Studde to continue.');
  const input = await request.json().catch(() => null);
  if (input?.action === 'join') {
    const alias = 'Reader-' + crypto.randomUUID().replaceAll('-', '').slice(0, 12).toUpperCase();
    await db.prepare('INSERT INTO ranked_members (user_id, alias, joined_at) VALUES (?, ?, ?) ON CONFLICT(user_id) DO NOTHING')
      .bind(user, alias, now).run();
    return rankedSnapshot(db, user, now, 'You joined Ranked.');
  }
  const member = await db.prepare('SELECT listed FROM ranked_members WHERE user_id = ?').bind(user).first();
  if (!member) return failure(409, 'Join Ranked to track study points.');
  if (input?.action === 'visibility' && typeof input.listed === 'boolean') {
    await db.prepare('UPDATE ranked_members SET listed = ? WHERE user_id = ?').bind(Number(input.listed), user).run();
    return rankedSnapshot(db, user, now, input.listed ? 'Your alias can appear on the leaderboard.' : 'Your alias is hidden from the leaderboard.');
  }
  if (input?.action === 'start') {
    if (!Number.isInteger(input.minutes) || input.minutes < 1 || input.minutes > 180) return failure(400, 'Choose a whole number from 1 to 180 minutes.');
    const deadline = now + input.minutes * 60000;
    const [, inserted] = await db.batch([
      db.prepare('UPDATE ranked_sessions SET stopped_at = deadline WHERE user_id = ? AND stopped_at IS NULL AND deadline <= ?').bind(user, now),
      db.prepare(`INSERT INTO ranked_sessions (id, user_id, started_at, deadline)
        VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING`).bind(crypto.randomUUID(), user, now, deadline)
    ]);
    return rankedSnapshot(db, user, now, inserted.meta.changes ? 'Ranked focus started.' : 'A ranked session is already running.');
  }
  if (input?.action === 'stop' && typeof input.id === 'string') {
    await db.prepare(`UPDATE ranked_sessions SET stopped_at = MIN(deadline, MAX(started_at, ?))
      WHERE user_id = ? AND id = ? AND stopped_at IS NULL`).bind(now, user, input.id).run();
    return rankedSnapshot(db, user, now, 'Ranked focus saved.');
  }
  return failure(400, 'Choose a valid ranked action.');
}
