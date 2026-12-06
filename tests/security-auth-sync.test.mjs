import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createSamxApp } from '../server.js';
import { sha256Hex } from '../server-core/crypto.js';
import { serverTodayStr } from '../server-core/security.js';

function extractCookie(setCookieHeader) {
  if (!setCookieHeader) return '';
  const list = Array.isArray(setCookieHeader) ? setCookieHeader : [setCookieHeader];
  const sessionCookie = list.find(c => c.startsWith('samx_session='));
  return sessionCookie ? sessionCookie.split(';')[0] : '';
}

async function apiFetch(baseUrl, route, opts = {}) {
  const headers = { ...(opts.headers || {}) };
  if (opts.cookie) headers.Cookie = opts.cookie;
  if (opts.body && typeof opts.body === 'object') {
    headers['Content-Type'] = 'application/json';
  }
  const res = await fetch(`${baseUrl}${route}`, {
    method: opts.method || 'GET',
    headers,
    body: opts.body && typeof opts.body === 'object' ? JSON.stringify(opts.body) : opts.body,
  });
  let data = null;
  const ct = res.headers.get('content-type') || '';
  if (ct.includes('application/json')) {
    data = await res.json();
  } else {
    data = await res.text();
  }
  const setCookie = res.headers.getSetCookie ? res.headers.getSetCookie() : res.headers.get('set-cookie');
  return { status: res.status, headers: res.headers, data, cookie: extractCookie(setCookie) };
}

describe('SAMX Security, Auth, RBAC, Sync & CORS', () => {
  let tmpDir;
  let server;
  let baseUrl;
  let adminCookie = '';
  let managerCookie = '';
  let managerUserId = '';

  before(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'samx-sec-test-'));
    const app = createSamxApp({
      dataDir: tmpDir,
      sessionSecret: 'test-session-secret-minimum-32-chars-ok',
      allowedOrigins: 'https://allowed.example',
      skipLegacyMigration: true,
    });
    await new Promise(resolve => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  after(async () => {
    if (server) {
      await new Promise(resolve => server.close(resolve));
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('requires one-time setup on empty store and rejects forged client role headers', async () => {
    const sess = await apiFetch(baseUrl, '/api/auth/session');
    assert.equal(sess.status, 200);
    assert.equal(sess.data.authenticated, false);
    assert.equal(sess.data.needsSetup, true);

    const forgedGet = await apiFetch(baseUrl, '/api/sync', {
      headers: {
        'X-SAMX-User-Role': 'admin',
        'X-SAMX-User-Id': 'u_forged',
        'X-SAMX-User-Name': 'attacker',
      },
    });
    assert.equal(forgedGet.status, 401);

    const forgedPost = await apiFetch(baseUrl, '/api/sync', {
      method: 'POST',
      headers: {
        'X-SAMX-User-Role': 'admin',
        'X-SAMX-User-Id': 'u_forged',
      },
      body: { payload: { branches: [], staff: [] } },
    });
    assert.equal(forgedPost.status, 401);
  });

  it('completes first-run Owner Setup, rejects weak passwords, and blocks re-setup', async () => {
    const weak = await apiFetch(baseUrl, '/api/auth/setup', {
      method: 'POST',
      body: { username: 'owner', fullName: 'Owner', password: 'password' },
    });
    assert.equal(weak.status, 400);

    const ok = await apiFetch(baseUrl, '/api/auth/setup', {
      method: 'POST',
      body: { username: 'owner', fullName: 'System Owner', password: 'StrongOwner#2026!' },
    });
    assert.equal(ok.status, 201);
    assert.equal(ok.data.success, true);
    assert.equal(ok.data.user.role, 'admin');
    assert.ok(ok.cookie.startsWith('samx_session='));
    adminCookie = ok.cookie;

    const repeat = await apiFetch(baseUrl, '/api/auth/setup', {
      method: 'POST',
      body: { username: 'hacker', fullName: 'Hacker', password: 'StrongOwner#2026!' },
    });
    assert.equal(repeat.status, 409);
  });

  it('enforces branch scoping, revision locking, sealed-day protection, and validation on sync', async () => {
    // Admin seeds two branches, two staff, and initial today daily records
    const today = serverTodayStr();
    const seedRes = await apiFetch(baseUrl, '/api/sync', {
      method: 'POST',
      cookie: adminCookie,
      body: {
        baseRevision: 1,
        payload: {
          branches: [
            { id: 'b1', name: 'Branch One', code: 'B1' },
            { id: 'b2', name: 'Branch Two', code: 'B2' },
          ],
          staff: [
            { id: 's1', name: 'Staff One', code: 'S1', branchId: 'b1' },
            { id: 's2', name: 'Staff Two', code: 'S2', branchId: 'b2' },
          ],
          daily: {
            [`${today}|b1`]: {
              baseTarget: 5000,
              heroesTarget: 6000,
              manualExtra: 0,
              invoices: 10,
              pieces: 20,
              staffData: { s1: { sales: 3000, target: 5000, heroesTarget: 6000 } },
              isClosed: false,
            },
            [`${today}|b2`]: {
              baseTarget: 8000,
              heroesTarget: 9000,
              manualExtra: 0,
              invoices: 15,
              pieces: 30,
              staffData: { s2: { sales: 4000, target: 8000, heroesTarget: 9000 } },
              isClosed: false,
            },
          },
          monthlyTargets: { [`${today.slice(0, 7)}|b1`]: 100000, [`${today.slice(0, 7)}|b2`]: 150000 },
        },
      },
    });
    assert.equal(seedRes.status, 200);
    const revAfterSeed = seedRes.data.revision;
    assert.equal(revAfterSeed, 2);

    // Stale revision conflict (409)
    const staleRes = await apiFetch(baseUrl, '/api/sync', {
      method: 'POST',
      cookie: adminCookie,
      body: {
        baseRevision: 1,
        payload: { branches: [{ id: 'b1', name: 'Branch One', code: 'B1' }] },
      },
    });
    assert.equal(staleRes.status, 409);
    assert.equal(staleRes.data.status, 'revision_conflict');
    assert.equal(staleRes.data.currentRevision, 2);

    // Invalid negative metric rejected (400)
    const badNum = await apiFetch(baseUrl, '/api/sync', {
      method: 'POST',
      cookie: adminCookie,
      body: {
        baseRevision: revAfterSeed,
        payload: {
          branches: [{ id: 'b1', name: 'Branch One', code: 'B1' }],
          daily: {
            [`${today}|b1`]: { baseTarget: -100, staffData: {} },
          },
        },
      },
    });
    assert.equal(badNum.status, 400);

    // Create branch_manager for b1
    const mkUser = await apiFetch(baseUrl, '/api/auth/users', {
      method: 'POST',
      cookie: adminCookie,
      body: {
        fullName: 'Manager One',
        username: 'mgr1',
        password: 'Manager#Password1',
        role: 'branch_manager',
        branchId: 'b1',
      },
    });
    assert.equal(mkUser.status, 201);
    managerUserId = mkUser.data.user.id;
    const revAfterUser = mkUser.data.revision;

    // Login as mgr1
    const loginRes = await apiFetch(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { username: 'mgr1', password: 'Manager#Password1' },
    });
    assert.equal(loginRes.status, 200);
    managerCookie = loginRes.cookie;
    assert.ok(managerCookie);

    // Scoped GET /api/sync only exposes b1, not b2
    const mgrSync = await apiFetch(baseUrl, '/api/sync', { cookie: managerCookie });
    assert.equal(mgrSync.status, 200);
    assert.deepEqual(mgrSync.data.data.branches.map(b => b.id), ['b1']);
    assert.deepEqual(mgrSync.data.data.staff.map(s => s.id), ['s1']);
    assert.ok(mgrSync.data.data.daily[`${today}|b1`]);
    assert.equal(mgrSync.data.data.daily[`${today}|b2`], undefined);

    // Scoped user attempting to add/modify b2 branch list is forbidden (403)
    const crossBranch = await apiFetch(baseUrl, '/api/sync', {
      method: 'POST',
      cookie: managerCookie,
      body: {
        baseRevision: revAfterUser,
        payload: {
          branches: [
            { id: 'b1', name: 'Branch One', code: 'B1' },
            { id: 'b2', name: 'Hijacked B2', code: 'B2' },
          ],
          staff: [{ id: 's1', name: 'Staff One', code: 'S1', branchId: 'b1' }],
        },
      },
    });
    assert.equal(crossBranch.status, 403);

    // Past-day edit rejected for branch_manager without editPastDays
    const pastEdit = await apiFetch(baseUrl, '/api/sync', {
      method: 'POST',
      cookie: managerCookie,
      body: {
        baseRevision: revAfterUser,
        payload: {
          branches: [{ id: 'b1', name: 'Branch One', code: 'B1' }],
          staff: [{ id: 's1', name: 'Staff One', code: 'S1', branchId: 'b1' }],
          daily: {
            '2020-01-01|b1': {
              baseTarget: 1000,
              manualExtra: 500,
              staffData: { s1: { sales: 500 } },
            },
          },
        },
      },
    });
    assert.equal(pastEdit.status, 403);

    // branch_manager CAN close today's day for b1
    const closeToday = await apiFetch(baseUrl, '/api/sync', {
      method: 'POST',
      cookie: managerCookie,
      body: {
        baseRevision: revAfterUser,
        payload: {
          branches: [{ id: 'b1', name: 'Branch One', code: 'B1' }],
          staff: [{ id: 's1', name: 'Staff One', code: 'S1', branchId: 'b1' }],
          daily: {
            [`${today}|b1`]: {
              baseTarget: 5000,
              heroesTarget: 6000,
              manualExtra: 0,
              invoices: 10,
              pieces: 20,
              staffData: { s1: { sales: 3000, target: 5000, heroesTarget: 6000 } },
              isClosed: true,
              closeNote: 'Closed end of shift',
            },
          },
        },
      },
    });
    assert.equal(closeToday.status, 200);
    const revAfterClose = closeToday.data.revision;

    // branch_manager CANNOT reopen or modify sealed day
    const reopenByMgr = await apiFetch(baseUrl, '/api/sync', {
      method: 'POST',
      cookie: managerCookie,
      body: {
        baseRevision: revAfterClose,
        payload: {
          branches: [{ id: 'b1', name: 'Branch One', code: 'B1' }],
          staff: [{ id: 's1', name: 'Staff One', code: 'S1', branchId: 'b1' }],
          daily: {
            [`${today}|b1`]: {
              baseTarget: 5000,
              heroesTarget: 6000,
              manualExtra: 999,
              invoices: 10,
              pieces: 20,
              staffData: { s1: { sales: 9000 } },
              isClosed: false,
            },
          },
        },
      },
    });
    assert.equal(reopenByMgr.status, 403);

    // Admin CAN reopen sealed day
    const reopenByAdmin = await apiFetch(baseUrl, '/api/sync', {
      method: 'POST',
      cookie: adminCookie,
      body: {
        baseRevision: revAfterClose,
        payload: {
          branches: [
            { id: 'b1', name: 'Branch One', code: 'B1' },
            { id: 'b2', name: 'Branch Two', code: 'B2' },
          ],
          staff: [
            { id: 's1', name: 'Staff One', code: 'S1', branchId: 'b1' },
            { id: 's2', name: 'Staff Two', code: 'S2', branchId: 'b2' },
          ],
          daily: {
            [`${today}|b1`]: {
              baseTarget: 5000,
              heroesTarget: 6000,
              manualExtra: 0,
              invoices: 10,
              pieces: 20,
              staffData: { s1: { sales: 3000, target: 5000, heroesTarget: 6000 } },
              isClosed: false,
              reopenReason: 'Admin audit correction',
            },
          },
        },
      },
    });
    assert.equal(reopenByAdmin.status, 200);
  });

  it('tombstones deleted users and immediately invalidates their active session cookie', async () => {
    const delRes = await apiFetch(baseUrl, `/api/auth/users/${managerUserId}`, {
      method: 'DELETE',
      cookie: adminCookie,
    });
    assert.equal(delRes.status, 200);
    assert.ok(delRes.data.deletedUsers.some(d => d.id === managerUserId));

    const mgrAfterDel = await apiFetch(baseUrl, '/api/sync', { cookie: managerCookie });
    assert.equal(mgrAfterDel.status, 401);
  });

  it('enforces mandatory password upgrade for legacy SHA-256 accounts before permitting sync', async () => {
    // Inject a legacy w_<sha256> user directly into the test store file
    const storePath = path.join(tmpDir, 'samx-store.json');
    const store = JSON.parse(fs.readFileSync(storePath, 'utf8'));
    const legacyHash = 'w_' + (await sha256Hex('LegacyPass123'));
    store.payload.users.push({
      id: 'u_legacy_1',
      username: 'legacyuser',
      fullName: 'Legacy User',
      role: 'manager',
      branchId: '',
      passwordHash: legacyHash,
      hashAlg: 'legacy-sha256',
      mustChangePassword: true,
    });
    fs.writeFileSync(storePath, JSON.stringify(store, null, 2), 'utf8');

    const legacyLogin = await apiFetch(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { username: 'legacyuser', password: 'LegacyPass123' },
    });
    assert.equal(legacyLogin.status, 200);
    assert.equal(legacyLogin.data.mustChangePassword, true);
    const legacyCookie = legacyLogin.cookie;

    // Blocked from /api/sync until rotated
    const blockedSync = await apiFetch(baseUrl, '/api/sync', { cookie: legacyCookie });
    assert.equal(blockedSync.status, 403);
    assert.equal(blockedSync.data.status, 'password_upgrade_required');

    // Rotate password to PBKDF2
    const rotateRes = await apiFetch(baseUrl, '/api/auth/rotate-password', {
      method: 'POST',
      cookie: legacyCookie,
      body: { currentPassword: 'LegacyPass123', newPassword: 'Upgraded#Strong99' },
    });
    assert.equal(rotateRes.status, 200);
    assert.equal(rotateRes.data.mustChangePassword, false);

    // Sync now allowed
    const allowedSync = await apiFetch(baseUrl, '/api/sync', { cookie: legacyCookie });
    assert.equal(allowedSync.status, 200);

    // Verify stored hash is now PBKDF2
    const updatedStore = JSON.parse(fs.readFileSync(storePath, 'utf8'));
    const upgradedUser = updatedStore.payload.users.find(u => u.id === 'u_legacy_1');
    assert.ok(upgradedUser.passwordHash.startsWith('pbkdf2_sha256$100000$'));
    assert.equal(upgradedUser.mustChangePassword, false);
  });

  it('retains and branch-scopes closedDays on /api/sync and returns admin usersCount/totalCount', async () => {
    const sess = await apiFetch(baseUrl, '/api/auth/session', { cookie: adminCookie });
    assert.equal(sess.status, 200);
    assert.equal(typeof sess.data.usersCount, 'number');
    assert.ok(sess.data.usersCount >= 1);

    const usersList = await apiFetch(baseUrl, '/api/auth/users', { cookie: adminCookie });
    assert.equal(usersList.status, 200);
    assert.equal(usersList.data.totalCount, usersList.data.users.length);

    const today = serverTodayStr();
    const curSess = await apiFetch(baseUrl, '/api/sync', { cookie: adminCookie });
    assert.equal(curSess.status, 200);
    const rev = curSess.data.revision;

    const saveClosed = await apiFetch(baseUrl, '/api/sync', {
      method: 'POST',
      cookie: adminCookie,
      body: {
        baseRevision: rev,
        payload: {
          branches: [
            { id: 'b1', name: 'Branch One', code: 'B1' },
            { id: 'b2', name: 'Branch Two', code: 'B2' },
          ],
          staff: [{ id: 's1', name: 'Staff One', code: 'S1', branchId: 'b1' }],
          daily: {},
          closedDays: {
            [`${today}|b1`]: { closedAt: Date.now(), note: 'Shift done' },
            [`${today}|b2`]: { closedAt: Date.now(), note: 'Secret b2 close' },
          },
        },
      },
    });
    assert.equal(saveClosed.status, 200);

    const pulled = await apiFetch(baseUrl, '/api/sync', { cookie: adminCookie });
    assert.equal(pulled.status, 200);
    assert.equal(pulled.data.data.closedDays[`${today}|b1`]?.note, 'Shift done');
    assert.equal(pulled.data.data.closedDays[`${today}|b2`]?.note, 'Secret b2 close');

    // Create a branch_manager for b1 and confirm closedDays scoping omits b2
    const mkScoped = await apiFetch(baseUrl, '/api/auth/users', {
      method: 'POST',
      cookie: adminCookie,
      body: {
        fullName: 'Scoped Mgr',
        username: 'scopedmgr',
        password: 'ScopedMgr#2026',
        role: 'branch_manager',
        branchId: 'b1',
      },
    });
    assert.equal(mkScoped.status, 201);
    const scopedLogin = await apiFetch(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { username: 'scopedmgr', password: 'ScopedMgr#2026' },
    });
    assert.equal(scopedLogin.status, 200);
    assert.equal(scopedLogin.data.usersCount, undefined);

    const scopedSync = await apiFetch(baseUrl, '/api/sync', { cookie: scopedLogin.cookie });
    assert.equal(scopedSync.status, 200);
    assert.ok(scopedSync.data.data.closedDays[`${today}|b1`]);
    assert.equal(scopedSync.data.data.closedDays[`${today}|b2`], undefined);
  });

  it('blocks disallowed CORS origins, blocks sensitive static files, and rate limits brute force logins', async () => {
    const evilCors = await apiFetch(baseUrl, '/api/auth/session', {
      headers: { Origin: 'https://evil.example' },
    });
    assert.equal(evilCors.status, 403);

    const allowedCors = await apiFetch(baseUrl, '/api/auth/session', {
      headers: { Origin: 'https://allowed.example' },
    });
    assert.equal(allowedCors.status, 200);
    assert.equal(allowedCors.headers.get('access-control-allow-origin'), 'https://allowed.example');
    assert.equal(allowedCors.headers.get('access-control-allow-credentials'), 'true');

    for (const sensitivePath of [
      '/server.js',
      '/package.json',
      '/wrangler.toml',
      '/.samx-data/samx-store.json',
      '/tests/security-auth-sync.test.mjs',
      '/server-core/crypto.js',
    ]) {
      const r = await apiFetch(baseUrl, sensitivePath);
      assert.equal(r.status, 404, `Expected 404 for ${sensitivePath}`);
    }

    // Brute force rate limit (>15 login attempts in 60s)
    let got429 = false;
    let retryAfter = null;
    for (let i = 0; i < 20; i++) {
      const attempt = await apiFetch(baseUrl, '/api/auth/login', {
        method: 'POST',
        body: { username: 'owner', password: 'WrongPassword!' },
      });
      if (attempt.status === 429) {
        got429 = true;
        retryAfter = attempt.headers.get('retry-after');
        break;
      }
    }
    assert.equal(got429, true);
    assert.ok(Number(retryAfter) >= 1);
  });
});
