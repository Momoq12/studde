const esewaSignedFields = 'total_amount,transaction_uuid,product_code';
const esewaSuccessFields = 'transaction_code,status,total_amount,transaction_uuid,product_code,signed_field_names';
const esewaFormTtl = 45 * 60000;
const esewaBookingId = value => typeof value === 'string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value);

function esewaReady(env, mode) {
  return env.ESEWA_MODE === mode && Boolean(env.ESEWA_SIGNING_KEY) &&
    /^[A-Za-z0-9-]{1,80}$/.test(env.ESEWA_PRODUCT_CODE ?? '') &&
    (mode === 'sandbox' || env.ESEWA_PRODUCT_CODE !== 'EPAYTEST');
}

function paymentMethods(env, mode) {
  const methods = [];
  if (env.KHALTI_MODE === mode && env.KHALTI_SECRET_KEY) methods.push('khalti');
  if (esewaReady(env, mode)) methods.push('esewa');
  return methods;
}

const esewaTotal = amount => (amount / 100).toFixed(2);
const esewaAmount = value => {
  const digits = String(value).replaceAll(',', '');
  if (!/^\d+(\.\d{1,2})?$/.test(digits)) return NaN;
  const [rupees, paisa = ''] = digits.split('.');
  return Number(rupees) * 100 + Number(paisa.padEnd(2, '0'));
};

const esewaData = (fields, values) => fields.split(',').map(key => key + '=' + values[key]).join(',');
const esewaKey = secret => crypto.subtle.importKey('raw', new TextEncoder().encode(secret), {name: 'HMAC', hash: 'SHA-256'}, false, ['sign', 'verify']);
const encodeEsewa = value => new TextEncoder().encode(value);
const checkoutEscape = value => String(value).replace(/[&<>"']/g, char => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'})[char]);

async function esewaForm(env, request, url) {
  const user = studentId(request);
  const id = url.searchParams.get('id');
  if (!env.DB || !user || !esewaBookingId(id)) return new Response('Booking not found.', {status: 404});
  const booking = await readBooking(env, id, user);
  if (!booking || booking.status !== 'pending' || booking.payment_provider !== 'esewa' || !booking.payment_id) {
    return new Response('This checkout is not available.', {status: 404});
  }
  const now = Date.now();
  if (booking.payment_expires_at <= now || booking.starts_at <= now + 60000) {
    return new Response('This checkout link has expired. Open My bookings in Studde to check its status.', {status: 410});
  }
  if (!esewaReady(env, booking.mode) || env.ESEWA_PRODUCT_CODE !== booking.payment_product_code) {
    return new Response('eSewa checkout is temporarily unavailable.', {status: 503});
  }
  const formOrigin = booking.mode === 'live' ? 'https://epay.esewa.com.np' : 'https://rc-epay.esewa.com.np';
  const total = esewaTotal(booking.amount);
  const values = {
    amount: total,
    tax_amount: '0',
    total_amount: total,
    transaction_uuid: booking.payment_id,
    product_code: booking.payment_product_code,
    product_service_charge: '0',
    product_delivery_charge: '0',
    success_url: origin + '/tutor-payment/esewa/success',
    failure_url: origin + '/tutor-payment/esewa/failure?id=' + booking.id,
    signed_field_names: esewaSignedFields
  };
  const signature = await crypto.subtle.sign('HMAC', await esewaKey(env.ESEWA_SIGNING_KEY), encodeEsewa(esewaData(esewaSignedFields, values)));
  values.signature = btoa(String.fromCharCode(...new Uint8Array(signature)));
  const opened = await env.DB.prepare(
    "UPDATE tutor_bookings SET payment_opened_at = ? WHERE id = ? AND student_id = ? AND status = 'pending' AND payment_expires_at > ? " +
    "AND (payment_opened_at IS NULL OR payment_opened_at <= ?)"
  ).bind(now, booking.id, user, now, now - 20 * 60000).run();
  if (!opened.meta.changes) {
    return new Response('This payment page was already opened. Continue there or check payment under My bookings.', {status: 409, headers: {'cache-control': 'no-store'}});
  }
  const fields = Object.entries(values).map(([name, value]) => '<input type="hidden" name="' + name + '" value="' + checkoutEscape(value) + '">').join('');
  const charge = booking.mode === 'sandbox' ? '<p>This is an eSewa test checkout. It uses test funds.</p>' : '';
  return new Response('<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>eSewa checkout · Studde</title><link rel="stylesheet" href="/planner.css">' +
    '<main class="checkout-bridge"><h1>eSewa checkout</h1><p class="checkout-total">Fixed total <strong>NPR ' + checkoutEscape(total) + '</strong></p>' + charge +
    '<form method="post" action="' + formOrigin + '/api/epay/main/v2/form">' + fields + '<button type="submit" class="button primary">Continue to eSewa</button></form>' +
    '<p><a class="checkout-back" href="/#tutors">Return to Studde</a></p></main></html>', {
    headers: {'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer',
      'content-security-policy': "default-src 'none'; style-src 'self'; font-src 'self'; form-action " + formOrigin + "; base-uri 'none'; frame-ancestors 'none'"}
  });
}

async function refreshEsewa(env, booking) {
  const now = Date.now();
  if (!booking.payment_opened_at) {
    if (booking.payment_expires_at <= now) await env.DB.prepare(
      "UPDATE tutor_bookings SET status = 'expired', payment_url = NULL WHERE id = ? AND status = 'pending' AND payment_opened_at IS NULL AND payment_expires_at <= ?"
    ).bind(booking.id, now).run();
    return;
  }
  const lookupOrigin = booking.mode === 'live' ? 'https://esewa.com.np' : 'https://rc.esewa.com.np';
  const lookup = new URL('/api/epay/transaction/status/', lookupOrigin);
  lookup.search = new URLSearchParams({product_code: booking.payment_product_code, total_amount: esewaTotal(booking.amount), transaction_uuid: booking.payment_id});
  const response = await fetch(lookup, {signal: AbortSignal.timeout(10000), redirect: 'error', headers: {accept: 'application/json'}});
  if (!response.ok) throw new Error('eSewa status unavailable');
  const result = await response.json();
  if (result.product_code !== booking.payment_product_code || result.transaction_uuid !== booking.payment_id ||
    esewaAmount(result.total_amount) !== booking.amount) throw new Error('eSewa status does not match the booking');
  if (result.status === 'COMPLETE' && typeof result.ref_id === 'string' && result.ref_id) {
    await env.DB.prepare("UPDATE tutor_bookings SET status = 'confirmed', transaction_id = ?, payment_url = NULL WHERE id = ? AND status = 'pending'")
      .bind('esewa:' + result.ref_id, booking.id).run();
    return;
  }
  const expired = result.status === 'NOT_FOUND' && booking.payment_expires_at <= now && booking.payment_opened_at + 20 * 60000 <= now;
  const status = result.status === 'FULL_REFUND' ? 'refunded' : result.status === 'CANCELED' ? 'canceled' : expired ? 'expired' : null;
  if (status) await env.DB.prepare("UPDATE tutor_bookings SET status = ?, payment_url = NULL WHERE id = ? AND status = 'pending'")
    .bind(status, booking.id).run();
}

async function esewaCallbackId(env, request, url) {
  if (url.pathname.endsWith('/failure')) return url.searchParams.get('id');
  const encoded = url.searchParams.get('data');
  if (!studentId(request) || !env.DB || !encoded || encoded.length > 5000 || !env.ESEWA_SIGNING_KEY) return null;
  try {
    const data = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(encoded.replaceAll(' ', '+')), char => char.charCodeAt(0))));
    if (data.signed_field_names !== esewaSuccessFields || data.status !== 'COMPLETE' || !esewaBookingId(data.transaction_uuid)) return null;
    const booking = await readBooking(env, data.transaction_uuid, studentId(request));
    if (booking?.payment_provider !== 'esewa' || data.product_code !== booking.payment_product_code ||
        esewaAmount(data.total_amount) !== booking.amount || !esewaReady(env, booking.mode)) return null;
    const signature = Uint8Array.from(atob(data.signature), char => char.charCodeAt(0));
    const valid = await crypto.subtle.verify('HMAC', await esewaKey(env.ESEWA_SIGNING_KEY), signature, encodeEsewa(esewaData(esewaSuccessFields, data)));
    return valid ? booking.id : null;
  } catch {
    return null;
  }
}
