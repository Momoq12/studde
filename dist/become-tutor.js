const text = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'})[char]);
const zone = 'Asia/Kathmandu';
const amount = value => new Intl.NumberFormat('en-NP', {style: 'currency', currency: 'NPR', maximumFractionDigits: 2}).format(value / 100);
const date = value => new Intl.DateTimeFormat('en-NP', {timeZone: zone, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'}).format(value) + ' NPT';
const dateField = value => new Intl.DateTimeFormat('en-CA', {timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit'}).format(value);
const button = (label, style = 'subdued') => '<button class="button ' + style + '" type="submit">' + label + '</button>';

function applicationForm(profile) {
  const minutes = profile?.minutes ?? 60;
  return '<form class="form-grid" data-tutor-profile-form="application">' +
    '<div class="fields"><label>Display name<input name="name" maxlength="75" value="' + text(profile?.name) + '" required></label>' +
    '<label>Subject<input name="subject" maxlength="65" placeholder="e.g. Mathematics" value="' + text(profile?.subject) + '" required></label></div>' +
    '<label>What can you teach?<textarea name="bio" maxlength="500" placeholder="Describe the topics or levels you can help with." required>' + text(profile?.bio) + '</textarea></label>' +
    '<div class="fields"><label>Rate per session (NPR)<input name="rate" type="number" min="10" max="100000" step=".01" value="' +
    text(profile && profile.amount / 100) + '" required></label><label>Session length<select name="minutes">' +
    [30, 45, 60, 90].map(value => '<option value="' + value + '"' + (value === minutes ? ' selected' : '') + '>' + value + ' minutes</option>').join('') +
    '</select></label></div><p class="form-error" role="alert" hidden></p><div>' + button(profile?.status === 'submitted' ? 'Update application' : 'Submit application', 'primary') + '</div></form>';
}

function availability(profile, slots) {
  const now = Date.now();
  return '<section class="card tutor-profile-panel"><h2>Availability</h2><p class="muted">Add online sessions in Nepal time. Students receive the meeting link after payment is verified.</p>' +
    '<form class="form-grid" data-tutor-profile-form="availability"><div class="fields"><label>Date<input name="date" type="date" min="' +
    dateField(now) + '" max="' + dateField(now + 90 * 86400000) + '" required></label><label>Start time (NPT)<input name="time" type="time" required></label></div>' +
    '<label>Meeting link<input name="meetingUrl" type="url" maxlength="500" placeholder="https://…" required></label><p class="form-error" role="alert" hidden></p><div>' + button('Add time', 'primary') + '</div></form>' +
    (slots.length ? '<ul class="tutor-availability">' + slots.map(slot =>
      '<li><span>' + date(slot.startsAt) + ' · ' + profile.minutes + ' min</span><button class="button quiet" type="button" data-tutor-slot-remove="' +
      text(slot.id) + '" aria-label="Remove ' + date(slot.startsAt) + '">Remove</button></li>').join('') + '</ul>' : '<p class="muted">No upcoming times.</p>') + '</section>';
}

function reviewQueue(items) {
  return '<section class="card tutor-profile-panel"><h2>Tutor applications</h2>' +
    (items.length ? items.map(item => '<article class="tutor-review"><h3>' + text(item.name) + '</h3><p>' + text(item.subject) + ' · ' +
      amount(item.amount) + ' / ' + item.minutes + ' min</p><p class="muted">' + text(item.bio) + '</p>' +
      '<div class="booking-actions"><button type="button" class="button primary" data-tutor-review="approved" data-id="' + text(item.id) +
      '" aria-label="Approve ' + text(item.name) + '">Approve</button><button type="button" class="button subdued" data-tutor-review="declined" data-id="' + text(item.id) +
      '" aria-label="Decline ' + text(item.name) + '">Decline</button></div></article>').join('') : '<p class="muted">No applications waiting for review.</p>') + '</section>';
}

function managedTutors(items) {
  return '<section class="card tutor-profile-panel"><h2>Approved tutors</h2>' +
    (items.length ? items.map(item => '<article class="tutor-review"><h3>' + text(item.name) + '</h3><p class="muted">' + text(item.subject) + '</p>' +
      '<details class="tutor-remove"><summary class="button subdued danger" aria-label="Remove tutor ' + text(item.name) + '">Remove tutor</summary>' +
      '<p>Remove ' + text(item.name) + ' from Browse tutors and end their teaching access? Existing bookings will remain.</p>' +
      '<div class="booking-actions"><button type="button" class="button subdued" data-tutor-remove-cancel>Cancel</button>' +
      '<button type="button" class="button subdued danger" data-tutor-remove="' + text(item.id) + '" aria-label="Confirm removal of ' +
      text(item.name) + '">Confirm removal</button></div></details></article>').join('') : '<p class="muted">No approved tutors to manage.</p>') + '</section>';
}

function panel({profile, slots, reviewer, reviews, canTeach, canRemove, managed}) {
  const status = {
    submitted: 'Application under review.',
    approved: canTeach ? 'Your profile is listed in Browse tutors. Add upcoming times so students can see when you teach.' : 'Ask the Studde admin to enable Tutor access for your approved profile.',
    declined: 'Your last application was declined. You can update it and apply again.',
    removed: 'Your tutor profile was removed. You can submit a new application for review.'
  }[profile?.status];
  return '<div class="teach-layout"><section class="card tutor-profile-panel"><h2>Tutor profile</h2>' +
    (status ? '<p class="tutor-notice" role="status">' + status + '</p>' :
      '<p class="muted">Set your subject, session length, and rate. Your display name and teaching profile appear in Browse tutors after approval.</p>') +
    (profile?.status === 'approved' ? '<h3>' + text(profile.name) + '</h3><p>' + text(profile.subject) + ' · ' + amount(profile.amount) +
      ' / ' + profile.minutes + ' min</p><p class="muted">' + text(profile.bio) + '</p>' : applicationForm(profile)) +
    '</section>' + (canTeach ? availability(profile, slots) : '') +
    (reviewer ? reviewQueue(reviews) : '') + (canRemove ? managedTutors(managed) : '') + '</div>';
}

export function mountTutorApplication(root, api, notify) {
  const lifecycle = new AbortController();
  const {signal} = lifecycle;
  root.innerHTML = '<p class="card muted" role="status">Loading tutor profile…</p>';

  function paint(data) {
    if (!signal.aborted) root.innerHTML = panel(data);
  }

  async function load() {
    try {
      paint(await api('/application'));
    } catch (error) {
      if (!signal.aborted) root.innerHTML = '<p class="card form-error" role="alert">' + text(error.message) + '</p>';
    }
  }

  root.addEventListener('submit', async event => {
    const form = event.target;
    const action = form.dataset.tutorProfileForm;
    if (!action) return;
    event.preventDefault();
    const fields = new FormData(form);
    const submit = form.querySelector('[type="submit"]');
    if (submit.disabled) return;
    submit.disabled = true;
    const errorMessage = form.querySelector('.form-error');
    errorMessage.hidden = true;
    const applying = action === 'application';
    const body = applying ? {
      name: fields.get('name'), subject: fields.get('subject'), bio: fields.get('bio'),
      amount: Math.round(Number(fields.get('rate')) * 100), minutes: Number(fields.get('minutes'))
    } : {startsAt: Date.parse(fields.get('date') + 'T' + fields.get('time') + ':00+05:45'), meetingUrl: fields.get('meetingUrl')};
    try {
      paint(await api(applying ? '/application' : '/application/availability', body));
      if (!signal.aborted) notify(applying ? 'Tutor application submitted.' : 'Availability added.');
    } catch (error) {
      errorMessage.textContent = error.message;
      errorMessage.hidden = false;
      submit.disabled = false;
    }
  }, {signal});

  root.addEventListener('click', async event => {
    const cancel = event.target.closest('[data-tutor-remove-cancel]');
    if (cancel) {
      const disclosure = cancel.closest('details');
      disclosure.open = false;
      disclosure.querySelector('summary').focus();
      return;
    }
    const remove = event.target.closest('[data-tutor-remove]');
    if (remove) {
      if (remove.disabled) return;
      remove.disabled = true;
      try {
        const result = await api('/application/remove-tutor', {id: remove.dataset.tutorRemove});
        paint(result);
        if (!signal.aborted) notify('Tutor removed from Browse tutors.');
      } catch (error) {
        if (!signal.aborted) notify(error.message, true);
        remove.disabled = false;
      }
      return;
    }
    const action = event.target.closest('[data-tutor-review], [data-tutor-slot-remove]');
    if (!action || action.disabled) return;
    const removal = action.dataset.tutorSlotRemove;
    const body = removal ? {id: removal} : {id: action.dataset.id, status: action.dataset.tutorReview};
    action.disabled = true;
    try {
      paint(await api('/application/' + (removal ? 'remove-slot' : 'review'), body));
      if (!signal.aborted) notify(removal ? 'Time removed.' : (body.status === 'approved' ? 'Application approved. The profile is listed in Browse tutors.' : 'Application declined.'));
    } catch (error) {
      if (!signal.aborted) notify(error.message, true);
      action.disabled = false;
    }
  }, {signal});

  void load();
  return () => lifecycle.abort();
}
