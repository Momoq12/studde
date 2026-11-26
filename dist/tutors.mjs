import {mountTutorApplication} from './become-tutor.js';

const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'})[char]);
const timezone = 'Asia/Kathmandu';
const npr = new Intl.NumberFormat('en-NP', {style: 'currency', currency: 'NPR', maximumFractionDigits: 2, minimumFractionDigits: 0});
const price = amount => npr.format(amount / 100);
const dateText = (value, options) => new Intl.DateTimeFormat('en-NP', {...options, timeZone: timezone}).format(value);
const day = value => dateText(value, {weekday: 'short', month: 'short', day: 'numeric'});
const time = value => dateText(value, {hour: 'numeric', minute: '2-digit'});
const labels = {pending: 'Payment pending', confirmed: 'Confirmed', canceled: 'Canceled', expired: 'Expired', refunded: 'Refunded'};
const providers = {demo: 'Demo booking', esewa: 'eSewa', khalti: 'Khalti'};
const badge = (value, kind = '') => '<span class="tutor-badge ' + kind + '">' + esc(value) + '</span>';
const button = (action, label, options = '') => '<button type="button" class="button subdued" data-tutors-action="' + action + '" ' + options + '>' + esc(label) + '</button>';

async function api(path = '', data) {
  const response = await fetch('/api/tutors' + path, {
    headers: data ? {'content-type': 'application/json'} : undefined,
    method: data ? 'POST' : 'GET',
    body: data ? JSON.stringify(data) : undefined
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result) throw new Error(result?.error || 'Connect to the hosted Studde site to use tutor booking.');
  return result;
}

function tutorCard(tutor, canBook) {
  const object = 'data-id="' + esc(tutor.id) + '"';
  const action = tutor.hasTimes === false ? '<small class="tutor-time-status">No upcoming times</small>' :
    canBook ? button('book', 'View times', object + ' aria-label="View times for ' + esc(tutor.name) + '"') :
      '<small class="tutor-time-status">Booking unavailable</small>';
  return '<article class="tutor-card">' +
    '<div class="tutor-profile"><h3>' + esc(tutor.name) + '</h3><p>' + esc(tutor.subject) + '</p></div>' +
    '<p class="tutor-bio">' + esc(tutor.bio) + '</p>' +
    '<div class="tutor-card-bottom"><span><strong>' + price(tutor.amount) + '</strong><small> / ' + tutor.minutes + ' min</small></span>' +
    action + '</div></article>';
}

function bookingCard(booking, teaching = false) {
  const status = booking.mode !== 'live' && booking.status === 'confirmed' ? 'Demo confirmed' : labels[booking.status];
  const join = booking.meetingUrl ? '<a class="button primary" href="' + esc(booking.meetingUrl) + '" target="_blank" rel="noopener noreferrer">Open meeting</a>' : '';
  const resume = !booking.paymentUrl ? '' : booking.provider === 'esewa'
    ? button('esewa-checkout', 'eSewa checkout', 'data-id="' + esc(booking.id) + '"')
    : '<a class="button primary" href="' + esc(booking.paymentUrl) + '">' + (booking.mode === 'sandbox' ? 'Open test checkout' : 'Continue to Khalti') + '</a>';
  const actions = booking.status === 'pending' && !teaching
    ? resume +
      button('verify', 'Check payment', 'data-id="' + esc(booking.id) + '"')
    : booking.mode === 'demo' && booking.status === 'confirmed' ? button('cancel', 'Release demo booking', 'data-id="' + esc(booking.id) + '"') : join;
  return '<article class="card tutor-booking-card"><div><h3>' + esc(booking.subject) + ' with ' + esc(booking.tutorName) + '</h3>' +
    '<p class="muted">' + day(booking.startsAt) + ' · ' + time(booking.startsAt) + ' NPT · ' + booking.minutes + ' min</p></div>' +
    badge(status, booking.status) + '<div><strong>' + price(booking.amount) + '</strong>' +
    (booking.meetingLabel && booking.mode === 'live' ? '<p class="muted">' + esc(booking.meetingLabel) + '</p>' : '') +
    '<p class="muted booking-reference">Ref. ' + esc(booking.id.slice(0, 8).toUpperCase()) + '</p></div><div class="booking-actions">' + actions + '</div></article>';
}

const directoryMarkup = () =>
  '<div class="tutor-tools"><label>Search tutors<input data-tutor-search type="search" maxlength="100" placeholder="Name, subject, or topic"></label>' +
  '<label>Subject<select data-tutor-subject><option value="">All subjects</option></select></label></div>' +
  '<p data-tutor-count class="tutor-count muted" role="status"></p><section class="tutor-directory" aria-label="Tutor listings"></section>';

export function renderTutors(root) {
  const view = root.querySelector('[data-tutor-view]');
  const dialog = document.querySelector('#tutor-dialog');
  const stop = new AbortController();
  const on = (element, event, callback) => element.addEventListener(event, callback, {signal: stop.signal});
  let directory;
  let bookings = [];
  let unmountApplication;
  let filtered = [];
  let searchValue = '';
  let subjectValue = '';
  let tab = 'browse';
  let dialogCount = 0;
  let active = true;
  const routeOptions = new URLSearchParams(location.hash.split('?')[1]);
  const callback = routeOptions.get('booking');

  view.innerHTML = '<div class="page-heading"><div><h1>Find a tutor</h1>' +
    '<p class="subtitle">Find help with a subject, compare rates, and book a one-on-one session.</p></div></div>' +
    '<div class="tutor-switch" aria-label="Tutor pages">' + button('browse', 'Browse tutors', 'aria-pressed="true"') +
    button('history', 'My bookings', 'aria-pressed="false"') + button('teach', 'Become a tutor', 'aria-pressed="false"') + '</div>' +
    '<p class="tutor-notice" data-tutor-notice role="status" hidden></p><div class="tutor-content"></div>';

  const content = view.querySelector('.tutor-content');
  const message = view.querySelector('[data-tutor-notice]');
  function notice(text, error = false) {
    if (!active) return;
    message.textContent = text;
    message.classList.toggle('error', error);
    message.hidden = !text;
  }

  function setTab(next) {
    unmountApplication?.();
    unmountApplication = undefined;
    tab = next;
    for (const item of view.querySelectorAll('.tutor-switch button')) item.setAttribute('aria-pressed', String(item.dataset.tutorsAction === tab));
  }

  function teach() {
    setTab('teach');
    notice('');
    unmountApplication = mountTutorApplication(content, api, (text, error) => {
      directory = undefined;
      notice(text, error);
    });
  }

  function filter() {
    searchValue = view.querySelector('[data-tutor-search]').value;
    subjectValue = view.querySelector('[data-tutor-subject]').value;
    const words = searchValue.toLocaleLowerCase().trim().split(/\s+/).filter(Boolean);
    filtered = directory.tutors.filter(tutor => {
      const profile = [tutor.name, tutor.subject, tutor.bio].join(' ').toLocaleLowerCase();
      return (!subjectValue || subjectValue === tutor.subject) && words.every(word => profile.includes(word));
    });
    const list = view.querySelector('.tutor-directory');
    list.innerHTML = filtered.map(tutor => tutorCard(tutor, directory.checkout)).join('') ||
      '<div class="card tutor-empty"><h2>No matching tutors</h2><p class="muted">Try another keyword or search all subjects.</p>' + button('clear', 'Clear filters') + '</div>';
    view.querySelector('[data-tutor-count]').textContent = filtered.length ? filtered.length + (filtered.length === 1 ? ' tutor' : ' tutors') : '';
  }

  async function browse() {
    setTab('browse');
    content.innerHTML = '<p class="card muted" role="status">Loading tutors…</p>';
    try {
      directory ||= await api();
      if (!active || tab !== 'browse') return;
      if (directory.mode !== 'live') notice(directory.mode === 'sandbox' ?
        'Sample tutors and test payments. No real sessions or charges.' :
        'Demo directory. Sample tutors and rates let you try booking without a charge.');
      else if (!directory.checkout && directory.tutors.some(tutor => tutor.hasTimes !== false)) notice('Checkout is temporarily unavailable.', true);
      else notice('');
      content.innerHTML = directoryMarkup();
      const subject = view.querySelector('[data-tutor-subject]');
      const search = view.querySelector('[data-tutor-search]');
      for (const name of [...new Set(directory.tutors.map(tutor => tutor.subject))].sort()) subject.add(new Option(name, name));
      subject.value = subjectValue;
      search.value = searchValue;
      on(subject, 'change', filter);
      on(search, 'input', filter);
      filter();
    } catch (error) {
      if (!active || tab !== 'browse') return;
      content.innerHTML = '<div class="card"><p class="muted">' + esc(error.message) + '</p><div class="booking-actions">' + button('browse', 'Try again') + '</div></div>';
    }
  }

  async function history() {
    setTab('history');
    content.innerHTML = '<p class="card muted" role="status">Loading bookings…</p>';
    try {
      const result = await api('/bookings');
      if (!active || tab !== 'history') return;
      bookings = result.bookings;
      const {teaching} = result;
      content.innerHTML = bookings.length
        ? '<div class="tutor-booking-list">' + bookings.map(booking => bookingCard(booking)).join('') + '</div>'
        : '<div class="card tutor-empty"><h2>No bookings yet</h2><p class="muted">Choose a tutor and reserve an available time.</p>' + button('browse', 'Browse tutors') + '</div>';
      if (teaching.length) content.insertAdjacentHTML('beforeend', '<section class="tutor-teaching"><h2>Teaching schedule</h2><div class="tutor-booking-list">' +
        teaching.map(booking => bookingCard(booking, true)).join('') + '</div></section>');
    } catch (error) {
      if (!active || tab !== 'history') return;
      content.innerHTML = '<div class="card"><p class="muted">' + esc(error.message) + '</p><div class="booking-actions">' + button('history', 'Try again') + '</div></div>';
    }
  }

  const closeButton = '<button type="button" class="button quiet tutor-close" data-tutors-action="close" aria-label="Close">×</button>';

  function showEsewaCheckout(booking) {
    if (!booking?.paymentUrl) return;
    const url = new URL(booking.paymentUrl, location.origin);
    if (url.origin !== location.origin || url.pathname !== '/tutor-payment/esewa/start') return;
    ++dialogCount;
    const sandbox = booking.mode === 'sandbox';
    dialog.innerHTML = '<div class="dialog-heading"><h2 id="tutor-dialog-title">' + (sandbox ? 'eSewa test checkout' : 'eSewa checkout') + '</h2>' + closeButton + '</div>' +
      '<div class="esewa-checkout"><div class="checkout-total"><span class="muted">Fixed total</span><strong>' + price(booking.amount) + '</strong></div>' +
      (sandbox ? '<p class="muted">Test checkout uses test funds.</p>' : '') +
      '<a class="button primary" href="' + esc(url.pathname + url.search) + '">Open browser checkout</a>' +
      '<details class="checkout-device"><summary>Open on another device</summary>' +
      '<p class="muted esewa-qr-help">Scan with your phone camera and use the same Studde account. Payment app scanners require a merchant payment QR.</p>' +
      '<img class="esewa-qr" width="184" height="184" alt="Browser checkout link for your phone camera" hidden>' +
      '<p class="muted" data-qr-error role="status" hidden>Use the browser checkout button to continue.</p></details></div>';
    if (!dialog.open) dialog.showModal();
    const details = dialog.querySelector('.checkout-device');
    const image = details.querySelector('.esewa-qr');
    on(details, 'toggle', async () => {
      if (!details.open || image.src) return;
      try {
        const {default: qrcode} = await import('./qrcode.mjs');
        const qr = qrcode(0, 'M');
        qr.addData(url.href);
        qr.make();
        image.src = qr.createDataURL(5, 20);
        image.hidden = false;
      } catch {
        details.querySelector('[data-qr-error]').hidden = false;
      }
    });
  }

  async function bookDialog(tutor, choice, previousStart) {
    if (!tutor) return;
    const methods = directory.methods ?? [directory.mode === 'demo' ? 'demo' : 'khalti'];
    const provider = choice ?? (methods.includes('esewa') ? 'esewa' : methods[0]);
    const version = ++dialogCount;
    const billing = methods.length > 1 ? '<fieldset class="tutor-slot-group" data-tutor-providers><legend>Payment method</legend><div class="tutor-slot-grid">' + methods.map(key =>
      '<label class="tutor-slot"><input type="radio" name="provider" value="' + key + '"' + (key === provider ? ' checked' : '') +
      '><span>' + providers[key] + (key !== 'demo' && directory.mode === 'sandbox' ? ' test checkout' : '') + '</span></label>').join('') + '</div></fieldset>' : '';
    dialog.innerHTML = '<div class="dialog-heading"><h2 id="tutor-dialog-title">Book ' + esc(tutor.name) + '</h2>' + closeButton + '</div>' +
      '<p class="muted">' + esc(tutor.subject) + ' · ' + tutor.minutes + ' min · ' + price(tutor.amount) + '</p>' +
      (billing ? '<div class="tutor-dialog-content">' + billing + '</div>' : '') + '<div class="tutor-dialog-content tutor-slots"><p class="muted" role="status">Loading available times…</p></div>';
    if (!dialog.open) dialog.showModal();
    const body = dialog.querySelector('.tutor-slots');
    const methodOptions = dialog.querySelector('[data-tutor-providers]');
    if (methodOptions) {
      on(methodOptions, 'change', event => {
        const current = body.querySelector('[name="slot"]:checked')?.value;
        void bookDialog(tutor, event.target.value, current ? Number(current) : previousStart);
      });
      if (choice) methodOptions.querySelector(':checked')?.focus({preventScroll: true});
    }
    try {
      const {slots} = await api('/slots?tutor=' + encodeURIComponent(tutor.id) + '&provider=' + encodeURIComponent(provider));
      if (!dialog.open || version !== dialogCount || !active) return;
      if (!slots.length) {
        body.innerHTML = '<p class="muted">This tutor has no available times. Check again later.</p>';
        return;
      }
      const groups = new Map();
      for (const slot of slots) {
        const key = day(slot.startsAt);
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(slot);
      }
      const sandbox = directory.mode === 'sandbox';
      const demo = provider === 'demo';
      body.innerHTML = '<form class="form-grid" data-tutor-form><p class="muted">Times are shown in Nepal time (NPT).</p>' +
        '<label>Day<select data-slot-day>' + [...groups.keys()].map((key, index) => '<option value="' + index + '">' + esc(key) + '</option>').join('') + '</select></label>' +
        '<fieldset class="tutor-slot-group"><legend>Available times</legend><div class="tutor-slot-grid"></div></fieldset>' +
        (directory.mode !== 'live' ? '<p class="tutor-notice">Demo session. No real meeting or charge.</p>' : '<p class="muted">Meeting details appear after payment is verified.</p>') +
        '<p class="form-error" role="alert" hidden></p><div class="dialog-actions"><button class="button primary" type="submit">' +
        (demo ? 'Confirm demo booking' : provider === 'esewa' ? (sandbox ? 'Continue to eSewa test checkout' : 'Continue to eSewa') : sandbox ? 'Open Khalti test checkout' : 'Pay ' + price(tutor.amount) + ' with Khalti') + '</button></div></form>';
      const form = body.querySelector('form');
      const dayField = form.querySelector('[data-slot-day]');
      const grid = form.querySelector('.tutor-slot-grid');
      const days = [...groups.values()];
      const selectDay = preferred => {
        const items = days[Number(dayField.value)];
        const selected = items.find(slot => slot.startsAt === preferred) ?? items[0];
        grid.innerHTML = items.map(slot => '<label class="tutor-slot"><input type="radio" name="slot" value="' + slot.startsAt + '" ' +
          (slot === selected ? 'checked' : '') + ' required><span>' + time(slot.startsAt) + '</span></label>').join('');
      };
      const previousDay = days.findIndex(items => items.some(slot => slot.startsAt === previousStart));
      if (previousDay !== -1) dayField.value = String(previousDay);
      on(dayField, 'change', () => selectDay());
      selectDay(previousStart);
      on(form, 'submit', async event => {
        event.preventDefault();
        const submit = form.querySelector('[type="submit"]');
        const errorElement = form.querySelector('.form-error');
        const value = new FormData(form).get('slot');
        if (!value || submit.disabled) return;
        form.querySelectorAll('input, select').forEach(element => { element.disabled = true; });
        if (methodOptions) methodOptions.disabled = true;
        submit.disabled = true;
        errorElement.hidden = true;
        try {
          const {booking} = await api('/book', {tutorId: tutor.id, startsAt: Number(value), provider});
          if (booking.paymentUrl && active && dialog.open && version === dialogCount) {
            if (booking.provider === 'esewa') {
              showEsewaCheckout(booking);
              await history();
              return;
            }
            location.assign(booking.paymentUrl);
            return;
          }
          if (!active || version !== dialogCount) return;
          if (dialog.open && version === dialogCount) dialog.close();
          notice(booking.mode === 'demo' ? 'Demo booking confirmed. No payment was collected.' : 'Booking saved. Check payment status in My bookings.');
          await history();
        } catch (error) {
          errorElement.textContent = error.message;
          errorElement.hidden = false;
          form.querySelectorAll('input, select').forEach(element => { element.disabled = false; });
          if (methodOptions) methodOptions.disabled = false;
          submit.disabled = false;
        }
      });
    } catch (error) {
      if (dialog.open && version === dialogCount) body.innerHTML = '<p class="form-error" role="alert">' + esc(error.message) + '</p>';
    }
  }

  async function verify(id) {
    notice('Checking payment…');
    try {
      const {booking} = await api('/verify', {id});
      notice(booking.status === 'confirmed' ? (booking.mode === 'sandbox' ? 'Test payment verified. Demo booking confirmed.' : 'Payment verified. Your booking is confirmed.') :
        booking.status === 'pending' ? 'The payment is still pending.' : 'Payment status: ' + labels[booking.status] + '.');
    } catch (error) {
      notice(error.message, true);
    }
    await history();
  }

  async function release(id) {
    try {
      await api('/cancel', {id});
      notice('Demo booking released.');
    } catch (error) {
      notice(error.message, true);
    }
    await history();
  }

  on(dialog, 'click', event => {
    if (event.target.closest('[data-tutors-action="close"]')) dialog.close();
  });
  on(view, 'click', event => {
    const target = event.target.closest('[data-tutors-action]');
    if (!target) return;
    const {tutorsAction, id} = target.dataset;
    if (tutorsAction === 'browse') void browse();
    if (tutorsAction === 'teach') teach();
    if (tutorsAction === 'history') {
      notice('');
      void history();
    }
    if (tutorsAction === 'clear') {
      const search = view.querySelector('[data-tutor-search]');
      search.value = '';
      view.querySelector('[data-tutor-subject]').value = '';
      filter();
      search.focus();
    }
    if (tutorsAction === 'book') void bookDialog(filtered.find(tutor => tutor.id === id));
    if (tutorsAction === 'esewa-checkout') showEsewaCheckout(bookings.find(booking => booking.id === id));
    if (tutorsAction === 'verify' || tutorsAction === 'cancel') {
      target.disabled = true;
      if (tutorsAction === 'verify') void verify(id);
      else void release(id);
    }
  });
  if (callback) {
    window.history.replaceState(null, '', '#tutors');
    setTab('history');
    void verify(callback);
  } else if (routeOptions.get('view') === 'teach') {
    teach();
  } else {
    void browse();
  }

  return () => {
    active = false;
    unmountApplication?.();
    stop.abort();
    if (dialog.open) dialog.close();
  };
}
