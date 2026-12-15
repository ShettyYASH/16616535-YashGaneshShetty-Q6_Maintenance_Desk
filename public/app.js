/* ==========================================================================
   Unit-2 Maintenance Desk — browser application (vanilla ES module)
   No frameworks, no CDN. All dynamic text is escaped before insertion.
   ========================================================================== */

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

const ROLE_LABEL = {
  technician: 'Technician',
  reliability_eng: 'Reliability Engineer',
  storekeeper: 'Storekeeper',
  approver: 'Plant Manager',
};

const TABS = [
  { id: 'overview', label: 'Overview' },
  { id: 'work-orders', label: 'Work orders' },
  { id: 'pm', label: 'PM schedule' },
  { id: 'spares', label: 'Spares & PRs' },
  { id: 'reliability', label: 'Reliability' },
];

const WO_STATUS = {
  OPEN: ['Open', 'chip-slate'],
  IN_PROGRESS: ['In progress', 'chip-blue'],
  WAITING_FOR_PARTS: ['Waiting for parts', 'chip-amber'],
  RESOLVED: ['Resolved', 'chip-green'],
  CLOSED: ['Closed', 'chip-slate'],
};

const PM_STATUS = {
  SCHEDULED: ['Scheduled', 'chip-green'],
  AT_RISK: ['At risk', 'chip-red'],
  COMPLETED: ['Completed', 'chip-slate'],
};

const PR_STATUS = {
  OPEN: ['Open', 'chip-blue'],
  APPROVED: ['Approved', 'chip-teal'],
  REJECTED: ['Rejected', 'chip-red'],
  RECEIVED: ['Received', 'chip-green'],
};

const ICONS = {
  alert: '<path d="M10.3 3.6 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.6a2 2 0 0 0-3.4 0Z"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
  box: '<path d="M21 8 12 3 3 8v8l9 5 9-5V8Z"/><path d="m3 8 9 5 9-5"/><path d="M12 13v8"/>',
  wrench: '<path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.6 2.6-2.4-.6-.6-2.4 2.6-2.6Z"/>',
  clipboard: '<rect x="6" y="4" width="12" height="17" rx="2"/><path d="M9 4a2 2 0 0 1 4 0"/><path d="M9 10h6"/><path d="M9 14h6"/><path d="M9 18h4"/>',
  chart: '<path d="M4 20V10"/><path d="M10 20V4"/><path d="M16 20v-7"/><path d="M22 20H2"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  x: '<path d="M6 6l12 12"/><path d="M18 6 6 18"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5"/><path d="M12 8h.01"/>',
  package: '<path d="M21 8 12 3 3 8v8l9 5 9-5V8Z"/><path d="m3 8 9 5 9-5"/><path d="M12 13v8"/>',
  play: '<path d="M7 4v16l13-8Z"/>',
  pause: '<path d="M8 5v14"/><path d="M16 5v14"/>',
  shield: '<path d="M12 3 4 6v6c0 5 3.4 8 8 9 4.6-1 8-4 8-9V6l-8-3Z"/><path d="m9 12 2 2 4-4"/>',
  arrowRight: '<path d="M5 12h14"/><path d="m13 6 6 6-6 6"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  refresh: '<path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/>',
  plus: '<path d="M12 5v14"/><path d="M5 12h14"/>',
};

function icon(name, extra = '') {
  return `<svg class="icon ${extra}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ICONS.info}</svg>`;
}

/* ------------------------------ formatting ------------------------------ */

const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const pad2 = (n) => String(n).padStart(2, '0');

function partsIst(value) {
  const ms = value instanceof Date ? value.getTime() : typeof value === 'number' ? value : Date.parse(value);
  if (Number.isNaN(ms)) return null;
  const d = new Date(ms + IST_OFFSET_MS);
  return {
    dd: pad2(d.getUTCDate()), mon: MONTHS[d.getUTCMonth()], yyyy: d.getUTCFullYear(),
    hh: pad2(d.getUTCHours()), mm: pad2(d.getUTCMinutes()), ss: pad2(d.getUTCSeconds()),
  };
}

function fmtDateTime(value) {
  const p = partsIst(value);
  return p ? `${p.dd} ${p.mon} ${p.yyyy}, ${p.hh}:${p.mm} IST` : '—';
}
function fmtShort(value) {
  const p = partsIst(value);
  return p ? `${p.dd} ${p.mon}, ${p.hh}:${p.mm}` : '—';
}
function fmtDate(value) {
  const p = partsIst(value);
  return p ? `${p.dd} ${p.mon} ${p.yyyy}` : '—';
}
function fmtTime(value) {
  const p = partsIst(value);
  return p ? `${p.hh}:${p.mm}:${p.ss}` : '—';
}

function fmtDuration(ms, { seconds = false } = {}) {
  if (ms === null || ms === undefined || Number.isNaN(Number(ms))) return '—';
  let total = Math.round(Number(ms) / 1000);
  if (total < 0) return '—';
  const h = Math.floor(total / 3600); total -= h * 3600;
  const m = Math.floor(total / 60); const s = total - m * 60;
  if (seconds) {
    if (h > 0) return `${h}h ${pad2(m)}m ${pad2(s)}s`;
    if (m > 0) return `${m}m ${pad2(s)}s`;
    return `${s}s`;
  }
  if (h > 0) return `${h}h ${pad2(m)}m`;
  if (m > 0) return `${m}m`;
  return `${s}s`;
}

function fmtRs(n) {
  return `₹${Number(n || 0).toLocaleString('en-IN')}`;
}

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}

function initials(name) {
  return String(name || '?').split(/\s+/).filter(Boolean).slice(0, 2).map((x) => x[0].toUpperCase()).join('') || '?';
}

function pct(part, whole) {
  if (!whole || whole <= 0) return 0;
  return Math.max(0, Math.min(100, (part / whole) * 100));
}

/* -------------------------------- state -------------------------------- */

const state = {
  user: null,
  tab: 'overview',
  wosFilter: 'all',
  selectedWoId: null,
  woDetail: null,
  data: {
    assets: [], pms: [], wos: [], spares: [], prs: [], metrics: null,
    notifications: [], unread: 0, activity: [],
  },
  clockOffset: 0,
  dataAsOfMs: Date.now(),
  notifOpen: false,
  knownNotifIds: null,
  refreshing: false,
  refreshQueued: false,
  pendingRefresh: false,
  modalOpen: false,
};

const can = {
  createWo: () => ['technician', 'reliability_eng'].includes(state.user?.role),
  transition: () => state.user?.role === 'technician',
  issue: () => ['technician', 'storekeeper'].includes(state.user?.role),
  decidePr: () => state.user?.role === 'approver',
  receivePr: () => state.user?.role === 'storekeeper',
};

const ACTIVE_WO = ['OPEN', 'IN_PROGRESS', 'WAITING_FOR_PARTS'];

/* --------------------------------- API --------------------------------- */

async function apiRequest(method, path, body) {
  const options = { method, credentials: 'same-origin', headers: { Accept: 'application/json' } };
  if (body !== undefined) {
    options.headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(body);
  }
  let res;
  try {
    res = await fetch(path, options);
  } catch {
    const error = new Error('Cannot reach the server. Check that the desk is still running.');
    error.status = 0;
    throw error;
  }
  const text = await res.text();
  let data = null;
  if (text) {
    try { data = JSON.parse(text); } catch { data = null; }
  }
  if (!res.ok) {
    const error = new Error(data?.error?.message || `Request failed (${res.status}).`);
    error.status = res.status;
    error.code = data?.error?.code;
    error.details = data?.error?.details;
    throw error;
  }
  return data;
}

/* ------------------------------- toasts -------------------------------- */

function toast(message, type = 'success', timeout = 5200) {
  const root = $('#toast-root');
  if (!root) return;
  while (root.children.length >= 3) root.firstElementChild.remove();
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.setAttribute('role', type === 'error' ? 'alert' : 'status');
  const iconName = type === 'error' ? 'alert' : type === 'info' ? 'info' : 'check';
  el.innerHTML = `${icon(iconName)}<span></span>`;
  el.querySelector('span').textContent = message;
  root.appendChild(el);
  setTimeout(() => {
    el.classList.add('out');
    setTimeout(() => el.remove(), 280);
  }, timeout);
}

/* ------------------------------- clock --------------------------------- */

function setServerNow(iso) {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return;
  state.clockOffset = ms - Date.now();
  updateClockLabel();
}

function currentServerNow() {
  return new Date(Date.now() + state.clockOffset);
}

function updateClockLabel() {
  const el = $('#plant-clock');
  if (!el || !state.user) return;
  const p = partsIst(currentServerNow());
  el.innerHTML = `<span class="clock-date">${esc(p.dd)} ${esc(p.mon)} ${esc(p.yyyy)}</span><span class="clock-time">${esc(p.hh)}:${esc(p.mm)}:${esc(p.ss)}</span><span class="clock-zone">IST</span>`;
}

/* --------------------------- login / session --------------------------- */

function setLoginError(message) {
  const el = $('#login-error');
  if (!el) return;
  if (!message) { el.textContent = ''; el.classList.add('hidden'); return; }
  el.textContent = message;
  el.classList.remove('hidden');
}

function showLoginView(message = '') {
  const app = $('#app-view');
  const login = $('#login-view');
  if (app) app.classList.add('hidden');
  if (login) login.classList.remove('hidden');
  state.modalOpen = false;
  const mr = $('#modal-root'); if (mr) mr.innerHTML = '';
  document.body.classList.remove('modal-open');
  setLoginError(message);
  const pin = $('#pin-input');
  if (pin) { pin.value = ''; setTimeout(() => { try { pin.focus(); } catch { /* ignore */ } }, 30); }
}

function forceLogout(message = '') {
  state.user = null;
  state.knownNotifIds = null;
  state.notifOpen = false;
  state.selectedWoId = null;
  state.woDetail = null;
  if (state.modalOpen) closeModal();
  showLoginView(message);
}

async function doLogin(pin) {
  const clean = String(pin || '').trim();
  if (!/^\d{4}$/.test(clean)) {
    setLoginError('Enter a 4-digit PIN, or click one of the demo accounts below.');
    return;
  }
  const btn = $('#login-submit');
  const pinInput = $('#pin-input');
  if (btn) { btn.disabled = true; btn.textContent = 'Signing in…'; }
  if (pinInput) pinInput.disabled = true;
  setLoginError('');
  try {
    const res = await apiRequest('POST', '/api/auth/login', { pin: clean });
    state.user = res.user;
    setServerNow(res.now);
    await enterApp();
  } catch (error) {
    setLoginError(error.message || 'Sign-in failed.');
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = 'Sign in'; }
    if (pinInput) { pinInput.disabled = false; pinInput.value = ''; }
  }
}

async function enterApp() {
  state.tab = 'overview';
  state.wosFilter = 'all';
  state.selectedWoId = null;
  state.woDetail = null;
  state.notifOpen = false;
  state.knownNotifIds = null;
  state.refreshing = false;
  state.refreshQueued = false;
  const login = $('#login-view');
  const app = $('#app-view');
  if (login) login.classList.add('hidden');
  if (app) app.classList.remove('hidden');
  setLoginError('');
  renderHeader();
  renderTabs();
  const main = $('#main');
  if (main) main.innerHTML = '<div class="card"><div class="loading-block"><span class="spinner"></span>Loading plant data…</div></div>';
  await refreshAll();
}

async function doLogout() {
  try { await apiRequest('POST', '/api/auth/logout'); } catch { /* session may already be gone */ }
  forceLogout();
}

/* --------------------------- data + polling ---------------------------- */

function defaultSelectedWo() {
  const wos = state.data.wos;
  return wos.find((w) => ACTIVE_WO.includes(w.status)) || wos[0] || null;
}

async function refreshAll({ silent = false, preserveScroll = false } = {}) {
  if (!state.user) return;
  if (state.refreshing) { state.refreshQueued = true; return; }
  state.refreshing = true;
  try {
    const [assetsRes, pmsRes, wosRes, sparesRes, prsRes, metricsRes, notifsRes, activityRes] = await Promise.all([
      apiRequest('GET', '/api/assets'),
      apiRequest('GET', '/api/pm-schedules'),
      apiRequest('GET', '/api/work-orders'),
      apiRequest('GET', '/api/spares'),
      apiRequest('GET', '/api/purchase-requisitions'),
      apiRequest('GET', '/api/metrics'),
      apiRequest('GET', '/api/notifications'),
      apiRequest('GET', '/api/activity?limit=25'),
    ]);
    state.data.assets = assetsRes.assets || [];
    state.data.pms = pmsRes.pm_schedules || [];
    state.data.wos = wosRes.work_orders || [];
    state.data.spares = sparesRes.spares || [];
    state.data.prs = prsRes.purchase_requisitions || [];
    state.data.metrics = metricsRes.metrics || null;
    state.data.notifications = notifsRes.notifications || [];
    state.data.unread = notifsRes.unread_count || 0;
    state.data.activity = activityRes.activity || [];
    setServerNow(notifsRes.now || wosRes.now);
    state.dataAsOfMs = currentServerNow().getTime();

    if (state.selectedWoId) {
      try {
        const detail = await apiRequest('GET', `/api/work-orders/${encodeURIComponent(state.selectedWoId)}`);
        state.woDetail = detail.work_order;
      } catch (error) {
        if (error.status === 404) { state.selectedWoId = null; state.woDetail = null; }
        else throw error;
      }
    }

    const ids = new Set(state.data.notifications.map((n) => n.id));
    if (state.knownNotifIds === null) state.knownNotifIds = ids;
    else for (const id of ids) state.knownNotifIds.add(id);

    const y = window.scrollY;
    render();
    if (preserveScroll) window.scrollTo(0, y);
  } catch (error) {
    if (error.status === 401) { forceLogout('Your session expired. Sign in again.'); return; }
    console.error('[refresh]', error);
    if (!silent) toast(error.message || 'Could not refresh data.', 'error');
  } finally {
    state.refreshing = false;
    if (state.refreshQueued) {
      state.refreshQueued = false;
      void refreshAll({ silent: true, preserveScroll: true });
    }
  }
}

async function loadWoDetail(id, { rerender = true } = {}) {
  try {
    const res = await apiRequest('GET', `/api/work-orders/${encodeURIComponent(id)}`);
    if (state.selectedWoId !== id) return;
    state.woDetail = res.work_order;
    if (rerender) render();
  } catch (error) {
    if (error.status === 404) {
      if (state.selectedWoId === id) { state.selectedWoId = null; state.woDetail = null; render(); }
      return;
    }
    if (error.status === 401) { forceLogout('Your session expired. Sign in again.'); return; }
    toast(error.message || 'Could not load work order.', 'error');
  }
}

async function selectWo(id) {
  if (state.selectedWoId === id && state.woDetail?.id === id) return;
  state.selectedWoId = id;
  state.woDetail = null;
  render();
  await loadWoDetail(id);
}

async function gotoWo(id) {
  if (!id) return;
  state.notifOpen = false;
  state.tab = 'work-orders';
  state.woDetail = null;
  state.selectedWoId = id;
  render();
  window.scrollTo(0, 0);
  await loadWoDetail(id);
}

function switchTab(tab) {
  if (!TABS.some((t) => t.id === tab)) return;
  state.tab = tab;
  state.notifOpen = false;
  if (tab === 'work-orders' && !state.selectedWoId) {
    const first = defaultSelectedWo();
    if (first) {
      state.selectedWoId = first.id;
      state.woDetail = null;
      render();
      void loadWoDetail(first.id);
      window.scrollTo(0, 0);
      return;
    }
  }
  render();
  window.scrollTo(0, 0);
}

async function pollNotifications() {
  if (!state.user || document.visibilityState !== 'visible') return;
  try {
    const res = await apiRequest('GET', '/api/notifications');
    setServerNow(res.now);
    const incoming = res.notifications || [];
    const newOnes = incoming.filter((n) => state.knownNotifIds && !state.knownNotifIds.has(n.id));
    state.data.notifications = incoming;
    state.data.unread = res.unread_count || 0;
    if (state.knownNotifIds === null) state.knownNotifIds = new Set(incoming.map((n) => n.id));
    else for (const n of incoming) state.knownNotifIds.add(n.id);
    renderHeader();
    if (newOnes.length > 0) {
      toast(`${newOnes.length} new alert${newOnes.length > 1 ? 's' : ''}: ${newOnes[0].title}`, 'info', 6500);
      if (state.modalOpen) state.pendingRefresh = true;
      else await refreshAll({ silent: true, preserveScroll: true });
    }
  } catch (error) {
    if (error.status === 401) forceLogout('Your session expired. Sign in again.');
  }
}

async function autoRefresh() {
  if (!state.user || state.modalOpen || state.refreshing || document.visibilityState !== 'visible') return;
  await refreshAll({ silent: true, preserveScroll: true });
}

async function manualRefresh() {
  const btn = $('#refresh-btn');
  if (btn) btn.classList.add('spinning');
  await refreshAll({ preserveScroll: true });
  if (btn) btn.classList.remove('spinning');
}

/* ----------------------------- header/tabs ----------------------------- */

function renderHeader() {
  if (!state.user) return;
  updateClockLabel();
  const chip = $('#user-chip');
  if (chip) {
    chip.innerHTML = `<span class="user-avatar">${esc(initials(state.user.name))}</span><div class="user-meta"><span class="user-name">${esc(state.user.name)}</span><span class="user-role">${esc(ROLE_LABEL[state.user.role] || state.user.role)}</span></div>`;
  }
  const badge = $('#notif-badge');
  if (badge) {
    if (state.data.unread > 0) {
      badge.textContent = state.data.unread > 99 ? '99+' : String(state.data.unread);
      badge.classList.remove('hidden');
    } else {
      badge.classList.add('hidden');
    }
  }
  renderNotifPanel();
}

function renderNotifPanel() {
  const panel = $('#notif-panel');
  const btn = $('#notif-btn');
  if (!panel || !btn) return;
  btn.setAttribute('aria-expanded', state.notifOpen ? 'true' : 'false');
  if (!state.notifOpen) { panel.classList.add('hidden'); return; }
  panel.classList.remove('hidden');
  const notifications = state.data.notifications;
  const unread = state.data.unread;
  const items = notifications.length
    ? notifications.map((n) => {
        const kind = n.type === 'PM_AT_RISK' ? ['alert', 'red'] : n.type === 'LOW_STOCK_PR' ? ['package', 'amber'] : n.type === 'PR_APPROVED' ? ['check', 'green'] : n.type === 'PR_REJECTED' ? ['x', 'red'] : ['info', 'blue'];
        return `<button type="button" class="notif-item ${n.read_at ? '' : 'unread'}" data-action="open-notification" data-id="${esc(n.id)}">
          <span class="notif-icon ${kind[1]}">${icon(kind[0])}</span>
          <span class="notif-content"><span class="notif-title">${esc(n.title)}</span><span class="notif-body">${esc(n.body)}</span><span class="notif-time">${esc(fmtDateTime(n.created_at))}${n.read_at ? '' : ' · unread'}</span></span>
        </button>`;
      }).join('')
    : `<div class="notif-empty">No notifications yet for ${esc(state.user.name)}.</div>`;
  panel.innerHTML = `<div class="notif-head"><div><strong>Notifications</strong><small>${unread > 0 ? `${unread} unread alert${unread === 1 ? '' : 's'}` : 'All caught up'}</small></div>${unread > 0 ? `<button type="button" class="btn-link" data-action="read-all-notifs">Mark all read</button>` : ''}</div><div class="notif-list">${items}</div><div class="notif-foot"><span>In-app · persisted in SQLite</span><span>Polls every 4s</span></div>`;
}

function renderTabs() {
  const el = $('#tabs');
  if (!el || !state.user) return;
  const { wos, pms, spares } = state.data;
  const activeWos = wos.filter((w) => ACTIVE_WO.includes(w.status)).length;
  const atRisk = pms.filter((p) => p.status === 'AT_RISK').length;
  const low = spares.filter((s) => s.low_stock).length;
  const counts = {
    'work-orders': activeWos ? { text: activeWos, cls: '' } : null,
    pm: atRisk ? { text: atRisk, cls: 'alert' } : null,
    spares: low ? { text: low, cls: 'warn' } : null,
  };
  el.innerHTML = TABS.map((t) => {
    const c = counts[t.id];
    return `<button type="button" class="tab ${state.tab === t.id ? 'active' : ''}" data-tab="${t.id}" role="tab" aria-selected="${state.tab === t.id}">${esc(t.label)}${c ? `<span class="tab-count ${c.cls}">${c.text}</span>` : ''}</button>`;
  }).join('');
}

function render() {
  if (!state.user) return;
  renderHeader();
  renderTabs();
  const main = $('#main');
  if (!main) return;
  let html = '';
  switch (state.tab) {
    case 'work-orders': html = renderWorkOrdersView(); break;
    case 'pm': html = renderPmView(); break;
    case 'spares': html = renderSparesView(); break;
    case 'reliability': html = renderReliabilityView(); break;
    default: html = renderOverviewView();
  }
  main.innerHTML = html;
}

async function openNotification(id) {
  const notif = state.data.notifications.find((n) => n.id === id);
  if (!notif) return;
  if (!notif.read_at) {
    try {
      const res = await apiRequest('POST', `/api/notifications/${encodeURIComponent(id)}/read`);
      if (res.notifications) {
        state.data.notifications = res.notifications;
        state.data.unread = res.unread_count || 0;
      } else {
        notif.read_at = res.notification?.read_at || new Date().toISOString();
        state.data.unread = Math.max(0, state.data.unread - 1);
      }
      renderHeader();
    } catch (error) {
      if (error.status === 401) { forceLogout('Your session expired. Sign in again.'); return; }
      toast(error.message, 'error');
    }
  }
  state.notifOpen = false;
  renderNotifPanel();
  if (notif.entity_type === 'work_order' && notif.entity_id) {
    await gotoWo(notif.entity_id);
  } else if (notif.entity_type === 'purchase_requisition') {
    switchTab('spares');
  } else {
    renderHeader();
  }
}

async function readAllNotifications() {
  try {
    const res = await apiRequest('POST', '/api/notifications/read-all');
    if (res.notifications) {
      state.data.notifications = res.notifications;
      state.data.unread = res.unread_count || 0;
    }
    renderHeader();
    toast('All notifications marked read.');
  } catch (error) {
    if (error.status === 401) forceLogout('Your session expired. Sign in again.');
    else toast(error.message, 'error');
  }
}

/* ==========================================================================
   VIEW: Overview
   ========================================================================== */

function chip(text, cls) {
  return `<span class="chip ${cls}">${esc(text)}</span>`;
}
function statusChip(map, status) {
  const [label, cls] = map[status] || [status, 'chip-slate'];
  return chip(label, cls);
}
function critChip(criticality, rank) {
  return chip(`${criticality}${rank === 1 ? ' · Bottleneck' : ''}`, criticality === 'Tier-1' ? 'chip-amber' : 'chip-slate');
}

function renderOverviewView() {
  const { assets, pms, wos, spares, metrics, activity, prs } = state.data;
  const activeWos = wos.filter((w) => ACTIVE_WO.includes(w.status));
  const waitingWos = activeWos.filter((w) => w.status === 'WAITING_FOR_PARTS');
  const atRiskPms = pms.filter((p) => p.status === 'AT_RISK');
  const lowSpares = spares.filter((s) => s.low_stock);
  const breakdowns = assets.filter((a) => a.status === 'BREAKDOWN');
  const openPrs = prs.filter((p) => ['OPEN', 'APPROVED'].includes(p.status));

  const banners = [];
  for (const a of breakdowns) {
    const wo = wos.find((w) => w.id === a.active_breakdown_wo_id) || wos.find((w) => w.asset_id === a.id && w.type === 'BREAKDOWN' && ACTIVE_WO.includes(w.status));
    if (!wo) continue;
    const stateText = wo.status === 'WAITING_FOR_PARTS'
      ? `waiting for parts${wo.needed_spare_id ? ` (${wo.needed_qty} × ${wo.needed_spare_id})` : ''}`
      : wo.status === 'OPEN' ? 'open and not started' : 'in progress';
    banners.push(`<div class="alert-banner red">
      <div class="alert-icon">${icon('alert')}</div>
      <div class="alert-content"><strong>${esc(a.id)} ${esc(a.name)} is down — ${esc(wo.id)} ${esc(stateText)}</strong><span>${esc(a.criticality)}${a.criticality_rank === 1 ? ' bottleneck' : ''} · ${esc(a.cell)} · ${esc(wo.description)}</span></div>
      <div class="alert-actions"><button type="button" class="btn btn-primary btn-sm" data-action="goto-wo" data-id="${esc(wo.id)}">Open ${esc(wo.id)}</button></div>
    </div>`);
  }
  for (const p of atRiskPms) {
    banners.push(`<div class="alert-banner amber">
      <div class="alert-icon">${icon('shield')}</div>
      <div class="alert-content"><strong>${esc(p.id)} at risk — ${esc(p.asset_id)} ${esc(p.asset_name)} lost reserved stock</strong><span>Covered ${p.reserved_qty} of ${p.qty_required} × ${esc(p.spare_id)} · due ${esc(fmtDateTime(p.due_at))}${p.risk_reason ? ` · ${esc(p.risk_reason)}` : ''}</span></div>
      <div class="alert-actions"><button type="button" class="btn btn-ghost btn-sm" data-action="goto-tab" data-tab="pm">View PM schedule</button></div>
    </div>`);
  }
  if (banners.length === 0) {
    banners.push(`<div class="alert-banner green"><div class="alert-icon">${icon('check')}</div><div class="alert-content"><strong>Line is clear</strong><span>No asset is in breakdown and every PM reservation is fully covered.</span></div></div>`);
  }

  const kpis = `<div class="kpi-grid">
    <div class="kpi ${breakdowns.length ? 'red' : 'green'}">
      <div class="kpi-top"><span class="kpi-label">Active breakdowns</span><span class="kpi-icon">${icon('wrench')}</span></div>
      <div class="kpi-value">${breakdowns.length}</div>
      <div class="kpi-hint">${breakdowns.length ? breakdowns.map((a) => `${a.id} ${a.name}${a.active_breakdown_wo_id ? ` (${a.active_breakdown_wo_id})` : ''}`).join(' · ') : 'All assets running'}</div>
    </div>
    <div class="kpi ${waitingWos.length ? 'amber' : 'teal'}">
      <div class="kpi-top"><span class="kpi-label">Waiting for parts</span><span class="kpi-icon">${icon('clock')}</span></div>
      <div class="kpi-value">${waitingWos.length}</div>
      <div class="kpi-hint">${waitingWos.length ? waitingWos.map((w) => `${w.id} · ${w.asset_id}${w.needed_spare_id ? ` · ${w.needed_spare_id}` : ''}`).join(' · ') : 'Nothing blocked on spares'}</div>
    </div>
    <div class="kpi ${atRiskPms.length ? 'red' : 'green'}">
      <div class="kpi-top"><span class="kpi-label">PMs at risk</span><span class="kpi-icon">${icon('shield')}</span></div>
      <div class="kpi-value">${atRiskPms.length}</div>
      <div class="kpi-hint">${atRiskPms.length ? atRiskPms.map((p) => `${p.id} · ${p.asset_id} · coverage ${p.reserved_qty}/${p.qty_required}`).join(' · ') : 'All PM reservations covered'}</div>
    </div>
    <div class="kpi ${lowSpares.length ? 'amber' : 'green'}">
      <div class="kpi-top"><span class="kpi-label">Low-stock items</span><span class="kpi-icon">${icon('box')}</span></div>
      <div class="kpi-value">${lowSpares.length}</div>
      <div class="kpi-hint">${lowSpares.length ? `${lowSpares.length} at/below reorder · ${openPrs.length} open PR${openPrs.length === 1 ? '' : 's'}` : 'All above reorder point'}</div>
    </div>
  </div>`;

  let snapshot = '';
  if (metrics?.plant) {
    const p = metrics.plant;
    const m05 = metrics.assets.find((a) => a.asset_id === 'M05');
    snapshot = `<div class="snapshot">
      <div class="snapshot-icon">${icon('chart')}</div>
      <div class="snapshot-body"><strong>Reliability snapshot</strong><span>Unplanned breakdowns only · PM work orders excluded · open WO-401 excluded from MTTR and counted as an MTBF failure event</span></div>
      <div class="snapshot-metrics">
        <div class="snapshot-metric"><div class="sm-label">Plant MTTR</div><div class="sm-value">${p.mttr_ms !== null ? esc(fmtDuration(p.mttr_ms, { seconds: true })) : 'No data'}</div></div>
        <div class="snapshot-metric"><div class="sm-label">Resolved breakdowns</div><div class="sm-value">${p.resolved_breakdown_count}</div></div>
        <div class="snapshot-metric"><div class="sm-label">M05 MTBF</div><div class="sm-value">${m05 && m05.mtbf_ms !== null ? esc(fmtDuration(m05.mtbf_ms, { seconds: true })) : 'Needs 2+ failures'}</div></div>
      </div>
      <div class="snapshot-actions"><button type="button" class="btn btn-ghost-dark btn-sm" data-action="goto-tab" data-tab="reliability">Open reliability</button></div>
    </div>`;
  }

  const assetRows = assets.map((a) => {
    const pm = pms.find((p) => p.asset_id === a.id);
    const activeWo = wos.find((w) => w.id === a.active_breakdown_wo_id);
    const pmLine = pm
      ? `<strong>${esc(fmtShort(pm.due_at))} · ${esc(pm.id)}</strong>${pm.status === 'AT_RISK' ? `<span class="pm-risk-text">AT RISK · covered ${pm.reserved_qty}/${pm.qty_required}</span>` : pm.overdue ? `<span class="pm-risk-text">Overdue · covered ${pm.reserved_qty}/${pm.qty_required}</span>` : `Covered ${pm.reserved_qty}/${pm.qty_required}`}`
      : '<strong>No PM scheduled</strong>';
    return `<div class="asset-row ${a.status === 'BREAKDOWN' ? 'is-breakdown' : ''}">
      <div class="asset-id">${esc(a.id)}</div>
      <div class="asset-info">
        <strong>${esc(a.name)}</strong>
        <div class="asset-meta">
          <span class="chip ${a.status === 'BREAKDOWN' ? 'chip-red' : 'chip-green'}"><span class="dot"></span>${a.status === 'BREAKDOWN' ? 'Breakdown' : 'Running'}</span>
          ${critChip(a.criticality, a.criticality_rank)}
          <span>${esc(a.cell)}</span>
          ${activeWo ? `<button type="button" class="btn-link" data-action="goto-wo" data-id="${esc(activeWo.id)}">Open ${esc(activeWo.id)}</button>` : ''}
        </div>
      </div>
      <div class="asset-pm">Next PM${pmLine}</div>
    </div>`;
  }).join('');

  const inventoryRows = spares.map((s) => {
    const resPct = pct(s.reserved, s.on_hand);
    const freePct = pct(s.available, s.on_hand);
    return `<div class="inv-row">
      <div class="inv-head">
        <div class="inv-name"><strong class="mono">${esc(s.id)}</strong><span>${esc(s.description)}</span></div>
        <div class="inv-nums"><strong>${s.available}</strong><span>free · reorder ${s.reorder_point}</span></div>
      </div>
      <div class="stock-bar"><div class="stock-bar-res" style="width:${resPct}%"></div><div class="stock-bar-free" style="width:${freePct}%"></div></div>
      <div class="inv-foot">
        <span class="legend"><span class="legend-key"><i class="free"></i>Free ${s.available}</span><span class="legend-key"><i class="res"></i>Reserved ${s.reserved}</span><span>On hand ${s.on_hand}</span></span>
        ${s.low_stock ? chip(s.active_pr_id ? `Low · ${s.active_pr_id}` : 'Low', 'chip-amber') : chip('Healthy', 'chip-green')}
      </div>
    </div>`;
  }).join('');

  const miniWos = activeWos.slice(0, 4).map((w) => {
    const flag = w.status === 'WAITING_FOR_PARTS'
      ? `<div class="mini-wo-side"><strong>Waiting ${esc(fmtDuration(w.durations.wait_ms))}</strong>total ${esc(fmtDuration(w.durations.total_ms))}</div>`
      : w.status === 'IN_PROGRESS'
        ? `<div class="mini-wo-side"><strong>Wrench ${esc(fmtDuration(w.durations.wrench_ms))}</strong>total ${esc(fmtDuration(w.durations.total_ms))}</div>`
        : `<div class="mini-wo-side"><strong>Open</strong>${w.needed_spare_id ? `needs ${w.needed_qty} × ${esc(w.needed_spare_id)}` : 'not started'}</div>`;
    return `<button type="button" class="mini-wo" data-action="select-wo" data-id="${esc(w.id)}">
      <div class="mini-wo-main">
        <div class="mini-wo-title"><span class="mono">${esc(w.id)}</span>${chip(w.type, w.type === 'BREAKDOWN' ? 'chip-red' : 'chip-violet')}${statusChip(WO_STATUS, w.status)}<span>${esc(w.asset_id)} · ${esc(w.asset_name)}</span></div>
        <div class="mini-wo-desc">${esc(w.description)}</div>
      </div>${flag}
    </button>`;
  }).join('');

  const activityDot = (type) => type === 'EMERGENCY_PREEMPTION' ? 'red' : type === 'PR_CREATED' ? 'amber' : type === 'PR_RECEIVED' || type === 'PR_APPROVED' ? 'green' : type === 'SPARE_ISSUED' ? 'blue' : type === 'PR_REJECTED' ? 'red' : 'teal';
  const activityRows = activity.slice(0, 7).map((a) => `<div class="activity-row">
    <span class="activity-dot ${activityDot(a.type)}"></span>
    <div class="activity-body"><div class="activity-msg">${esc(a.message)}</div><div class="activity-meta">${esc(a.actor_label)} · ${esc(fmtShort(a.at))}</div></div>
  </div>`).join('');

  return `<div class="page-head">
      <div><p class="eyebrow">Shift overview</p><h1>Unit-2 maintenance at a glance</h1><p class="page-sub">Plant time ${esc(fmtDateTime(currentServerNow()))} · signed in as ${esc(state.user.name)} (${esc(ROLE_LABEL[state.user.role] || state.user.role)}).</p></div>
      <div class="actions"><button type="button" class="btn btn-ghost" data-action="refresh">${icon('refresh')}Refresh</button></div>
    </div>
    ${banners.join('')}
    <div class="mt-16">${kpis}</div>
    ${snapshot}
    <div class="grid-2 wide-left">
      <div class="card card-pad">
        <div class="card-head"><div><div class="card-title">Shop-floor assets</div><div class="card-sub">Status is derived from active breakdowns · PM coverage from live reservations</div></div><button type="button" class="btn-link" data-action="goto-tab" data-tab="pm">PM schedule</button></div>
        <div class="asset-list">${assetRows || '<div class="empty-state">No assets found.</div>'}</div>
      </div>
      <div class="card card-pad">
        <div class="card-head"><div><div class="card-title">Inventory health</div><div class="card-sub">available = on_hand − reserved · low when available ≤ reorder point</div></div><button type="button" class="btn-link" data-action="goto-tab" data-tab="spares">Open crib</button></div>
        ${inventoryRows || '<div class="empty-state">No spares found.</div>'}
      </div>
    </div>
    <div class="grid-2 wide-left mt-20">
      <div class="card card-pad">
        <div class="card-head"><div><div class="card-title">Active work orders</div><div class="card-sub">Open, in progress or waiting for parts</div></div><button type="button" class="btn-link" data-action="goto-tab" data-tab="work-orders">All work orders</button></div>
        ${miniWos ? `<div class="mini-wo-list">${miniWos}</div>` : '<div class="empty-state">No active work orders. Report a breakdown from the Work orders tab if a machine stops.</div>'}
      </div>
      <div class="card card-pad">
        <div class="card-head"><div><div class="card-title">Recent activity</div><div class="card-sub">Every stock, preemption and PR action is logged in the same transaction</div></div></div>
        <div class="activity-list">${activityRows || '<div class="empty-state">No activity recorded yet.</div>'}</div>
      </div>
    </div>`;
}

/* ==========================================================================
   VIEW: Work orders
   ========================================================================== */

function woMatchesFilter(wo, filter) {
  if (filter === 'active') return ACTIVE_WO.includes(wo.status);
  if (filter === 'waiting') return wo.status === 'WAITING_FOR_PARTS';
  if (filter === 'done') return ['RESOLVED', 'CLOSED'].includes(wo.status);
  return true;
}

function renderWorkOrdersView() {
  const wos = state.data.wos;
  const filters = [
    { id: 'all', label: 'All', count: wos.length },
    { id: 'active', label: 'Active', count: wos.filter((w) => ACTIVE_WO.includes(w.status)).length },
    { id: 'waiting', label: 'Waiting', count: wos.filter((w) => w.status === 'WAITING_FOR_PARTS').length },
    { id: 'done', label: 'Resolved / Closed', count: wos.filter((w) => ['RESOLVED', 'CLOSED'].includes(w.status)).length },
  ];
  const filtered = wos.filter((w) => woMatchesFilter(w, state.wosFilter));
  const listHtml = filtered.map((w) => {
    let flag = '';
    if (w.status === 'WAITING_FOR_PARTS') flag = `<span class="flag amber"><span class="pulse-dot"></span>Waiting ${esc(fmtDuration(w.durations.wait_ms))}</span>`;
    else if (w.status === 'IN_PROGRESS') flag = `<span class="flag blue"><span class="pulse-dot"></span>Wrench ${esc(fmtDuration(w.durations.wrench_ms))}</span>`;
    else if (w.status === 'OPEN' && w.needed_spare_id) flag = `<span class="flag red">Needs ${w.needed_qty} × ${esc(w.needed_spare_id)}</span>`;
    else if (w.status === 'RESOLVED') flag = `<span class="flag green">Ready to close</span>`;
    else if (w.status === 'CLOSED') flag = `<span class="flag">Closed ${esc(fmtDate(w.closed_at))}</span>`;
    return `<button type="button" class="wo-item ${state.selectedWoId === w.id ? 'active' : ''}" data-action="select-wo" data-id="${esc(w.id)}" aria-pressed="${state.selectedWoId === w.id}">
      <div class="wo-item-top"><span class="wo-item-id">${esc(w.id)}</span>${chip(w.type, w.type === 'BREAKDOWN' ? 'chip-red' : 'chip-violet')}${statusChip(WO_STATUS, w.status)}<span class="spacer"></span></div>
      <div class="wo-item-asset">${esc(w.asset_id)} · ${esc(w.asset_name)}</div>
      <div class="wo-item-desc">${esc(w.description)}</div>
      <div class="wo-item-meta"><span>${esc(fmtShort(w.reported_at))}</span>${flag}</div>
    </button>`;
  }).join('');

  let detailHtml = '';
  if (!state.selectedWoId) {
    detailHtml = `<div class="card"><div class="empty-state">Select a work order to see its timings, timeline and spare history.</div></div>`;
  } else if (!state.woDetail || state.woDetail.id !== state.selectedWoId) {
    detailHtml = `<div class="card"><div class="loading-block"><span class="spinner"></span>Loading work order ${esc(state.selectedWoId)}…</div></div>`;
  } else {
    detailHtml = renderWoDetail(state.woDetail);
  }

  return `<div class="page-head">
      <div><p class="eyebrow">Shop-floor work orders</p><h1>Work orders</h1><p class="page-sub">Lifecycle: OPEN → IN_PROGRESS ↔ WAITING_FOR_PARTS → RESOLVED → CLOSED. Every transition is timestamped for wrench-time vs wait-time accounting.</p></div>
      <div class="actions">${can.createWo() ? `<button type="button" class="btn btn-primary" data-action="open-new-wo">${icon('plus')}Report breakdown</button>` : ''}<button type="button" class="btn btn-ghost" data-action="refresh">${icon('refresh')}Refresh</button></div>
    </div>
    <div class="wo-layout">
      <div class="wo-list card">
        <div class="wo-list-head">
          <div class="wo-list-head-row"><strong>Work order register</strong><span>${filtered.length} shown · plant time IST</span></div>
          <div class="filter-row">${filters.map((f) => `<button type="button" class="filter-btn ${state.wosFilter === f.id ? 'active' : ''}" data-action="filter-wos" data-id="${f.id}">${esc(f.label)}<span class="count">${f.count}</span></button>`).join('')}</div>
        </div>
        <div class="wo-items">${listHtml || `<div class="empty-state">No work orders in this filter.</div>`}</div>
      </div>
      <div class="wo-detail">${detailHtml}</div>
    </div>`;
}

function renderWoDetail(wo) {
  const d = wo.durations;
  const done = ['RESOLVED', 'CLOSED'].includes(wo.status);
  const canIssue = can.issue() && !done;
  const canStatus = can.transition();
  const spare = wo.needed_spare_id ? state.data.spares.find((s) => s.id === wo.needed_spare_id) : null;
  const outstanding = wo.needed_spare_id ? !wo.needed_satisfied : false;
  const isBreakdown = wo.type === 'BREAKDOWN';

  const issueLabel = outstanding || wo.status === 'WAITING_FOR_PARTS'
    ? (isBreakdown ? 'Issue emergency spare' : 'Issue spare')
    : 'Issue spare';
  const issueCls = (wo.status === 'WAITING_FOR_PARTS' || (wo.status === 'IN_PROGRESS' && outstanding)) ? 'btn-primary' : 'btn-ghost';
  const issueBtn = canIssue ? `<button type="button" class="btn ${issueCls}" data-action="open-issue" data-id="${esc(wo.id)}">${icon('package')}${issueLabel}</button>` : '';
  const startBtn = `<button type="button" class="btn btn-primary" data-action="transition-wo" data-id="${esc(wo.id)}" data-to="IN_PROGRESS">${icon('play')}Start work</button>`;
  const resumeBtn = `<button type="button" class="btn btn-ghost" data-action="transition-wo" data-id="${esc(wo.id)}" data-to="IN_PROGRESS" title="Resume wrench time without issuing a spare">${icon('play')}Resume work</button>`;
  const waitBtn = `<button type="button" class="btn btn-ghost" data-action="transition-wo" data-id="${esc(wo.id)}" data-to="WAITING_FOR_PARTS">${icon('pause')}Waiting for parts</button>`;
  const resolveBtn = `<button type="button" class="btn btn-success" data-action="transition-wo" data-id="${esc(wo.id)}" data-to="RESOLVED">${icon('check')}Resolve work</button>`;
  const closeBtn = `<button type="button" class="btn btn-primary" data-action="transition-wo" data-id="${esc(wo.id)}" data-to="CLOSED">${icon('check')}Close work order</button>`;

  let actions = '';
  if (wo.status === 'OPEN') {
    actions = `${canStatus ? startBtn : ''}${issueBtn}`;
  } else if (wo.status === 'IN_PROGRESS') {
    actions = `${canStatus ? (outstanding && canIssue ? `${issueBtn}${resolveBtn}${waitBtn}` : `${resolveBtn}${waitBtn}${issueBtn}`) : issueBtn}`;
  } else if (wo.status === 'WAITING_FOR_PARTS') {
    actions = `${issueBtn}${canStatus ? resumeBtn : ''}`;
  } else if (wo.status === 'RESOLVED') {
    actions = `${canStatus ? closeBtn : ''}`;
  }
  if (!actions) {
    actions = `<span class="pr-waiting">${done ? 'No further actions — this work order is complete.' : 'No actions are available for your role on this work order.'}</span>`;
  }

  const total = Math.max(0, d.total_ms || 0);
  const wPct = pct(d.wrench_ms, total);
  const waitPct = pct(d.wait_ms, total);
  const otherPct = Math.max(0, 100 - wPct - waitPct);
  const bars = total > 0
    ? `${wPct > 0 ? `<div class="seg seg-wrench" style="width:${wPct}%"></div>` : ''}${waitPct > 0 ? `<div class="seg seg-wait" style="width:${waitPct}%"></div>` : ''}${otherPct > 0 ? `<div class="seg seg-other" style="width:${otherPct}%"></div>` : ''}`
    : '';
  const live = [];
  if (d.active_wrench) live.push('<span class="live-pill"><span class="pulse-dot"></span>Wrench timer running</span>');
  if (d.active_wait) live.push('<span class="live-pill amber"><span class="pulse-dot"></span>Waiting for parts</span>');
  if (!d.active_wrench && !d.active_wait && ACTIVE_WO.includes(wo.status)) live.push('<span>Elapsed clock is running; wrench time has not started.</span>');
  if (wo.type === 'PM') live.push('<span>Planned PM — excluded from MTTR and MTBF.</span>');

  const neededHtml = wo.needed_spare_id ? `<div class="detail-section">
      <h3>Needed spare ${wo.needed_satisfied ? chip('Issued', 'chip-green') : chip('Outstanding', 'chip-amber')}</h3>
      <div class="spare-need ${outstanding ? 'outstanding' : ''}">
        <div class="spare-need-head">
          <div><div class="spare-need-name"><span class="mono">${esc(wo.needed_spare_id)}</span>${esc(wo.needed_spare_description || spare?.description || 'Spare part')}</div><div class="spare-need-sub">Needed for ${esc(wo.id)}: ${wo.needed_qty} unit${wo.needed_qty === 1 ? '' : 's'} · issued so far: ${wo.needed_issued_qty}</div></div>
        </div>
        <div class="spare-need-grid">
          <div class="need-stat"><div class="k">Needed</div><div class="v">${wo.needed_qty}</div></div>
          <div class="need-stat"><div class="k">Issued</div><div class="v">${wo.needed_issued_qty}</div></div>
          <div class="need-stat"><div class="k">Free now</div><div class="v">${spare ? spare.available : '—'}</div></div>
          <div class="need-stat"><div class="k">Reserved for PMs</div><div class="v">${spare ? spare.reserved : '—'}</div></div>
        </div>
        ${outstanding && !done && spare && spare.available < (wo.needed_qty - wo.needed_issued_qty)
          ? `<div class="spare-need-foot"><span>Free stock is short for the outstanding quantity.${isBreakdown && spare.reserved > 0 ? ' An emergency issue can take reserved PM stock with your explicit consent; the latest-due PM is preempted first.' : ''}</span></div>`
          : ''}
      </div>
    </div>` : '';

  const consumptionHtml = wo.consumptions && wo.consumptions.length
    ? `<div class="detail-section">
        <h3>Spare issues <span class="h-note">${wo.consumptions.length} recorded</span></h3>
        <div class="consumption-list">
          ${wo.consumptions.map((c) => `<div class="consumption">
            <div class="consumption-head"><span><span class="mono">${esc(c.spare_id)}</span> × ${c.qty} <span class="muted">· ${esc(c.spare_description)}</span></span><span class="amt">${esc(fmtRs(c.total_cost))}</span></div>
            <div class="consumption-sub">${esc(fmtDateTime(c.consumed_at))} · ${esc(c.consumed_by_name || 'Technician')} · from free stock: ${c.free_qty} · preempted from PM: ${c.preempted_qty}</div>
            ${(c.preemptions || []).map((p) => `<div class="preempt-line">${icon('alert')}<div><strong>${esc(p.pm_id)}</strong> (${esc(p.pm_asset_id)} ${esc(p.pm_asset_name)}) was flagged AT_RISK for ${esc(wo.id)} — ${p.qty} × ${esc(c.spare_id)} preempted. Replenishment does not automatically re-reserve this PM.</div></div>`).join('')}
          </div>`).join('')}
        </div>
      </div>`
    : '';

  const timeline = (wo.events || []).map((ev) => `<div class="tl-item">
      <span class="tl-dot ${esc(ev.to_status)}"></span>
      <div class="tl-body">
        <div class="tl-head"><span class="tl-transition">${ev.from_status ? `${esc(ev.from_status)} <span class="arr">→</span> ` : ''}${esc(ev.to_status)}</span><span class="tl-time">${esc(fmtDateTime(ev.at))}</span></div>
        ${ev.note ? `<div class="tl-note">${esc(ev.note)}</div>` : ''}
      </div>
    </div>`).join('');

  return `<div class="card detail-card">
    <div class="detail-top">
      <div class="detail-title-wrap">
        <div class="detail-title-chips"><span class="wo-item-id">${esc(wo.id)}</span>${chip(wo.type, isBreakdown ? 'chip-red' : 'chip-violet')}${statusChip(WO_STATUS, wo.status)}${critChip(wo.criticality, wo.criticality_rank)}</div>
        <h2 class="detail-title">${esc(wo.asset_id)} · ${esc(wo.asset_name)} <span class="muted" style="font-weight:600">(${esc(wo.asset_cell)})</span></h2>
        <p class="detail-desc">${esc(wo.description)}</p>
      </div>
    </div>
    <div class="action-row">${actions}</div>
    <div class="meta-grid">
      <div class="meta-item"><div class="meta-label">Reported</div><div class="meta-value">${esc(fmtDateTime(wo.reported_at))}</div></div>
      <div class="meta-item"><div class="meta-label">First started</div><div class="meta-value ${wo.first_started_at ? '' : 'dim'}">${wo.first_started_at ? esc(fmtDateTime(wo.first_started_at)) : 'Not started'}</div></div>
      <div class="meta-item"><div class="meta-label">Resolved</div><div class="meta-value ${wo.resolved_at ? '' : 'dim'}">${wo.resolved_at ? esc(fmtDateTime(wo.resolved_at)) : 'Not yet'}</div></div>
      <div class="meta-item"><div class="meta-label">Closed</div><div class="meta-value ${wo.closed_at ? '' : 'dim'}">${wo.closed_at ? esc(fmtDateTime(wo.closed_at)) : 'Not yet'}</div></div>
    </div>

    <div class="detail-section">
      <h3>Time breakdown <span class="h-note">wrench vs waiting for parts</span></h3>
      <div class="time-block">
        <div class="timebar" role="img" aria-label="Elapsed time split into wrench, waiting and other time">${bars}</div>
        <div class="time-grid">
          <div class="time-cell total"><div class="label">Total elapsed</div><div class="value">${esc(fmtDuration(d.total_ms, { seconds: true }))}</div></div>
          <div class="time-cell"><div class="label"><i class="wrench"></i>Wrench time</div><div class="value">${esc(fmtDuration(d.wrench_ms, { seconds: true }))}</div></div>
          <div class="time-cell"><div class="label"><i class="wait"></i>Waiting for parts</div><div class="value">${esc(fmtDuration(d.wait_ms, { seconds: true }))}</div></div>
          <div class="time-cell"><div class="label"><i class="other"></i>Other / triage</div><div class="value">${esc(fmtDuration(d.other_ms, { seconds: true }))}</div></div>
        </div>
        <div class="time-note"><span>As of ${esc(fmtTime(state.dataAsOfMs))} IST</span>${live.map((x) => (x.startsWith('<') ? x : `<span>${x}</span>`)).join('')}</div>
      </div>
    </div>

    ${neededHtml}
    ${consumptionHtml}

    <div class="detail-section">
      <h3>Status history <span class="h-note">${(wo.events || []).length} transition${(wo.events || []).length === 1 ? '' : 's'}</span></h3>
      <div class="timeline">${timeline || '<div class="evidence-empty">No transitions recorded.</div>'}</div>
    </div>
  </div>`;
}

function setWoFilter(filter) {
  state.wosFilter = filter;
  const filtered = state.data.wos.filter((w) => woMatchesFilter(w, filter));
  if (!state.selectedWoId || !filtered.some((w) => w.id === state.selectedWoId)) {
    state.selectedWoId = filtered[0]?.id || null;
    state.woDetail = null;
    render();
    if (state.selectedWoId) void loadWoDetail(state.selectedWoId);
    return;
  }
  render();
}

async function doTransition(id, toStatus) {
  if (!can.transition()) return;
  try {
    await apiRequest('POST', `/api/work-orders/${encodeURIComponent(id)}/transition`, { to_status: toStatus });
    await refreshAll({ preserveScroll: true });
    const label = { IN_PROGRESS: 'work in progress', WAITING_FOR_PARTS: 'paused — waiting for parts', RESOLVED: 'resolved', CLOSED: 'closed' }[toStatus] || toStatus;
    toast(`${id}: ${label}.`);
  } catch (error) {
    if (error.status === 401) { forceLogout('Your session expired. Sign in again.'); return; }
    toast(error.message || 'Could not update work order.', 'error');
    if (error.status === 409 || error.status === 404) await refreshAll({ silent: true, preserveScroll: true });
  }
}

/* ==========================================================================
   VIEW: PM schedule
   ========================================================================== */

function renderPmView() {
  const pms = state.data.pms;
  const cards = pms.map((p) => {
    const atRisk = p.status === 'AT_RISK';
    const cls = p.reserved_qty === 0 ? 'zero' : p.reserved_qty < p.qty_required ? 'partial' : '';
    const pre = (p.preemptions || []).map((x) => `<div class="pm-preemption-line">${icon('arrowRight')}<span>${x.qty} × <span class="mono">${esc(x.spare_id)}</span> preempted by <button type="button" class="btn-link mono" data-action="goto-wo" data-id="${esc(x.work_order_id)}">${esc(x.work_order_id)}</button> · ${esc(fmtDateTime(x.created_at))}</span></div>`).join('');
    return `<article class="pm-card ${atRisk ? 'pm-risk' : ''}">
      <div class="pm-head">
        <div class="pm-id"><span class="id">${esc(p.id)}</span>${chip(p.asset_id, 'chip-outline')}</div>
        <div>${statusChip(PM_STATUS, p.status)}${p.overdue ? ` ${chip('Overdue', 'chip-amber')}` : ''}</div>
      </div>
      <div class="pm-asset">${esc(p.asset_id)} · ${esc(p.asset_name)} <small>${esc(p.asset_cell)}</small></div>
      <div class="pm-due-row">
        <div class="pm-due"><div class="k">PM due</div><div class="v">${esc(fmtDateTime(p.due_at))}</div></div>
        ${critChip(p.criticality, p.criticality_rank)}
      </div>
      <div class="pm-spare-box ${atRisk || p.reserved_qty < p.qty_required ? 'risk' : ''}">
        <div class="pm-spare-title"><span><span class="mono">${esc(p.spare_id)}</span> × ${p.qty_required}</span><span class="muted">${esc(p.spare_description)}</span></div>
        <div class="pm-spare-sub">Reserved coverage: <strong>${p.reserved_qty} of ${p.qty_required}</strong>${p.preempted_qty > 0 ? ` · ${p.preempted_qty} preempted` : ''}</div>
        <div class="coverage">
          <div class="coverage-head"><span>Stock claimed for this PM</span><strong>${p.reserved_qty} / ${p.qty_required}</strong></div>
          <div class="coverage-bar"><div class="coverage-fill ${cls}" style="width:${Math.round(pct(p.reserved_qty, p.qty_required))}%"></div></div>
        </div>
      </div>
      ${p.risk_reason ? `<div class="risk-note">${icon('alert')}<div><strong>AT RISK:</strong> ${esc(p.risk_reason)}${p.reserved_qty < p.qty_required ? ' Replenishment does not automatically re-reserve this PM; keep it flagged and plan cover manually.' : ''}</div></div>` : ''}
      ${pre ? `<div class="pm-preemptions">${pre}</div>` : ''}
    </article>`;
  }).join('');

  return `<div class="page-head">
      <div><p class="eyebrow">Preventive maintenance</p><h1>PM schedule &amp; reserved stock</h1><p class="page-sub">Plant time ${esc(fmtDateTime(currentServerNow()))} · M07 is overdue when its due date is before plant time. Emergency preemption protects the nearest PM by taking reserved stock from the latest-due PM first.</p></div>
      <div class="actions"><button type="button" class="btn btn-ghost" data-action="refresh">${icon('refresh')}Refresh</button></div>
    </div>
    <div class="info-banner">${icon('shield')}<div><strong>Preemption policy (approved):</strong> a BREAKDOWN issue uses free stock first. If there is a shortfall and the technician/storekeeper gives explicit consent, reserved units are taken from the <strong>latest-due PM first</strong> (less-critical asset, then asset ID, breaks ties), partially if needed. The PM is flagged <strong>AT_RISK</strong> immediately and Priya + Mohan are notified atomically. Under the approved Option A, <strong>receiving a PR does not automatically re-reserve an AT_RISK PM</strong>; the flag remains until manual replanning outside this slice.</div></div>
    <div class="pm-grid">${cards || '<div class="card"><div class="empty-state">No PM schedules found.</div></div>'}</div>`;
}

/* ==========================================================================
   VIEW: Spares & purchase requisitions
   ========================================================================== */

function renderSparesView() {
  const { spares, prs } = state.data;
  const stockCards = spares.map((s) => {
    const resPct = pct(s.reserved, s.on_hand);
    const freePct = pct(s.available, s.on_hand);
    const reservations = (s.active_reservations || []).map((r) => `<span class="res-chip"><strong>${esc(r.asset_id)}</strong> ${esc(r.pm_id)} · ${r.qty} unit${r.qty === 1 ? '' : 's'} <span class="res-due">PM due ${esc(fmtShort(r.due_at))}</span></span>`).join('');
    const alertText = !s.low_stock
      ? 'Above reorder point'
      : s.low_stock_alerted
        ? 'Low-stock alert active — one PR per low-stock episode'
        : 'At/below reorder — the next stock decrease raises one PR';
    return `<article class="stock-card ${s.low_stock ? 'low' : ''}">
      <div class="stock-top">
        <div class="stock-name"><div class="id">${esc(s.id)}</div><h3>${esc(s.description)}</h3></div>
        <div class="stock-avail"><div class="num">${s.available}</div><div class="lbl">Free stock</div></div>
      </div>
      <div class="stock-stats">
        <div class="stock-stat"><div class="k">On hand</div><div class="v">${s.on_hand}</div></div>
        <div class="stock-stat"><div class="k">Reserved</div><div class="v">${s.reserved}</div></div>
        <div class="stock-stat"><div class="k">Reorder at</div><div class="v">${s.reorder_point}</div></div>
        <div class="stock-stat"><div class="k">Unit cost</div><div class="v">${esc(fmtRs(s.unit_cost))}</div></div>
      </div>
      <div class="stock-bar-wrap">
        <div class="stock-bar"><div class="stock-bar-res" style="width:${resPct}%"></div><div class="stock-bar-free" style="width:${freePct}%"></div></div>
        <div class="inv-foot"><span class="legend"><span class="legend-key"><i class="free"></i>Free ${s.available}</span><span class="legend-key"><i class="res"></i>Reserved ${s.reserved}</span></span><span>available = on_hand − reserved</span></div>
      </div>
      <div class="stock-reservations">
        <div class="stock-res-label">Active PM reservations</div>
        <div class="res-chip-row">${reservations || '<span class="muted">None — this stock is free for any work order.</span>'}</div>
      </div>
      <div class="stock-foot"><span>${s.low_stock ? chip('Low', 'chip-amber') + ' ' : chip('Healthy', 'chip-green') + ' '}${esc(alertText)}</span><span class="pr-link">${s.active_pr_id ? `Active PR: <b>${esc(s.active_pr_id)}</b>` : 'No active PR'}</span></div>
    </article>`;
  }).join('');

  const prCards = prs.map((pr) => {
    const actions = [];
    if (pr.status === 'OPEN' && can.decidePr()) {
      actions.push(`<button type="button" class="btn btn-success btn-sm" data-action="approve-pr" data-id="${esc(pr.id)}">${icon('check')}Approve</button>`);
      actions.push(`<button type="button" class="btn btn-ghost btn-sm" data-action="reject-pr" data-id="${esc(pr.id)}">${icon('x')}Reject</button>`);
    }
    if (pr.status === 'APPROVED' && can.receivePr()) {
      actions.push(`<button type="button" class="btn btn-primary btn-sm" data-action="receive-pr" data-id="${esc(pr.id)}">${icon('package')}Receive ${pr.qty_requested} into stock</button>`);
    }
    let waiting = '';
    if (actions.length === 0) {
      if (pr.status === 'OPEN') waiting = '<span class="pr-waiting">Awaiting approver</span>';
      else if (pr.status === 'APPROVED') waiting = '<span class="pr-waiting">Awaiting storekeeper receipt</span>';
    }
    const meta = [`Created ${fmtDateTime(pr.created_at)}`];
    if (pr.decided_at) meta.push(`${pr.status === 'REJECTED' ? 'Rejected' : 'Approved'} by ${pr.decided_by_name || 'approver'} · ${fmtDateTime(pr.decided_at)}`);
    if (pr.received_at) meta.push(`Received by ${pr.received_by_name || 'storekeeper'} · ${fmtDateTime(pr.received_at)}`);
    return `<div class="pr-card status-${pr.status.toLowerCase()}">
      <div class="pr-main">
        <div class="pr-title-wrap">
          <div class="pr-title"><span class="mono">${esc(pr.id)}</span>${statusChip(PR_STATUS, pr.status)}<span>${esc(pr.spare_id)} × ${pr.qty_requested}</span></div>
          <div class="pr-sub">${esc(pr.spare_description)}</div>
          <div class="pr-meta">${meta.map((m) => `<span>${esc(m)}</span>`).join('')}<span>Trigger: free stock was ${pr.trigger_available} ≤ reorder point ${pr.reorder_point}</span></div>
          ${pr.note ? `<div class="pr-note">${esc(pr.note)}</div>` : ''}
        </div>
        <div class="pr-side">
          <div class="pr-total"><strong>${esc(fmtRs(pr.total_cost))}</strong><span>${pr.qty_requested} × ${esc(fmtRs(pr.unit_cost))}</span></div>
          ${actions.length ? `<div class="pr-actions">${actions.join('')}</div>` : waiting}
        </div>
      </div>
    </div>`;
  }).join('');

  return `<div class="page-head">
      <div><p class="eyebrow">Spares crib</p><h1>Spares &amp; purchase requisitions</h1><p class="page-sub">Stock invariants are enforced by SQLite: on_hand ≥ 0, reserved ≥ 0, available = on_hand − reserved ≥ 0. One PR is raised per low-stock episode when free stock drops to or below reorder_point.</p></div>
      <div class="actions"><button type="button" class="btn btn-ghost" data-action="refresh">${icon('refresh')}Refresh</button></div>
    </div>
    <div class="grid-2">${stockCards || '<div class="card"><div class="empty-state">No spares found.</div></div>'}</div>
    <div class="card card-pad mt-20">
      <div class="card-head"><div><div class="card-title">Purchase requisitions</div><div class="card-sub">Storekeeper and Plant Manager are notified on creation. Only the approver decides; only the storekeeper receives stock. Receipt adds to on_hand and can clear the low-stock latch — it does not re-reserve an AT_RISK PM.</div></div><span class="chip chip-outline">${prs.length} total</span></div>
      <div class="pr-list">${prCards || '<div class="empty-state">No purchase requisitions raised.</div>'}</div>
    </div>`;
}

async function decidePr(id, decision) {
  if (!can.decidePr()) return;
  if (decision === 'reject' && !window.confirm(`Reject ${id}? A rejected PR does not raise a replacement until a later stock decrease.`)) return;
  try {
    await apiRequest('POST', `/api/purchase-requisitions/${encodeURIComponent(id)}/${decision}`, {});
    await refreshAll({ preserveScroll: true });
    toast(decision === 'approve' ? `${id} approved. Storekeeper can receive the stock.` : `${id} rejected.`);
  } catch (error) {
    if (error.status === 401) { forceLogout('Your session expired. Sign in again.'); return; }
    toast(error.message || 'Could not update purchase requisition.', 'error');
    if (error.status === 409 || error.status === 404) await refreshAll({ silent: true, preserveScroll: true });
  }
}

async function receivePr(id) {
  if (!can.receivePr()) return;
  try {
    const res = await apiRequest('POST', `/api/purchase-requisitions/${encodeURIComponent(id)}/receive`, {});
    await refreshAll({ preserveScroll: true });
    toast(`${id} received. ${res.spare.id}: on hand ${res.spare.on_hand}, reserved ${res.spare.reserved}, free ${res.spare.available}.`);
  } catch (error) {
    if (error.status === 401) { forceLogout('Your session expired. Sign in again.'); return; }
    toast(error.message || 'Could not receive purchase requisition.', 'error');
    if (error.status === 409 || error.status === 404) await refreshAll({ silent: true, preserveScroll: true });
  }
}

/* ==========================================================================
   VIEW: Reliability
   ========================================================================== */

function renderReliabilityView() {
  const metrics = state.data.metrics;
  if (!metrics) {
    return `<div class="card"><div class="loading-block">Reliability metrics are not available yet.</div></div>`;
  }
  const p = metrics.plant;
  const compSum = Math.max(1, (p.avg_wrench_ms || 0) + (p.avg_wait_ms || 0) + (p.avg_other_ms || 0));
  const compRow = (label, ms, segClass) => `<div class="rel-comp"><div class="rel-comp-head"><span>${esc(label)}</span><strong>${p.mttr_ms !== null ? `${esc(fmtDuration(ms, { seconds: true }))} · ${Math.round(pct(ms, compSum))}%` : '—'}</strong></div><div class="rel-comp-bar"><div class="seg ${segClass}" style="width:${p.mttr_ms !== null ? pct(ms, compSum) : 0}%"></div></div></div>`;

  const hero = `<div class="rel-hero">
    <div class="rel-main">
      <div class="hero-label">Plant MTTR · reported → restored</div>
      <div class="hero-value">${p.mttr_ms !== null ? esc(fmtDuration(p.mttr_ms, { seconds: true })) : 'No resolved breakdowns'}</div>
      <div class="hero-sub">Mean restoration time over ${p.resolved_breakdown_count} resolved unplanned breakdown${p.resolved_breakdown_count === 1 ? '' : 's'}${p.included_wo_ids.length ? ` (${p.included_wo_ids.map(esc).join(', ')})` : ''}. PM work orders and open breakdowns are excluded from MTTR.</div>
      <div class="rel-comps">
        ${compRow('Mean wrench time (IN_PROGRESS)', p.avg_wrench_ms, 'seg-wrench')}
        ${compRow('Mean waiting for parts (WAITING_FOR_PARTS)', p.avg_wait_ms, 'seg-wait')}
        ${compRow('Mean other / triage time', p.avg_other_ms, 'seg-other')}
      </div>
    </div>
    <div class="rel-side card">
      <h3>Rules applied</h3>
      <ul class="rule-list">
        <li>${icon('check')}<span><strong>PM excluded:</strong> ${p.excluded_pm_wo_count} planned PM work order${p.excluded_pm_wo_count === 1 ? '' : 's'} excluded from both MTTR and MTBF.</span></li>
        <li>${icon('check')}<span><strong>Open breakdowns:</strong> ${p.open_breakdown_count} open breakdown${p.open_breakdown_count === 1 ? '' : 's'} excluded from MTTR until resolved, but counted as failure event${p.open_breakdown_count === 1 ? '' : 's'} in MTBF.</span></li>
        <li>${icon('check')}<span><strong>Wrench vs wait:</strong> only IN_PROGRESS time is wrench time; WAITING_FOR_PARTS is shown separately.</span></li>
        <li>${icon('check')}<span><strong>Insufficient data:</strong> shown as needing more data, never as zero.</span></li>
        <li>${icon('check')}<span><strong>Plant MTBF:</strong> not averaged across machines; MTBF is reported per asset.</span></li>
      </ul>
    </div>
  </div>`;

  const assetCards = metrics.assets.map((a) => {
    const mttrText = a.mttr_ms !== null ? fmtDuration(a.mttr_ms, { seconds: true }) : 'No resolved breakdowns yet';
    const mtbfText = a.mtbf_ms !== null ? fmtDuration(a.mtbf_ms, { seconds: true }) : a.mtbf_status === 'NO_BREAKDOWNS' ? 'No breakdowns recorded' : 'Needs at least 2 breakdowns';
    const mtbfHint = a.mtbf_status === 'OK' ? `${a.failure_count} unplanned failures · ${a.intervals.length} interval${a.intervals.length === 1 ? '' : 's'}` : a.mtbf_status === 'INSUFFICIENT_DATA' ? `${a.failure_count} breakdown so far — one more needed` : 'No unplanned failures in history';

    const included = a.mttr_work_orders.length
      ? a.mttr_work_orders.map((w) => `<div class="evidence-item"><span class="wo-ref">${esc(w.wo_id)}</span><span class="txt"><b>${esc(fmtDuration(w.total_ms, { seconds: true }))}</b> total = wrench ${esc(fmtDuration(w.wrench_ms))} + wait ${esc(fmtDuration(w.wait_ms))} + other ${esc(fmtDuration(w.other_ms))} · reported → resolved</span></div>`).join('')
      : '<div class="evidence-empty">No resolved unplanned breakdown yet.</div>';
    const excludedMttr = a.excluded_from_mttr.length
      ? a.excluded_from_mttr.map((x) => `<div class="evidence-item"><span class="wo-ref">${esc(x.wo_id)}</span><span class="txt"><span class="${x.reason === 'PLANNED_PM' ? 'reason-pm' : 'reason-open'}">${x.reason === 'PLANNED_PM' ? 'Planned PM' : 'Still open'}</span> — ${esc(x.explanation)}</span></div>`).join('')
      : '<div class="evidence-empty">No exclusions — every breakdown is resolved and included.</div>';
    const events = a.mtbf_events.length
      ? a.mtbf_events.map((e) => `<div class="evidence-item"><span class="wo-ref">${esc(e.wo_id)}</span><span class="txt">reported ${esc(fmtDateTime(e.reported_at))} · ${e.resolved ? 'resolved' : 'still open — counts as a failure event'}</span></div>`).join('')
      : '<div class="evidence-empty">No unplanned breakdown events.</div>';
    const intervals = a.intervals.length
      ? a.intervals.map((i) => `<div class="evidence-item"><span class="wo-ref">${esc(i.from_wo)} → ${esc(i.to_wo)}</span><span class="txt"><b>${esc(fmtDuration(i.ms, { seconds: true }))}</b> between failure reports</span></div>`).join('')
      : `<div class="evidence-empty">${esc(mtbfText)}.</div>`;
    const excludedMtbf = a.excluded_from_mtbf.length
      ? a.excluded_from_mtbf.map((x) => `<div class="evidence-item"><span class="wo-ref">${esc(x.wo_id)}</span><span class="txt"><span class="reason-pm">Planned PM</span> — excluded from MTBF</span></div>`).join('')
      : '<div class="evidence-empty">No PM work orders to exclude for this asset.</div>';

    return `<div class="metric-card">
      <div class="metric-head">
        <h3>${esc(a.asset_id)} · ${esc(a.asset_name)} <small>${esc(a.cell)}</small></h3>
        <div class="metric-head-chips">${critChip(a.criticality, a.criticality_rank)}${a.open_breakdown_wo_ids.length ? chip(`Open: ${a.open_breakdown_wo_ids.join(', ')}`, 'chip-amber') : ''}</div>
      </div>
      <div class="metric-tiles">
        <div class="metric-tile"><div class="label">MTTR</div><div class="value">${esc(mttrText)}</div><div class="hint">Reported → resolved · ${a.resolved_breakdown_count} included</div></div>
        <div class="metric-tile"><div class="label">MTBF</div><div class="value">${esc(mtbfText)}</div><div class="hint">${esc(mtbfHint)}</div></div>
        <div class="metric-tile"><div class="label">Avg wrench time</div><div class="value">${a.avg_wrench_ms !== null ? esc(fmtDuration(a.avg_wrench_ms, { seconds: true })) : '—'}</div><div class="hint">Hands-on IN_PROGRESS time</div></div>
        <div class="metric-tile"><div class="label">Avg waiting for parts</div><div class="value">${a.avg_wait_ms !== null ? esc(fmtDuration(a.avg_wait_ms, { seconds: true })) : '—'}</div><div class="hint">Stores stockout signal</div></div>
      </div>
      <div class="evidence-grid">
        <div>
          <div class="evidence-block"><h4>MTTR — included work orders</h4>${included}</div>
          <div class="evidence-block"><h4>MTTR — excluded</h4>${excludedMttr}</div>
        </div>
        <div>
          <div class="evidence-block"><h4>MTBF — failure events (by reported_at)</h4>${events}</div>
          <div class="evidence-block"><h4>MTBF — intervals between consecutive failures</h4>${intervals}</div>
          <div class="evidence-block"><h4>MTBF — excluded</h4>${excludedMtbf}</div>
        </div>
      </div>
    </div>`;
  }).join('');

  return `<div class="page-head">
      <div><p class="eyebrow">Reliability engineering</p><h1>MTTR, MTBF &amp; wrench-time truth</h1><p class="page-sub">As of ${esc(fmtDateTime(metrics.as_of))} · Only unplanned BREAKDOWN work orders are counted. Planned PM work orders never enter either metric.</p></div>
      <div class="actions"><button type="button" class="btn btn-ghost" data-action="refresh">${icon('refresh')}Refresh metrics</button></div>
    </div>
    ${hero}
    <div class="stack">${assetCards}</div>
    <details class="definitions">
      <summary>How these numbers are computed — approved formulas and assumptions</summary>
      <dl>
        <dt>MTTR</dt><dd>${esc(metrics.definitions.mttr)}</dd>
        <dt>Wrench time</dt><dd>${esc(metrics.definitions.wrench_time)}</dd>
        <dt>Waiting for parts</dt><dd>${esc(metrics.definitions.wait_for_parts)}</dd>
        <dt>Other / triage time</dt><dd>${esc(metrics.definitions.other_time)}</dd>
        <dt>MTBF</dt><dd>${esc(metrics.definitions.mtbf)}</dd>
        <dt>Open breakdowns in MTBF</dt><dd>WO-401 is still open. It is excluded from MTTR because no restore time exists yet, but its reported time (10 Nov 2026, 02:15 IST) counts as a failure event for M05. M05 MTBF = 87h 15m between WO-400 and WO-401. When WO-401 is resolved it enters MTTR automatically, with wrench and waiting time split from transition timestamps.</dd>
        <dt>Plant MTBF</dt><dd>${esc(metrics.definitions.plant_mtbf)}</dd>
        <dt>Plant MTTR</dt><dd>Pooled mean over all resolved unplanned breakdown work orders across assets, not the average of per-asset averages.</dd>
      </dl>
    </details>`;
}

/* ==========================================================================
   Modals
   ========================================================================== */

function openModal({ title, subtitle = '', body, onMount }) {
  const root = $('#modal-root');
  if (!root) return;
  root.innerHTML = `<div class="modal-backdrop">
    <div class="modal" role="dialog" aria-modal="true" aria-labelledby="modal-title">
      <div class="modal-head"><div><h2 id="modal-title">${esc(title)}</h2>${subtitle ? `<p>${esc(subtitle)}</p>` : ''}</div><button type="button" class="icon-btn" data-action="close-modal" aria-label="Close">${icon('x')}</button></div>
      <div class="modal-body">${body}</div>
    </div>
  </div>`;
  state.modalOpen = true;
  document.body.classList.add('modal-open');
  const backdrop = root.querySelector('.modal-backdrop');
  backdrop.addEventListener('mousedown', (event) => { if (event.target === backdrop) closeModal(); });
  if (onMount) onMount(root);
  const focusEl = root.querySelector('select, input:not([type="checkbox"]):not([disabled]), textarea');
  if (focusEl) setTimeout(() => { try { focusEl.focus(); } catch { /* ignore */ } }, 40);
}

function closeModal() {
  if (!state.modalOpen) return;
  const root = $('#modal-root');
  if (root) root.innerHTML = '';
  state.modalOpen = false;
  document.body.classList.remove('modal-open');
  if (state.pendingRefresh) {
    state.pendingRefresh = false;
    void refreshAll({ silent: true, preserveScroll: true });
  }
}

function openNewWoModal() {
  if (!can.createWo()) return;
  const assets = state.data.assets;
  const spares = state.data.spares;
  const firstOpen = assets.find((a) => a.status !== 'BREAKDOWN');
  const assetOptions = assets.map((a) => `<option value="${esc(a.id)}" ${a.status === 'BREAKDOWN' ? 'disabled' : ''} ${firstOpen && firstOpen.id === a.id ? 'selected' : ''}>${esc(a.id)} · ${esc(a.name)} (${esc(a.cell)})${a.status === 'BREAKDOWN' ? ' — breakdown already open' : ''}</option>`).join('');
  const spareOptions = `<option value="">No spare needed for this report</option>${spares.map((s) => `<option value="${esc(s.id)}">${esc(s.id)} — ${esc(s.description)} (free ${s.available}, reserved ${s.reserved})</option>`).join('')}`;
  const body = `<form id="new-wo-form" class="form-grid" novalidate>
    <div class="field"><label for="wo-asset">Asset</label><select id="wo-asset" class="input" required>${assetOptions}</select><div class="hint">An asset that already has an active breakdown cannot receive a second one. M05 is disabled because WO-401 is open.</div></div>
    <div class="field"><label for="wo-desc">What happened?</label><textarea id="wo-desc" class="input" maxlength="500" placeholder="Example: Spindle seized with abnormal noise; machine cannot run." required></textarea><div class="hint">1–500 characters. Reported time is recorded from the plant clock.</div></div>
    <div class="field-row">
      <div class="field"><label for="wo-spare">Needed spare (optional)</label><select id="wo-spare" class="input">${spareOptions}</select></div>
      <div class="field"><label for="wo-qty">Quantity</label><input id="wo-qty" class="input" type="number" min="1" max="10000" step="1" value="1" disabled></div>
    </div>
    <div class="form-error hidden" id="wo-form-error" role="alert"></div>
    <div class="form-actions"><button type="button" class="btn btn-ghost" data-action="close-modal">Cancel</button><button type="submit" class="btn btn-primary" id="wo-submit">${icon('plus')}Report breakdown</button></div>
  </form>`;
  openModal({
    title: 'Report a breakdown',
    subtitle: 'Creates a new unplanned work order in OPEN state. The technician starts it from the work-order view.',
    body,
    onMount(root) {
      const form = $('#new-wo-form', root);
      const assetSel = $('#wo-asset', form);
      const desc = $('#wo-desc', form);
      const spareSel = $('#wo-spare', form);
      const qty = $('#wo-qty', form);
      const err = $('#wo-form-error', form);
      const submit = $('#wo-submit', form);
      const showError = (msg) => { err.textContent = msg; err.classList.remove('hidden'); };
      spareSel.addEventListener('change', () => {
        const has = Boolean(spareSel.value);
        qty.disabled = !has;
        if (has && (!qty.value || Number(qty.value) < 1)) qty.value = '1';
      });
      form.addEventListener('submit', async (event) => {
        event.preventDefault();
        err.classList.add('hidden');
        const description = desc.value.trim();
        if (!assetSel.value) return showError('Choose an asset.');
        if (description.length < 3) return showError('Describe what happened in at least 3 characters.');
        const neededSpare = spareSel.value || null;
        let neededQty = null;
        if (neededSpare) {
          neededQty = Number(qty.value);
          if (!Number.isInteger(neededQty) || neededQty < 1 || neededQty > 10000) return showError('Needed quantity must be a whole number between 1 and 10000.');
        }
        submit.disabled = true; submit.textContent = 'Reporting…';
        try {
          const res = await apiRequest('POST', '/api/work-orders', { asset_id: assetSel.value, type: 'BREAKDOWN', description, needed_spare_id: neededSpare, needed_qty: neededQty });
          state.selectedWoId = res.work_order.id;
          state.woDetail = res.work_order;
          state.wosFilter = 'all';
          state.tab = 'work-orders';
          closeModal();
          await refreshAll();
          window.scrollTo(0, 0);
          toast(`${res.work_order.id} reported on ${res.work_order.asset_id} ${res.work_order.asset_name}.`);
        } catch (error) {
          if (error.status === 401) { forceLogout('Your session expired. Sign in again.'); return; }
          showError(error.message || 'Could not report breakdown.');
          submit.disabled = false; submit.innerHTML = `${icon('plus')}Report breakdown`;
        }
      });
    },
  });
}

function previewStockStats(p) {
  return `<div class="preview-stock">
    <div class="preview-stat"><div class="k">Free now</div><div class="v">${p.available_before}</div></div>
    <div class="preview-stat"><div class="k">On hand now</div><div class="v">${p.on_hand}</div></div>
    <div class="preview-stat"><div class="k">Reserved now</div><div class="v">${p.reserved_before}</div></div>
  </div>`;
}

function renderIssuePreview(p) {
  const stock = previewStockStats(p);
  if (p.can_fulfil) {
    if (p.preemptions.length > 0) {
      const items = p.preemptions.map((x) => `<li><strong>${esc(x.pm_id)} · ${esc(x.pm_asset_id)} ${esc(x.pm_asset_name)}</strong> — take ${x.take} × ${esc(p.spare_id)}<span class="small">PM due ${esc(fmtDateTime(x.pm_due_at))} · reserved coverage ${x.reserved_before} → ${x.reserved_after} of ${x.pm_qty_required} · PM becomes ${esc(x.pm_status_after)}${x.shortfall_after > 0 ? ` (shortfall ${x.shortfall_after})` : ''}</span></li>`).join('');
      return `<div class="pv-title">${icon('alert')}Emergency preemption will be used</div>
        <p>${p.free_qty_used > 0 ? `${p.free_qty_used} unit${p.free_qty_used === 1 ? '' : 's'} come from free stock; ` : ''}${p.preempted_qty} unit${p.preempted_qty === 1 ? '' : 's'} will be taken from reserved PM stock. The affected PM is flagged <strong>AT_RISK</strong> immediately and Priya + Mohan are notified in the same transaction.</p>
        <ul class="preview-list">${items}</ul>
        <p>After issue: on hand ${p.projected.on_hand}, reserved ${p.projected.reserved}, free ${p.projected.available}. Replenishment later will not automatically re-reserve the PM.</p>
        ${stock}`;
    }
    return `<div class="pv-title">${icon('check')}Covered by free stock</div>
      <p>${p.free_qty_used} × ${esc(p.spare_id)} ${esc(p.spare_description)} will be issued from free stock. No PM reservation is affected.</p>
      <p>After issue: on hand ${p.projected.on_hand}, reserved ${p.projected.reserved}, free ${p.projected.available}.</p>
      ${stock}`;
  }
  const reasonText = {
    INSUFFICIENT_TOTAL_STOCK: `Free stock plus all eligible PM reservations cannot cover ${p.qty} unit${p.qty === 1 ? '' : 's'} (short by ${p.remaining_shortfall}). Nothing will be changed.`,
    PREEMPTION_NOT_ENABLED: 'Free stock is not enough. Tick emergency preemption consent to take reserved PM stock.',
    PREEMPTION_ONLY_FOR_BREAKDOWNS: 'PM work orders can only use free stock and cannot preempt PM reservations.',
  }[p.reason] || p.message || 'Insufficient stock.';
  return `<div class="pv-title">${icon('alert')}Cannot issue ${p.qty} × ${esc(p.spare_id)}</div>
    <p>${esc(reasonText)}</p>
    <p>Free stock ${p.available_before} · needed ${p.qty} · shortfall ${p.shortfall}${p.remaining_shortfall && p.remaining_shortfall !== p.shortfall ? ` · uncovered after eligible reservations ${p.remaining_shortfall}` : ''}.</p>
    ${stock}`;
}

function openIssueModal(woId) {
  if (!can.issue()) return;
  const wo = (state.woDetail && state.woDetail.id === woId ? state.woDetail : null) || state.data.wos.find((w) => w.id === woId);
  if (!wo) { toast('Select a work order first.', 'error'); return; }
  if (['RESOLVED', 'CLOSED'].includes(wo.status)) { toast(`${wo.id} is ${wo.status}; no spare can be issued to it.`, 'error'); return; }
  const spares = state.data.spares;
  if (!spares.length) { toast('No spares are defined.', 'error'); return; }
  const isBreakdown = wo.type === 'BREAKDOWN';
  const defaultSpare = spares.find((s) => s.id === wo.needed_spare_id)?.id || spares.find((s) => s.available > 0)?.id || spares[0].id;
  const defaultQty = Math.max(1, Math.min(10000, wo.needed_qty || 1));
  const spareOptions = spares.map((s) => `<option value="${esc(s.id)}" ${s.id === defaultSpare ? 'selected' : ''}>${esc(s.id)} — ${esc(s.description)} · free ${s.available}, reserved ${s.reserved}, reorder ${s.reorder_point}</option>`).join('');
  const body = `<div class="modal-summary">${icon('wrench')}<div><strong>${esc(wo.id)} · ${esc(wo.asset_id)} ${esc(wo.asset_name)}</strong><br><span class="muted">${esc(wo.type)} · ${esc(wo.status.replaceAll('_', ' '))} · ${esc(wo.description)}</span></div></div>
    <form id="issue-form" class="form-grid" novalidate>
      <div class="field-row">
        <div class="field"><label for="issue-spare">Spare</label><select id="issue-spare" class="input">${spareOptions}</select></div>
        <div class="field"><label for="issue-qty">Quantity</label><input id="issue-qty" class="input" type="number" min="1" max="10000" step="1" value="${defaultQty}"></div>
      </div>
      <label class="check-row ${isBreakdown ? '' : 'hidden'}" id="preempt-row">
        <input type="checkbox" id="issue-preempt" checked>
        <span><strong>Emergency preemption consent</strong><small>Allow reserved PM stock to be used if free stock is short. The latest-due PM reservation is taken first (less-critical asset breaks ties), that PM is flagged AT_RISK immediately, and Priya + Mohan are notified atomically in the same transaction.</small></span>
      </label>
      ${isBreakdown ? '' : `<div class="info-banner">${icon('info')}<div>Planned PM work orders can only use <strong>free stock</strong>; they cannot preempt PM reservations.</div></div>`}
      <div id="issue-preview-panel" class="preview-box"><div class="preview-loading"><span class="spinner"></span>Checking stock and PM reservations…</div></div>
      <div class="form-error hidden" id="issue-form-error" role="alert"></div>
      <div class="form-actions"><button type="button" class="btn btn-ghost" data-action="close-modal">Cancel</button><button type="submit" id="issue-submit" class="btn btn-primary" disabled>Issue spare</button></div>
    </form>`;
  openModal({
    title: wo.status === 'WAITING_FOR_PARTS' ? 'Issue spare & resume work' : 'Issue spare',
    subtitle: isBreakdown ? 'Emergency issue uses free stock first, then reserved PM stock only with your explicit consent.' : 'PM issue uses free stock only.',
    body,
    onMount(root) {
      const form = $('#issue-form', root);
      const select = $('#issue-spare', form);
      const qty = $('#issue-qty', form);
      const preempt = $('#issue-preempt', form);
      const panel = $('#issue-preview-panel', form);
      const errorBox = $('#issue-form-error', form);
      const submit = $('#issue-submit', form);
      let preview = null;
      let seq = 0;
      let timer = null;
      const showError = (message) => { errorBox.textContent = message; errorBox.classList.remove('hidden'); };
      const clearError = () => { errorBox.textContent = ''; errorBox.classList.add('hidden'); };

      async function updatePreview() {
        const current = ++seq;
        preview = null;
        clearError();
        submit.disabled = true;
        const qtyNumber = Number(qty.value);
        if (!Number.isInteger(qtyNumber) || qtyNumber < 1 || qtyNumber > 10000) {
          panel.className = 'preview-box bad';
          panel.innerHTML = `<div class="pv-title">${icon('alert')}Enter a valid quantity</div><p>Quantity must be a whole number between 1 and 10000.</p>`;
          submit.textContent = 'Issue spare';
          return;
        }
        const allow = isBreakdown && preempt.checked;
        panel.className = 'preview-box';
        panel.innerHTML = '<div class="preview-loading"><span class="spinner"></span>Checking stock and PM reservations…</div>';
        try {
          const res = await apiRequest('GET', `/api/issue-preview?work_order_id=${encodeURIComponent(wo.id)}&spare_id=${encodeURIComponent(select.value)}&qty=${qtyNumber}&allow_preempt=${allow}`);
          if (current !== seq) return;
          preview = res.preview;
          panel.className = `preview-box ${preview.can_fulfil ? (preview.preemptions.length > 0 ? 'warn' : 'good') : 'bad'}`;
          panel.innerHTML = renderIssuePreview(preview);
          submit.disabled = !preview.can_fulfil;
          submit.textContent = preview.can_fulfil ? (preview.preemptions.length > 0 ? 'Preempt & issue spare' : 'Issue spare') : 'Cannot issue';
        } catch (error) {
          if (current !== seq) return;
          panel.className = 'preview-box bad';
          panel.innerHTML = `<div class="pv-title">${icon('alert')}Could not check stock</div><p>${esc(error.message || 'Preview failed.')}</p>`;
          submit.disabled = true;
          submit.textContent = 'Issue spare';
        }
      }
      const schedulePreview = () => { clearTimeout(timer); timer = setTimeout(() => { void updatePreview(); }, 120); };
      select.addEventListener('change', schedulePreview);
      qty.addEventListener('input', schedulePreview);
      if (preempt) preempt.addEventListener('change', schedulePreview);
      void updatePreview();

      form.addEventListener('submit', async (event) => {
        event.preventDefault();
        if (!preview || !preview.can_fulfil) return;
        clearError();
        submit.disabled = true;
        submit.textContent = 'Issuing…';
        try {
          const qtyNumber = Number(qty.value);
          const res = await apiRequest('POST', `/api/work-orders/${encodeURIComponent(wo.id)}/issue-spare`, { spare_id: select.value, qty: qtyNumber, allow_preempt: isBreakdown && preempt.checked });
          const spareId = select.value;
          closeModal();
          await refreshAll({ preserveScroll: true });
          if (res.preemptions.length > 0) {
            toast(`${qtyNumber} × ${spareId} issued to ${wo.id}. ${res.preemptions.map((p) => p.pm_id).join(', ')} flagged AT_RISK — Priya and Mohan notified.`, 'info', 7000);
          } else if (res.purchase_requisition_created) {
            toast(`${qtyNumber} × ${spareId} issued to ${wo.id}. ${res.purchase_requisition_created.id} auto-raised (free stock at/below reorder point).`, 'success', 6500);
          } else {
            toast(`${qtyNumber} × ${spareId} issued to ${wo.id}.`);
          }
        } catch (error) {
          if (error.status === 401) { forceLogout('Your session expired. Sign in again.'); return; }
          showError(error.message || 'Could not issue spare.');
          try { await refreshAll({ silent: true, preserveScroll: true }); } catch { /* ignore */ }
          await updatePreview();
          if (!preview) { submit.textContent = 'Issue spare'; }
        }
      });
    },
  });
}

/* ==========================================================================
   Event wiring and start-up
   ========================================================================== */

function bindEvents() {
  const loginForm = $('#login-form');
  if (loginForm) {
    loginForm.addEventListener('submit', (event) => {
      event.preventDefault();
      void doLogin($('#pin-input')?.value || '');
    });
  }
  const pinInput = $('#pin-input');
  if (pinInput) {
    pinInput.addEventListener('input', () => { pinInput.value = pinInput.value.replace(/\D/g, '').slice(0, 4); });
  }
  $$('[data-demo-pin]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const pin = btn.getAttribute('data-demo-pin') || '';
      const p = $('#pin-input'); if (p) p.value = pin;
      void doLogin(pin);
    });
  });

  const logoutBtn = $('#logout-btn');
  if (logoutBtn) logoutBtn.addEventListener('click', () => { void doLogout(); });

  const refreshBtn = $('#refresh-btn');
  if (refreshBtn) refreshBtn.addEventListener('click', () => { void manualRefresh(); });

  const tabs = $('#tabs');
  if (tabs) {
    tabs.addEventListener('click', (event) => {
      const tab = event.target.closest('[data-tab]');
      if (tab) switchTab(tab.dataset.tab);
    });
  }

  const notifBtn = $('#notif-btn');
  if (notifBtn) {
    notifBtn.addEventListener('click', (event) => {
      event.stopPropagation();
      state.notifOpen = !state.notifOpen;
      renderNotifPanel();
    });
  }
  const notifPanel = $('#notif-panel');
  if (notifPanel) {
    notifPanel.addEventListener('click', (event) => {
      const actionEl = event.target.closest('[data-action]');
      if (!actionEl) return;
      event.stopPropagation();
      if (actionEl.dataset.action === 'read-all-notifs') void readAllNotifications();
      else if (actionEl.dataset.action === 'open-notification') void openNotification(actionEl.dataset.id);
    });
  }
  document.addEventListener('click', (event) => {
    if (!state.notifOpen) return;
    if (event.target.closest('#notif-panel') || event.target.closest('#notif-btn')) return;
    state.notifOpen = false;
    renderNotifPanel();
  });

  const main = $('#main');
  if (main) {
    main.addEventListener('click', (event) => {
      const el = event.target.closest('[data-action]');
      if (!el) return;
      const { action, id, to, tab } = el.dataset;
      if (action === 'goto-tab') switchTab(tab);
      else if (action === 'goto-wo') void gotoWo(id);
      else if (action === 'select-wo') void selectWo(id);
      else if (action === 'filter-wos') setWoFilter(id);
      else if (action === 'open-new-wo') openNewWoModal();
      else if (action === 'open-issue') openIssueModal(id || state.selectedWoId);
      else if (action === 'transition-wo') void doTransition(id, to);
      else if (action === 'approve-pr') void decidePr(id, 'approve');
      else if (action === 'reject-pr') void decidePr(id, 'reject');
      else if (action === 'receive-pr') void receivePr(id);
      else if (action === 'refresh') void manualRefresh();
    });
  }

  const modalRoot = $('#modal-root');
  if (modalRoot) {
    modalRoot.addEventListener('click', (event) => {
      if (event.target.closest('[data-action="close-modal"]')) closeModal();
    });
  }

  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    if (state.modalOpen) { closeModal(); return; }
    if (state.notifOpen) { state.notifOpen = false; renderNotifPanel(); }
  });
}

async function init() {
  bindEvents();
  try {
    const me = await apiRequest('GET', '/api/auth/me');
    state.user = me.user;
    setServerNow(me.now);
    await enterApp();
  } catch {
    showLoginView();
  }
  setInterval(updateClockLabel, 1000);
  setInterval(() => { void pollNotifications(); }, 4000);
  setInterval(() => { void autoRefresh(); }, 15000);
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
else void init();
