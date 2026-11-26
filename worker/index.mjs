const origin = 'https://studyframe-planner.bhattaraiyojan75.chatgpt.site';
const leadTime = 2 * 3600000;
const studentId = request => request.headers.get('oai-authenticated-user-id');
const accountEmail = request => emailKey(request.headers.get('oai-authenticated-user-email'));
const json = (data, status = 200) => Response.json(data, {status, headers: {'cache-control': 'private, no-store'}});
const failure = (status, message) => json({error: message}, status);
const isSameOriginJson = (request, url) => request.headers.get('origin') === url.origin &&
  request.headers.get('content-type')?.startsWith('application/json');
const readBooking = (env, id, student) => env.DB.prepare('SELECT * FROM tutor_bookings WHERE id = ? AND student_id = ?').bind(id, student).first();

function payHost(mode) {
  return mode === 'live' ? 'https://khalti.com/api/v2' : 'https://dev.khalti.com/api/v2';
}

function publicCheckout(value) {
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password || !['pay.khalti.com', 'test-pay.khalti.com'].includes(url.hostname)) {
    throw new Error('Unexpected Khalti payment destination');
  }
  return url.href;
}

async function gateway(env, mode, action, payload) {
  if (env.KHALTI_MODE !== mode || !env.KHALTI_SECRET_KEY) throw new Error('Khalti is unavailable');
  const response = await fetch(payHost(mode) + '/epayment/' + action + '/', {
    method: 'POST',
    headers: {Authorization: 'Key ' + env.KHALTI_SECRET_KEY, 'Content-Type': 'application/json'},
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(10000),
    redirect: 'error'
  });
  const body = await response.json();
  const finalFailure = action === 'lookup' && response.status === 400 && ['Expired', 'User canceled'].includes(body.status);
  if (!response.ok && !finalFailure) throw new Error('Khalti rejected request');
  return body;
}

async function refreshPayment(env, booking) {
  if (booking.status !== 'pending' || booking.mode === 'demo' || !booking.payment_id) return;
  if (booking.payment_provider === 'esewa') return refreshEsewa(env, booking);
  const result = await gateway(env, booking.mode, 'lookup', {pidx: booking.payment_id});
  if (result.pidx !== booking.payment_id || result.total_amount !== booking.amount) throw new Error('Payment lookup mismatch');
  if (result.status === 'Completed' && result.transaction_id && result.refunded === false) {
    await env.DB.prepare("UPDATE tutor_bookings SET status = 'confirmed', transaction_id = ?, payment_url = NULL WHERE id = ? AND status = 'pending'")
      .bind(result.transaction_id, booking.id).run();
  } else if (['Expired', 'User canceled', 'Refunded'].includes(result.status)) {
    const status = {Expired: 'expired', 'User canceled': 'canceled', Refunded: 'refunded'}[result.status];
    await env.DB.prepare("UPDATE tutor_bookings SET status = ?, payment_url = NULL WHERE id = ? AND status = 'pending'").bind(status, booking.id).run();
  }
}

async function activeSlots(env, tutor, mode) {
  const rows = await env.DB.prepare("SELECT * FROM tutor_bookings WHERE tutor_id = ? AND mode = ? AND starts_at + minutes * 60000 >= ? AND status IN ('pending', 'confirmed') ORDER BY starts_at LIMIT 250")
    .bind(tutor.id, mode, Date.now()).all();
  const now = Date.now();
  const expired = rows.results.filter(booking => booking.status === 'pending' && (
    booking.payment_expires_at && booking.payment_expires_at <= now ||
    !booking.payment_id && now - booking.created_at >= 60000
  )).slice(0, 4);
  if (!expired.length) return rows.results;
  await Promise.allSettled(expired.map(async booking => {
    if (booking.payment_id) return refreshPayment(env, booking);
    await env.DB.prepare("UPDATE tutor_bookings SET status = 'expired' WHERE id = ? AND status = 'pending' AND payment_id IS NULL").bind(booking.id).run();
  }));
  return (await env.DB.prepare("SELECT starts_at, minutes FROM tutor_bookings WHERE tutor_id = ? AND mode = ? AND starts_at + minutes * 60000 >= ? AND status IN ('pending', 'confirmed') ORDER BY starts_at LIMIT 250")
    .bind(tutor.id, mode, now).all()).results;
}

function tutorSlots(tutor, mode, now = Date.now()) {
  const slots = mode === 'live' ? tutor.slots : sampleTimes(tutor, now);
  return slots.filter(slot => slot.startsAt >= now + (mode === 'demo' ? 0 : leadTime));
}

function projectTutor(tutor, mode, now) {
  const {id, name, subject, amount, minutes, bio, tone} = tutor;
  return {id, name, subject, amount, minutes, bio, tone, hasTimes: tutorSlots(tutor, mode, now).length > 0};
}

function projectBooking(booking, teaching = false) {
  return {
    id: booking.id,
    tutorName: booking.tutor_name,
    subject: booking.subject,
    startsAt: booking.starts_at,
    minutes: booking.minutes,
    amount: booking.amount,
    status: booking.status,
    mode: booking.mode,
    provider: booking.mode === 'demo' ? 'demo' : booking.payment_provider,
    meetingLabel: booking.status === 'confirmed' ? booking.meeting_label : null,
    meetingUrl: booking.status === 'confirmed' ? booking.meeting_url : null,
    paymentUrl: !teaching && booking.status === 'pending' && booking.payment_expires_at > Date.now() ? booking.payment_url : null
  };
}

async function holdBooking(env, tutor, slot, mode, provider, student) {
  await activeSlots(env, tutor, mode);
  const now = Date.now();
  const id = crypto.randomUUID();
  const initialStatus = mode === 'demo' ? 'confirmed' : 'pending';
  const insert = await env.DB.prepare(
    "INSERT INTO tutor_bookings (id, student_id, tutor_id, tutor_account, tutor_name, subject, starts_at, minutes, amount, mode, status, meeting_label, meeting_url, created_at, payment_provider, payment_product_code, payment_id, payment_url, payment_expires_at) " +
    "SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ? " +
    "WHERE (? IS NULL OR EXISTS (SELECT 1 FROM tutor_availability v JOIN tutor_applications a ON a.id = v.tutor_id " +
    "WHERE v.id = ? AND v.tutor_id = ? AND v.starts_at = ? AND v.withdrawn_at IS NULL AND a.status = 'approved' AND a.removed_at IS NULL " +
    "AND NOT EXISTS (SELECT 1 FROM studde_roles r WHERE r.email = a.account_email AND r.role = 'student'))) " +
    "AND NOT EXISTS (SELECT 1 FROM tutor_bookings WHERE tutor_id = ? AND mode = ? AND status IN ('pending', 'confirmed') AND starts_at < ? AND starts_at + minutes * 60000 > ?) " +
    "ON CONFLICT DO NOTHING"
  ).bind(id, student, tutor.id, tutor.accountEmail ?? null, tutor.name, tutor.subject, slot.startsAt, tutor.minutes,
    tutor.amount, mode, initialStatus, slot.meetingLabel, slot.meetingUrl, now, provider,
    provider === 'esewa' ? env.ESEWA_PRODUCT_CODE : null, provider === 'esewa' ? id : null,
    provider === 'esewa' ? '/tutor-payment/esewa/start?id=' + id : null, provider === 'esewa' ? now + esewaFormTtl : null,
    slot.availabilityId ?? null, slot.availabilityId ?? null, tutor.id, slot.startsAt,
    tutor.id, mode, slot.startsAt + tutor.minutes * 60000, slot.startsAt).run();
  if (!insert.meta.changes) {
    const existing = await env.DB.prepare("SELECT * FROM tutor_bookings WHERE mode = ? AND tutor_id = ? AND starts_at = ? AND student_id = ? AND status IN ('pending', 'confirmed')")
      .bind(mode, tutor.id, slot.startsAt, student).first();
    if (existing && (existing.status === 'confirmed' || existing.payment_url)) return json({booking: projectBooking(existing)});
    return failure(409, 'That time is already held or booked. Choose another time.');
  }
  if (provider === 'khalti') {
    try {
      const payment = await gateway(env, mode, 'initiate', {
        website_url: origin,
        return_url: origin + '/tutor-payment/return',
        amount: tutor.amount,
        purchase_order_id: id,
        purchase_order_name: 'Studde tutoring session'
      });
      const pidx = payment.pidx;
      if (typeof pidx !== 'string' || !pidx) throw new Error('Khalti returned no payment ID');
      const expiresAt = Date.parse(payment.expires_at);
      const saved = await env.DB.prepare("UPDATE tutor_bookings SET payment_id = ?, payment_url = ?, payment_expires_at = ? WHERE id = ? AND status = 'pending'")
        .bind(pidx, publicCheckout(payment.payment_url), Number.isFinite(expiresAt) ? expiresAt : now + 3600000, id).run();
      if (!saved.meta.changes) throw new Error('Payment hold expired');
    } catch {
      await env.DB.prepare("UPDATE tutor_bookings SET status = 'canceled' WHERE id = ? AND status = 'pending' AND payment_id IS NULL").bind(id).run();
      return failure(502, 'Khalti checkout couldn’t start. Please try again.');
    }
  }
  return json({booking: projectBooking(await readBooking(env, id, student))}, 201);
}

async function tutorApi(request, env, url) {
  const student = studentId(request);
  if (!student) return failure(401, 'Sign in to browse tutors and manage your bookings.');
  if (!env.DB) return failure(503, 'Tutor booking is temporarily unavailable.');
  const path = url.pathname;
  const method = request.method;
  if (method === 'GET' && path === '/api/tutors/application') return applicationApi(env, request, path, student);
  if (method === 'GET' && path === '/api/tutors/bookings') {
    const [bookings, teaching] = await Promise.all([
      env.DB.prepare('SELECT * FROM tutor_bookings WHERE student_id = ? ORDER BY starts_at DESC LIMIT 100').bind(student).all(),
      env.DB.prepare("SELECT * FROM tutor_bookings WHERE tutor_account = ? AND status = 'confirmed' AND mode = 'live' ORDER BY starts_at DESC LIMIT 100")
        .bind(accountEmail(request)).all()
    ]);
    return json({bookings: bookings.results.map(row => projectBooking(row)), teaching: teaching.results.map(row => projectBooking(row, true))});
  }
  if (method === 'POST') {
    if (!isSameOriginJson(request, url)) {
      return failure(403, 'Open the booking page in Studde to continue.');
    }
    const data = await request.json().catch(() => null);
    if (!data || typeof data !== 'object') return failure(400, 'Invalid booking request.');
    if (path.startsWith('/api/tutors/application')) return applicationApi(env, request, path, student, data);
    if (path === '/api/tutors/verify' || path === '/api/tutors/cancel') {
      if (typeof data.id !== 'string') return failure(400, 'Choose a booking.');
      const booking = await readBooking(env, data.id, student);
      if (!booking) return failure(404, 'Booking not found.');
      if (path.endsWith('/cancel')) {
        if (booking.mode !== 'demo' || booking.status !== 'confirmed') return failure(409, 'This booking can’t be released here.');
        await env.DB.prepare("UPDATE tutor_bookings SET status = 'canceled' WHERE id = ? AND student_id = ? AND mode = 'demo' AND status = 'confirmed'")
          .bind(booking.id, student).run();
      } else {
        try {
          await refreshPayment(env, booking);
        } catch {
          return failure(502, 'The payment provider couldn’t verify the payment yet. Check again from My bookings.');
        }
      }
      return json({booking: projectBooking(await readBooking(env, booking.id, student))});
    }
    if (path === '/api/tutors/book') {
      const {tutors, mode, methods} = await tutorCatalog(env);
      const tutor = tutors.find(item => item.id === data.tutorId);
      if (!tutor) return failure(404, 'Tutor not found.');
      const provider = data.provider ?? methods[0];
      if (!methods.includes(provider)) return failure(503, 'This payment method is unavailable for this tutor.');
      if (tutor.accountEmail && tutor.accountEmail === accountEmail(request)) return failure(409, 'Choose a different tutor to book a session.');
      const bookingMode = provider === 'demo' ? 'demo' : mode;
      const slot = tutorSlots(tutor, bookingMode).find(item => item.startsAt === data.startsAt);
      if (!slot) return failure(409, 'That time is no longer available. Choose another time.');
      return holdBooking(env, tutor, slot, bookingMode, provider, student);
    }
  }
  if (method === 'GET' && path === '/api/tutors') {
    const {tutors, mode, checkout, methods} = await tutorCatalog(env);
    const now = Date.now();
    return json({tutors: tutors.map(tutor => projectTutor(tutor, mode, now)), mode, checkout, methods});
  }
  if (method === 'GET' && path === '/api/tutors/slots') {
    const {tutors, mode, checkout, methods} = await tutorCatalog(env);
    const tutor = tutors.find(item => item.id === url.searchParams.get('tutor'));
    if (!tutor) return failure(404, 'Tutor not found.');
    if (!checkout) return json({slots: []});
    const provider = url.searchParams.get('provider') ?? methods[0];
    if (!methods.includes(provider)) return failure(400, 'Choose an available payment method.');
    const bookingMode = provider === 'demo' ? 'demo' : mode;
    const active = await activeSlots(env, tutor, bookingMode);
    const slots = tutorSlots(tutor, bookingMode).filter(slot => !active.some(booking =>
      slot.startsAt < booking.starts_at + booking.minutes * 60000 &&
      booking.starts_at < slot.startsAt + tutor.minutes * 60000
    ));
    return json({slots: slots.slice(0, 30).map(slot => ({startsAt: slot.startsAt}))});
  }
  return failure(404, 'This booking page does not exist.');
}

const studdeWorker = {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/vercel-auth/')) return vercelBridge(request, env, url, studdeWorker);
    if (url.pathname === '/api/account' || url.pathname.startsWith('/api/account/')) {
      try { return await accountApi(request, env, url); } catch { return failure(503, 'Account settings couldn’t load. Try again shortly.'); }
    }
    if (url.pathname === '/api/ranked') {
      try { return await rankedApi(request, env, url); } catch { return failure(503, 'Ranked lobby couldn’t load. Try again shortly.'); }
    }
    if (url.pathname.startsWith('/api/tutors')) {
      try {
        return await tutorApi(request, env, url);
      } catch {
        return failure(503, 'Tutor booking couldn’t load. Try again shortly.');
      }
    }
    if (url.pathname === '/tutor-payment/esewa/start' && request.method === 'GET') {
      try { return await esewaForm(env, request, url); } catch { return new Response('eSewa checkout is temporarily unavailable.', {status: 503}); }
    }
    if (['/tutor-payment/return', '/tutor-payment/esewa/success', '/tutor-payment/esewa/failure'].includes(url.pathname) && request.method === 'GET') {
      const id = url.pathname === '/tutor-payment/return' ? url.searchParams.get('purchase_order_id') : await esewaCallbackId(env, request, url);
      const booking = esewaBookingId(id) ? '?booking=' + id : '';
      return new Response(null, {status: 303, headers: {location: '/#tutors' + booking, 'cache-control': 'no-store', 'referrer-policy': 'no-referrer'}});
    }
    const name = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
    const asset = Object.hasOwn(siteAssets, name) && siteAssets[name];
    if (!asset || !['GET', 'HEAD'].includes(request.method)) return new Response('Not found', {status: 404});
    return new Response(request.method === 'HEAD' ? null : Uint8Array.from(atob(asset[1]), char => char.charCodeAt(0)), {
      headers: {'content-type': asset[0], 'cache-control': 'no-cache', 'x-content-type-options': 'nosniff', 'referrer-policy': 'strict-origin-when-cross-origin'}
    });
  }
};

export default studdeWorker;
