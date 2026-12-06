// ================================================================
//  SAMX Cloudflare Worker — worker.js (v26.0.0)
//  Integrates Static Assets + D1 SQL Backend with Full Auth, WebAuthn,
//  Strict CORS, Branch-Scoped RBAC, User Tombstones & Revision Sync
// ================================================================

import {
  hashPasswordPBKDF2,
  verifyPassword,
  signSessionToken,
  verifySessionToken,
  parseCookies,
  formatSessionCookie,
  randomBase64Url,
} from './server-core/crypto.js';
import {
  verifyRegistrationResponse,
  verifyAssertionResponse,
} from './server-core/webauthn.js';
import {
  ROLE_PERMISSIONS,
  normalizePermissions,
  validatePasswordComplexity,
  sanitizeUserForClient,
  sanitizeUsersForClient,
  parseAllowedOrigins,
  isOriginAllowed,
  buildCorsHeaders,
  MemoryRateLimiter,
  cleanSafeText,
  scopeDataForUser,
  enforceSyncAndMerge,
} from './server-core/security.js';

const WORKER_VERSION = '26.0.0';
const rateLimiter = new MemoryRateLimiter();
const MAX_BODY_BYTES = 10 * 1024 * 1024;
const MAX_AUTH_BYTES = 512 * 1024;

function getEmptyState() {
  return {
    branches: [],
    staff: [],
    daily: {},
    monthlyTargets: {},
    monthlyHeroesTargets: {},
    attendance: {},
    closedDays: {},
    activityLog: [],
    branding: null,
    users: [],
    deletedUsers: [],
    revision: 0,
    updated_at: null,
  };
}

function getClientIp(request) {
  return request.headers.get('CF-Connecting-IP') || request.headers.get('X-Forwarded-For')?.split(',')[0]?.trim() || 'unknown';
}

function isSecureRequest(request, url) {
  const proto = (request.headers.get('X-Forwarded-Proto') || url.protocol.replace(':', '')).toLowerCase();
  return proto === 'https';
}

function jsonResp(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
      'Pragma': 'no-cache',
      'Expires': '0',
      ...extraHeaders,
    },
  });
}

async function readJsonLimited(request, maxBytes) {
  const contentLength = Number(request.headers.get('Content-Length') || 0);
  if (contentLength > maxBytes) {
    return { ok: false, status: 413, error: 'Payload too large' };
  }
  const text = await request.text();
  if (text.length > maxBytes) {
    return { ok: false, status: 413, error: 'Payload too large' };
  }
  try {
    return { ok: true, body: JSON.parse(text || '{}') };
  } catch {
    return { ok: false, status: 400, error: 'Invalid JSON body' };
  }
}

async function loadStateFromD1(db) {
  const state = getEmptyState();

  // Read main payload
  let row = null;
  try {
    row = await db.prepare('SELECT payload, revision, updated_at FROM samx_cloud_state WHERE id = ?').bind('latest').first();
  } catch (errWithRev) {
    console.warn('[SAMX D1] samx_cloud_state query with revision failed, retrying legacy columns:', errWithRev?.message || errWithRev);
    try {
      row = await db.prepare('SELECT payload, updated_at FROM samx_cloud_state WHERE id = ?').bind('latest').first();
    } catch (errLegacy) {
      console.error('[SAMX D1] samx_cloud_state read failed:', errLegacy?.message || errLegacy);
      const dbErr = new Error('Database read failed (samx_cloud_state): ' + (errLegacy?.message || 'unknown error'));
      dbErr.statusCode = 503;
      dbErr.code = 'db_error';
      throw dbErr;
    }
  }

  if (row && row.payload) {
    try {
      const parsed = typeof row.payload === 'string' ? JSON.parse(row.payload) : row.payload;
      if (parsed && typeof parsed === 'object') {
        Object.assign(state, parsed);
        state.revision = Number(row.revision ?? parsed.revision ?? 1);
        state.updated_at = Number(row.updated_at ?? parsed.updated_at ?? Date.now());
      }
    } catch (parseErr) {
      console.error('[SAMX D1] Failed to parse samx_cloud_state payload JSON:', parseErr?.message || parseErr);
    }
  }

  // Merge normalized users table if populated (parse each row independently so one bad row cannot drop all users)
  try {
    const usersRes = await db.prepare('SELECT * FROM samx_users ORDER BY created_at ASC').all();
    if (usersRes?.results?.length > 0) {
      state.users = usersRes.results
        .filter(r => r && r.id && r.username)
        .map(r => {
          let parsedPerms = {};
          try {
            parsedPerms = JSON.parse(r.permissions_json || '{}');
          } catch (permErr) {
            console.warn(`[SAMX D1] Invalid permissions_json for user @${r.username}; falling back to role defaults:`, permErr?.message || permErr);
            parsedPerms = {};
          }
          const role = ROLE_PERMISSIONS[r.role] ? r.role : 'viewer';
          return {
            id: r.id,
            username: String(r.username || '').trim().toLowerCase(),
            fullName: r.full_name || r.username,
            role,
            branchId: r.branch_id || '',
            permissions: normalizePermissions(role, parsedPerms),
            passwordHash: r.password_hash || '',
            salt: r.salt || '',
            hashAlg: r.hash_alg || 'pbkdf2',
            mustChangePassword: Boolean(r.must_change_password),
            updatedAt: Number(r.updated_at || Date.now()),
          };
        });
    } else if (Array.isArray(state.users) && state.users.length > 0) {
      // Backfill legacy blob users into normalized D1 table seamlessly without losing accounts
      const now = Date.now();
      for (const u of state.users) {
        if (!u || !u.id || !u.username) continue;
        const isPbkdf2 = typeof u.passwordHash === 'string' && u.passwordHash.startsWith('pbkdf2_sha256$');
        u.hashAlg = isPbkdf2 ? 'pbkdf2' : 'legacy-sha256';
        u.mustChangePassword = !isPbkdf2;
        await upsertUserInD1(db, u, now);
      }
    }
  } catch (usersErr) {
    console.error('[SAMX D1] samx_users read failed:', usersErr?.message || usersErr);
    const dbErr = new Error('Database read failed (samx_users): ' + (usersErr?.message || 'unknown error'));
    dbErr.statusCode = 503;
    dbErr.code = 'db_error';
    throw dbErr;
  }

  try {
    const delRes = await db.prepare('SELECT id, username, deleted_by, deleted_at FROM samx_deleted_users ORDER BY deleted_at DESC LIMIT 500').all();
    if (delRes?.results?.length > 0) {
      state.deletedUsers = delRes.results.map(d => ({
        id: d.id,
        username: d.username,
        deletedBy: d.deleted_by,
        deletedAt: Number(d.deleted_at),
      }));
    }
  } catch (delErr) {
    console.warn('[SAMX D1] samx_deleted_users read warning:', delErr?.message || delErr);
  }

  return state;
}

async function upsertUserInD1(db, u, now = Date.now()) {
  await db.prepare(
    `INSERT INTO samx_users (id, username, full_name, role, branch_id, permissions_json, password_hash, salt, hash_alg, must_change_password, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       username = excluded.username,
       full_name = excluded.full_name,
       role = excluded.role,
       branch_id = excluded.branch_id,
       permissions_json = excluded.permissions_json,
       password_hash = excluded.password_hash,
       salt = excluded.salt,
       hash_alg = excluded.hash_alg,
       must_change_password = excluded.must_change_password,
       updated_at = excluded.updated_at`
  ).bind(
    String(u.id),
    String(u.username).trim().toLowerCase(),
    String(u.fullName || ''),
    String(u.role || 'viewer'),
    String(u.branchId || ''),
    JSON.stringify(normalizePermissions(u.role, u.permissions)),
    String(u.passwordHash || ''),
    String(u.salt || ''),
    String(u.hashAlg || 'pbkdf2'),
    u.mustChangePassword ? 1 : 0,
    now,
    Number(u.updatedAt || now)
  ).run();
}

async function saveStateToD1(db, state) {
  const now = Date.now();
  const revision = Number(state.revision || 1);
  // Strip duplicate users list inside blob so samx_users remains single source of truth for credentials
  const stateBlob = {
    branches: state.branches || [],
    staff: state.staff || [],
    daily: state.daily || {},
    monthlyTargets: state.monthlyTargets || {},
    monthlyHeroesTargets: state.monthlyHeroesTargets || {},
    attendance: state.attendance || {},
    closedDays: state.closedDays || {},
    activityLog: (state.activityLog || []).slice(0, 1000),
    branding: state.branding || null,
    revision,
    updated_at: now,
  };
  await db.prepare(
    `INSERT INTO samx_cloud_state (id, payload, revision, updated_at)
     VALUES ('latest', ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       payload = excluded.payload,
       revision = excluded.revision,
       updated_at = excluded.updated_at`
  ).bind(JSON.stringify(stateBlob), revision, now).run();
  return { revision, updated_at: now };
}

async function ensureOwnerEnvBootstrap(db, env, state) {
  if ((state.users || []).length > 0) return state;
  const envUser = cleanSafeText(env.SAMX_OWNER_USER || '', 40).toLowerCase();
  const envPass = String(env.SAMX_OWNER_PASSWORD || '');
  const envName = cleanSafeText(env.SAMX_OWNER_NAME || 'System Owner', 80);
  if (!envUser || !envPass) return state;

  const check = validatePasswordComplexity(envPass);
  if (!check.ok) return state;

  const hashed = await hashPasswordPBKDF2(envPass);
  const owner = {
    id: 'u_owner_' + randomBase64Url(6),
    username: envUser,
    fullName: envName || envUser,
    role: 'admin',
    branchId: '',
    permissions: { ...ROLE_PERMISSIONS.admin },
    passwordHash: hashed.passwordHash,
    salt: hashed.salt,
    hashAlg: 'pbkdf2',
    mustChangePassword: false,
    updatedAt: Date.now(),
  };
  await upsertUserInD1(db, owner);
  state.users = [owner];
  state.revision = Math.max(1, Number(state.revision || 0));
  await saveStateToD1(db, state);
  return state;
}

async function appendAuditD1(db, state, action, details, actor, category = 'security', level = 'info') {
  const id = 'log_' + randomBase64Url(8);
  const ts = Date.now();
  const entry = {
    id,
    timestamp: ts,
    time: new Date(ts).toLocaleString('en-GB'),
    action: cleanSafeText(action, 160),
    details: cleanSafeText(details, 400),
    user: actor ? (actor.fullName || actor.username) : 'System',
    username: actor ? actor.username : 'system',
    role: actor ? actor.role : '',
    branchId: actor ? (actor.branchId || '') : '',
    category,
    level,
  };
  state.activityLog = [entry, ...(state.activityLog || [])].slice(0, 1000);
  try {
    await db.prepare(
      `INSERT INTO samx_audit_log (id, timestamp, action, details, actor_id, actor_username, actor_name, actor_role, branch_id, category, level)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(
      id, ts, entry.action, entry.details,
      actor?.id || '', entry.username, entry.user, entry.role, entry.branchId, category, level
    ).run();
  } catch {}
}

async function resolveSessionSecret(env) {
  if (env.SESSION_SECRET && env.SESSION_SECRET.length >= 16) {
    return env.SESSION_SECRET;
  }
  throw new Error('SESSION_SECRET binding/secret is required in Cloudflare Worker environment');
}

async function authenticateWorkerRequest(request, env, db) {
  const secret = await resolveSessionSecret(env);
  const cookies = parseCookies(request.headers.get('Cookie') || '');
  const token = cookies.samx_session;
  if (!token) return null;

  const payload = await verifySessionToken(token, secret);
  if (!payload) return null;

  const sess = await db.prepare('SELECT session_id, user_id, expires_at FROM samx_sessions WHERE session_id = ?')
    .bind(payload.sid)
    .first();
  if (!sess || sess.user_id !== payload.uid || Number(sess.expires_at) <= Date.now()) {
    return null;
  }

  const state = await loadStateFromD1(db);
  const user = (state.users || []).find(u => u && u.id === payload.uid);
  if (!user) return null;

  const isDeleted = (state.deletedUsers || []).some(
    d => d.id === user.id || (d.username && d.username.toLowerCase() === String(user.username || '').toLowerCase())
  );
  if (isDeleted) return null;

  return { user, sid: payload.sid, state };
}

async function issueSessionCookie(request, url, env, db, user, rememberMe = false) {
  const secret = await resolveSessionSecret(env);
  const sid = 'sess_' + randomBase64Url(18);
  const maxAgeSec = rememberMe ? 30 * 24 * 60 * 60 : 24 * 60 * 60;
  const now = Date.now();
  const exp = now + maxAgeSec * 1000;

  await db.prepare('INSERT INTO samx_sessions (session_id, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)')
    .bind(sid, user.id, exp, now)
    .run();

  const token = await signSessionToken({
    sid,
    uid: user.id,
    role: user.role,
    iat: now,
    exp,
  }, secret);

  return formatSessionCookie({
    name: 'samx_session',
    value: token,
    maxAgeSec,
    isSecure: isSecureRequest(request, url),
    sameSite: 'Lax',
  });
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    if (url.pathname.startsWith('/api/')) {
      return handleApi(request, url, env);
    }

    if (env && env.ASSETS && typeof env.ASSETS.fetch === 'function') {
      return env.ASSETS.fetch(request);
    }

    return new Response('Assets binding unavailable', { status: 500 });
  },
};

async function handleApi(request, url, env) {
  const requestOrigin = request.headers.get('Origin');
  const selfOrigin = url.origin;
  const allowedOrigins = parseAllowedOrigins(env?.ALLOWED_ORIGINS || '');

  if (requestOrigin && !isOriginAllowed(requestOrigin, selfOrigin, allowedOrigins)) {
    return jsonResp({ success: false, error: 'Origin not allowed by CORS policy' }, 403);
  }

  const corsHeaders = buildCorsHeaders(requestOrigin, selfOrigin, allowedOrigins);
  corsHeaders['Content-Security-Policy'] = "frame-ancestors 'self' https://*.google.com https://*.run.app https://*.aistudio.google.com;";

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  if (!env || !env.DB) {
    return jsonResp({
      success: false,
      status: 'unconfigured',
      bindingConfigured: false,
      error: 'D1 binding (DB) is not attached in Cloudflare environment',
      version: WORKER_VERSION,
    }, 503, corsHeaders);
  }

  const db = env.DB;
  const ip = getClientIp(request);

  try {
    const pathname = url.pathname;

    // ─── GET /api/auth/session ───
    if (pathname === '/api/auth/session' && request.method === 'GET') {
      let state = await loadStateFromD1(db);
      state = await ensureOwnerEnvBootstrap(db, env, state);
      const needsSetup = (state.users || []).length === 0;
      const auth = await authenticateWorkerRequest(request, env, db);

      if (!auth) {
        return jsonResp({
          success: true,
          authenticated: false,
          needsSetup,
          mustChangePassword: false,
          user: null,
          bindingConfigured: true,
          revision: state.revision,
        }, 200, corsHeaders);
      }

      return jsonResp({
        success: true,
        authenticated: true,
        needsSetup: false,
        mustChangePassword: Boolean(auth.user.mustChangePassword),
        user: sanitizeUserForClient(auth.user, auth.user.role, auth.user.id),
        usersCount: auth.user.role === 'admin' ? (auth.state.users || []).length : undefined,
        bindingConfigured: true,
        revision: auth.state.revision,
      }, 200, corsHeaders);
    }

    // ─── POST /api/auth/setup ───
    if (pathname === '/api/auth/setup' && request.method === 'POST') {
      const rl = rateLimiter.check(`setup:${ip}`, 10, 60000);
      if (!rl.allowed) return jsonResp({ success: false, error: 'Too many requests' }, 429, { ...corsHeaders, 'Retry-After': String(rl.retryAfterSec) });

      const parsed = await readJsonLimited(request, MAX_AUTH_BYTES);
      if (!parsed.ok) return jsonResp({ success: false, error: parsed.error }, parsed.status, corsHeaders);

      let state = await loadStateFromD1(db);
      state = await ensureOwnerEnvBootstrap(db, env, state);
      if ((state.users || []).length > 0) {
        return jsonResp({ success: false, error: 'System already initialized' }, 409, corsHeaders);
      }

      const username = cleanSafeText(parsed.body?.username || '', 40).toLowerCase();
      const fullName = cleanSafeText(parsed.body?.fullName || '', 80);
      const password = String(parsed.body?.password ?? '');
      if (!username || !/^[a-z0-9_.-]{3,32}$/.test(username)) {
        return jsonResp({ success: false, error: 'Invalid username format' }, 400, corsHeaders);
      }
      if (!fullName) {
        return jsonResp({ success: false, error: 'Full name is required' }, 400, corsHeaders);
      }
      const pwCheck = validatePasswordComplexity(password);
      if (!pwCheck.ok) {
        return jsonResp({ success: false, error: pwCheck.error }, 400, corsHeaders);
      }

      const hashed = await hashPasswordPBKDF2(password);
      const owner = {
        id: 'u_owner_' + randomBase64Url(6),
        username,
        fullName,
        role: 'admin',
        branchId: '',
        permissions: { ...ROLE_PERMISSIONS.admin },
        passwordHash: hashed.passwordHash,
        salt: hashed.salt,
        hashAlg: 'pbkdf2',
        mustChangePassword: false,
        updatedAt: Date.now(),
      };
      await upsertUserInD1(db, owner);
      state.users = [owner];
      state.revision = Math.max(1, Number(state.revision || 0) + 1);
      await appendAuditD1(db, state, 'Initial Owner Setup', `Created admin @${username}`, owner, 'security', 'info');
      const saved = await saveStateToD1(db, state);
      const cookie = await issueSessionCookie(request, url, env, db, owner, true);

      return jsonResp({
        success: true,
        user: sanitizeUserForClient(owner, 'admin', owner.id),
        usersCount: (state.users || []).length,
        mustChangePassword: false,
        revision: saved.revision,
      }, 201, { ...corsHeaders, 'Set-Cookie': cookie });
    }

    // ─── POST /api/auth/login ───
    if (pathname === '/api/auth/login' && request.method === 'POST') {
      const rl = rateLimiter.check(`login:${ip}`, 15, 60000);
      if (!rl.allowed) return jsonResp({ success: false, error: 'Too many login attempts' }, 429, { ...corsHeaders, 'Retry-After': String(rl.retryAfterSec) });

      const parsed = await readJsonLimited(request, MAX_AUTH_BYTES);
      if (!parsed.ok) return jsonResp({ success: false, error: parsed.error }, parsed.status, corsHeaders);

      let state = await loadStateFromD1(db);
      state = await ensureOwnerEnvBootstrap(db, env, state);
      const username = cleanSafeText(parsed.body?.username || '', 40).toLowerCase();
      const password = String(parsed.body?.password ?? '');
      const rememberMe = Boolean(parsed.body?.rememberMe);

      const user = (state.users || []).find(u => u && String(u.username || '').trim().toLowerCase() === username);
      if (!user) {
        return jsonResp({ success: false, error: 'Invalid username or password' }, 401, corsHeaders);
      }

      const check = await verifyPassword(password, user);
      if (!check.valid) {
        await appendAuditD1(db, state, 'Failed Login', `Failed login for @${username}`, null, 'security', 'warning');
        await saveStateToD1(db, state);
        return jsonResp({ success: false, error: 'Invalid username or password' }, 401, corsHeaders);
      }

      if (check.needsUpgrade && !user.mustChangePassword) {
        user.mustChangePassword = true;
        await upsertUserInD1(db, user);
      }

      await appendAuditD1(db, state, 'User Login', `Signed in @${user.username}`, user, 'security', 'info');
      const saved = await saveStateToD1(db, state);
      const cookie = await issueSessionCookie(request, url, env, db, user, rememberMe);

      return jsonResp({
        success: true,
        user: sanitizeUserForClient(user, user.role, user.id),
        usersCount: user.role === 'admin' ? (state.users || []).length : undefined,
        mustChangePassword: Boolean(user.mustChangePassword || check.needsUpgrade),
        revision: saved.revision,
      }, 200, { ...corsHeaders, 'Set-Cookie': cookie });
    }

    // ─── POST /api/auth/rotate-password ───
    if (pathname === '/api/auth/rotate-password' && request.method === 'POST') {
      const auth = await authenticateWorkerRequest(request, env, db);
      if (!auth) return jsonResp({ success: false, error: 'Authentication required' }, 401, corsHeaders);

      const parsed = await readJsonLimited(request, MAX_AUTH_BYTES);
      if (!parsed.ok) return jsonResp({ success: false, error: parsed.error }, parsed.status, corsHeaders);

      const currentPassword = String(parsed.body?.currentPassword ?? '');
      const newPassword = String(parsed.body?.newPassword ?? '');

      if (!auth.user.mustChangePassword || currentPassword) {
        const currentOk = await verifyPassword(currentPassword, auth.user);
        if (!currentOk.valid) {
          return jsonResp({ success: false, error: 'Current password is incorrect' }, 401, corsHeaders);
        }
      }
      if (currentPassword && newPassword === currentPassword) {
        return jsonResp({ success: false, error: 'New password must differ from current password' }, 400, corsHeaders);
      }
      const pwCheck = validatePasswordComplexity(newPassword);
      if (!pwCheck.ok) return jsonResp({ success: false, error: pwCheck.error }, 400, corsHeaders);

      const hashed = await hashPasswordPBKDF2(newPassword);
      auth.user.passwordHash = hashed.passwordHash;
      auth.user.salt = hashed.salt;
      auth.user.hashAlg = 'pbkdf2';
      auth.user.mustChangePassword = false;
      auth.user.updatedAt = Date.now();
      await upsertUserInD1(db, auth.user);

      auth.state.revision = Number(auth.state.revision || 0) + 1;
      await appendAuditD1(db, auth.state, 'Password Rotated', `Upgraded password hash for @${auth.user.username}`, auth.user, 'security', 'info');
      const saved = await saveStateToD1(db, auth.state);

      return jsonResp({
        success: true,
        user: sanitizeUserForClient(auth.user, auth.user.role, auth.user.id),
        usersCount: auth.user.role === 'admin' ? (auth.state.users || []).length : undefined,
        mustChangePassword: false,
        revision: saved.revision,
      }, 200, corsHeaders);
    }

    // ─── POST /api/auth/logout ───
    if (pathname === '/api/auth/logout' && request.method === 'POST') {
      const secret = await resolveSessionSecret(env);
      const cookies = parseCookies(request.headers.get('Cookie') || '');
      if (cookies.samx_session) {
        const p = await verifySessionToken(cookies.samx_session, secret);
        if (p?.sid) {
          await db.prepare('DELETE FROM samx_sessions WHERE session_id = ?').bind(p.sid).run();
        }
      }
      const clearCookie = formatSessionCookie({
        name: 'samx_session',
        value: '',
        maxAgeSec: 0,
        isSecure: isSecureRequest(request, url),
        sameSite: 'Lax',
      });
      return jsonResp({ success: true }, 200, { ...corsHeaders, 'Set-Cookie': clearCookie });
    }

    // ─── ADMIN USER CRUD (/api/auth/users) ───
    if (pathname === '/api/auth/users' && request.method === 'GET') {
      const auth = await authenticateWorkerRequest(request, env, db);
      if (!auth) return jsonResp({ success: false, error: 'Authentication required' }, 401, corsHeaders);
      if (auth.user.mustChangePassword) return jsonResp({ success: false, error: 'Password upgrade required' }, 403, corsHeaders);
      if (auth.user.role !== 'admin') return jsonResp({ success: false, error: 'Admin role required' }, 403, corsHeaders);

      const safeUsers = sanitizeUsersForClient(auth.state.users || [], 'admin', auth.user.id);
      return jsonResp({
        success: true,
        users: safeUsers,
        totalCount: safeUsers.length,
        deletedUsers: auth.state.deletedUsers || [],
        revision: auth.state.revision,
      }, 200, corsHeaders);
    }

    if (pathname === '/api/auth/users' && request.method === 'POST') {
      const auth = await authenticateWorkerRequest(request, env, db);
      if (!auth) return jsonResp({ success: false, error: 'Authentication required' }, 401, corsHeaders);
      if (auth.user.mustChangePassword) return jsonResp({ success: false, error: 'Password upgrade required' }, 403, corsHeaders);
      if (auth.user.role !== 'admin') return jsonResp({ success: false, error: 'Admin role required' }, 403, corsHeaders);

      const parsed = await readJsonLimited(request, MAX_AUTH_BYTES);
      if (!parsed.ok) return jsonResp({ success: false, error: parsed.error }, parsed.status, corsHeaders);

      const fullName = cleanSafeText(parsed.body?.fullName || '', 80);
      const username = cleanSafeText(parsed.body?.username || '', 40).toLowerCase();
      const password = String(parsed.body?.password ?? '');
      const role = ROLE_PERMISSIONS[parsed.body?.role] ? parsed.body.role : 'manager';
      const branchId = cleanSafeText(parsed.body?.branchId || '', 64);
      const permissions = normalizePermissions(role, parsed.body?.permissions);

      if (!fullName || !username) return jsonResp({ success: false, error: 'Full name and username required' }, 400, corsHeaders);
      const pwCheck = validatePasswordComplexity(password);
      if (!pwCheck.ok) return jsonResp({ success: false, error: pwCheck.error }, 400, corsHeaders);

      if ((auth.state.users || []).some(u => String(u.username || '').toLowerCase() === username)) {
        return jsonResp({ success: false, error: 'Username already exists' }, 409, corsHeaders);
      }

      const hashed = await hashPasswordPBKDF2(password);
      const newUser = {
        id: 'u_' + randomBase64Url(8),
        username,
        fullName,
        role,
        branchId,
        permissions,
        passwordHash: hashed.passwordHash,
        salt: hashed.salt,
        hashAlg: 'pbkdf2',
        mustChangePassword: false,
        updatedAt: Date.now(),
      };
      await upsertUserInD1(db, newUser);
      await db.prepare('DELETE FROM samx_deleted_users WHERE LOWER(username) = ?').bind(username).run();
      auth.state.users.push(newUser);
      auth.state.revision = Number(auth.state.revision || 0) + 1;
      await appendAuditD1(db, auth.state, 'Created User', `@${username} (${role})`, auth.user, 'users', 'info');
      const saved = await saveStateToD1(db, auth.state);

      return jsonResp({
        success: true,
        user: sanitizeUserForClient(newUser, 'admin', auth.user.id),
        users: sanitizeUsersForClient(auth.state.users, 'admin', auth.user.id),
        revision: saved.revision,
      }, 201, corsHeaders);
    }

    if (pathname.startsWith('/api/auth/users/') && (request.method === 'PUT' || request.method === 'DELETE')) {
      const auth = await authenticateWorkerRequest(request, env, db);
      if (!auth) return jsonResp({ success: false, error: 'Authentication required' }, 401, corsHeaders);
      if (auth.user.mustChangePassword) return jsonResp({ success: false, error: 'Password upgrade required' }, 403, corsHeaders);
      if (auth.user.role !== 'admin') return jsonResp({ success: false, error: 'Admin role required' }, 403, corsHeaders);

      const targetId = decodeURIComponent(pathname.slice('/api/auth/users/'.length));
      const target = (auth.state.users || []).find(u => u && u.id === targetId);
      if (!target) return jsonResp({ success: false, error: 'User not found' }, 404, corsHeaders);

      if (request.method === 'PUT') {
        const parsed = await readJsonLimited(request, MAX_AUTH_BYTES);
        if (!parsed.ok) return jsonResp({ success: false, error: parsed.error }, parsed.status, corsHeaders);

        const fullName = cleanSafeText(parsed.body?.fullName ?? target.fullName, 80);
        const username = cleanSafeText(parsed.body?.username ?? target.username, 40).toLowerCase();
        const role = ROLE_PERMISSIONS[parsed.body?.role] ? parsed.body.role : target.role;
        const branchId = parsed.body?.branchId !== undefined ? cleanSafeText(parsed.body.branchId, 64) : target.branchId;
        const permissions = normalizePermissions(role, parsed.body?.permissions ?? target.permissions);

        if (!fullName || !username) return jsonResp({ success: false, error: 'Full name and username required' }, 400, corsHeaders);
        if (auth.state.users.some(u => u.id !== targetId && String(u.username || '').toLowerCase() === username)) {
          return jsonResp({ success: false, error: 'Username already exists' }, 409, corsHeaders);
        }
        if (target.role === 'admin' && role !== 'admin' && auth.state.users.filter(u => u.role === 'admin' && u.id !== targetId).length === 0) {
          return jsonResp({ success: false, error: 'Cannot demote the last admin' }, 400, corsHeaders);
        }

        if (parsed.body?.password) {
          const pwCheck = validatePasswordComplexity(String(parsed.body.password));
          if (!pwCheck.ok) return jsonResp({ success: false, error: pwCheck.error }, 400, corsHeaders);
          const hashed = await hashPasswordPBKDF2(String(parsed.body.password));
          target.passwordHash = hashed.passwordHash;
          target.salt = hashed.salt;
          target.hashAlg = 'pbkdf2';
          target.mustChangePassword = false;
        }

        target.fullName = fullName;
        target.username = username;
        target.role = role;
        target.branchId = branchId;
        target.permissions = permissions;
        target.updatedAt = Date.now();
        await upsertUserInD1(db, target);

        auth.state.revision = Number(auth.state.revision || 0) + 1;
        await appendAuditD1(db, auth.state, 'Updated User', `@${username} (${role})`, auth.user, 'users', 'info');
        const saved = await saveStateToD1(db, auth.state);

        return jsonResp({
          success: true,
          user: sanitizeUserForClient(target, 'admin', auth.user.id),
          users: sanitizeUsersForClient(auth.state.users, 'admin', auth.user.id),
          revision: saved.revision,
        }, 200, corsHeaders);
      }

      if (request.method === 'DELETE') {
        if (target.id === auth.user.id) return jsonResp({ success: false, error: 'Cannot delete own account' }, 400, corsHeaders);
        if (target.role === 'admin' && auth.state.users.filter(u => u.role === 'admin' && u.id !== targetId).length === 0) {
          return jsonResp({ success: false, error: 'Cannot delete the last admin' }, 400, corsHeaders);
        }

        const now = Date.now();
        await db.prepare('DELETE FROM samx_users WHERE id = ?').bind(targetId).run();
        await db.prepare('DELETE FROM samx_sessions WHERE user_id = ?').bind(targetId).run();
        await db.prepare('DELETE FROM samx_webauthn_credentials WHERE user_id = ?').bind(targetId).run();
        await db.prepare('INSERT OR REPLACE INTO samx_deleted_users (id, username, deleted_by, deleted_at) VALUES (?, ?, ?, ?)')
          .bind(target.id, String(target.username || '').toLowerCase(), auth.user.username, now)
          .run();

        auth.state.users = auth.state.users.filter(u => u.id !== targetId);
        auth.state.deletedUsers = [{ id: target.id, username: target.username, deletedBy: auth.user.username, deletedAt: now }, ...(auth.state.deletedUsers || [])];
        auth.state.revision = Number(auth.state.revision || 0) + 1;
        await appendAuditD1(db, auth.state, 'Deleted User', `@${target.username}`, auth.user, 'users', 'warning');
        const saved = await saveStateToD1(db, auth.state);

        return jsonResp({
          success: true,
          users: sanitizeUsersForClient(auth.state.users, 'admin', auth.user.id),
          deletedUsers: auth.state.deletedUsers,
          revision: saved.revision,
        }, 200, corsHeaders);
      }
    }

    // ─── WEBAUTHN ROUTES ───
    if (pathname === '/api/auth/webauthn/register-options' && request.method === 'POST') {
      const auth = await authenticateWorkerRequest(request, env, db);
      if (!auth) return jsonResp({ success: false, error: 'Authentication required' }, 401, corsHeaders);
      if (auth.user.mustChangePassword) return jsonResp({ success: false, error: 'Password upgrade required' }, 403, corsHeaders);

      const rpId = url.hostname.toLowerCase();
      const challenge = randomBase64Url(32);
      const cid = 'ch_' + randomBase64Url(12);
      const now = Date.now();

      await db.prepare(
        'INSERT INTO samx_challenges (id, challenge, kind, user_id, rp_id, origin, expires_at, used, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)'
      ).bind(cid, challenge, 'register', auth.user.id, rpId, url.origin, now + 5 * 60 * 1000, now).run();

      const credsRes = await db.prepare('SELECT credential_id FROM samx_webauthn_credentials WHERE user_id = ? AND rp_id = ?')
        .bind(auth.user.id, rpId).all();

      return jsonResp({
        success: true,
        challengeId: cid,
        options: {
          challenge,
          rp: { name: 'SAMX Sales System', id: rpId },
          user: { id: auth.user.id, name: auth.user.username, displayName: auth.user.fullName || auth.user.username },
          pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
          excludeCredentials: (credsRes?.results || []).map(r => ({ id: r.credential_id, type: 'public-key' })),
          authenticatorSelection: { userVerification: 'required', residentKey: 'preferred' },
          timeout: 60000,
          attestation: 'none',
        },
      }, 200, corsHeaders);
    }

    if (pathname === '/api/auth/webauthn/register-verify' && request.method === 'POST') {
      const auth = await authenticateWorkerRequest(request, env, db);
      if (!auth) return jsonResp({ success: false, error: 'Authentication required' }, 401, corsHeaders);
      if (auth.user.mustChangePassword) return jsonResp({ success: false, error: 'Password upgrade required' }, 403, corsHeaders);

      const parsed = await readJsonLimited(request, MAX_AUTH_BYTES);
      if (!parsed.ok) return jsonResp({ success: false, error: parsed.error }, parsed.status, corsHeaders);

      const { challengeId, credential, deviceLabel } = parsed.body || {};
      const ch = await db.prepare('SELECT * FROM samx_challenges WHERE id = ?').bind(String(challengeId || '')).first();
      if (!ch || ch.used || ch.kind !== 'register' || ch.user_id !== auth.user.id || Number(ch.expires_at) <= Date.now()) {
        return jsonResp({ success: false, error: 'WebAuthn challenge expired or invalid' }, 400, corsHeaders);
      }
      const consume = await db.prepare('UPDATE samx_challenges SET used = 1 WHERE id = ? AND used = 0').bind(ch.id).run();
      if (!consume.meta || consume.meta.changes !== 1) {
        return jsonResp({ success: false, error: 'Challenge already consumed' }, 400, corsHeaders);
      }

      const expectedOrigins = Array.from(new Set([ch.origin, url.origin, ...allowedOrigins].filter(Boolean)));
      const verified = await verifyRegistrationResponse({
        credential,
        expectedChallenge: ch.challenge,
        expectedOrigins,
        expectedRpId: ch.rp_id || url.hostname.toLowerCase(),
      });

      const now = Date.now();
      await db.prepare(
        `INSERT OR REPLACE INTO samx_webauthn_credentials
         (credential_id, user_id, rp_id, public_key_jwk, alg, counter, transports, device_label, created_at, last_used_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(
        verified.credentialId,
        auth.user.id,
        verified.rpId,
        JSON.stringify(verified.publicKeyJwk),
        verified.alg,
        verified.counter,
        JSON.stringify(Array.isArray(credential?.transports) ? credential.transports : []),
        cleanSafeText(deviceLabel || 'Personal Passkey', 80),
        now,
        now
      ).run();

      await appendAuditD1(db, auth.state, 'Passkey Enrolled', `Bound WebAuthn credential for @${auth.user.username}`, auth.user, 'security', 'info');
      await saveStateToD1(db, auth.state);

      return jsonResp({
        success: true,
        credentialId: verified.credentialId,
        username: auth.user.username,
        userName: auth.user.fullName,
      }, 200, corsHeaders);
    }

    if (pathname === '/api/auth/webauthn/login-options' && request.method === 'POST') {
      const rl = rateLimiter.check(`webauthn_opts:${ip}`, 20, 60000);
      if (!rl.allowed) return jsonResp({ success: false, error: 'Too many requests' }, 429, { ...corsHeaders, 'Retry-After': String(rl.retryAfterSec) });

      const parsed = await readJsonLimited(request, MAX_AUTH_BYTES);
      const rpId = url.hostname.toLowerCase();
      const challenge = randomBase64Url(32);
      const cid = 'ch_' + randomBase64Url(12);
      const now = Date.now();

      await db.prepare(
        'INSERT INTO samx_challenges (id, challenge, kind, user_id, rp_id, origin, expires_at, used, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)'
      ).bind(cid, challenge, 'login', '', rpId, url.origin, now + 5 * 60 * 1000, now).run();

      const allowCredentials = [];
      const reqCredId = String(parsed.body?.credentialId || '').trim();
      if (reqCredId) {
        const found = await db.prepare('SELECT credential_id FROM samx_webauthn_credentials WHERE credential_id = ?').bind(reqCredId).first();
        if (found) allowCredentials.push({ id: found.credential_id, type: 'public-key' });
      }

      return jsonResp({
        success: true,
        challengeId: cid,
        options: {
          challenge,
          rpId,
          allowCredentials,
          userVerification: 'required',
          timeout: 60000,
        },
      }, 200, corsHeaders);
    }

    if (pathname === '/api/auth/webauthn/login-verify' && request.method === 'POST') {
      const rl = rateLimiter.check(`webauthn_login:${ip}`, 15, 60000);
      if (!rl.allowed) return jsonResp({ success: false, error: 'Too many attempts' }, 429, { ...corsHeaders, 'Retry-After': String(rl.retryAfterSec) });

      const parsed = await readJsonLimited(request, MAX_AUTH_BYTES);
      if (!parsed.ok) return jsonResp({ success: false, error: parsed.error }, parsed.status, corsHeaders);

      const { challengeId, assertion, rememberMe } = parsed.body || {};
      const ch = await db.prepare('SELECT * FROM samx_challenges WHERE id = ?').bind(String(challengeId || '')).first();
      if (!ch || ch.used || ch.kind !== 'login' || Number(ch.expires_at) <= Date.now()) {
        return jsonResp({ success: false, error: 'WebAuthn challenge expired or invalid' }, 400, corsHeaders);
      }
      const consume = await db.prepare('UPDATE samx_challenges SET used = 1 WHERE id = ? AND used = 0').bind(ch.id).run();
      if (!consume.meta || consume.meta.changes !== 1) {
        return jsonResp({ success: false, error: 'Challenge already consumed' }, 400, corsHeaders);
      }

      const credId = String(assertion?.id || assertion?.rawId || '');
      const credRecord = await db.prepare('SELECT * FROM samx_webauthn_credentials WHERE credential_id = ?').bind(credId).first();
      if (!credRecord) {
        return jsonResp({ success: false, error: 'Passkey not recognized' }, 401, corsHeaders);
      }

      const state = await loadStateFromD1(db);
      const user = (state.users || []).find(u => u && u.id === credRecord.user_id);
      if (!user) return jsonResp({ success: false, error: 'User not found' }, 401, corsHeaders);

      const expectedOrigins = Array.from(new Set([ch.origin, url.origin, ...allowedOrigins].filter(Boolean)));
      const verified = await verifyAssertionResponse({
        assertion,
        credentialRecord: {
          credentialId: credRecord.credential_id,
          publicKeyJwk: credRecord.public_key_jwk,
          alg: Number(credRecord.alg),
          counter: Number(credRecord.counter),
        },
        expectedChallenge: ch.challenge,
        expectedOrigins,
        expectedRpId: ch.rp_id || url.hostname.toLowerCase(),
      });

      const now = Date.now();
      await db.prepare('UPDATE samx_webauthn_credentials SET counter = ?, last_used_at = ? WHERE credential_id = ?')
        .bind(verified.newCounter, now, credId).run();

      await appendAuditD1(db, state, 'Passkey Sign-In', `Verified WebAuthn login for @${user.username}`, user, 'security', 'info');
      const saved = await saveStateToD1(db, state);
      const cookie = await issueSessionCookie(request, url, env, db, user, rememberMe !== false);

      return jsonResp({
        success: true,
        user: sanitizeUserForClient(user, user.role, user.id),
        usersCount: user.role === 'admin' ? (state.users || []).length : undefined,
        mustChangePassword: Boolean(user.mustChangePassword),
        revision: saved.revision,
      }, 200, { ...corsHeaders, 'Set-Cookie': cookie });
    }

    if (pathname === '/api/auth/webauthn/unlink' && request.method === 'POST') {
      const auth = await authenticateWorkerRequest(request, env, db);
      if (!auth) return jsonResp({ success: false, error: 'Authentication required' }, 401, corsHeaders);
      const parsed = await readJsonLimited(request, MAX_AUTH_BYTES);
      const credId = String(parsed.body?.credentialId || '').trim();
      if (credId) {
        if (auth.user.role === 'admin') {
          await db.prepare('DELETE FROM samx_webauthn_credentials WHERE credential_id = ?').bind(credId).run();
        } else {
          await db.prepare('DELETE FROM samx_webauthn_credentials WHERE credential_id = ? AND user_id = ?').bind(credId, auth.user.id).run();
        }
      } else {
        await db.prepare('DELETE FROM samx_webauthn_credentials WHERE user_id = ?').bind(auth.user.id).run();
      }
      return jsonResp({ success: true }, 200, corsHeaders);
    }

    // ─── SYNC ROUTES (/api/sync) ───
    if (pathname === '/api/sync') {
      const auth = await authenticateWorkerRequest(request, env, db);
      if (!auth) return jsonResp({ success: false, status: 'unauthorized', error: 'Authentication required' }, 401, corsHeaders);
      if (auth.user.mustChangePassword) return jsonResp({ success: false, status: 'password_upgrade_required', error: 'Password upgrade required' }, 403, corsHeaders);

      if (request.method === 'GET') {
        const scoped = scopeDataForUser(auth.state, auth.user);
        const hasData = scoped.branches.length > 0 || scoped.staff.length > 0 || scoped.users.length > 0 || Object.keys(scoped.daily).length > 0 || Object.keys(scoped.closedDays || {}).length > 0;
        return jsonResp({
          success: true,
          status: hasData ? 'ok' : 'empty',
          bindingConfigured: true,
          revision: auth.state.revision,
          data: hasData ? scoped : null,
          version: WORKER_VERSION,
          updated_at: auth.state.updated_at || Date.now(),
        }, 200, corsHeaders);
      }

      if (request.method === 'POST') {
        const rl = rateLimiter.check(`sync:${ip}`, 60, 60000);
        if (!rl.allowed) return jsonResp({ success: false, status: 'rate_limited', error: 'Rate limit exceeded' }, 429, { ...corsHeaders, 'Retry-After': String(rl.retryAfterSec) });

        const parsed = await readJsonLimited(request, MAX_BODY_BYTES);
        if (!parsed.ok) return jsonResp({ success: false, status: 'invalid_payload', error: parsed.error }, parsed.status, corsHeaders);

        let incomingPayload = parsed.body?.payload || parsed.body;
        if (typeof incomingPayload === 'string') {
          try { incomingPayload = JSON.parse(incomingPayload); } catch {}
        }

        const result = enforceSyncAndMerge({
          actorUser: auth.user,
          existingState: auth.state,
          incomingPayload,
          baseRevision: parsed.body?.baseRevision,
          forceResolveConflict: Boolean(parsed.body?.forceResolveConflict),
        });

        if (result.status !== 200) {
          return jsonResp({
            success: false,
            status: result.code,
            error: result.error,
            currentRevision: result.currentRevision,
            data: result.serverData,
          }, result.status, corsHeaders);
        }

        const saved = await saveStateToD1(db, result.mergedState);
        return jsonResp({
          success: true,
          status: 'saved',
          bindingConfigured: true,
          revision: saved.revision,
          updated_at: saved.updated_at,
          version: WORKER_VERSION,
          auditRecordsCount: result.mergedState.activityLog.length,
          data: scopeDataForUser(result.mergedState, auth.user),
        }, 200, corsHeaders);
      }

      return jsonResp({ success: false, error: 'Method not allowed' }, 405, corsHeaders);
    }

    return jsonResp({ success: false, error: 'Endpoint not found' }, 404, corsHeaders);
  } catch (err) {
    console.error('[SAMX Worker Error]:', err);
    const statusCode = Number(err?.statusCode) || 500;
    return jsonResp({
      success: false,
      status: err?.code || 'error',
      code: err?.code || undefined,
      error: err?.message || 'Internal server error',
      version: WORKER_VERSION,
    }, statusCode, corsHeaders);
  }
}
