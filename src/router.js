// Hash based navigation so the Android back button and browser history work naturally.
const routes = {};
const stash = {};
let root = null;
let cleanup = null;

export function registerRoutes(r, el) { Object.assign(routes, r); root = el; }

export function go(name, params = {}, { replace = false } = {}) {
  stash[name] = params;
  const hash = `#/${name}${params.id ? '/' + params.id : ''}`;
  if (replace) history.replaceState({ name }, '', hash); else history.pushState({ name }, '', hash);
  render();
}

export function back() {
  if (history.length > 1) history.back(); else go('home', {}, { replace: true });
}

export function render() {
  const [, name = 'home', id] = (location.hash || '#/home').split('/');
  const view = routes[name] ? name : 'home';
  const params = { ...(stash[view] || {}) };
  if (id) params.id = id;
  if (cleanup) { try { cleanup(); } catch (e) { console.warn(e); } }
  document.querySelectorAll('.overlay').forEach((o) => o.remove());
  root.innerHTML = '';
  root.dataset.view = view;
  cleanup = routes[view](root, params) || null;
  window.scrollTo(0, 0);
}

window.addEventListener('popstate', render);
