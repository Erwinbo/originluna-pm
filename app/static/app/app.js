// app.js — 应用外壳：登录/初始化、侧栏 + 顶栏、路由分发、键盘快捷键、全局错误兜底。
import {
  api, state, loadMe, login, setupAdmin, logout, setupStatus, setUnauthorizedHandler, clearSession,
} from './api.js';
import {
  t, esc, icon, h, avatar, avatarStack, openModal, toast, toastError, skeleton, emptyState, roleLabel,
  projectRoleLabel, isoWeekKey,
} from './ui.js';
import { onRoute, navigate, href, parseLocation } from './router.js';
import { store, fetchProjects, fetchProjectMeta, invalidateProject, clearAllUsers, prefGet, prefSet, openNewTaskModal } from './store.js';
import { mountDrawer, openTask, closeTaskDrawer, setDrawerChangeHandler, drawerIsOpen } from './detail.js';

const $app = () => document.getElementById('app');
let shellUser = null;
let currentRoute = null;
let cleanup = null;
let lastKey = '';
let lastKeyAt = 0;
let paramSeq = 0; // 切换项目时让旧视图的任务失效
let pendingHashTask = null;

/* ------------------------------------------------------------------ */
/* 启动                                                                */
/* ------------------------------------------------------------------ */
async function boot() {
  const app = $app();
  app.innerHTML = `<div class="boot"><div class="boot-brand">${esc(t('brand'))}</div>${skeleton(3, 'row')}</div>`;
  let hashTask = null;
  const m = /#task=(\d+)/.exec(location.hash);
  if (m) { hashTask = m[1]; pendingHashTask = hashTask; }
  try {
    await loadMe();
  } catch (err) {
    if (err.status !== 401) {
      app.innerHTML = `<div class="empty"><p>${esc(err.message || t('errorNetwork'))}</p><button class="btn" data-action="retry">${esc(t('retry'))}</button></div>`;
      app.querySelector('[data-action=retry]').onclick = boot;
      return;
    }
    // 未登录：确认是否需要初始化
    try { const s = await setupStatus(); state.setupNeeded = !!s.needs_setup; } catch (_) { state.setupNeeded = false; }
    clearSession();
    shellUser = null;
    const path = location.pathname.replace(/\/+$/, '') || '/';
    if (state.setupNeeded && path !== '/setup') { navigate('/setup', { replace: true }); return; }
    if (!state.setupNeeded && path !== '/login') { navigate('/login', { replace: true }); return; }
    renderAuthPage(state.setupNeeded ? 'setup' : 'login');
    return;
  }
  shellUser = null;
  buildShell();
  dispatch();
  if (pendingHashTask) {
    const id = pendingHashTask;
    pendingHashTask = null;
    setTimeout(() => openTask(id, null), 60);
  }
}

setUnauthorizedHandler(() => {
  shellUser = null;
  clearAllUsers();
  clearSession();
  toast(t('loginSub'), 'warn');
  if (location.pathname !== '/login') navigate('/login', { replace: true });
  else renderAuthPage('login');
});

/* ------------------------------------------------------------------ */
/* 登录 / 初始化                                                        */
/* ------------------------------------------------------------------ */
function renderAuthPage(mode) {
  teardown();
  const app = $app();
  document.body.classList.remove('has-shell');
  app.innerHTML = `<div class="auth-page">
    <div class="auth-card glass">
      <div class="auth-brand"><span class="brand-mark">${icon('board')}</span><span>${esc(t('brand'))}</span></div>
      <h1>${esc(mode === 'setup' ? t('setupTitle') : t('loginTitle'))}</h1>
      <p class="auth-sub">${esc(mode === 'setup' ? t('setupSub') : t('loginSub'))}</p>
      <form class="auth-form" novalidate autocomplete="on">
        ${mode === 'setup' ? `
          <label class="field"><span>${esc(t('displayName'))}</span><input class="input" name="display_name" autocomplete="name" maxlength="64"></label>
          <label class="field"><span>${esc(t('email'))}</span><input class="input" type="email" name="email" autocomplete="email" maxlength="128"></label>` : ''}
        <label class="field"><span>${esc(t('username'))}</span><input class="input" name="username" autocomplete="username" required autofocus></label>
        <label class="field"><span>${esc(t('password'))}</span><input class="input" name="password" type="password"
          autocomplete="${mode === 'setup' ? 'new-password' : 'current-password'}" required minlength="6"></label>
        ${mode === 'setup' ? `<label class="field"><span>${esc(t('passwordConfirm'))}</span><input class="input" name="password_confirm" type="password" autocomplete="new-password" required></label>` : ''}
        <div class="inline-error" data-error hidden></div>
        <button class="btn btn-primary btn-lg btn-block" type="submit">${esc(mode === 'setup' ? t('setupBtn') : t('loginBtn'))}</button>
      </form>
      ${mode === 'login' ? `<p class="auth-hint muted">${esc(t('firstLoginHint'))}</p>` : ''}
      <div class="auth-switch"><button class="btn btn-link btn-sm" type="button" data-switch>${esc(mode === 'setup' ? t('goLogin') : t('setupTitle'))}</button></div>
    </div>
  </div>`;
  const form = app.querySelector('form');
  const errBox = app.querySelector('[data-error]');
  const showErr = (msg) => { errBox.hidden = false; errBox.textContent = msg; };
  app.querySelector('[data-switch]').onclick = () => navigate(mode === 'setup' ? '/login' : '/setup');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    errBox.hidden = true;
    const fd = new FormData(form);
    const username = String(fd.get('username') || '').trim();
    const password = String(fd.get('password') || '');
    if (!username) { showErr(t('fieldUsername')); form.elements.username.focus(); return; }
    if (!password) { showErr(t('fieldPassword')); form.elements.password.focus(); return; }
    if (mode === 'setup') {
      if (password.length < 6) { showErr(t('fieldPwdMin')); return; }
      if (password !== String(fd.get('password_confirm') || '')) { showErr(t('fieldPwdMismatch')); return; }
    }
    const btn = form.querySelector('button[type=submit]');
    btn.disabled = true;
    btn.textContent = t('saving');
    try {
      if (mode === 'setup') {
        await setupAdmin({
          username, password, password_confirm: password,
          display_name: String(fd.get('display_name') || '').trim() || undefined,
          email: String(fd.get('email') || '').trim() || undefined,
        });
      } else {
        await login(username, password);
      }
      store.meta.clear(); store.projects = null; clearAllUsers();
      history.replaceState({}, '', '/');
      shellUser = null;
      buildShell();
      dispatch();
    } catch (err) {
      if (mode === 'login' && err.status === 401) showErr(t('loginError'));
      else showErr(err.message || t('errorNetwork'));
      if (err.code === 'setup_done') { state.setupNeeded = false; }
      btn.disabled = false;
      btn.textContent = mode === 'setup' ? t('setupBtn') : t('loginBtn');
      form.elements.password.select();
    }
  });
}

function teardown() {
  if (cleanup) { try { cleanup(); } catch (_) { /* ignore */ } cleanup = null; }
  const host = document.getElementById('page');
  if (host) host.replaceChildren();
  const drawer = document.getElementById('drawer-root');
  if (drawer) drawer.replaceChildren();
}

/* ------------------------------------------------------------------ */
/* 外壳                                                                */
/* ------------------------------------------------------------------ */
function buildShell() {
  if (!state.user) return;
  shellUser = state.user;
  document.body.classList.add('has-shell');
  const app = $app();
  app.innerHTML = `<div class="shell">
    <aside class="sidebar" id="sidebar"></aside>
    <div class="main">
      <header class="topbar" id="topbar"></header>
      <main class="content" id="content"></main>
      <div class="drawer-root" id="drawer-root"></div>
    </div>
  </div>
  <div class="small-screen-note">${icon('alert')}<span>${esc(t('smallScreen'))}</span></div>`;
  mountDrawer(document.getElementById('drawer-root'));
  renderSidebar();
  renderTopbar();
  // 首帧先给侧栏/顶栏喂数据：项目列表 → 当前项目元数据（严格串行，见 preloadShell）
  preloadShell().then(() => { if (state.user) { renderSidebar(); renderTopbar(); } }).catch(() => {});
  document.getElementById('topbar').addEventListener('click', onTopbarClick);
  setupKeyboard();
  setDrawerChangeHandler((key) => {
    // 抽屉改了任务：让当前视图自行决定刷新方式（各视图监听自定义事件）
    window.dispatchEvent(new CustomEvent('pm:task-changed', { detail: { key } }));
  });
}

let preloadSeq = 0;
/** 串行预取侧栏/顶栏所需数据。后端 db.get_db 每个请求只保留一个模块级连接，
 *  并发请求会互相覆盖（已知后端缺陷），因此前端不在首帧同时发多个请求。 */
async function preloadShell() {
  const seq = ++preloadSeq;
  try {
    if (!store.projects) await fetchProjects(true);
    if (seq !== preloadSeq) return;
    const pkey = (parseLocation().params || {}).key;
    if (pkey && !store.meta.has(pkey)) await fetchProjectMeta(pkey);
  } catch (_) { /* 侧栏数据失败不阻塞页面 */ }
}

function collapsedSidebar() {
  return document.documentElement.classList.contains('sidebar-collapsed');
}

function renderSidebar() {
  const sb = document.getElementById('sidebar');
  if (!sb) return;
  const route = currentRoute || { name: '' };
  const items = [
    { id: 'dashboard', label: 'navDashboard', icon: 'dashboard', href: '/' },
    { id: 'projects', label: 'navProjects', icon: 'projects', href: '/projects' },
    { id: 'search', label: 'navSearch', icon: 'search', href: '/search' },
    { id: 'report', label: 'navReport', icon: 'report', href: '/report' },
    { id: 'admin', label: 'navSettings', icon: 'settings', href: '/admin', adminOnly: true },
  ];
  const projects = (store.projects || []).filter((p) => !p.is_archived).slice(0, 8);
  const activeProject = route.params && route.params.key;
  sb.innerHTML = `<div class="sb-brand">
      <a class="sb-brand-link" href="/" title="${esc(t('brand'))}">
        <span class="brand-mark">${icon('board')}</span>
        <span class="sb-brand-text"><b>${esc(t('brand'))}</b><small>${esc(t('brandSub'))}</small></span>
      </a>
    </div>
    <nav class="sb-nav" aria-label="${esc(t('brandSub'))}">
      ${items.filter((it) => !(it.adminOnly && state.user.role !== 'admin')).map((it) => `
        <a class="sb-item ${route.name === it.id || (it.id === 'dashboard' && route.name === 'dashboard') ? 'is-active' : ''}" href="${it.href}" title="${esc(t(it.label))}">
          <span class="sb-ico">${icon(it.icon)}</span><span class="sb-label">${esc(t(it.label))}</span>
        </a>`).join('')}
    </nav>
    <div class="sb-section">
      <span class="sb-section-label">${esc(t('navProjects'))}</span>
      ${projects.length ? projects.map((p) => `
        <a class="sb-item sb-project ${activeProject === p.key ? 'is-active' : ''}" href="/p/${esc(p.key)}" title="${esc(p.name)}">
          <span class="sb-dot" style="background:${esc(p.color || '#0071e3')}"></span>
          <span class="sb-label">${esc(p.name)}</span>
          ${p.counts && p.counts.overdue ? `<span class="sb-badge" title="${esc(t('overdue'))}">${p.counts.overdue}</span>` : ''}
        </a>`).join('') : `<div class="sb-empty muted">${esc(t('projectsEmpty'))}</div>`}
      <a class="sb-item sb-add" href="/projects" title="${esc(t('projectsEmptyAction'))}">
        <span class="sb-ico">${icon('plus')}</span><span class="sb-label">${esc(t('newProject'))}</span>
      </a>
    </div>
    <div class="sb-foot">
      <button class="sb-item sb-toggle" data-act="sidebar-toggle" title="${esc(t('sidebarCollapse'))}">
        <span class="sb-ico">${icon(collapsedSidebar() ? 'expand' : 'collapse')}</span><span class="sb-label">${esc(t('sidebarCollapse'))}</span>
      </button>
      <a class="sb-item" href="/admin" title="${esc(t('keyboardTitle'))}" data-act="kbd-help">
        <span class="sb-ico">${icon('keyboard')}</span><span class="sb-label">${esc(t('keyboardHint'))}</span>
      </a>
    </div>`;
  document.querySelectorAll('.sidebar, .main').forEach((n) => n.classList.remove('loading'));
  sb.onclick = (e) => {
    const act = e.target.closest('[data-act]');
    if (!act) return;
    if (act.dataset.act === 'sidebar-toggle') {
      document.documentElement.classList.toggle('sidebar-collapsed');
      prefSet('sidebarCollapsed', collapsedSidebar());
      renderSidebar();
    } else if (act.dataset.act === 'kbd-help') {
      e.preventDefault();
      showKbdHelp();
    }
  };
}

function renderTopbar() {
  const route = currentRoute || {};
  const crumbs = breadcrumbFor(route);
  const projectKey = route.params && route.params.key;
  const users = (store.users || []).slice(0, 6);
  const tb = document.getElementById('topbar');
  if (!tb) return;
  tb.innerHTML = `<nav class="crumbs" aria-label="breadcrumb">${crumbs.map((c, i) => `
      ${i ? `<span class="crumb-sep">${icon('chevronRight')}</span>` : ''}
      ${c.href ? `<a class="crumb" href="${esc(c.href)}">${esc(c.label)}</a>` : `<span class="crumb is-current">${esc(c.label)}</span>`}`).join('')}
    </nav>
    <div class="topbar-actions">
      ${projectKey && users.length ? `<span class="topbar-members" title="${esc(t('members'))}">${avatarStack(users, 5)}</span>` : ''}
      <div class="searchbox">
        <span class="searchbox-ico">${icon('search')}</span>
        <input class="input search-input" id="global-search" type="search" placeholder="${esc(t('searchPlaceholder'))}" aria-label="${esc(t('search'))}" value="${esc(route.name === 'search' ? (route.params.q || '') : '')}">
        <kbd class="kbd">/</kbd>
      </div>
      <div class="user-menu">
        <button class="user-btn" data-act="user-menu" aria-haspopup="menu" aria-expanded="false">
          ${avatar(state.user, 'sm')}<span class="user-name">${esc(state.user.display_name || state.user.username)}</span>${icon('chevronDown', 'sm')}
        </button>
        <div class="menu glass" role="menu" hidden>
          <div class="menu-head">${esc(state.user.display_name || state.user.username)}<span>${esc(roleLabel(state.user.role))} · ${esc(state.user.username)}</span></div>
          ${state.user.role === 'admin' ? `<a class="menu-item" role="menuitem" href="/admin">${icon('settings')}${esc(t('navSettings'))}</a>` : ''}
          <a class="menu-item" role="menuitem" href="/report">${icon('report')}${esc(t('navReport'))}</a>
          <button class="menu-item" role="menuitem" data-act="show-help">${icon('keyboard')}${esc(t('keyboardTitle'))}</button>
          <button class="menu-item is-danger" role="menuitem" data-act="logout">${icon('logout')}${esc(t('logout'))}</button>
        </div>
      </div>
    </div>`;
  const input = tb.querySelector('#global-search');
  let timer = null;
  input.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      const q = input.value.trim();
      if (!q) return;
      if (currentRoute && currentRoute.name === 'search') {
        history.replaceState({}, '', href('/search', { q }));
        dispatch();
      } else navigate(href('/search', { q }));
    }, 350);
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); const q = input.value.trim(); if (q) navigate(href('/search', { q })); input.blur(); }
    if (e.key === 'Escape') { input.blur(); }
  });
}

function breadcrumbFor(route) {
  const meta = route.params && route.params.key ? store.meta.get(route.params.key) : null;
  const proj = meta ? meta.project : null;
  const projCrumb = { label: proj ? proj.name : (route.params && route.params.key) || '', href: `/p/${route.params && route.params.key}` };
  switch (route.name) {
    case 'dashboard': return [{ label: t('dashTitle') }];
    case 'projects': return [{ label: t('projectsTitle') }];
    case 'project': {
      const view = route.params.view === 'list' ? ` · ${t('viewList')}` : '';
      return [{ label: t('projectsTitle'), href: '/projects' }, { label: projCrumb.label + view }];
    }
    case 'timeline': return [{ label: t('projectsTitle'), href: '/projects' }, projCrumb, { label: t('viewTimeline') }];
    case 'calendar': return [{ label: t('projectsTitle'), href: '/projects' }, projCrumb, { label: t('viewCalendar') }];
    case 'milestones': return [{ label: t('projectsTitle'), href: '/projects' }, projCrumb, { label: t('viewMilestones') }];
    case 'settings': return [{ label: t('projectsTitle'), href: '/projects' }, projCrumb, { label: t('viewSettings') }];
    case 'report': return [{ label: t('reportTitle') }];
    case 'search': return [{ label: t('searchTitle') }];
    case 'admin': return [{ label: t('adminTitle') }];
    case 'login': return [{ label: t('loginTitle') }];
    case 'setup': return [{ label: t('setupTitle') }];
    default: return [{ label: t('notFoundTitle') }];
  }
}

async function onTopbarClick(e) {
  const act = e.target.closest('[data-act]');
  if (!act) return;
  if (act.dataset.act === 'user-menu') {
    const menu = e.currentTarget.querySelector('.menu');
    menu.hidden = !menu.hidden;
    act.setAttribute('aria-expanded', String(!menu.hidden));
  } else if (act.dataset.act === 'show-help') {
    e.currentTarget.querySelector('.menu').hidden = true;
    showKbdHelp();
  } else if (act.dataset.act === 'logout') {
    await logout();
    shellUser = null;
    store.meta.clear(); store.projects = null; clearAllUsers();
    navigate('/login');
  }
}
document.addEventListener('click', (e) => {
  const menu = document.querySelector('.menu:not([hidden])');
  if (menu && !e.target.closest('.user-menu')) menu.hidden = true;
});

/* ------------------------------------------------------------------ */
/* 访问守卫                                                            */
/* ------------------------------------------------------------------ */
const ADMIN_ONLY = new Set(['admin']);
async function guard(route) {
  if (!state.user) {
    location.href = '/login';
    return false;
  }
  if (ADMIN_ONLY.has(route.name) && state.user.role !== 'admin') {
    const content = document.getElementById('content');
    content.innerHTML = emptyState(t('adminOnly'), t('backToProjects'), 'goto-projects', 'lock');
    content.querySelector('[data-action=goto-projects]').onclick = () => navigate('/');
    return false;
  }
  return true;
}

/* ------------------------------------------------------------------ */
/* 路由分发                                                            */
/* ------------------------------------------------------------------ */
export async function dispatch() {
  const route = onRoute0();
  if (!route) return;
  currentRoute = route;
  if (!state.user) {
    if (route.name === 'setup') renderAuthPage('setup');
    else renderAuthPage('login');
    return;
  }
  if (route.name === 'login' || route.name === 'setup') {
    if (route.name === 'setup' && !state.setupNeeded) navigate('/', { replace: true });
    else if (route.name === 'login') navigate('/', { replace: true });
    return;
  }
  if (!shellUser) buildShell();
  if (!(await guard(route))) return;
  // 换页时关闭旧视图（抽屉保留，除非切到别的项目）
  if (cleanup) { try { cleanup(); } catch (_) { /* ignore */ } cleanup = null; }
  const content = document.getElementById('content');
  if (!content) return;
  content.replaceChildren();
  window.scrollTo(0, 0);
  if (route.params && route.params.key && store.meta.has(route.params.key)) {
    // 已有项目元数据：立刻渲染顶栏（项目名/成员）
  }
  renderTopbar();
  const seq = ++paramSeq;
  // 非项目页（周报/管理/列表/仪表盘）需要完整的项目列表来组侧栏与下拉：先串行取回再渲染
  if (!(route.params && route.params.key) && ['dashboard', 'projects', 'report', 'admin', 'search'].includes(route.name)) {
    try { await preloadShell(); } catch (_) { /* 侧栏失败不阻塞页面 */ }
    if (seq !== paramSeq) return;
    renderSidebar();
    renderTopbar();
  }
  try {
    switch (route.name) {
      case 'dashboard': cleanup = await pageDashboard(content, route); break;
      case 'projects': cleanup = await pageProjects(content, route); break;
      case 'project': cleanup = await pageProject(content, route, seq); break;
      case 'timeline': cleanup = await pageProjectSub(content, route, 'timeline', seq); break;
      case 'calendar': cleanup = await pageProjectSub(content, route, 'calendar', seq); break;
      case 'milestones': cleanup = await pageProjectSub(content, route, 'milestones', seq); break;
      case 'settings': cleanup = await pageProjectSub(content, route, 'settings', seq); break;
      case 'report': cleanup = await pageReport(content, route); break;
      case 'search': cleanup = await pageSearch(content, route); break;
      case 'admin': cleanup = await pageAdmin(content, route); break;
      default: pageNotFound(content); break;
    }
  } catch (err) {
    if (err.status === 401) return;
    content.innerHTML = `<div class="empty"><p>${esc(err.message || t('errorReload'))}</p><button class="btn btn-primary" data-action="retry">${esc(t('retry'))}</button></div>`;
    content.querySelector('[data-action=retry]').onclick = () => dispatch();
    return;
  }
  if (seq !== paramSeq) return;
  renderSidebar();
  renderTopbar();
  // 记录页面标题（无障碍）
  if (route.name === 'project' && store.meta.has(route.params.key)) {
    document.title = `${store.meta.get(route.params.key).project.name} · ${t('appTitle')}`;
  } else {
    document.title = t('appTitle');
  }
  pendingDeepLink(route);
}

function pendingDeepLink(route) {
  if (!route.params || !route.params.task) return;
  const id = route.params.task;
  setTimeout(() => openTask(id, route.params.key || null), 30);
}

function onRoute0() { return parseLocation(); }

/* ------------------------------------------------------------------ */
/* 页面：仪表盘                                                         */
/* ------------------------------------------------------------------ */
async function pageDashboard(content, route) {
  content.innerHTML = `<div class="page">
    <div class="page-head"><div><h1>${esc(t('dashTitle'))}</h1><p class="muted">${esc(t('dashSub'))}</p></div>
      <div class="page-actions">${['admin', 'manager', 'member'].includes(state.user.role) ? `<button class="btn btn-primary" data-act="new-task">${icon('plus')}${esc(t('newTask'))}</button>` : ''}</div></div>
    <div class="dash-grid">${skeleton(4, 'card')}</div></div>`;
  const dash = await api.get('/api/dashboard');
  renderSidebar();
  const byProject = (list) => {
    const map = new Map();
    for (const task of list) {
      if (!map.has(task.project_key)) map.set(task.project_key, { name: task.project_name, tasks: [] });
      map.get(task.project_key).tasks.push(task);
    }
    return map;
  };
  const taskRow = (task, { showProject = false } = {}) => `<button class="dash-task" data-task="${task.id}" data-key="${esc(task.project_key)}">
      <span class="task-key">${esc(task.key)}</span>
      <span class="dash-task-title">${esc(task.title)}</span>
      ${showProject ? `<span class="chip chip-xs chip-project" style="--tag:${esc(projectColor(task.project_key))}">${esc(task.project_name || task.project_key)}</span>` : ''}
      ${task.milestone_name ? `<span class="chip ms-chip" title="${esc(task.milestone_name)}">${task.is_hard_milestone ? '<span class="star-small"></span>' : ''}${esc(task.milestone_name)}</span>` : ''}
      <span class="spacer"></span>
      ${avatar(task.assignee_id ? { display_name: task.assignee_name, color: colorOfUser(task.assignee_id) } : null, 'xs')}
      <span class="dash-due ${task.is_overdue ? 'is-overdue' : task.due_date === dash.today_date ? 'is-today' : ''}">${esc(dueText(task, dash.today_date))}</span>
    </button>`;
  const overdueMap = byProject(dash.overdue || []);
  const week = (dash.week || []).slice();
  const todaySet = new Set((dash.today || []).map((x) => x.id));
  const weekOnly = week.filter((x) => !todaySet.has(x.id));
  const mine = dash.mine || [];
  const ms = dash.milestones || [];
  const acts = dash.activities || [];

  const msCard = (m) => {
    const left = m.days_left;
    const tone = left < 0 ? 'is-past' : left <= 7 ? 'is-soon' : '';
    return `<button class="ms-row ${m.is_hard ? 'is-hard' : ''}" data-ms-go="${esc(m.project_key)}?filters=${encodeURIComponent('milestone:' + m.id)}">
      <span class="ms-row-name">${m.is_hard ? '<span class="star-glyph"></span>' : ''}${esc(m.name)}</span>
      ${m.gate ? `<span class="gate-chip">${esc(m.gate)}</span>` : ''}
      <span class="chip chip-xs chip-project" style="--tag:${esc(projectColor(m.project_key))}">${esc(m.project_name || m.project_key)}</span>
      <span class="spacer"></span>
      <span class="dash-countdown ${tone}">${left < 0 ? `${esc(t('msOverdueBy'))} ${Math.abs(left)} ${esc(t('msDays'))}` : left === 0 ? esc(t('today')) : `${left} ${esc(t('msDays'))}`}</span>
      <span class="muted nowrap">${esc(m.due_date)}</span>
    </button>`;
  };

  const cards = `<section class="dash-col">
    <div class="card-block glass is-overdue-block">
      <div class="block-head"><h2>${esc(t('dashOverdue'))}<span class="count-badge is-danger">${(dash.overdue || []).length}</span></h2><span class="muted">${esc(t('dashOverdueHint'))}</span></div>
      ${overdueMap.size ? [...overdueMap.entries()].map(([pk, g]) => `<div class="dash-group">
        <div class="dash-group-head"><a href="/p/${esc(pk)}" class="dash-group-name"><span class="sb-dot" style="background:${esc(projectColor(pk))}"></span>${esc(g.name || pk)}</a><span class="muted">${g.tasks.length}</span></div>
        ${g.tasks.map((x) => taskRow(x)).join('')}</div>`).join('') : `<p class="empty-line">${esc(t('dashEmptyOverdue'))}</p>`}
    </div>
    <div class="card-block glass">
      <div class="block-head"><h2>${esc(t('dashToday'))}<span class="count-badge">${(dash.today || []).length + weekOnly.length}</span></h2><span class="muted">${esc(t('dashTodayHint'))}</span></div>
      ${(dash.today || []).length + weekOnly.length ? `${(dash.today || []).map((x) => taskRow(x, { showProject: true })).join('')}${weekOnly.map((x) => taskRow(x, { showProject: true })).join('')}` : `<p class="empty-line">${esc(t('dashEmptyToday'))}</p>`}
    </div>
    <div class="card-block glass">
      <div class="block-head"><h2>${esc(t('dashMine'))}<span class="count-badge">${mine.length}</span></h2><span class="muted">${esc(t('dashMineHint'))}</span></div>
      ${mine.length ? mine.slice(0, 12).map((x) => taskRow(x, { showProject: true })).join('') : `<div class="empty-line">${esc(t('dashEmptyMine'))}
        <button class="btn btn-sm" data-act="new-task">${esc(t('dashCreateTask'))}</button></div>`}
    </div>
  </section>
  <section class="dash-col dash-col-side">
    <div class="card-block glass">
      <div class="block-head"><h2>${esc(t('dashMilestones'))}<span class="count-badge is-purple">${ms.length}</span></h2><span class="muted">${esc(t('dashMilestonesHint'))}</span></div>
      ${ms.length ? ms.map(msCard).join('') : `<p class="empty-line">${esc(t('dashEmptyMs'))}</p>`}
    </div>
    <div class="card-block glass">
      <div class="block-head"><h2>${esc(t('dashActivity'))}</h2><span class="muted">${esc(t('dashActivityHint'))}</span></div>
      <ul class="activity-list">
        ${acts.length ? acts.map((a) => `<li class="activity-item">
          ${avatar({ display_name: a.user_name, color: '#8e8e93' }, 'xs')}
          <div class="activity-body"><span class="activity-text"><b>${esc(a.user_name || t('unknownUser'))}</b> ${esc(a.label || a.event)}
            ${a.task_id ? `<a class="activity-link" href="/p/${esc(a.project_key)}#task=${a.task_id}">${esc(a.task_title || ('#' + a.task_id))}</a>` : esc(a.detail || '')}</span>
            <span class="muted">${esc(relTime(a.created_at))} · ${esc(a.project_key)}</span></div></li>`).join('') : `<li class="empty-line">${esc(t('dashEmptyAct'))}</li>`}
      </ul>
    </div>
  </section>`;

  content.querySelector('.dash-grid').outerHTML = `<div class="dash-grid">${cards}</div>`;
  if (!(store.projects || []).length) {
    content.querySelector('.page-actions').innerHTML = `<button class="btn btn-primary" data-action="create-project">${icon('plus')}${esc(t('newProject'))}</button>`;
  }
  const onClick = async (e) => {
    const task = e.target.closest('[data-task]');
    if (task) { openTask(task.dataset.task, task.dataset.key); return; }
    const msBtn = e.target.closest('[data-ms-go]');
    if (msBtn) { const [k, q] = msBtn.dataset.msGo.split('?'); navigate(`${k}?${q}`); return; }
    const act = e.target.closest('[data-action],[data-act]');
    if (!act) return;
    if (act.dataset.act === 'new-task') {
      e.preventDefault();
      await quickNewTask();
    }
  };
  content.addEventListener('click', onClick);
  return () => content.removeEventListener('click', onClick);
}

async function quickNewTask() {
  const projs = await fetchProjects(true).catch(() => []);
  if (!projs.length) { navigate('/projects'); return; }
  if (projs.length === 1) { openNewTaskModalFor(projs[0].key); return; }
  const body = h('div', { class: 'form-grid' });
  body.innerHTML = `<label class="field field-wide"><span>${esc(t('reportProject'))}</span>
    <select class="select" name="project">${projs.map((p) => `<option value="${esc(p.key)}">${esc(p.name)}（${esc(p.key)}）</option>`).join('')}</select></label>`;
  const foot = h('div', { class: 'row-end' }, [
    h('button', { class: 'btn', text: t('cancel'), onclick: () => m.close(null) }),
    h('button', { class: 'btn btn-primary', text: t('confirm'), onclick: () => { const k = body.querySelector('select').value; m.close(true); openNewTaskModalFor(k); } }),
  ]);
  const m = openModal({ title: t('reportProject'), body, footer: foot });
}

async function openNewTaskModalFor(key) {
  try {
    const meta = await fetchProjectMeta(key);
    openNewTaskModal({
      projectKey: key, columns: meta.columns, swimlanes: meta.swimlanes, milestoneList: meta.milestones,
      onCreated: () => {
        // 看板自己监听 pm:task-changed 做局部刷新；其它视图直接回看板，保证新任务可见。
        window.dispatchEvent(new CustomEvent('pm:task-changed', { detail: { key } }));
        if (location.pathname !== `/p/${encodeURIComponent(key)}`) navigate(`/p/${encodeURIComponent(key)}`);
      },
    });
  } catch (err) { toastError(err); }
}

/* ------------------------------------------------------------------ */
/* 页面：项目列表                                                       */
/* ------------------------------------------------------------------ */
async function pageProjects(content, route) {
  content.innerHTML = `<div class="page"><div class="page-head"><div><h1>${esc(t('projectsTitle'))}</h1><p class="muted">${esc(t('projectsSub'))}</p></div></div>${skeleton(3, 'card')}</div>`;
  const includeArchived = route.params.archived === '1';
  const list = await api.get('/api/projects', { include_archived: includeArchived });
  store.projects = list;
  renderSidebar();
  const canCreate = ['admin', 'manager'].includes(state.user.role);
  const cards = list.map((p) => `<a class="project-card glass ${p.is_archived ? 'is-archived' : ''}" href="/p/${esc(p.key)}" style="--proj:${esc(p.color || '#0071e3')}">
      <div class="pc-head"><span class="pc-key">${esc(p.key)}</span>
        <span class="status-dot status-${esc(p.status)}">${esc(t(p.status === 'active' ? 'statusActive' : p.status === 'paused' ? 'statusPaused' : 'statusDone'))}</span>
        ${p.is_archived ? `<span class="pill pill-quiet">${esc(t('archived'))}</span>` : ''}</div>
      <h3 class="pc-name">${esc(p.name)}</h3>
      <p class="pc-desc">${esc(p.description || t('none'))}</p>
      <div class="pc-stats">
        <span><b>${p.counts.open}</b>${esc(t('countOpen'))}</span>
        <span class="${p.counts.overdue ? 'is-red' : ''}"><b>${p.counts.overdue}</b>${esc(t('countOverdue'))}</span>
        <span><b>${p.counts.mine}</b>${esc(t('countMine'))}</span>
        <span><b>${p.counts.total}</b>${esc(t('countTotal'))}</span>
      </div>
      <div class="pc-foot">${avatar({ display_name: p.owner_name, color: '#8e7cc3' }, 'xs')}<span>${esc(p.owner_name || '')}</span>
        <span class="spacer"></span><span class="muted">${esc(p.start_date || '')}${p.end_date ? ' → ' + esc(p.end_date) : ''}</span></div>
    </a>`).join('');
  content.innerHTML = `<div class="page">
    <div class="page-head"><div><h1>${esc(t('projectsTitle'))}</h1><p class="muted">${esc(t('projectsSub'))}</p></div>
      <div class="page-actions">
        ${state.user.role === 'admin' ? `<label class="check-line"><input type="checkbox" data-act="archived" ${includeArchived ? 'checked' : ''}><span>${esc(t('archivedToggle'))}</span></label>` : ''}
        ${canCreate ? `<button class="btn btn-primary" data-act="new-project">${icon('plus')}${esc(t('newProject'))}</button>` : ''}
      </div></div>
    ${list.length ? `<div class="project-grid">${cards}</div>` : emptyState(t('projectsEmpty'), canCreate ? t('projectsEmptyAction') : '', 'new-project', 'projects')}
  </div>`;
  const onCheck = async (e) => {
    const cb = e.target.closest('[data-act=archived]');
    if (cb) navigate(cb.checked ? '/projects?archived=1' : '/projects');
  };
  const onClick = async (e) => {
    const act = e.target.closest('[data-act=new-project]');
    if (!act) return;
    e.preventDefault();
    openProjectModal();
  };
  content.addEventListener('change', onCheck);
  content.addEventListener('click', onClick);
  return () => { content.removeEventListener('change', onCheck); content.removeEventListener('click', onClick); };
}

function openProjectModal() {
  const body = h('form', { class: 'form-grid', autocomplete: 'off' });
  body.innerHTML = `
    <label class="field"><span>${esc(t('projectKey'))}</span><input class="input mono" name="key" required maxlength="24" pattern="[A-Za-z][A-Za-z0-9_\\-]*" placeholder="FAB"></label>
    <label class="field"><span>${esc(t('projectName'))}</span><input class="input" name="name" required maxlength="100"></label>
    <label class="field field-wide"><span>${esc(t('projectDesc'))}</span><textarea class="textarea" name="description" rows="2"></textarea></label>
    <label class="field"><span>${esc(t('projectStart'))}</span><input class="input" type="date" name="start_date"></label>
    <label class="field"><span>${esc(t('projectEnd'))}</span><input class="input" type="date" name="end_date"></label>
    <label class="field"><span>${esc(t('projectColor'))}</span><input class="input input-color" type="color" name="color" value="#0071e3"></label>
    <p class="muted field-wide">${esc(t('createProjectHint'))}</p>`;
  const foot = h('div', { class: 'row-end' }, [
    h('button', { class: 'btn', type: 'button', text: t('cancel'), onclick: () => m.close(null) }),
    h('button', { class: 'btn btn-primary', text: t('create'), onclick: () => submit() }),
  ]);
  const m = openModal({ title: t('createProjectTitle'), body, footer: foot, submitOnEnter: () => submit() });
  let busy = false;
  async function submit() {
    if (busy) return;
    const fd = new FormData(body);
    const payload = {};
    for (const k of ['key', 'name', 'description', 'start_date', 'end_date', 'color']) {
      const v = String(fd.get(k) || '').trim();
      if (v) payload[k] = k === 'key' ? v.toUpperCase() : v;
    }
    if (!payload.key || !payload.name) { toast(t('createProjectHint'), 'error'); return; }
    busy = true;
    try {
      const proj = await api.post('/api/projects', payload);
      store.projects = null;
      await fetchProjects(true);
      toast(t('projectCreated'), 'success');
      m.close(true);
      navigate(`/p/${encodeURIComponent(proj.key)}`);
    } catch (err) { if (err.status !== 401) toastError(err); }
    finally { busy = false; }
  }
  body.addEventListener('submit', (e) => { e.preventDefault(); submit(); });
}

/* ------------------------------------------------------------------ */
/* 页面：项目（看板 / 列表 / 甘特 / 日历 / 里程碑 / 设置）                */
/* ------------------------------------------------------------------ */
async function pageProject(content, route, seq) {
  const key = route.params.key;
  const { meta } = await loadProjectContext(key, seq);
  if (!meta) return pageNotFound(content);
  const view = route.params.view === 'list' ? 'list' : 'board';
  const users = meta.members.map((m) => ({ id: m.user_id, username: m.username, display_name: m.display_name, color: m.color, is_active: m.is_active }));
  store.users = mergePool(store.users, users);

  const filters = route.params.filters || '';
  const editable = !!(meta.access && meta.access.can_edit) || state.user.role === 'admin';
  content.innerHTML = `<div class="page page-project">
    <div class="project-head">
      <div class="project-title">
        <span class="proj-swatch" style="background:${esc(meta.project.color || '#0071e3')}"></span>
        <h1>${esc(meta.project.name)}</h1>
        <span class="pill pill-project">${esc(meta.project.key)}</span>
        <span class="status-dot status-${esc(meta.project.status)}">${esc(t(meta.project.status === 'active' ? 'statusActive' : meta.project.status === 'paused' ? 'statusPaused' : 'statusDone'))}</span>
        ${meta.project.is_archived ? `<span class="pill pill-quiet">${esc(t('archived'))}</span>` : ''}
      </div>
      <div class="project-meta">${avatarStack(meta.members.map((m) => ({ display_name: m.display_name, color: m.color })), 6)}
        <span class="muted">${esc(t('countOpen'))} ${meta.project.counts.open} · ${esc(t('countOverdue'))} ${meta.project.counts.overdue} · ${esc(t('countTotal'))} ${meta.project.counts.total}</span></div>
      <div class="project-actions">
        ${editable && !meta.project.is_archived ? `<button class="btn btn-primary" data-act="new-task">${icon('plus')}${esc(t('newTask'))}</button>` : ''}
      </div>
    </div>
    ${meta.project.is_archived ? `<div class="banner is-warn">${icon('archive')}${esc(t('archivedBanner'))}</div>` : ''}
    <div class="view-bar">
      <nav class="tabs" aria-label="${esc(t('viewBoard'))}">
        ${viewTabs(key, view).map((v) => `<a class="tab ${v.active ? 'is-active' : ''}" href="${esc(v.href)}">${icon(v.icon)}${esc(t(v.label))}</a>`).join('')}
      </nav>
      <div class="view-bar-right">
        ${view === 'board' ? `<div class="saved-chips">${savedChipRow(filters)}</div>
          <div class="filter-input"><span class="filter-ico">${icon('filter')}</span>
            <input class="input input-sm" data-act="filters" placeholder="${esc(t('filterPlaceholder'))}" title="${esc(t('filterHelp'))}" value="${esc(filters)}" aria-label="${esc(t('filterHelp'))}">
            ${filters ? `<button class="icon-btn icon-btn-xs" data-act="clear-filters" aria-label="${esc(t('filterClear'))}">${icon('close')}</button>` : ''}
          </div>` : ''}
        ${view === 'list' ? `<div class="filter-input"><span class="filter-ico">${icon('filter')}</span>
            <input class="input input-sm" data-act="filters" placeholder="${esc(t('filterPlaceholder'))}" title="${esc(t('filterHelp'))}" value="${esc(filters)}" aria-label="${esc(t('filterHelp'))}">
            ${filters ? `<button class="icon-btn icon-btn-xs" data-act="clear-filters" aria-label="${esc(t('filterClear'))}">${icon('close')}</button>` : ''}
          </div>` : ''}
      </div>
    </div>
    <div class="view-host" id="view-host"></div>
  </div>`;
  const host = content.querySelector('#view-host');
  if (view === 'list') {
    const { renderList } = await import('./list.js');
    const off = await renderList(host, key, {
      params: route.params, meta, filters,
      onFiltersChange: (v) => setFilters(v, view),
    });
    bindFilters(content, view, filters);
    return off;
  }
  const { renderBoard, boardRefresh } = await import('./board.js');
  const off = await renderBoard(host, key, { filters, onFiltersChange: (v) => setFilters(v, view) });
  bindFilters(content, view, filters);
  const onTaskChanged = (e) => {
    if (e.detail && e.detail.key === key) boardRefresh();
  };
  window.addEventListener('pm:task-changed', onTaskChanged);
  return () => { off && off(); window.removeEventListener('pm:task-changed', onTaskChanged); };
}

function setFilters(value, view) {
  const url = new URL(location.href);
  if (value) url.searchParams.set('filters', value); else url.searchParams.delete('filters');
  if (view === 'list') url.searchParams.set('view', 'list');
  history.replaceState({}, '', url.pathname + url.search);
  navigate(url.pathname + url.search);
}

function bindFilters(content, view, current) {
  const input = content.querySelector('[data-act=filters]');
  if (!input) return;
  let timer = null;
  input.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => setFilters(input.value.trim(), current.view || view), 600);
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); clearTimeout(timer); setFilters(input.value.trim(), view); }
  });
  const clear = content.querySelector('[data-act=clear-filters]');
  if (clear) clear.onclick = () => setFilters('', view);
  const back = content.querySelector('[data-act=back-board]');
  if (back) back.onclick = () => navigate(location.pathname);
  content.querySelectorAll('[data-chip]').forEach((chip) => {
    chip.addEventListener('click', (e) => {
      e.preventDefault();
      const f = chip.dataset.chip;
      setFilters(f === current ? '' : f, view);
    });
  });
}

function savedChipRow(filters) {
  const chips = [
    { id: 'mine', label: 'savedMine', f: 'assignee:me' },
    { id: 'overdue', label: 'savedOverdue', f: 'due:overdue' },
    { id: 'week', label: 'savedWeek', f: 'due:week' },
    { id: 'all', label: 'savedAll', f: '' },
  ];
  return `<span class="chip-label">${esc(t('boardFilterSaved'))}</span>` + chips.map((c) =>
    `<button class="saved-chip ${filters === c.f || (c.id === 'mine' && filters === 'assignee:me status:open') ? 'is-active' : ''}" data-chip="${esc(c.f)}">${esc(t(c.label))}</button>`).join('');
}

function viewTabs(key, active) {
  const base = `/p/${encodeURIComponent(key)}`;
  return [
    { id: 'board', label: 'viewBoard', icon: 'board', href: base },
    { id: 'list', label: 'viewList', icon: 'list', href: `${base}?view=list` },
    { id: 'timeline', label: 'viewTimeline', icon: 'gantt', href: `${base}/timeline` },
    { id: 'calendar', label: 'viewCalendar', icon: 'calendar', href: `${base}/calendar` },
    { id: 'milestones', label: 'viewMilestones', icon: 'milestone', href: `${base}/milestones` },
    { id: 'settings', label: 'viewSettings', icon: 'settings', href: `${base}/settings` },
  ].map((v) => ({ ...v, active: v.id === active }));
}

async function pageProjectSub(content, route, viewName, seq) {
  const key = route.params.key;
  const { meta } = await loadProjectContext(key, seq);
  if (!meta) return pageNotFound(content);
  const users = meta.members.map((m) => ({ id: m.user_id, username: m.username, display_name: m.display_name, color: m.color, is_active: m.is_active }));
  store.users = mergePool(store.users, users);
  content.innerHTML = `<div class="page page-project page-${viewName}">
    <div class="project-head">
      <div class="project-title">
        <span class="proj-swatch" style="background:${esc(meta.project.color || '#0071e3')}"></span>
        <h1>${esc(meta.project.name)}</h1>
        <span class="pill pill-project">${esc(meta.project.key)}</span>
        <span class="status-dot status-${esc(meta.project.status)}">${esc(t(meta.project.status === 'active' ? 'statusActive' : meta.project.status === 'paused' ? 'statusPaused' : 'statusDone'))}</span>
      </div>
      <div class="project-meta">${avatarStack(meta.members.map((m) => ({ display_name: m.display_name, color: m.color })), 6)}</div>
    </div>
    <div class="view-bar">
      <nav class="tabs">${viewTabs(key, viewName).map((v) => `<a class="tab ${v.active ? 'is-active' : ''}" href="${esc(v.href)}">${icon(v.icon)}${esc(t(v.label))}</a>`).join('')}</nav>
      <div class="view-bar-right"><h2 class="view-title">${esc(t(viewName === 'timeline' ? 'ganttTitle' : viewName === 'calendar' ? 'calTitle' : viewName === 'milestones' ? 'msTitle' : 'settingsTitle'))}</h2>
        <span class="muted">${esc(t(viewName === 'timeline' ? 'ganttSub' : viewName === 'calendar' ? 'calSub' : viewName === 'milestones' ? '' : 'settingsSub'))}</span></div>
    </div>
    <div class="view-host" id="view-host"></div>
  </div>`;
  const host = content.querySelector('#view-host');
  if (viewName === 'timeline') {
    const { renderTimeline } = await import('./timeline.js');
    return renderTimeline(host, key, { params: route.params });
  }
  if (viewName === 'calendar') {
    const { renderCalendar } = await import('./calendar.js');
    return renderCalendar(host, key, { params: route.params, meta });
  }
  if (viewName === 'milestones') {
    const { renderMilestones } = await import('./milestones.js');
    return renderMilestones(host, key);
  }
  const { renderSettings } = await import('./settings.js');
  return renderSettings(host, key, { meta, onMetaChanged: () => { history.replaceState({}, '', location.href); } });
}

async function loadProjectContext(key, seq) {
  const content = document.getElementById('content');
  content.innerHTML = `<div class="page"><div class="page-head"><div><h1>${esc(key)}</h1></div></div>${skeleton(3, 'card')}</div>`;
  try {
    const meta = await fetchProjectMeta(key, true);
    if (seq !== paramSeq) return { meta: null };
    return { meta };
  } catch (err) {
    if (err.status === 404 || err.status === 403) return { meta: null };
    throw err;
  }
}

function mergePool(pool, list) {
  const out = (pool || []).slice();
  for (const u of list) {
    const i = out.findIndex((x) => x.id === u.id);
    if (i >= 0) out[i] = { ...out[i], ...u }; else out.push(u);
  }
  return out;
}

function projectColor(key) {
  const p = (store.projects || []).find((x) => x.key === key);
  return (p && p.color) || '#0071e3';
}
function colorOfUser(id) {
  const u = (store.users || []).find((x) => x.id === id);
  return (u && u.color) || '#8e8e93';
}
function dueText(task, today) {
  if (!task.due_date) return t('none');
  if (task.is_overdue) return `${task.due_date} · ${t('overdue')}`;
  if (task.due_date === today) return t('dueToday');
  return task.due_date;
}
function relTime(s) {
  try {
    const d = new Date(String(s).replace(' ', 'T').slice(0, 19));
    const sec = Math.round((Date.now() - d.getTime()) / 1000);
    if (sec < 60) return '刚刚';
    if (sec < 3600) return `${Math.floor(sec / 60)} 分钟前`;
    if (sec < 86400) return `${Math.floor(sec / 3600)} 小时前`;
    if (sec < 86400 * 14) return `${Math.floor(sec / 86400)} 天前`;
    return String(s).slice(0, 10);
  } catch (_) { return String(s || ''); }
}

/* ------------------------------------------------------------------ */
/* 页面：周报 / 搜索 / 管理 / 404                                       */
/* ------------------------------------------------------------------ */
async function pageReport(content, route) {
  const { renderReport } = await import('./report.js');
  content.innerHTML = `<div class="page"><div class="page-head"><div><h1>${esc(t('reportTitle'))}</h1><p class="muted">${esc(t('reportSub'))}</p></div></div><div id="view-host"></div></div>`;
  return renderReport(content.querySelector('#view-host'), { params: route.params });
}

async function pageSearch(content, route) {
  const q = (route.params.q || '').trim();
  content.innerHTML = `<div class="page"><div class="page-head"><div><h1>${esc(t('searchTitle'))}</h1>
      <p class="muted">${q ? esc(t('searchResultFor', { q })) : esc(t('searchEmpty'))}</p></div>
      <div class="page-actions"><div class="filter-input"><span class="filter-ico">${icon('search')}</span>
        <input class="input" id="page-search" type="search" value="${esc(q)}" placeholder="${esc(t('searchPlaceholder'))}"></div></div></div>
    <div id="view-host"></div></div>`;
  const host = content.querySelector('#view-host');
  const input = content.querySelector('#page-search');
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') navigate(href('/search', { q: input.value.trim() })); });
  if (!q) { host.innerHTML = emptyState(t('searchEmpty'), '', '', 'search'); return null; }
  host.innerHTML = skeleton(6, 'row');
  const data = await api.get('/api/search', { q });
  const tasks = data.tasks || [];
  const projects = data.projects || [];
  host.innerHTML = `<div class="search-result">
    <div class="muted search-count">${esc(t('searchCount', { n: tasks.length + projects.length }))}</div>
    ${projects.length ? `<h2 class="sub-head">${esc(t('searchProjects'))}</h2><div class="search-projects">${projects.map((p) => `
      <a class="search-project glass" href="/p/${esc(p.key)}"><span class="pc-key">${esc(p.key)}</span><b>${esc(p.name)}</b><span class="muted">${esc(p.description || '')}</span></a>`).join('')}</div>` : ''}
    ${tasks.length ? `<h2 class="sub-head">${esc(t('searchTasks'))} · ${tasks.length}</h2>
      <div class="search-tasks">${tasks.map((task) => `<button class="search-task" data-task="${task.id}" data-key="${esc(task.project_key)}">
        <span class="task-key">${esc(task.key)}</span>
        <span class="search-title">${esc(task.title)}</span>
        ${task.status === 'closed' ? `<span class="pill pill-done">${esc(t('statusClosed'))}</span>` : ''}
        <span class="chip chip-xs chip-project">${esc(task.project_name || task.project_key)}</span>
        <span class="spacer"></span>
        ${avatar(task.assignee_id ? { display_name: task.assignee_name } : null, 'xs')}
        <span class="muted">${esc(task.due_date || '')}</span></button>`).join('')}</div>`
      : (projects.length ? '' : emptyState(t('searchNoResult', { q }), t('searchNoResultAction'), 'goto-projects', 'search'))}`;
  const onClick = (e) => {
    const task = e.target.closest('[data-task]');
    if (task) openTask(task.dataset.task, task.dataset.key);
  };
  host.addEventListener('click', onClick);
  return () => host.removeEventListener('click', onClick);
}

async function pageAdmin(content, route) {
  const { renderAdmin } = await import('./admin.js');
  content.innerHTML = `<div class="page"><div class="page-head"><div><h1>${esc(t('adminTitle'))}</h1><p class="muted">${esc(t('adminSub'))}</p></div></div><div id="view-host"></div></div>`;
  return renderAdmin(content.querySelector('#view-host'), { params: route.params });
}

function pageNotFound(content) {
  content.innerHTML = `<div class="page">${emptyState(t('notFoundBody'), t('backToDashboard'), 'goto-dash', 'inbox')}</div>`;
  content.querySelector('[data-action=goto-dash]').onclick = () => navigate('/');
}

/* ------------------------------------------------------------------ */
/* 键盘快捷键                                                          */
/* ------------------------------------------------------------------ */
function typingTarget(el) {
  if (!el) return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
}

function setupKeyboard() {
  document.addEventListener('keydown', async (e) => {
    if (e.defaultPrevented) return;
    const typing = typingTarget(e.target);
    if (e.key === 'Escape') {
      if (typing) { e.target.blur(); return; }
      if (drawerIsOpen()) { closeTaskDrawer(); return; }
      const modal = document.querySelector('.modal-wrap.is-open');
      if (modal) { modal.querySelector('.modal-head .icon-btn')?.click(); return; }
      return;
    }
    if ((e.key === 'Enter' || e.key === ' ') && e.target.classList && e.target.classList.contains('card') && e.target.getAttribute('role') === 'button') {
      e.preventDefault();
      openTask(e.target.dataset.taskId, currentRoute && currentRoute.params && currentRoute.params.key);
      return;
    }
    if (typing || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === '/') {
      e.preventDefault();
      const input = document.getElementById('global-search');
      if (input) { input.focus(); input.select(); }
      return;
    }
    if (e.key === '?') { e.preventDefault(); showKbdHelp(); return; }
    if (e.key === 'n' || e.key === 'N') {
      e.preventDefault();
      const key = currentRoute && currentRoute.params && currentRoute.params.key;
      if (key) openNewTaskModalFor(key);
      else quickNewTask();
      return;
    }
    if (e.key === 'g') {
      lastKey = 'g';
      lastKeyAt = Date.now();
      return;
    }
    if (e.key === 'd' && lastKey === 'g' && Date.now() - lastKeyAt < 1500) {
      lastKey = '';
      e.preventDefault();
      navigate('/');
    }
  });
}

function showKbdHelp() {
  const rows = [
    ['/', 'kbdSearch'], ['n', 'kbdNewTask'], ['Esc', 'kbdEsc'], ['g d', 'kbdDash'], ['?', 'kbdHelp'],
  ];
  openModal({
    title: t('kbdHelpTitle'),
    body: `<table class="kbd-table"><tbody>${rows.map(([k, key]) => `<tr><td><kbd>${esc(k)}</kbd></td><td>${esc(t(key))}</td></tr>`).join('')}</tbody></table>
      <p class="muted">${esc(t('kbdNav'))}: <kbd>g</kbd> <kbd>d</kbd></p>`,
  });
}

/* ------------------------------------------------------------------ */
/* 启动                                                                */
/* ------------------------------------------------------------------ */
// 项目页头部的「新建任务」按钮在 #view-host 之外，各视图只绑定自己容器内的点击，
// 所以这里用一次全局委托兜住页头按钮（看板/列表/甘特/里程碑/设置页共用）。
document.addEventListener('click', (e) => {
  const act = e.target.closest('[data-act="new-task"]');
  if (!act || act.closest('#view-host')) return;
  const m = location.pathname.match(/^\/p\/([^/]+)/);
  if (!m) return;
  e.preventDefault();
  openNewTaskModalFor(decodeURIComponent(m[1]));
});

// 初始界面偏好在首帧前生效（避免闪烁）
function prefGetRaw(key) {
  try { return JSON.parse(localStorage.getItem(`pm.0.${key}`) || 'null'); } catch (_) { return null; }
}
if (prefGetRaw('sidebarCollapsed') === true) document.documentElement.classList.add('sidebar-collapsed');

onRoute(() => dispatch());
boot();
