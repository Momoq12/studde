const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'})[char]);
const roleLabels = {admin: 'Admin', student: 'Student', manager: 'Manager', tutor: 'Tutor'};
const roleDetails = {
  admin: 'Manage account roles and review tutor applications.',
  student: 'Use the planner, book sessions, and apply to become a tutor.',
  manager: 'Review tutor applications.',
  tutor: 'Add availability after your profile is approved and view teaching bookings.'
};
const returnToAccount = encodeURIComponent('/#account');

async function fetchAccount(path = '', data, signal) {
  const response = await fetch('/api/account' + path, {
    method: data ? 'POST' : 'GET',
    headers: data ? {'content-type': 'application/json'} : undefined,
    body: data ? JSON.stringify(data) : undefined,
    signal
  });
  const result = await response.json().catch(() => null);
  if (response.status === 401) return {signedOut: true};
  if (!response.ok || !result) throw new Error(result?.error ?? 'Account settings are unavailable. Try again shortly.');
  return result;
}

function assignmentList(items) {
  if (!items.length) return '<p class="muted">No additional role assignments.</p>';
  return '<table class="account-role-table"><thead><tr><th scope="col">Email</th><th scope="col">Role</th></tr></thead><tbody>' +
    items.map(item => '<tr><td>' + escape(item.email) + '</td><td>' + escape(roleLabels[item.role]) + '</td></tr>').join('') + '</tbody></table>';
}

export function renderAccount(main) {
  const view = main.querySelector('[data-account-view]');
  const lifecycle = new AbortController();
  const {signal} = lifecycle;
  const online = '<a class="button primary" href="/signin-with-chatgpt?return_to=' + returnToAccount + '" target="_top">Sign in with email</a>';
  const signOut = '<a class="button subdued" href="/signout-with-chatgpt?return_to=' + returnToAccount + '" target="_top" data-sign-out>Sign out</a>';
  view.innerHTML = '<div class="page-heading"><div><h1>Account</h1><p class="subtitle">Your sign-in email and Studde role.</p></div></div>' +
    '<div class="account-content"><p class="card muted" role="status">Loading your account…</p></div>';
  const content = view.querySelector('.account-content');

  async function loadAssignments() {
    const list = content.querySelector('[data-role-list]');
    try {
      const result = await fetchAccount('/roles', undefined, signal);
      if (!signal.aborted) list.innerHTML = assignmentList(result.assignments ?? []);
    } catch (error) {
      if (!signal.aborted) list.innerHTML = '<p class="form-error" role="alert">' + escape(error.message) + '</p>';
    }
  }

  function showAccount({email, role}) {
    const roleAction = role === 'admin' || role === 'manager' ? 'Review tutor applications' : role === 'tutor' ? 'Manage availability' : 'Become a tutor';
    content.innerHTML = '<section class="card account-panel"><h2>Signed in</h2><dl class="account-facts">' +
      '<div><dt>Email</dt><dd>' + escape(email) + '</dd></div><div><dt>Role</dt><dd>' + escape(roleLabels[role]) + '</dd></div></dl>' +
      '<p class="muted">' + escape(roleDetails[role]) + '</p><div class="account-actions"><a class="button subdued" href="#tutors?view=teach">' +
      roleAction + '</a>' + signOut + '</div></section>' +
      (role === 'admin' ? '<section class="card account-panel"><h2>Manage roles</h2>' +
        '<p class="muted">Assign Student, Manager, or Tutor to an email. Roles apply once the person has access to this private site.</p>' +
        '<form class="form-grid" data-role-form><div class="account-role-fields"><label>Email<input name="email" type="email" maxlength="254" autocomplete="off" placeholder="name@example.com" required></label>' +
        '<label>Role<select name="role"><option value="student">Student</option><option value="manager">Manager</option><option value="tutor">Tutor</option></select></label></div>' +
        '<div><button class="button primary" type="submit">Save role</button></div><p class="account-role-status" role="status" hidden></p></form>' +
        '<div data-role-list><p class="muted" role="status">Loading role assignments…</p></div></section>' : '');
    if (role === 'admin') void loadAssignments();
  }

  async function load() {
    try {
      const result = await fetchAccount('', undefined, signal);
      if (signal.aborted) return;
      if (result.signedOut) {
        content.innerHTML = '<section class="card account-panel"><h2>Sign in to Studde</h2><p class="muted">Use the email authorized for this private site.</p><div>' + online + '</div></section>';
        return;
      }
      showAccount(result);
    } catch (error) {
      if (!signal.aborted) content.innerHTML = '<p class="card form-error" role="alert">' + escape(error.message) + '</p>';
    }
  }

  content.addEventListener('submit', async event => {
    const form = event.target;
    if (!form.matches('[data-role-form]')) return;
    event.preventDefault();
    const submit = form.querySelector('[type="submit"]');
    if (submit.disabled) return;
    submit.disabled = true;
    const status = form.querySelector('.account-role-status');
    status.hidden = true;
    try {
      const result = await fetchAccount('/roles', Object.fromEntries(new FormData(form)), signal);
      if (result.signedOut) {
        await load();
        return;
      }
      status.textContent = roleLabels[result.role] + ' saved for ' + result.email + '.';
      status.classList.remove('form-error');
      status.hidden = false;
      await loadAssignments();
    } catch (error) {
      if (!signal.aborted) {
        status.textContent = error.message;
        status.classList.add('form-error');
        status.hidden = false;
      }
    } finally {
      submit.disabled = false;
    }
  }, {signal});

  void load();
  return () => lifecycle.abort();
}
