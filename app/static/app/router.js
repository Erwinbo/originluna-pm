// router.js — History API 路由：把 location 解析为 {name, params}，匹配页面模块。
// 支持浏览器前进/后退、带 hash 的深链（#task=42 打开详情抽屉）。

export const ROUTES = [
  { name: 'login', re: /^\/login\/?$/ },
  { name: 'setup', re: /^\/setup\/?$/ },
  { name: 'dashboard', re: /^\/?$/ },
  { name: 'projects', re: /^\/projects\/?$/ },
  { name: 'project', re: /^\/p\/([^/]+)\/?$/, keys: ['key'] },
  { name: 'timeline', re: /^\/p\/([^/]+)\/timeline\/?$/, keys: ['key'] },
  { name: 'calendar', re: /^\/p\/([^/]+)\/calendar\/?$/, keys: ['key'] },
  { name: 'milestones', re: /^\/p\/([^/]+)\/milestones\/?$/, keys: ['key'] },
  { name: 'settings', re: /^\/p\/([^/]+)\/settings\/?$/, keys: ['key'] },
  { name: 'report', re: /^\/report\/?$/ },
  { name: 'search', re: /^\/search\/?$/ },
  { name: 'admin', re: /^\/admin\/?$/ },
];

export function parseLocation(loc = window.location) {
  let path = loc.pathname || '/';
  try { path = decodeURIComponent(path); } catch (_) { /* keep raw */ }
  const query = new URLSearchParams(loc.search || '');
  const hash = loc.hash || '';
  const params = {};
  for (const q of query.entries()) params[q[0]] = q[1];
  let matched = null;
  for (const r of ROUTES) {
    const m = r.re.exec(path);
    if (!m) continue;
    matched = { name: r.name, params: { ...params } };
    (r.keys || []).forEach((k, i) => { matched.params[k] = m[i + 1]; });
    break;
  }
  if (!matched) matched = { name: 'notfound', params: { ...params, path } };
  const taskHash = /#task=(\d+)/.exec(hash);
  if (taskHash) matched.params.task = taskHash[1];
  return matched;
}

export function navigate(url, { replace = false } = {}) {
  if (replace) history.replaceState({}, '', url);
  else history.pushState({}, '', url);
  dispatchRoute();
}

export function href(path, query) {
  if (!query) return path;
  const qs = new URLSearchParams(Object.entries(query).filter(([, v]) => v != null && v !== '')).toString();
  return qs ? `${path}?${qs}` : path;
}

let listener = null;
export function onRoute(fn) {
  listener = fn;
  window.addEventListener('popstate', () => dispatchRoute());
  // 拦截站内链接（<a href="/...">），保持 SPA 行为；外链/下载/新窗口放行
  document.addEventListener('click', (e) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = e.target.closest('a[href]');
    if (!a || a.target === '_blank' || a.hasAttribute('download')) return;
    const raw = a.getAttribute('href');
    if (!raw || /^([a-z]+:|\/\/)/i.test(raw)) return; // 绝对 URL / 协议链接走浏览器默认
    if (/^\/api\//.test(raw)) return; // 下载附件等
    e.preventDefault();
    const url = new URL(raw, location.origin);
    if (url.pathname === location.pathname && url.search === location.search && url.hash) {
      history.replaceState({}, '', url.pathname + url.search + url.hash);
      dispatchRoute();
      return;
    }
    history.pushState({}, '', url.pathname + url.search + url.hash);
    dispatchRoute();
  });
}
export function dispatchRoute() {
  if (listener) listener(parseLocation());
}
