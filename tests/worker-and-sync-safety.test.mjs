import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import worker from '../worker.js';
import { hashPasswordPBKDF2 } from '../server-core/crypto.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

function createFakeD1({
  users = [],
  deletedUsers = [],
  cloudState = null,
  cloudHasRevisionColumn = true,
} = {}) {
  const store = {
    users: users.map(u => ({ ...u })),
    deletedUsers: deletedUsers.map(d => ({ ...d })),
    cloudState: cloudState ? { ...cloudState } : null,
    sessions: new Map(),
    auditLog: [],
  };

  function makeStatement(sql, bound = []) {
    const normalized = sql.replace(/\s+/g, ' ').trim();
    return {
      bind(...args) {
        return makeStatement(sql, args);
      },
      async first() {
        if (normalized.includes('FROM samx_cloud_state')) {
          if (normalized.includes('revision') && !cloudHasRevisionColumn) {
            throw new Error('no such column: revision');
          }
          return store.cloudState ? { ...store.cloudState } : null;
        }
        if (normalized.includes('FROM samx_sessions')) {
          const [sid, now] = bound;
          const sess = store.sessions.get(sid);
          if (!sess || Number(sess.expires_at) <= Number(now)) return null;
          return { ...sess };
        }
        return null;
      },
      async all() {
        if (normalized.includes('FROM samx_users')) {
          return { results: store.users.map(u => ({ ...u })) };
        }
        if (normalized.includes('FROM samx_deleted_users')) {
          return { results: store.deletedUsers.map(d => ({ ...d })) };
        }
        return { results: [] };
      },
      async run() {
        if (normalized.startsWith('INSERT INTO samx_sessions')) {
          const [sessionId, userId, expiresAt, createdAt] = bound;
          store.sessions.set(sessionId, {
            session_id: sessionId,
            user_id: userId,
            expires_at: expiresAt,
            created_at: createdAt,
          });
          return { success: true, meta: { changes: 1 } };
        }
        if (normalized.startsWith('INSERT INTO samx_cloud_state')) {
          const [id, payload, revision, updatedAt] = bound;
          store.cloudState = { id, payload, revision, updated_at: updatedAt };
          return { success: true, meta: { changes: 1 } };
        }
        if (normalized.startsWith('INSERT INTO samx_audit_log')) {
          store.auditLog.push({ id: bound[0], action: bound[2] });
          return { success: true, meta: { changes: 1 } };
        }
        if (normalized.startsWith('DELETE FROM samx_sessions')) {
          const [arg] = bound;
          store.sessions.delete(arg);
          return { success: true, meta: { changes: 1 } };
        }
        return { success: true, meta: { changes: 1 } };
      },
    };
  }

  return {
    store,
    prepare(sql) {
      return makeStatement(sql);
    },
    async batch(stmts) {
      const results = [];
      for (const s of stmts) results.push(await s.run());
      return results;
    },
  };
}

function loadAppComponentForTest({ fetchImpl, initialLocalStorage = {}, navigatorOnline = true } = {}) {
  const appCode = fs.readFileSync(path.join(rootDir, 'app.js'), 'utf8');
  const mathCode = fs.readFileSync(path.join(rootDir, 'libs/samx-math.js'), 'utf8');

  const lsMap = new Map(Object.entries(initialLocalStorage).map(([k, v]) => [k, String(v)]));
  const localStorageStub = {
    getItem: (k) => (lsMap.has(k) ? lsMap.get(k) : null),
    setItem: (k, v) => { lsMap.set(String(k), String(v)); },
    removeItem: (k) => { lsMap.delete(String(k)); },
    clear: () => { lsMap.clear(); },
  };
  const ssMap = new Map();
  const sessionStorageStub = {
    getItem: (k) => (ssMap.has(k) ? ssMap.get(k) : null),
    setItem: (k, v) => { ssMap.set(String(k), String(v)); },
    removeItem: (k) => { ssMap.delete(String(k)); },
    clear: () => { ssMap.clear(); },
  };

  let capturedOptions = null;
  const noopEl = {
    style: { setProperty() {} },
    classList: { add() {}, remove() {}, toggle() {} },
    addEventListener() {},
    removeEventListener() {},
    setAttribute() {},
    querySelector: () => null,
    innerHTML: '',
    offsetHeight: 60,
  };

  const ctx = {
    console,
    Math,
    Date,
    JSON,
    Number,
    String,
    Boolean,
    Array,
    Object,
    Map,
    Set,
    Promise,
    Error,
    RegExp,
    Intl,
    setTimeout,
    clearTimeout,
    setInterval: () => 0,
    clearInterval: () => {},
    encodeURIComponent,
    decodeURIComponent,
    btoa: (s) => Buffer.from(s, 'binary').toString('base64'),
    atob: (s) => Buffer.from(s, 'base64').toString('binary'),
    fetch: fetchImpl || (async () => ({ ok: false, status: 500, json: async () => ({}) })),
    localStorage: localStorageStub,
    sessionStorage: sessionStorageStub,
    navigator: { onLine: navigatorOnline },
    location: { protocol: 'https:', hostname: 'samx.example', origin: 'https://samx.example', hash: '' },
    history: { replaceState() {} },
    document: {
      documentElement: { ...noopEl },
      body: { ...noopEl },
      head: { appendChild() {} },
      getElementById: () => null,
      querySelector: () => null,
      createElement: () => ({ ...noopEl, dataset: {} }),
      addEventListener() {},
    },
    confirm: () => true,
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    Vue: {
      createApp(opts) {
        capturedOptions = opts;
        return {
          mount() {
            return {};
          },
        };
      },
      nextTick: (fn) => Promise.resolve().then(() => { if (typeof fn === 'function') fn(); }),
      markRaw: (x) => x,
      toRaw: (x) => x,
    },
    SAMX_i18n: {
      getLang: () => 'ar',
      SUPPORTED_LANGS: ['ar', 'en'],
      t: (k, fallback) => (k === 'locale.time' ? 'ar-SA' : (fallback || k)),
    },
  };
  ctx.window = ctx;
  ctx.globalThis = ctx;
  ctx.scrollTo = () => {};
  ctx.addEventListener = () => {};
  ctx.removeEventListener = () => {};

  vm.runInNewContext(mathCode, ctx, { filename: 'libs/samx-math.js' });
  vm.runInNewContext(appCode, ctx, { filename: 'app.js' });

  const state = capturedOptions.data.call(ctx);
  const methods = capturedOptions.methods || {};
  const computed = {};
  for (const [k, fn] of Object.entries(capturedOptions.computed || {})) {
    Object.defineProperty(computed, k, {
      enumerable: true,
      get() {
        return fn.call(vmInstance);
      },
    });
  }
  const vmInstance = Object.assign(state, methods, {
    $t: (k, fb) => (k === 'locale.time' ? 'ar-SA' : (fb || k)),
    renderStaffChart() {},
    renderMonthlyChart() {},
    renderTrendChart() {},
    renderYoYChart() {},
    refreshCharts() {},
    safeDestroyChart() {},
    applyTheme() {},
    applyAllSettings() {},
    loadNotifications() {},
    loadActivityLog() {},
    loadStaffPhotos() {},
    logActivity() {},
    showToast() {},
    autoDistributeCurrentDay() {},
    getDB: async () => null,
  });
  for (const k of Object.keys(computed)) {
    Object.defineProperty(vmInstance, k, Object.getOwnPropertyDescriptor(computed, k));
  }

  return { vm: vmInstance, localStorageMap: lsMap };
}

describe('SAMX Worker D1 User Resilience & Client Sync Safety', () => {
  it('loads all 4 D1 users even if one row has malformed permissions_json and cloud_state lacks revision', async () => {
    const adminCred = await hashPasswordPBKDF2('AdminPass#2026');
    const staffCred = await hashPasswordPBKDF2('UserPass#2026');
    const now = Date.now();
    const fakeD1 = createFakeD1({
      cloudHasRevisionColumn: false,
      cloudState: {
        id: 'latest',
        payload: JSON.stringify({ branches: [], staff: [], daily: {}, users: [] }),
        updated_at: now - 5000,
      },
      users: [
        {
          id: 'u1',
          username: 'owner',
          full_name: 'Owner Admin',
          role: 'admin',
          branch_id: '',
          permissions_json: JSON.stringify({ canManageUsers: true }),
          password_hash: adminCred.passwordHash,
          salt: adminCred.salt,
          hash_alg: 'pbkdf2',
          must_change_password: 0,
          created_at: now - 4000,
          updated_at: now - 4000,
        },
        {
          id: 'u2',
          username: 'mgr1',
          full_name: 'Branch Manager 1',
          role: 'branch_manager',
          branch_id: 'b1',
          permissions_json: '{BROKEN_JSON',
          password_hash: staffCred.passwordHash,
          salt: staffCred.salt,
          hash_alg: 'pbkdf2',
          must_change_password: 0,
          created_at: now - 3000,
          updated_at: now - 3000,
        },
        {
          id: 'u3',
          username: 'cash1',
          full_name: 'Cashier 1',
          role: 'cashier',
          branch_id: 'b1',
          permissions_json: JSON.stringify({ canInputDailySales: true }),
          password_hash: staffCred.passwordHash,
          salt: staffCred.salt,
          hash_alg: 'pbkdf2',
          must_change_password: 0,
          created_at: now - 2000,
          updated_at: now - 2000,
        },
        {
          id: 'u4',
          username: 'view1',
          full_name: 'Auditor 1',
          role: 'viewer',
          branch_id: '',
          permissions_json: JSON.stringify({ canViewReports: true }),
          password_hash: staffCred.passwordHash,
          salt: staffCred.salt,
          hash_alg: 'pbkdf2',
          must_change_password: 0,
          created_at: now - 1000,
          updated_at: now - 1000,
        },
      ],
      deletedUsers: [],
    });

    const env = {
      DB: fakeD1,
      SESSION_SECRET: 'cloudflare-worker-test-secret-32-chars',
      ALLOWED_ORIGINS: 'https://samx.example',
    };

    const loginRes = await worker.fetch(
      new Request('https://samx.example/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'owner', password: 'AdminPass#2026', rememberMe: true }),
      }),
      env
    );
    assert.equal(loginRes.status, 200);
    const setCookie = loginRes.headers.get('set-cookie') || '';
    const cookie = setCookie.split(';')[0];
    assert.ok(cookie.startsWith('samx_session='));

    const usersRes = await worker.fetch(
      new Request('https://samx.example/api/auth/users', {
        method: 'GET',
        headers: { Cookie: cookie },
      }),
      env
    );
    assert.equal(usersRes.status, 200);
    const usersJson = await usersRes.json();
    assert.equal(usersJson.users.length, 4);
    assert.equal(usersJson.users.some(u => u.username === 'mgr1'), true);
    assert.equal(usersJson.users.every(u => u.passwordHash === undefined && u.salt === undefined), true);

    const syncRes = await worker.fetch(
      new Request('https://samx.example/api/sync', {
        method: 'GET',
        headers: { Cookie: cookie },
      }),
      env
    );
    assert.equal(syncRes.status, 200);
    const syncJson = await syncRes.json();
    assert.equal(syncJson.data.users.length, 4);
  });

  it('does not inflate offline queue during load/no-op persist and clears phantom 50 queue on matching cloud sync', async () => {
    const staleQueue = JSON.stringify(Array.from({ length: 50 }, (_, i) => ({ ts: i + 1 })));
    const branchList = [{ id: 'b1', name: 'Al Nakheel 61', code: '61' }];
    const calls = [];

    const { vm: appVm, localStorageMap } = loadAppComponentForTest({
      initialLocalStorage: {
        samx_branches: JSON.stringify(branchList),
        samx_staff: JSON.stringify([]),
        samx_daily: JSON.stringify({}),
        samx_offline_queue: staleQueue,
      },
      fetchImpl: async (url) => {
        calls.push(String(url));
        if (String(url).startsWith('/api/sync')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              success: true,
              status: 'ok',
              revision: 4,
              data: {
                users: [{ id: 'u1', username: 'owner', fullName: 'Owner', role: 'admin' }],
                deletedUsers: [],
                branches: branchList,
                staff: [],
                daily: {},
                monthlyTargets: {},
                monthlyHeroesTargets: {},
                attendance: {},
                closedDays: {},
                branding: null,
              },
            }),
          };
        }
        return { ok: false, status: 404, json: async () => ({}) };
      },
    });

    appVm.currentUser = { id: 'u1', username: 'owner', role: 'admin', permissions: {} };
    appVm.mustChangePassword = false;
    appVm.load();
    await new Promise(r => setTimeout(r, 10));

    // Repeated no-op persistNow (like visibilitychange / beforeunload) should NOT add entries when digest matches
    appVm.persistNow();
    assert.equal(appVm.syncPendingCount, 50);

    // Sync from cloud where operational data equals local -> clears stale phantom queue of 50!
    await appVm.syncFromCloud(false);
    assert.equal(appVm.syncPendingCount, 0);
    assert.equal(localStorageMap.get('samx_offline_queue'), undefined);
    assert.equal(appVm.branches.length, 1);

    // Real user edit (adding branch) DOES enqueue 1 item once synced baseline is set
    appVm.branches.push({ id: 'b2', name: 'Branch 2', code: '62' });
    appVm.persistNow();
    assert.equal(appVm.syncPendingCount, 1);
  });

  it('protects unsynced local operational data when cloud has users only or conflicting changes, and lets server deletedUsers win', async () => {
    const localBranches = [{ id: 'b_local', name: 'Local Branch', code: '101' }];
    const syncRequests = [];

    const { vm: appVm } = loadAppComponentForTest({
      initialLocalStorage: {
        samx_branches: JSON.stringify(localBranches),
        samx_deleted_users: JSON.stringify([{ id: 'u2', username: 'mgr1' }]),
        samx_offline_queue: JSON.stringify([{ ts: 1 }]),
      },
      fetchImpl: async (url, opts = {}) => {
        syncRequests.push({ url: String(url), method: opts.method || 'GET', body: opts.body });
        if (String(url).startsWith('/api/sync') && (opts.method || 'GET') === 'GET') {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              success: true,
              status: 'ok',
              revision: 2,
              data: {
                users: [
                  { id: 'u1', username: 'owner', fullName: 'Owner', role: 'admin' },
                  { id: 'u2', username: 'mgr1', fullName: 'Manager 1', role: 'manager' },
                ],
                deletedUsers: [], // authoritative server says 0 deleted users
                branches: [], // cloud has users only, empty operational data
                staff: [],
                daily: {},
              },
            }),
          };
        }
        if (String(url).startsWith('/api/sync') && opts.method === 'POST') {
          return {
            ok: true,
            status: 200,
            json: async () => ({ success: true, revision: 3 }),
          };
        }
        return { ok: false, status: 500, json: async () => ({ error: 'Transient 500' }) };
      },
    });

    appVm.currentUser = { id: 'u1', username: 'owner', role: 'admin', permissions: {} };
    appVm.load();
    await new Promise(r => setTimeout(r, 10));

    await appVm.syncFromCloud(false);
    // Local branch must survive and be pushed to cloud instead of wiped by empty cloud branches
    assert.equal(appVm.branches.length, 1);
    assert.equal(appVm.branches[0].id, 'b_local');
    assert.equal(syncRequests.some(r => r.method === 'POST' && r.url === '/api/sync'), true);
    // Authoritative server deletedUsers=[] cleared stale local tombstone so both users show
    assert.equal(appVm.deletedUsers.length, 0);
    assert.equal(appVm.users.length, 2);

    // On transient /api/auth/users 500, existing users must NOT be wiped to 0
    await appVm.initUsers();
    assert.equal(appVm.users.length, 2);
    assert.ok(appVm.userError.length > 0);
  });

  it('opens conflict modal instead of overwriting when browser has unsynced edits differing from non-empty cloud data', async () => {
    const { vm: appVm } = loadAppComponentForTest({
      initialLocalStorage: {
        samx_branches: JSON.stringify([{ id: 'b_local', name: 'Offline Edit Branch', code: '201' }]),
        samx_offline_queue: JSON.stringify([{ ts: Date.now() }]),
      },
      fetchImpl: async (url) => {
        if (String(url).startsWith('/api/sync')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              success: true,
              status: 'ok',
              revision: 9,
              data: {
                users: [{ id: 'u1', username: 'owner', fullName: 'Owner', role: 'admin' }],
                deletedUsers: [],
                branches: [{ id: 'b_cloud', name: 'Cloud Branch', code: '301' }],
                staff: [],
                daily: {},
              },
            }),
          };
        }
        return { ok: false, status: 404, json: async () => ({}) };
      },
    });

    appVm.currentUser = { id: 'u1', username: 'owner', role: 'admin', permissions: {} };
    appVm.load();
    await new Promise(r => setTimeout(r, 10));

    await appVm.syncFromCloud(false);
    assert.equal(appVm.showSyncConflictModal, true);
    assert.equal(appVm.cloudSyncStatus, 'conflict');
    assert.equal(appVm.branches[0].id, 'b_local');
  });
});
