const enteredKey = 'studde-opened-cover';
const cover = document.querySelector('.book-cover');
const workspace = document.querySelector('.shell');
const entry = cover?.querySelector('.book-entry');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

function enteredThisSession() {
  try { return sessionStorage.getItem(enteredKey) === 'yes'; } catch { return false; }
}

if (entry && workspace && !location.hash && !enteredThisSession()) {
  let opening = false;
  let fallback;
  cover.hidden = false;
  workspace.inert = true;

  function reveal() {
    if (cover.hidden) return;
    clearTimeout(fallback);
    cover.hidden = true;
    workspace.inert = false;
    document.querySelector('#main').focus({preventScroll: true});
  }

  cover.addEventListener('animationend', event => {
    if (event.target === cover && event.animationName === 'cover-reveal') reveal();
  });
  window.addEventListener('hashchange', reveal);
  entry.addEventListener('click', event => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (opening) return;
    opening = true;
    try { sessionStorage.setItem(enteredKey, 'yes'); } catch {}
    history.replaceState(history.state, '', '#overview');
    if (reducedMotion.matches) {
      reveal();
    } else {
      cover.dataset.opening = '';
      fallback = setTimeout(reveal, 1000);
    }
  });
}
