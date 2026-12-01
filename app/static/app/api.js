// api.js — 同源 /api/* 请求封装：CSRF、统一错误、乐观更新与统一 toast。
import { T, t, toast } from './ui.js';

/** API 错误：message 为服务端中文文案（{error:{code,message}}）。 */
export class ApiError extends Error {
  constructor(status, code, message, extra) {
    super(message || T.errorNetwork);
    this.status = status;
    this.code = code;
    this.extra = extra || {};
  }
}

export const state = {
  user: null,
  csrf: null,
  setupNeeded: false,
  version: null,
};

export function setSession(payload) {
  if (payload && payload.user) state.user = payload.user;
  if (payload && Object.prototype.hasOwnProperty.call(payload, 'csrf_token')) state.csrf = payload.csrf_token;
}
export function clearSession() {
  state.user = null;
  state.csrf = null;
}

const WRITE = new Set(['POST', 'PATCH', 'PUT', 'DELETE']);

/**
 * 串行队列：同一浏览器会话内 /api 请求逐个发出。
 * 原因：后端 app/db.py 的 get_db 每个请求只保留一个模块级全局连接，
 * 并发请求会互相覆盖 → "SQLite objects created in a thread can only be used
 * in that same thread"（见 DEVIATIONS）。串行后单进程部署下完全稳定。
 */
let apiQueue = Promise.resolve();
export function serial(fn) {
  const p = apiQueue.then(fn, fn);
  apiQueue = p.then(() => undefined, () => undefined);
  return p;
}

function buildUrl(path, query) {
  // 相对路径 => 同源；拒绝绝对 URL（不发 XHR 到外网）
  if (/^[a-z]+:\/\//i.test(path)) throw new ApiError(0, 'bad_url', T.errorNetwork);
  if (!query) return path;
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) {
    if (v === undefined || v === null || v === '') continue;
    params.append(k, String(v));
  }
  const qs = params.toString();
  return qs ? `${path}?${qs}` : path;
}

/** 底层请求。opts: {query, body(JSON), form(FormData), raw(返回 Response)} */
export async function request(method, path, opts = {}) {
  const headers = { Accept: 'application/json' };
  const init = { method, headers, credentials: 'same-origin', cache: 'no-store' };
  if (opts.signal) init.signal = opts.signal;
  if (WRITE.has(method) && state.csrf) headers['X-CSRF-Token'] = state.csrf;
  if (opts.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(opts.body);
  } else if (opts.form) {
    init.body = opts.form; // multipart: 浏览器自动设置 boundary
  }
  let res;
  try {
    res = await serial(() => fetch(buildUrl(path, opts.query), init));
  } catch (err) {
    if (err && err.name === 'AbortError') throw err;
    throw new ApiError(0, 'network', T.errorNetwork);
  }
  if (opts.raw) {
    if (!res.ok) await raiseFromResponse(res);
    return res;
  }
  if (res.status === 204) return null;
  const ctype = res.headers.get('content-type') || '';
  let data = null;
  if (ctype.includes('application/json')) {
    try { data = await res.json(); } catch (_) { data = null; }
  } else {
    data = await res.text();
  }
  if (!res.ok) {
    const e = (data && data.error) || {};
    if (res.status === 401 && state.user && !opts.keepAuth) {
      // 会话失效：回到登录页（由 app.js 注册的回调处理）
      if (onUnauthorized) onUnauthorized();
    }
    throw new ApiError(res.status, e.code || 'error', e.message || `HTTP ${res.status}`, e);
  }
  return data;
}

async function raiseFromResponse(res) {
  let data = null;
  try { data = await res.json(); } catch (_) { data = null; }
  const e = (data && data.error) || {};
  throw new ApiError(res.status, e.code || 'error', e.message || `HTTP ${res.status}`, e);
}

let onUnauthorized = null;
export function setUnauthorizedHandler(fn) { onUnauthorized = fn; }

export const api = {
  get: (path, query, opts = {}) => request('GET', path, { ...opts, query }),
  post: (path, body, opts = {}) => request('POST', path, { ...opts, body: body === undefined ? {} : body }),
  patch: (path, body, opts = {}) => request('PATCH', path, { ...opts, body: body === undefined ? {} : body }),
  del: (path, body, opts = {}) => request('DELETE', path, { ...opts, body }),
  upload: (path, form) => request('POST', path, { form }),
};

/* ------------------------------------------------------------------ */
/* 会话                                                                */
/* ------------------------------------------------------------------ */
export async function loadMe() {
  const me = await request('GET', '/api/me', { keepAuth: true });
  setSession(me);
  state.setupNeeded = !!me.setup_needed;
  state.version = me.version;
  return me;
}
export async function login(username, password) {
  const data = await request('POST', '/api/login', { body: { username, password }, keepAuth: true });
  setSession(data);
  state.setupNeeded = false;
  return data;
}
export async function setupAdmin(payload) {
  const data = await request('POST', '/api/setup', { body: payload, keepAuth: true });
  setSession(data);
  state.setupNeeded = false;
  return data;
}
export async function logout() {
  try { await request('POST', '/api/logout', { body: {}, keepAuth: true }); } catch (_) { /* ignore */ }
  clearSession();
}
export async function setupStatus() {
  return request('GET', '/api/setup/status', { keepAuth: true });
}

/* ------------------------------------------------------------------ */
/* 乐观更新：先改 UI，再请求；失败回滚 + toast                             */
/* ------------------------------------------------------------------ */
/**
 * @param {object} o
 * @param {() => Promise<any>} o.request
 * @param {() => void} o.apply 立即应用 UI 变更
 * @param {() => void} o.rollback 失败时恢复
 * @param {(res:any)=>void} [o.settle] 成功时用服务端数据校正
 * @param {string} [o.failMessage] 失败提示（默认 toastError）
 * @param {(res:any)=>void} [o.onSuccess]
 */
export async function optimistic({ request: doRequest, apply, rollback, settle, failMessage, onSuccess }) {
  try { apply(); } catch (e) { /* UI-only failure must not block the request */ }
  try {
    const res = await doRequest();
    if (settle) settle(res);
    if (onSuccess) onSuccess(res);
    return res;
  } catch (err) {
    try { rollback(); } catch (_) { /* ignore */ }
    // 统一 toast：failMessage === null 时由调用方自己提示（如 409 文案）
    if (failMessage !== null) toast(failMessage || (err && err.message) || t('errorNetwork'), 'error');
    throw err;
  }
}
