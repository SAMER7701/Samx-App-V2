import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import worker from '../worker.js';

function createMockD1() {
  const meta = new Map();
  const partitions = new Map();

  function makeStatement(sql) {
    const normalized = String(sql).replace(/\s+/g, ' ').trim();
    return {
      _sql: normalized,
      _args: [],
      bind(...args) {
        this._args = args;
        return this;
      },
      async first() {
        if (/SELECT value FROM samx_server_meta WHERE key = \?/i.test(this._sql)) {
          const val = meta.get(this._args[0]);
          return val === undefined ? null : { value: val };
        }
        if (/SELECT part_key FROM samx_cloud_partitions LIMIT 1/i.test(this._sql)) {
          const firstKey = partitions.keys().next().value;
          return firstKey === undefined ? null : { part_key: firstKey };
        }
        if (/SELECT payload, updated_at FROM samx_cloud_partitions WHERE part_key = \?/i.test(this._sql)) {
          const row = partitions.get(this._args[0]);
          return row ? { payload: row.payload, updated_at: row.updated_at } : null;
        }
        if (/FROM samx_cloud_state|FROM samx_sync/i.test(this._sql)) {
          return null;
        }
        return null;
      },
      async all() {
        if (/SELECT part_key, part_type, payload, updated_at FROM samx_cloud_partitions/i.test(this._sql)) {
          return {
            results: Array.from(partitions.values()).map(r => ({ ...r })),
          };
        }
        return { results: [] };
      },
      async run() {
        if (/^CREATE TABLE|^CREATE INDEX/i.test(this._sql)) {
          return { success: true };
        }
        if (/INSERT OR IGNORE INTO samx_server_meta/i.test(this._sql)) {
          const [key, value] = this._args;
          if (!meta.has(key)) meta.set(key, value);
          return { success: true };
        }
        if (/INSERT INTO samx_cloud_partitions/i.test(this._sql)) {
          const [part_key, part_type, payload, updated_at] = this._args;
          const doNothing = /DO NOTHING/i.test(this._sql);
          if (doNothing && partitions.has(part_key)) {
            return { success: true };
          }
          partitions.set(part_key, { part_key, part_type, payload, updated_at });
          return { success: true };
        }
        if (/DELETE FROM samx_cloud_partitions WHERE part_key = \?/i.test(this._sql)) {
          partitions.delete(this._args[0]);
          return { success: true };
        }
        return { success: true };
      },
    };
  }

  return {
    _meta: meta,
    _partitions: partitions,
    prepare(sql) {
      return makeStatement(sql);
    },
    async batch(stmts) {
      const results = [];
      for (const stmt of stmts) {
        results.push(await stmt.run());
      }
      return results;
    },
  };
}

function createEnv() {
  return {
    DB: createMockD1(),
    AUTH_SECRET: 'samx_test_secret_key_for_unit_tests_123456',
    BOOTSTRAP_ADMIN_USER: 'admin',
    BOOTSTRAP_ADMIN_PASS: 'AdminPass123!',
  };
}

async function reqJson(env, pathname, { method = 'GET', token, body } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const req = new Request(`https://samx.test${pathname}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const res = await worker.fetch(req, env, {});
  const data = await res.json();
  return { status: res.status, data };
}

async function login(env, username, password) {
  const res = await reqJson(env, '/api/auth/login', {
    method: 'POST',
    body: { username, password, rememberMe: false },
  });
  assert.equal(res.status, 200, `Login failed for ${username}: ${JSON.stringify(res.data)}`);
  assert.equal(res.data.success, true);
  assert.ok(res.data.token);
  return res.data.token;
}

test('all 6 files share unified version 25.4.10', () => {
  const root = path.resolve(import.meta.dirname, '..');
  const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');

  assert.equal(JSON.parse(read('package.json')).version, '25.4.10');
  assert.match(read('app.js'), /const APP_VERSION = '25\.4\.10';/);
  assert.match(read('worker.js'), /const WORKER_VERSION = '25\.4\.10';/);
  assert.match(read('server.js'), /const SERVER_VERSION = '25\.4\.10';/);
  assert.match(read('service-worker.js'), /const CACHE_VERSION = 'samx-v25\.4\.10';/);
  const html = read('index.html');
  assert.match(html, /styles\.css\?v=25\.4\.10/);
  assert.match(html, /stats-engine\.js\?v=25\.4\.10/);
  assert.match(html, /app\.js\?v=25\.4\.10/);
  assert.doesNotMatch(html, /\?v=25\.4\.9\b/);
  assert.doesNotMatch(html, /\?v=25\.4\.8\b/);
  assert.doesNotMatch(html, /25\.4\.7/);
  assert.doesNotMatch(html, /25\.4\.6/);
});

test('weighted target auto-distribution reconciles exact sums for 60%, 100%, 0%, and solo-manager safety', async () => {
  const root = path.resolve(import.meta.dirname, '..');
  const appCode = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
  const start = appCode.indexOf('function normalizeManagerTargetWeight(val)');
  const end = appCode.indexOf('const PERMISSION_LIST =', start);
  assert.ok(start !== -1 && end > start, 'Weighted target helpers must exist in app.js');

  const helpersSrc = appCode.slice(start, end);
  const { normalizeManagerTargetWeight, isBranchManagerStaff, computeWeightedTargetShares } = new Function(
    `${helpersSrc}; return { normalizeManagerTargetWeight, isBranchManagerStaff, computeWeightedTargetShares };`
  )();

  assert.equal(normalizeManagerTargetWeight(undefined), 60);
  assert.equal(normalizeManagerTargetWeight(-10), 0);
  assert.equal(normalizeManagerTargetWeight(150), 100);
  assert.equal(normalizeManagerTargetWeight(59.6), 60);

  assert.equal(isBranchManagerStaff({ jobTitle: 'مدير معرض' }), true);
  assert.equal(isBranchManagerStaff({ jobTitle: 'branch_manager' }), true);
  assert.equal(isBranchManagerStaff({ role: 'branch_manager', jobTitle: 'بائع' }), true);
  assert.equal(isBranchManagerStaff({ jobTitle: 'نائب مدير معرض' }), false);
  assert.equal(isBranchManagerStaff({ jobTitle: 'بائع' }), false);

  const team = [
    { id: 'm1', name: 'Manager', jobTitle: 'مدير معرض' },
    { id: 's1', name: 'Seller 1', jobTitle: 'بائع' },
    { id: 's2', name: 'Seller 2', jobTitle: 'بائع' },
    { id: 's3', name: 'Seller 3', jobTitle: 'بائع' },
  ];

  // 1) Default 60% weight on 8,996 SAR
  const w60 = computeWeightedTargetShares(team, 8996, 60);
  assert.deepEqual(w60, [1499, 2499, 2499, 2499]);
  assert.equal(w60.reduce((a, b) => a + b, 0), 8996);

  // 2) 100% equal split on 8,996 SAR
  const w100 = computeWeightedTargetShares(team, 8996, 100);
  assert.deepEqual(w100, [2249, 2249, 2249, 2249]);
  assert.equal(w100.reduce((a, b) => a + b, 0), 8996);

  // 3) 0% supervisory exemption on 8,996 SAR (diff -1 reconciled to first present seller)
  const w0 = computeWeightedTargetShares(team, 8996, 0);
  assert.equal(w0[0], 0);
  assert.deepEqual(w0, [0, 2998, 2999, 2999]);
  assert.equal(w0.reduce((a, b) => a + b, 0), 8996);

  // 4) Safety fallback: solo branch manager with 0% weight must NOT produce NaN or divide by zero
  const solo = computeWeightedTargetShares([team[0]], 8996, 0);
  assert.deepEqual(solo, [8996]);
  assert.equal(Number.isNaN(solo[0]), false);

  // 5) Guard: empty staff or zero target
  assert.deepEqual(computeWeightedTargetShares([], 8996, 60), []);
  assert.deepEqual(computeWeightedTargetShares(team, 0, 60), [0, 0, 0, 0]);
});

test('ar.js and en.js have 100% key parity including v25.4.10 manager weight keys', () => {
  const root = path.resolve(import.meta.dirname, '..');
  const loadDict = (relPath, globalKey) => {
    const src = fs.readFileSync(path.join(root, relPath), 'utf8');
    const win = {};
    new Function('window', src)(win);
    const dict = win[globalKey];
    assert.ok(dict && typeof dict === 'object', `Could not load ${globalKey} from ${relPath}`);
    return dict;
  };
  const ar = loadDict('libs/i18n/ar.js', 'SAMX_i18n_ar');
  const en = loadDict('libs/i18n/en.js', 'SAMX_i18n_en');
  const arKeys = Object.keys(ar).sort();
  const enKeys = Object.keys(en).sort();
  const missingInEn = arKeys.filter(k => !Object.prototype.hasOwnProperty.call(en, k));
  const missingInAr = enKeys.filter(k => !Object.prototype.hasOwnProperty.call(ar, k));
  assert.deepEqual(missingInEn, [], `Keys missing in en.js: ${missingInEn.join(', ')}`);
  assert.deepEqual(missingInAr, [], `Keys missing in ar.js: ${missingInAr.join(', ')}`);
  assert.ok(ar['settings.branchManagerTargetWeight.label']);
  assert.ok(ar['settings.branchManagerTargetWeight.hint']);
  assert.ok(en['settings.branchManagerTargetWeight.label']);
  assert.ok(en['settings.branchManagerTargetWeight.hint']);
});

test('auth refresh renews valid token with 30-day rememberMe TTL and rejects invalid/deleted users', async () => {
  const env = createEnv();

  // Login with rememberMe: true
  const loginRes = await reqJson(env, '/api/auth/login', {
    method: 'POST',
    body: { username: 'admin', password: 'AdminPass123!', rememberMe: true },
  });
  assert.equal(loginRes.status, 200);
  assert.equal(loginRes.data.success, true);
  const initialToken = loginRes.data.token;
  const initialExp = loginRes.data.expiresAt;
  assert.ok(initialExp - Date.now() > 25 * 24 * 60 * 60 * 1000, 'rememberMe token should have ~30-day TTL');

  // Refresh with valid token (preserves rememberMe: true even when omitted in body)
  const refreshRes = await reqJson(env, '/api/auth/refresh', {
    method: 'POST',
    token: initialToken,
    body: {},
  });
  assert.equal(refreshRes.status, 200);
  assert.equal(refreshRes.data.success, true);
  assert.equal(refreshRes.data.rememberMe, true);
  assert.ok(refreshRes.data.token);
  assert.ok(refreshRes.data.expiresAt >= initialExp);
  assert.ok(refreshRes.data.expiresAt - Date.now() > 25 * 24 * 60 * 60 * 1000);

  // Refreshed token works on /api/sync
  const syncRes = await reqJson(env, '/api/sync', { method: 'GET', token: refreshRes.data.token });
  assert.equal(syncRes.status, 200);

  // Invalid token returns 401
  const badRefresh = await reqJson(env, '/api/auth/refresh', {
    method: 'POST',
    token: 'invalid.token.sig',
    body: {},
  });
  assert.equal(badRefresh.status, 401);

  // Missing token returns 401
  const noTokenRefresh = await reqJson(env, '/api/auth/refresh', {
    method: 'POST',
    body: {},
  });
  assert.equal(noTokenRefresh.status, 401);

  // Deleted user cannot refresh even with an unexpired token
  const adminPull = await reqJson(env, '/api/sync', { method: 'GET', token: refreshRes.data.token });
  const existingAdmin = adminPull.data.data.users.find(u => u.username === 'admin');
  await reqJson(env, '/api/sync', {
    method: 'POST',
    token: refreshRes.data.token,
    body: {
      payload: {
        branches: [{ id: 'id_br_1', name: 'فرع 1' }],
        staff: [],
        users: [
          existingAdmin,
          { id: 'u_temp', username: 'tempuser', newPassword: 'TempPassword123!', fullName: 'مؤقت', role: 'branch_manager', branchId: 'id_br_1' },
        ],
      },
    },
  });
  const tempToken = await login(env, 'tempuser', 'TempPassword123!');
  // Delete tempuser from server
  await reqJson(env, '/api/sync', {
    method: 'POST',
    token: refreshRes.data.token,
    body: {
      payload: {
        branches: [{ id: 'id_br_1', name: 'فرع 1' }],
        staff: [],
        users: [existingAdmin],
      },
    },
  });
  const deletedUserRefresh = await reqJson(env, '/api/auth/refresh', {
    method: 'POST',
    token: tempToken,
    body: { rememberMe: true },
  });
  assert.equal(deletedUserRefresh.status, 401);
});

test('doLogout flushes pending queue before clearing cloud token and stops background retry timers first', () => {
  const root = path.resolve(import.meta.dirname, '..');
  const appCode = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
  const logoutStart = appCode.indexOf('async doLogout() {');
  const logoutEnd = appCode.indexOf('async restoreSession() {', logoutStart);
  assert.ok(logoutStart !== -1 && logoutEnd > logoutStart);
  const logoutBody = appCode.slice(logoutStart, logoutEnd);

  const stopIdx = logoutBody.indexOf('this.stopSyncRetryLoop();');
  const flushIdx = logoutBody.indexOf("reason: 'logoutFlush'");
  const clearIdx = logoutBody.indexOf('this.clearCloudToken();');
  const skipDebounceIdx = logoutBody.indexOf('this.persistNow({ skipCloudDebounce: true });');
  const skipBioIdx = logoutBody.indexOf('this._skipAutoBiometricOnce = true;');

  assert.ok(stopIdx > 0, 'doLogout must stop retry loop');
  assert.ok(skipDebounceIdx > 0, 'doLogout must persist without scheduling debounced sync');
  assert.ok(flushIdx > stopIdx, 'doLogout must flush pending queue after stopping timers');
  assert.ok(clearIdx > flushIdx, 'doLogout must clear cloud token ONLY AFTER flush attempt');
  assert.ok(skipBioIdx > 0, 'doLogout must prevent immediate auto-biometric re-login');

  // Verify syncBadgeState never reports online when currentUser has no valid cloud token
  const badgeStart = appCode.indexOf('syncBadgeState() {');
  const badgeEnd = appCode.indexOf('syncBadgeLabel() {', badgeStart);
  const badgeBody = appCode.slice(badgeStart, badgeEnd);
  assert.match(badgeBody, /if \(this\.currentUser && !this\.hasValidCloudToken\(\)\) return 'reauth';/);
});

test('historical day close from mobile syncs to D1, survives newer empty placeholder, and pulls cleanly on desktop', async () => {
  const env = createEnv();
  const mobileToken = await login(env, 'admin', 'AdminPass123!');

  const histDate = '2026-12-20';
  const branchId = 'id_br_1';
  const dayKey = `${histDate}|${branchId}`;
  const closeTs = Date.UTC(2026, 11, 21, 8, 0, 0);

  // 1) Admin pulls current state and sets up branches + staff + branch_manager user (keeping admin)
  const initialPull = await reqJson(env, '/api/sync', { method: 'GET', token: mobileToken });
  assert.equal(initialPull.status, 200);
  const existingAdmin = initialPull.data.data.users.find(u => u.username === 'admin');
  assert.ok(existingAdmin);

  const setupRes = await reqJson(env, '/api/sync', {
    method: 'POST',
    token: mobileToken,
    body: {
      payload: {
        branches: [{ id: branchId, name: 'فرع الرياض' }, { id: 'id_br_2', name: 'فرع جدة' }],
        staff: [{ id: 'st_1', name: 'أحمد', branchId }],
        users: [
          existingAdmin,
          {
            id: 'u_mgr_1',
            username: 'mgr1',
            newPassword: 'MgrPassword123!',
            fullName: 'مدير فرع الرياض',
            role: 'branch_manager',
            branchId,
            permissions: { enterDailySales: true, editPastDays: true },
          },
        ],
        daily: {},
        closedDays: {},
      },
    },
  });
  assert.equal(setupRes.status, 200);
  assert.equal(setupRes.data.success, true);

  // 2) Mobile (branch manager) closes historical yesterday with sales, invoices, pieces
  const mgrToken = await login(env, 'mgr1', 'MgrPassword123!');
  const baseBranches = [{ id: branchId, name: 'فرع الرياض' }, { id: 'id_br_2', name: 'فرع جدة' }];
  const baseStaff = [{ id: 'st_1', name: 'أحمد', branchId }];

  const mgrPush = await reqJson(env, '/api/sync', {
    method: 'POST',
    token: mgrToken,
    body: {
      payload: {
        branches: baseBranches,
        staff: baseStaff,
        daily: {
          [dayKey]: {
            date: histDate,
            branchId,
            baseTarget: 5000,
            heroesTarget: 6000,
            championsTarget: 7500,
            invoices: 18,
            pieces: 42,
            staffData: { st_1: { sales: 5400, invoices: 18, pieces: 42 } },
            isClosed: true,
            closedBy: 'مدير فرع الرياض',
            closedAt: closeTs,
            updatedAt: closeTs,
          },
        },
        closedDays: {
          [dayKey]: {
            closedAt: closeTs,
            closedBy: 'مدير فرع الرياض',
            closedSales: 5400,
            closedInvoices: 18,
          },
        },
      },
    },
  });
  assert.equal(mgrPush.status, 200);
  assert.equal(mgrPush.data.success, true);
  assert.ok(env.DB._partitions.has('month:2026-12'));
  const monthPartAfterClose = env.DB._partitions.get('month:2026-12');
  const firstUpdatedAt = monthPartAfterClose.updated_at;
  assert.ok(firstUpdatedAt > 0);

  // 3) Desktop pulls in a second session and receives exact historical sales & close metadata
  const desktopToken = await login(env, 'admin', 'AdminPass123!');
  const pull1 = await reqJson(env, '/api/sync', { method: 'GET', token: desktopToken });
  assert.equal(pull1.status, 200);
  assert.equal(pull1.data.success, true);
  const pulledDay = pull1.data.data.daily[dayKey];
  assert.ok(pulledDay, 'Desktop must receive historical day record');
  assert.equal(pulledDay.isClosed, true);
  assert.equal(pulledDay.closedBy, 'مدير فرع الرياض');
  assert.equal(pulledDay.closedAt, closeTs);
  assert.equal(pulledDay.invoices, 18);
  assert.equal(pulledDay.pieces, 42);
  assert.equal(pulledDay.staffData.st_1.sales, 5400);
  assert.ok(pull1.data.data.closedDays[dayKey]);

  // 4) Newer empty auto-distributed placeholder from desktop must NOT overwrite real closed record
  const placeholderTs = closeTs + 60_000;
  const placeholderPush = await reqJson(env, '/api/sync', {
    method: 'POST',
    token: desktopToken,
    body: {
      payload: {
        branches: baseBranches,
        staff: baseStaff,
        daily: {
          [dayKey]: {
            date: histDate,
            branchId,
            baseTarget: 5000,
            heroesTarget: 6000,
            championsTarget: 7500,
            invoices: 0,
            pieces: 0,
            staffData: { st_1: { sales: 0 } },
            isClosed: false,
            updatedAt: placeholderTs,
          },
        },
        closedDays: {},
      },
    },
  });
  assert.equal(placeholderPush.status, 200);
  const pull2 = await reqJson(env, '/api/sync', { method: 'GET', token: desktopToken });
  assert.equal(pull2.data.data.daily[dayKey].isClosed, true);
  assert.equal(pull2.data.data.daily[dayKey].staffData.st_1.sales, 5400);
  assert.equal(pull2.data.data.daily[dayKey].invoices, 18);
  assert.ok(pull2.data.data.closedDays[dayKey]);

  // 5) Branch manager pushing unrelated stale local records for another branch / older day must NOT get 403
  const staleRes = await reqJson(env, '/api/sync', {
    method: 'POST',
    token: mgrToken,
    body: {
      payload: {
        branches: baseBranches,
        staff: baseStaff,
        daily: {
          '2026-12-20|id_br_2': {
            date: histDate,
            branchId: 'id_br_2',
            staffData: { st_other: { sales: 0 } },
            isClosed: false,
            updatedAt: placeholderTs + 1000,
          },
          [dayKey]: {
            date: histDate,
            branchId,
            staffData: { st_1: { sales: 0 } },
            isClosed: false,
            updatedAt: closeTs - 5000,
          },
        },
      },
    },
  });
  assert.equal(staleRes.status, 200);
  assert.equal(staleRes.data.success, true);

  // 6) Branch manager attempting a genuinely newer reopen MUST get 403
  const forbiddenReopen = await reqJson(env, '/api/sync', {
    method: 'POST',
    token: mgrToken,
    body: {
      payload: {
        branches: baseBranches,
        staff: baseStaff,
        daily: {
          [dayKey]: {
            date: histDate,
            branchId,
            staffData: { st_1: { sales: 5400 } },
            isClosed: false,
            reopenedAt: closeTs + 120_000,
            reopenedBy: 'مدير فرع الرياض',
            updatedAt: closeTs + 120_000,
          },
        },
      },
    },
  });
  assert.equal(forbiddenReopen.status, 403);

  // 7) Admin reopen propagates cleanly and clears closedDays entry
  const reopenTs = closeTs + 180_000;
  const adminReopen = await reqJson(env, '/api/sync', {
    method: 'POST',
    token: desktopToken,
    body: {
      payload: {
        branches: baseBranches,
        staff: baseStaff,
        daily: {
          [dayKey]: {
            date: histDate,
            branchId,
            staffData: { st_1: { sales: 5400, invoices: 18, pieces: 42 } },
            invoices: 18,
            pieces: 42,
            isClosed: false,
            reopenedAt: reopenTs,
            reopenedBy: 'المدير العام',
            updatedAt: reopenTs,
          },
        },
      },
    },
  });
  assert.equal(adminReopen.status, 200);
  assert.equal(adminReopen.data.success, true);
  assert.ok(env.DB._partitions.get('month:2026-12').updated_at > firstUpdatedAt);

  const pull3 = await reqJson(env, '/api/sync', { method: 'GET', token: mgrToken });
  assert.equal(pull3.status, 200);
  assert.equal(pull3.data.data.daily[dayKey].isClosed, false);
  assert.equal(pull3.data.data.daily[dayKey].reopenedAt, reopenTs);
  assert.equal(pull3.data.data.daily[dayKey].staffData.st_1.sales, 5400);
  assert.equal(pull3.data.data.closedDays[dayKey], undefined);

  // 8) Invalid token returns 401
  const unauth = await reqJson(env, '/api/sync', { method: 'GET', token: 'invalid.token.value' });
  assert.equal(unauth.status, 401);
});
