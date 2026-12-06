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
  failUsersQuery = false,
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
          if (failUsersQuery) {
            throw new Error('D1_ERROR: database unavailable');
          }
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
          if (bound.length === 3) {
            const [payload, revision, updatedAt] = bound;
            store.cloudState = { id: 'latest', payload, revision, updated_at: updatedAt };
          } else {
            const [id, payload, revision, updatedAt] = bound;
            store.cloudState = { id, payload, revision, updated_at: updatedAt };
          }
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

  return { vm: vmInstance, localStorageMap: lsMap, ctx };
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

  it('returns HTTP 503 db_error on D1 users failure instead of empty users/needsSetup, and retains closedDays & admin usersCount in Worker', async () => {
    const brokenD1 = createFakeD1({ failUsersQuery: true });
    const envBroken = {
      DB: brokenD1,
      SESSION_SECRET: 'cloudflare-worker-test-secret-32-chars',
      ALLOWED_ORIGINS: 'https://samx.example',
    };
    const errSess = await worker.fetch(
      new Request('https://samx.example/api/auth/session', { method: 'GET' }),
      envBroken
    );
    assert.equal(errSess.status, 503);
    const errBody = await errSess.json();
    assert.equal(errBody.code, 'db_error');
    assert.equal(errBody.needsSetup, undefined);

    // Working D1 preserves closedDays and reports admin usersCount
    const adminCred = await hashPasswordPBKDF2('AdminPass#2026');
    const now = Date.now();
    const okD1 = createFakeD1({
      cloudState: {
        id: 'latest',
        payload: JSON.stringify({ branches: [{ id: 'b1', name: 'B1', code: '1' }], staff: [], daily: {}, closedDays: {} }),
        revision: 3,
        updated_at: now - 1000,
      },
      users: [
        {
          id: 'u1',
          username: 'owner',
          full_name: 'Owner',
          role: 'admin',
          branch_id: '',
          permissions_json: JSON.stringify({}),
          password_hash: adminCred.passwordHash,
          salt: adminCred.salt,
          hash_alg: 'pbkdf2',
          must_change_password: 0,
          created_at: now - 2000,
          updated_at: now - 2000,
        },
        {
          id: 'u2',
          username: 'cash1',
          full_name: 'Cashier',
          role: 'cashier',
          branch_id: 'b1',
          permissions_json: JSON.stringify({}),
          password_hash: adminCred.passwordHash,
          salt: adminCred.salt,
          hash_alg: 'pbkdf2',
          must_change_password: 0,
          created_at: now - 1500,
          updated_at: now - 1500,
        },
      ],
    });
    const envOk = {
      DB: okD1,
      SESSION_SECRET: 'cloudflare-worker-test-secret-32-chars',
      ALLOWED_ORIGINS: 'https://samx.example',
    };
    const loginRes = await worker.fetch(
      new Request('https://samx.example/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'owner', password: 'AdminPass#2026' }),
      }),
      envOk
    );
    assert.equal(loginRes.status, 200);
    const loginJson = await loginRes.json();
    assert.equal(loginJson.usersCount, 2);
    const cookie = (loginRes.headers.get('set-cookie') || '').split(';')[0];

    const sessRes = await worker.fetch(
      new Request('https://samx.example/api/auth/session', {
        method: 'GET',
        headers: { Cookie: cookie },
      }),
      envOk
    );
    assert.equal(sessRes.status, 200);
    const sessJson = await sessRes.json();
    assert.equal(sessJson.usersCount, 2);

    const today = new Date().toISOString().slice(0, 10);
    const syncSave = await worker.fetch(
      new Request('https://samx.example/api/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookie },
        body: JSON.stringify({
          baseRevision: 3,
          payload: {
            branches: [{ id: 'b1', name: 'B1', code: '1' }],
            staff: [],
            daily: {},
            closedDays: { [`${today}|b1`]: { closedAt: now, note: 'D1 closed day' } },
          },
        }),
      }),
      envOk
    );
    assert.equal(syncSave.status, 200);
    const syncPull = await worker.fetch(
      new Request('https://samx.example/api/sync', {
        method: 'GET',
        headers: { Cookie: cookie },
      }),
      envOk
    );
    assert.equal(syncPull.status, 200);
    const syncPullJson = await syncPull.json();
    assert.equal(syncPullJson.data.closedDays[`${today}|b1`]?.note, 'D1 closed day');
  });

  it('updates cloudRevision & userCountLabel after saveUser/deleteUser, avoids false conflict when server revision unchanged, and computes syncHeaderBadge accurately', async () => {
    const sentBaseRevisions = [];
    let currentRev = 5;
    let shouldFailSync = false;

    const { vm: appVm, localStorageMap } = loadAppComponentForTest({
      initialLocalStorage: {
        samx_cloud_revision: '5',
        samx_branches: JSON.stringify([{ id: 'b1', name: 'Branch 1', code: '1' }]),
        samx_offline_queue: JSON.stringify([{ ts: 100 }]),
      },
      fetchImpl: async (url, opts = {}) => {
        const u = String(url);
        const method = opts.method || 'GET';
        if (u === '/api/auth/users' && method === 'POST') {
          currentRev += 1;
          return {
            ok: true,
            status: 201,
            json: async () => ({
              success: true,
              revision: currentRev,
              users: [
                { id: 'u1', username: 'owner', fullName: 'Owner', role: 'admin' },
                { id: 'u2', username: 'newmgr', fullName: 'New Mgr', role: 'manager' },
              ],
            }),
          };
        }
        if (u.startsWith('/api/auth/users/') && method === 'DELETE') {
          currentRev += 1;
          return {
            ok: true,
            status: 200,
            json: async () => ({
              success: true,
              revision: currentRev,
              users: [{ id: 'u1', username: 'owner', fullName: 'Owner', role: 'admin' }],
              deletedUsers: [{ id: 'u2', username: 'newmgr' }],
            }),
          };
        }
        if (u.startsWith('/api/sync') && method === 'GET') {
          if (shouldFailSync) {
            return { ok: false, status: 503, json: async () => ({ error: 'DB unavailable' }) };
          }
          return {
            ok: true,
            status: 200,
            json: async () => ({
              success: true,
              status: 'ok',
              revision: currentRev,
              data: {
                users: [{ id: 'u1', username: 'owner', fullName: 'Owner', role: 'admin' }],
                deletedUsers: [],
                branches: [{ id: 'b_server', name: 'Server Branch', code: '9' }],
                staff: [],
                daily: {},
              },
            }),
          };
        }
        if (u.startsWith('/api/sync') && method === 'POST') {
          const parsed = JSON.parse(opts.body);
          sentBaseRevisions.push(parsed.baseRevision);
          currentRev += 1;
          return {
            ok: true,
            status: 200,
            json: async () => ({ success: true, revision: currentRev }),
          };
        }
        return { ok: false, status: 404, json: async () => ({}) };
      },
    });

    appVm.currentUser = { id: 'u1', username: 'owner', role: 'admin', permissions: {} };
    appVm.load();
    await new Promise(r => setTimeout(r, 10));

    // When server revision equals prevLocalRev (5 === 5), offline queue pushes cleanly WITHOUT false conflict modal
    await appVm.syncFromCloud(false);
    assert.equal(appVm.showSyncConflictModal, false);
    assert.equal(sentBaseRevisions[0], 5);
    assert.equal(appVm.cloudRevision, 6);
    assert.equal(appVm.syncHeaderBadge.mode, 'synced');

    // Creating a user updates cloudRevision (6 -> 7) and serverUsersCount (2)
    appVm.userForm = {
      fullName: 'New Mgr',
      username: 'newmgr',
      password: 'Password#123',
      role: 'manager',
      branchId: '',
      permissions: {},
    };
    await appVm.saveUser();
    assert.equal(appVm.cloudRevision, 7);
    assert.equal(localStorageMap.get('samx_cloud_revision'), '7');
    assert.equal(appVm.userCountLabel, '2 مستخدم');

    // Deleting the user updates cloudRevision (7 -> 8) and drops userCountLabel back to 1
    await appVm.deleteUser('u2');
    assert.equal(appVm.cloudRevision, 8);
    assert.equal(appVm.userCountLabel, '1 مستخدم');

    // Next syncToCloud sends baseRevision: 8 (no stale-revision 409!)
    await appVm.syncToCloud();
    assert.equal(sentBaseRevisions[1], 8);
    assert.equal(appVm.cloudRevision, 9);

    // Transient sync error exposes compact 'error' retry badge + clears timer cleanly on unmount
    shouldFailSync = true;
    await appVm.syncFromCloud(false);
    assert.equal(appVm.syncHeaderBadge.mode, 'error');
    appVm.clearSyncRetry();
  });

  it('db.js exposes atomic replace*Batch pruning helpers for Dexie tables', () => {
    const dbSource = fs.readFileSync(path.join(rootDir, 'db.js'), 'utf8');
    for (const fnName of [
      'replaceBranchesBatch',
      'replaceStaffBatch',
      'replaceDailyBatch',
      'replaceMonthlyTargetsBatch',
      'replaceUsersBatch',
    ]) {
      assert.ok(dbSource.includes(`export async function ${fnName}`), `Missing ${fnName} in db.js`);
      assert.ok(dbSource.includes(fnName), `${fnName} must be exposed on window.SamxDB`);
    }
    const indexHtml = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');
    assert.ok(indexHtml.includes('samx-sync-badge'), 'Missing unified header sync badge in index.html');
    assert.ok(indexHtml.includes('usersFetchError'), 'Missing users fetch error retry state in index.html');
  });

  it('handles clean-default SAMX_SEED without warning while still refusing genuinely empty non-clean seeds, and preserves cached users on logout/503 restoreSession', async () => {
    const warnings = [];
    const origWarn = console.warn;
    console.warn = (...args) => warnings.push(args.join(' '));
    try {
      const seedCode = fs.readFileSync(path.join(rootDir, 'seed-data.js'), 'utf8');
      const cachedUsers = [
        { id: 'u1', username: 'owner', fullName: 'Owner', role: 'admin' },
        { id: 'u2', username: 'mgr1', fullName: 'Manager 1', role: 'manager' },
      ];
      const { vm: appVm, localStorageMap, ctx } = loadAppComponentForTest({
        initialLocalStorage: {
          samx_session: JSON.stringify({ id: 'u1', username: 'owner', fullName: 'Owner', role: 'admin' }),
          samx_users: JSON.stringify(cachedUsers),
          samx_branches: JSON.stringify([{ id: 'b1', name: 'Branch 1', code: '1' }]),
        },
        fetchImpl: async (url) => {
          const u = String(url);
          if (u.startsWith('/api/auth/session')) {
            return { ok: false, status: 503, json: async () => ({ error: 'D1 temporary error' }) };
          }
          if (u.startsWith('/api/sync')) {
            return { ok: false, status: 503, json: async () => ({ error: 'D1 temporary error' }) };
          }
          if (u.startsWith('/api/auth/users')) {
            return { ok: false, status: 503, json: async () => ({ error: 'D1 temporary error' }) };
          }
          return { ok: false, status: 404, json: async () => ({}) };
        },
      });

      // Evaluate real seed-data.js into the test window context
      vm.runInNewContext(seedCode, ctx, { filename: 'seed-data.js' });
      appVm.checkAndApplySeed();
      assert.equal(
        warnings.some(w => w.includes('Refusing empty/invalid seed')),
        false,
        'Clean default seed-data.js must NOT emit Refusing empty/invalid seed warning'
      );

      // Non-clean empty seed MUST still be refused with warning
      ctx.SAMX_SEED = { version: '99.0.0', isCleanDefault: false, data: { branches: [], users: [] } };
      appVm.checkAndApplySeed();
      assert.equal(
        warnings.some(w => w.includes('Refusing empty/invalid seed')),
        true,
        'Broken/empty non-clean seed must still be refused'
      );

      // On HTTP 503 from /api/auth/session, restoreSession falls back to cached session, keeps cached users, and marks sync error for retry
      await appVm.restoreSession();
      assert.equal(appVm.users.length, 2);
      assert.equal(appVm.userCountLabel, '2 مستخدم');
      assert.equal(appVm.cloudSyncStatus, 'error');
      assert.equal(appVm.syncHeaderBadge.mode, 'error');

      // persistUsers must NOT wipe samx_users when logged out with empty memory array
      appVm.currentUser = null;
      appVm.users = [];
      appVm.usersLoadedOnce = false;
      appVm.persistUsers();
      assert.equal(JSON.parse(localStorageMap.get('samx_users')).length, 2);

      appVm.clearSyncRetry();
    } finally {
      console.warn = origWarn;
    }
  });
});
