// ================================================================
//  SAMX Cloudflare Worker — worker.js
//  المالك: Smeer.S.A | المطور: SAMX Team
//  © 2026 SAMX - جميع الحقوق محفوظة
//  يدمج تقديم الأصول الثابتة (Static Assets) مع نقاط المصادقة والمزامنة (/api/auth/login, /api/sync, /api/health)
//  إصدار: v25.3.7 — ترقية أمنية شاملة (PBKDF2 + HMAC-SHA256 + RBAC + Strict CORS)
// ================================================================

const WORKER_VERSION = '25.3.7';
const SESSION_TTL_DEFAULT_MS = 24 * 60 * 60 * 1000;
const SESSION_TTL_REMEMBER_MS = 30 * 24 * 60 * 60 * 1000;
const PBKDF2_ITERATIONS = 100000;

function normalizeDigits(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/[\u0660-\u0669]/g, d => '0123456789'['٠١٢٣٤٥٦٧٨٩'.indexOf(d)])
    .replace(/[\u06F0-\u06F9]/g, d => '0123456789'['۰۱۲۳۴۵۶۷۸۹'.indexOf(d)]);
}

function simpleHash(str) {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507);
  h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507);
  h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  const p1 = (h2 >>> 0).toString(16).padStart(8, '0');
  const p2 = (h1 >>> 0).toString(16).padStart(8, '0');
  let extra = '';
  for (let r = 0; r < 3; r++) {
    let x = r * 9973;
    for (let i = 0; i < str.length; i++) x = (Math.imul(x, 31) + str.charCodeAt(i) + r) >>> 0;
    extra += (x >>> 0).toString(16).padStart(8, '0');
  }
  return p1 + p2 + extra;
}

function timingSafeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const maxLen = Math.max(a.length, b.length);
  let mismatch = a.length ^ b.length;
  for (let i = 0; i < maxLen; i++) {
    const ca = i < a.length ? a.charCodeAt(i) : 0;
    const cb = i < b.length ? b.charCodeAt(i) : 0;
    mismatch |= ca ^ cb;
  }
  return mismatch === 0;
}

function bytesToHex(bytes) {
  return Array.from(bytes).map(b => b.toString(16).padStart(2, '0')).join('');
}

function hexToBytes(hex) {
  if (typeof hex !== 'string' || hex.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(hex)) return null;
  const arr = new Uint8Array(hex.length / 2);
  for (let i = 0; i < arr.length; i++) {
    arr[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return arr;
}

function bytesToBase64Url(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(b64u) {
  if (typeof b64u !== 'string' || !b64u) return null;
  try {
    let base64 = b64u.replace(/-/g, '+').replace(/_/g, '/');
    while (base64.length % 4) base64 += '=';
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } catch (e) {
    return null;
  }
}

async function sha256Hex(text) {
  const buf = new TextEncoder().encode(String(text || ''));
  const digest = await globalThis.crypto.subtle.digest('SHA-256', buf);
  return bytesToHex(new Uint8Array(digest));
}

async function derivePBKDF2Hex(plain, saltBytes, iterations = PBKDF2_ITERATIONS) {
  const keyMaterial = await globalThis.crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(String(plain)),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const bits = await globalThis.crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: saltBytes, iterations, hash: 'SHA-256' },
    keyMaterial,
    256
  );
  return bytesToHex(new Uint8Array(bits));
}

async function hashPasswordPBKDF2(plainPassword) {
  const normalized = normalizeDigits(String(plainPassword || '').trim());
  const salt = new Uint8Array(16);
  globalThis.crypto.getRandomValues(salt);
  const hashHex = await derivePBKDF2Hex(normalized, salt, PBKDF2_ITERATIONS);
  return `pbkdf2$${PBKDF2_ITERATIONS}$${bytesToHex(salt)}$${hashHex}`;
}

async function verifyPasswordServer(inputPassword, storedHash) {
  if (!inputPassword || !storedHash) return { ok: false, needsUpgrade: false };
  const p = String(inputPassword).trim();
  const pNorm = normalizeDigits(p);
  if (!pNorm) return { ok: false, needsUpgrade: false };
  const target = String(storedHash).trim();

  if (target.startsWith('pbkdf2$')) {
    const parts = target.split('$');
    if (parts.length !== 4) return { ok: false, needsUpgrade: false };
    const iterations = parseInt(parts[1], 10);
    const saltBytes = hexToBytes(parts[2]);
    const expectedHex = parts[3].toLowerCase();
    if (!Number.isFinite(iterations) || iterations < 1000 || iterations > 1000000 || !saltBytes || !expectedHex) {
      return { ok: false, needsUpgrade: false };
    }
    const derivedNorm = await derivePBKDF2Hex(pNorm, saltBytes, iterations);
    if (timingSafeEqual(derivedNorm, expectedHex)) return { ok: true, needsUpgrade: false };
    if (pNorm !== p) {
      const derivedRaw = await derivePBKDF2Hex(p, saltBytes, iterations);
      if (timingSafeEqual(derivedRaw, expectedHex)) return { ok: true, needsUpgrade: false };
    }
    return { ok: false, needsUpgrade: false };
  }

  // Legacy SHA-256 compatibility (`w_<sha256>` and raw `<sha256>`)
  const hexNorm = await sha256Hex(pNorm);
  if (timingSafeEqual('w_' + hexNorm, target) || timingSafeEqual(hexNorm, target)) {
    return { ok: true, needsUpgrade: true };
  }
  if (pNorm !== p) {
    const hexRaw = await sha256Hex(p);
    if (timingSafeEqual('w_' + hexRaw, target) || timingSafeEqual(hexRaw, target)) {
      return { ok: true, needsUpgrade: true };
    }
  }

  // Legacy simpleHash compatibility (`f_<hash>` and `<hash>`)
  const fNorm = simpleHash(pNorm);
  if (timingSafeEqual('f_' + fNorm, target) || timingSafeEqual(fNorm, target)) {
    return { ok: true, needsUpgrade: true };
  }
  if (pNorm !== p) {
    const fRaw = simpleHash(p);
    if (timingSafeEqual('f_' + fRaw, target) || timingSafeEqual(fRaw, target)) {
      return { ok: true, needsUpgrade: true };
    }
  }

  return { ok: false, needsUpgrade: false };
}

async function getAuthSecret(env, db) {
  if (env && env.AUTH_SECRET && String(env.AUTH_SECRET).trim().length >= 16) {
    return String(env.AUTH_SECRET).trim();
  }
  if (!db) {
    const ephemeral = new Uint8Array(32);
    globalThis.crypto.getRandomValues(ephemeral);
    return bytesToHex(ephemeral);
  }
  await db.prepare('CREATE TABLE IF NOT EXISTS samx_server_meta (key TEXT PRIMARY KEY, value TEXT)').run();
  const row = await db.prepare('SELECT value FROM samx_server_meta WHERE key = ?').bind('auth_secret').first();
  if (row && row.value) return String(row.value);

  const generatedBytes = new Uint8Array(32);
  globalThis.crypto.getRandomValues(generatedBytes);
  const generatedSecret = bytesToHex(generatedBytes);
  await db.prepare('INSERT OR IGNORE INTO samx_server_meta (key, value) VALUES (?, ?)').bind('auth_secret', generatedSecret).run();
  const persisted = await db.prepare('SELECT value FROM samx_server_meta WHERE key = ?').bind('auth_secret').first();
  return (persisted && persisted.value) ? String(persisted.value) : generatedSecret;
}

async function importHmacKey(secret, usage) {
  return globalThis.crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(String(secret)),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    [usage]
  );
}

async function signSessionToken(payload, secret, rememberMe = false) {
  const now = Date.now();
  const ttl = rememberMe ? SESSION_TTL_REMEMBER_MS : SESSION_TTL_DEFAULT_MS;
  const fullPayload = {
    sub: String(payload.sub || payload.id || ''),
    username: String(payload.username || ''),
    role: String(payload.role || 'viewer'),
    branchId: String(payload.branchId || ''),
    iat: now,
    exp: now + ttl,
  };
  const payloadBytes = new TextEncoder().encode(JSON.stringify(fullPayload));
  const payloadB64 = bytesToBase64Url(payloadBytes);
  const key = await importHmacKey(secret, 'sign');
  const sigBuf = await globalThis.crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payloadB64));
  const sigB64 = bytesToBase64Url(new Uint8Array(sigBuf));
  return { token: `${payloadB64}.${sigB64}`, expiresAt: fullPayload.exp };
}

async function verifySessionToken(authHeader, secret) {
  if (typeof authHeader !== 'string' || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  if (!token) return null;
  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0 || dotIdx === token.length - 1 || token.indexOf('.', dotIdx + 1) !== -1) return null;
  const payloadB64 = token.slice(0, dotIdx);
  const sigB64 = token.slice(dotIdx + 1);

  const expectedSigBuf = await globalThis.crypto.subtle.sign(
    'HMAC',
    await importHmacKey(secret, 'sign'),
    new TextEncoder().encode(payloadB64)
  );
  const expectedSigB64 = bytesToBase64Url(new Uint8Array(expectedSigBuf));
  if (!timingSafeEqual(sigB64, expectedSigB64)) return null;

  const payloadBytes = base64UrlToBytes(payloadB64);
  if (!payloadBytes) return null;
  try {
    const parsed = JSON.parse(new TextDecoder().decode(payloadBytes));
    if (!parsed || typeof parsed !== 'object') return null;
    if (typeof parsed.exp !== 'number' || parsed.exp <= Date.now()) return null;
    if (!parsed.sub && !parsed.username) return null;
    return parsed;
  } catch (e) {
    return null;
  }
}

function buildCorsHeaders(request, env) {
  const url = new URL(request.url);
  const reqOrigin = request.headers.get('Origin') || '';
  const extraOrigins = String((env && env.ALLOWED_ORIGINS) || '')
    .split(',')
    .map(s => s.trim())
    .filter(Boolean);

  let allowOrigin = '';
  if (reqOrigin) {
    try {
      const parsedOrigin = new URL(reqOrigin);
      if (
        reqOrigin === url.origin ||
        parsedOrigin.hostname === 'localhost' ||
        parsedOrigin.hostname === '127.0.0.1' ||
        parsedOrigin.hostname === '[::1]' ||
        extraOrigins.includes(reqOrigin)
      ) {
        allowOrigin = reqOrigin;
      }
    } catch (e) {}
  }

  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, Cache-Control, Pragma',
    'Vary': 'Origin',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
    'Pragma': 'no-cache',
    'Expires': '0',
  };
  if (allowOrigin) {
    headers['Access-Control-Allow-Origin'] = allowOrigin;
  }
  return headers;
}

function stripSensitiveUserFields(u) {
  if (!u || typeof u !== 'object') return u;
  const { passwordHash, salt, password, newPassword, ...safeUser } = u;
  return safeUser;
}

function sanitizeUserData(users, userRole, userId = '', username = '') {
  if (!Array.isArray(users)) return [];
  const safeAll = users.filter(Boolean).map(stripSensitiveUserFields);
  if (userRole === 'admin') return safeAll;
  const uid = String(userId || '');
  const uname = normalizeDigits(String(username || '')).trim().toLowerCase();
  return safeAll.filter(u =>
    (uid && String(u.id || '') === uid) ||
    (uname && normalizeDigits(String(u.username || '')).trim().toLowerCase() === uname)
  );
}

function mergeDailyRecords(oldDaily = {}, incomingDaily = {}) {
  const merged = { ...(oldDaily && typeof oldDaily === 'object' ? oldDaily : {}) };
  if (!incomingDaily || typeof incomingDaily !== 'object') return merged;

  Object.entries(incomingDaily).forEach(([key, incRec]) => {
    if (!incRec || typeof incRec !== 'object') return;
    const oldRec = merged[key];
    if (!oldRec || typeof oldRec !== 'object') {
      merged[key] = incRec;
      return;
    }

    const oldUpdatedAt = Number(oldRec.updatedAt) || 0;
    const incUpdatedAt = Number(incRec.updatedAt) || 0;

    if (!oldUpdatedAt || incUpdatedAt >= oldUpdatedAt) {
      merged[key] = { ...oldRec, ...incRec };
    }
  });

  return merged;
}

function mergeClosedDays(oldClosed = {}, incomingClosed = {}, mergedDaily = {}) {
  const merged = {
    ...(oldClosed && typeof oldClosed === 'object' ? oldClosed : {}),
    ...(incomingClosed && typeof incomingClosed === 'object' ? incomingClosed : {}),
  };

  Object.keys(merged).forEach(k => {
    const closedMeta = merged[k];
    const closedAt = Number(closedMeta?.closedAt) || 0;
    let rec = mergedDaily[k];
    if (!rec) {
      const sep = k.includes('|') ? '|' : (k.includes('_') ? '_' : null);
      if (sep) {
        const parts = k.split(sep);
        const a = parts[0];
        const b = parts.slice(1).join(sep);
        rec = mergedDaily[`${a}|${b}`] || mergedDaily[`${b}|${a}`];
      }
    }
    if (rec && rec.isClosed === false) {
      const reopenedAt = Number(rec.reopenedAt) || 0;
      const recClosedAt = Number(rec.closedAt) || 0;
      if (reopenedAt > Math.max(closedAt, recClosedAt)) {
        delete merged[k];
      }
    }
  });

  return merged;
}

function extractBranchFromDailyKey(key, rec) {
  if (rec && typeof rec === 'object' && rec.branchId) return String(rec.branchId).trim();
  if (typeof key !== 'string') return '';
  if (key.includes('|')) {
    const parts = key.split('|');
    return String(parts.slice(1).join('|')).trim();
  }
  return '';
}

function extractBranchFromClosedKey(key) {
  if (typeof key !== 'string') return '';
  const sep = key.includes('|') ? '|' : (key.includes('_') ? '_' : null);
  if (!sep) return '';
  const parts = key.split(sep);
  if (parts.length < 2) return '';
  if (/^\d{4}[\/\-\.]/.test(parts[1]) || /^\d{1,2}[\/\-\.]/.test(parts[1])) {
    return String(parts[0]).trim();
  }
  return String(parts.slice(1).join(sep)).trim();
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    if (url.pathname === '/api/health') {
      return handleHealth(request, env);
    }

    if (url.pathname === '/api/auth/login') {
      return handleAuthLogin(request, env);
    }

    if (url.pathname === '/api/sync') {
      return handleSync(request, env);
    }

    if (url.pathname.startsWith('/api/')) {
      return new Response(JSON.stringify({ success: false, error: 'Endpoint not found' }), {
        status: 404,
        headers: buildCorsHeaders(request, env),
      });
    }

    if (env && env.ASSETS && typeof env.ASSETS.fetch === 'function') {
      return env.ASSETS.fetch(request);
    }

    return new Response('Assets binding unavailable', { status: 500 });
  },
};

async function handleHealth(request, env) {
  const headers = buildCorsHeaders(request, env);
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers });
  }
  if (request.method !== 'GET') {
    return new Response(JSON.stringify({ success: false, error: 'Method not allowed' }), { status: 405, headers });
  }
  return new Response(JSON.stringify({
    success: true,
    ok: true,
    version: WORKER_VERSION,
    bindingConfigured: Boolean(env && env.DB),
  }), { status: 200, headers });
}

async function readCloudState(db) {
  let row = null;
  try {
    row = await db.prepare('SELECT payload, updated_at FROM samx_cloud_state WHERE id = ?').bind('latest').first();
  } catch (e) {
    try {
      row = await db.prepare('SELECT payload, updated_at FROM samx_sync WHERE id = ?').bind('latest').first();
    } catch (e2) {}
  }
  if (!row || !row.payload) return { data: null, updatedAt: null };
  let parsed = row.payload;
  if (typeof parsed === 'string') {
    try { parsed = JSON.parse(parsed); } catch (e) {}
  }
  return {
    data: (parsed && typeof parsed === 'object') ? parsed : null,
    updatedAt: row.updated_at || null,
  };
}

async function writeCloudState(db, payloadObj, updatedAt) {
  await db.prepare(
    "INSERT INTO samx_cloud_state (id, payload, updated_at) VALUES ('latest', ?, ?) ON CONFLICT(id) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at"
  ).bind(JSON.stringify(payloadObj), updatedAt).run();
}

async function handleAuthLogin(request, env) {
  const headers = buildCorsHeaders(request, env);
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers });
  }
  if (request.method !== 'POST') {
    return new Response(JSON.stringify({ success: false, error: 'Method not allowed' }), { status: 405, headers });
  }

  if (!env || !env.DB) {
    return new Response(JSON.stringify({
      success: false,
      status: 'unconfigured',
      bindingConfigured: false,
      error: 'D1 binding (DB) is not configured',
    }), { status: 200, headers });
  }

  const db = env.DB;
  try {
    await db.prepare('CREATE TABLE IF NOT EXISTS samx_cloud_state (id TEXT PRIMARY KEY, payload TEXT, updated_at INTEGER)').run();

    let body;
    try {
      body = await request.json();
    } catch (e) {
      return new Response(JSON.stringify({ success: false, error: 'Invalid JSON body' }), { status: 400, headers });
    }

    const usernameInput = normalizeDigits(String(body?.username || '').trim()).toLowerCase();
    const passwordInput = String(body?.password || '').trim();
    const rememberMe = Boolean(body?.rememberMe);
    if (!usernameInput || !passwordInput) {
      return new Response(JSON.stringify({ success: false, error: 'Invalid credentials' }), { status: 401, headers });
    }

    const state = await readCloudState(db);
    let cloudData = (state.data && typeof state.data === 'object') ? state.data : {};
    let users = Array.isArray(cloudData.users) ? cloudData.users : [];

    // Empty database bootstrap (only via configured env variables — no hardcoded fallback password)
    if (users.length === 0) {
      const bootUser = normalizeDigits(String(env.BOOTSTRAP_ADMIN_USER || '').trim());
      const bootPass = String(env.BOOTSTRAP_ADMIN_PASS || '').trim();
      if (!bootUser || !bootPass) {
        return new Response(JSON.stringify({
          success: false,
          status: 'empty_db',
          bindingConfigured: true,
          error: 'No users configured in cloud database',
        }), { status: 200, headers });
      }
      const bootHash = await hashPasswordPBKDF2(bootPass);
      const adminUser = {
        id: 'u_admin_' + Date.now(),
        username: bootUser,
        passwordHash: bootHash,
        fullName: 'المدير العام',
        role: 'admin',
        branchId: '',
        permissions: {
          enterDailySales: true,
          editTarget: true,
          manageBranches: true,
          manageStaff: true,
          exportReports: true,
          viewFinancialReports: true,
          editPastDays: true,
        },
        passwordUpdatedAt: Date.now(),
      };
      cloudData = { ...cloudData, users: [adminUser] };
      await writeCloudState(db, cloudData, Date.now());
      users = cloudData.users;
    }

    const userIndex = users.findIndex(u =>
      u && normalizeDigits(String(u.username || '').trim()).toLowerCase() === usernameInput
    );
    if (userIndex === -1) {
      return new Response(JSON.stringify({ success: false, error: 'Invalid credentials' }), { status: 401, headers });
    }

    const targetUser = users[userIndex];
    const check = await verifyPasswordServer(passwordInput, targetUser.passwordHash);
    if (!check.ok) {
      return new Response(JSON.stringify({ success: false, error: 'Invalid credentials' }), { status: 401, headers });
    }

    // Silent transparent upgrade from legacy hashes to PBKDF2 + Salt
    if (check.needsUpgrade) {
      const upgradedHash = await hashPasswordPBKDF2(passwordInput);
      const upgradedUser = { ...targetUser, passwordHash: upgradedHash, passwordUpdatedAt: Date.now() };
      delete upgradedUser.salt;
      delete upgradedUser.password;
      const nextUsers = [...users];
      nextUsers[userIndex] = upgradedUser;
      await writeCloudState(db, { ...cloudData, users: nextUsers }, state.updatedAt || Date.now());
    }

    const secret = await getAuthSecret(env, db);
    const { token, expiresAt } = await signSessionToken({
      sub: targetUser.id,
      username: targetUser.username,
      role: targetUser.role || 'viewer',
      branchId: targetUser.branchId || '',
    }, secret, rememberMe);

    return new Response(JSON.stringify({
      success: true,
      token,
      expiresAt,
      user: stripSensitiveUserFields(targetUser),
    }), { status: 200, headers });
  } catch (err) {
    console.error('[Worker Auth Error]:', err);
    return new Response(JSON.stringify({ success: false, error: 'Authentication error' }), { status: 500, headers });
  }
}

async function handleSync(request, env) {
  const headers = buildCorsHeaders(request, env);

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers });
  }

  if (!env || !env.DB) {
    // Reject unauthenticated callers even if D1 isn't configured? Verify header presence or require Bearer auth cleanly
    const authHdr = request.headers.get('Authorization') || '';
    if (!authHdr.startsWith('Bearer ')) {
      return new Response(JSON.stringify({
        success: false,
        status: 'unauthorized',
        error: 'Authentication required',
      }), { status: 401, headers });
    }
    return new Response(
      JSON.stringify({
        success: true,
        status: 'unconfigured',
        data: null,
        bindingConfigured: false,
        version: WORKER_VERSION,
        message: 'D1 binding (DB) is not attached yet in Cloudflare dashboard',
      }),
      { status: 200, headers }
    );
  }

  const db = env.DB;

  try {
    await db.prepare('CREATE TABLE IF NOT EXISTS samx_cloud_state (id TEXT PRIMARY KEY, payload TEXT, updated_at INTEGER)').run();
    const secret = await getAuthSecret(env, db);
    const tokenPayload = await verifySessionToken(request.headers.get('Authorization') || '', secret);
    if (!tokenPayload) {
      return new Response(JSON.stringify({
        success: false,
        status: 'unauthorized',
        error: 'Authentication required',
      }), { status: 401, headers });
    }

    const state = await readCloudState(db);
    const oldData = (state.data && typeof state.data === 'object') ? state.data : {};
    const existingUsers = Array.isArray(oldData.users) ? oldData.users : [];

    // Resolve live role & branch from cloud user list (if users exist in cloud) so role changes/deletions take effect immediately
    let userRole = String(tokenPayload.role || 'viewer').trim().toLowerCase();
    let userId = String(tokenPayload.sub || '');
    let userName = String(tokenPayload.username || '');
    let userBranchId = String(tokenPayload.branchId || '').trim();

    if (existingUsers.length > 0) {
      const liveUser = existingUsers.find(u =>
        u && (
          (userId && String(u.id || '') === userId) ||
          (userName && normalizeDigits(String(u.username || '')).trim().toLowerCase() === normalizeDigits(userName).trim().toLowerCase())
        )
      );
      if (!liveUser) {
        return new Response(JSON.stringify({
          success: false,
          status: 'unauthorized',
          error: 'Authentication required',
        }), { status: 401, headers });
      }
      userRole = String(liveUser.role || 'viewer').trim().toLowerCase();
      userId = String(liveUser.id || userId);
      userName = String(liveUser.username || userName);
      userBranchId = String(liveUser.branchId || '').trim();
    }

    if (request.method === 'POST') {
      if (userRole === 'viewer') {
        return new Response(JSON.stringify({
          success: false,
          status: 'forbidden',
          error: 'Forbidden: Viewer role is read-only',
        }), { status: 403, headers });
      }

      let body;
      try {
        body = await request.json();
      } catch (e) {
        return new Response(JSON.stringify({ success: false, status: 'invalid_payload', error: 'Invalid JSON body' }), {
          status: 400,
          headers,
        });
      }

      if (!body || typeof body !== 'object') {
        return new Response(JSON.stringify({ success: false, status: 'invalid_payload', error: 'Missing payload object' }), {
          status: 400,
          headers,
        });
      }

      let incomingPayload = body.payload || body;
      if (typeof incomingPayload === 'string') {
        try { incomingPayload = JSON.parse(incomingPayload); } catch (e) {}
      }

      if (!incomingPayload || typeof incomingPayload !== 'object') {
        return new Response(JSON.stringify({ success: false, status: 'invalid_payload', error: 'Payload must be a valid JSON object' }), {
          status: 400,
          headers,
        });
      }

      const hasExistingBranches = Array.isArray(oldData.branches) && oldData.branches.length > 0;
      const hasExistingStaff = Array.isArray(oldData.staff) && oldData.staff.length > 0;
      const incomingBranches = Array.isArray(incomingPayload.branches) ? incomingPayload.branches : [];
      const incomingStaff = Array.isArray(incomingPayload.staff) ? incomingPayload.staff : [];

      // أ. حظر المسح الصفري
      if ((hasExistingBranches || hasExistingStaff) && incomingBranches.length === 0 && incomingStaff.length === 0) {
        return new Response(
          JSON.stringify({
            success: false,
            status: 'invalid_payload',
            error: 'Zero-size wipe blocked: incoming payload cannot wipe existing branches and staff',
          }),
          { status: 400, headers }
        );
      }

      // ب. فرض الصلاحيات لغير المسؤول العام
      if (userRole !== 'admin') {
        if (hasExistingBranches && incomingBranches.length < oldData.branches.length) {
          return new Response(
            JSON.stringify({
              success: false,
              status: 'forbidden',
              error: 'Forbidden: Admin role required to delete branches',
            }),
            { status: 403, headers }
          );
        }

        const existingMonthly = oldData.monthlyTargets && typeof oldData.monthlyTargets === 'object' ? Object.keys(oldData.monthlyTargets) : [];
        const incomingMonthly = incomingPayload.monthlyTargets && typeof incomingPayload.monthlyTargets === 'object' ? Object.keys(incomingPayload.monthlyTargets) : [];
        if (existingMonthly.length > 0 && incomingMonthly.length === 0 && incomingPayload.monthlyTargets !== undefined) {
          return new Response(
            JSON.stringify({
              success: false,
              status: 'forbidden',
              error: 'Forbidden: Admin role required to reset monthly targets',
            }),
            { status: 403, headers }
          );
        }

        // منع إعادة فتح يومية مغلقة لغير المسؤول العام
        const oldDaily = (oldData.daily && typeof oldData.daily === 'object') ? oldData.daily : {};
        const incDaily = (incomingPayload.daily && typeof incomingPayload.daily === 'object') ? incomingPayload.daily : {};
        const oldClosed = (oldData.closedDays && typeof oldData.closedDays === 'object') ? oldData.closedDays : {};
        for (const [dk, incRec] of Object.entries(incDaily)) {
          if (!incRec || typeof incRec !== 'object') continue;
          const prevRec = oldDaily[dk];
          const wasClosed = Boolean(prevRec?.isClosed === true || oldClosed[dk]);
          if (wasClosed && incRec.isClosed === false) {
            const incUpd = Number(incRec.updatedAt) || 0;
            const prevUpd = Number(prevRec?.updatedAt) || 0;
            if (incRec.reopenedAt || incUpd >= prevUpd) {
              return new Response(JSON.stringify({
                success: false,
                status: 'forbidden',
                error: 'Forbidden: Admin role required to reopen a closed day',
              }), { status: 403, headers });
            }
          }
        }
      }

      // ج. دمج آمن ومحصن للأصول
      let mergedPayload = { ...incomingPayload };

      if (userRole !== 'admin' && hasExistingBranches) {
        mergedPayload.branches = oldData.branches;
      } else if (incomingBranches.length === 0 && hasExistingBranches) {
        mergedPayload.branches = oldData.branches;
      }

      if (incomingStaff.length === 0 && hasExistingStaff) {
        mergedPayload.staff = oldData.staff;
      }

      // د. حوكمة وحماية حسابات المستخدمين
      if (userRole !== 'admin') {
        mergedPayload.users = existingUsers;
      } else {
        const incomingUsers = Array.isArray(incomingPayload.users) ? incomingPayload.users : [];
        const hasIncomingAdmin = incomingUsers.some(u => u && String(u.role || '').toLowerCase() === 'admin');
        if (incomingUsers.length === 0 || !hasIncomingAdmin) {
          mergedPayload.users = existingUsers;
        } else {
          const existingById = new Map();
          const existingByName = new Map();
          existingUsers.forEach(u => {
            if (!u) return;
            if (u.id) existingById.set(String(u.id), u);
            if (u.username) existingByName.set(normalizeDigits(u.username.trim()).toLowerCase(), u);
          });

          const nextUsers = [];
          const seenUsernames = new Set();
          for (const u of incomingUsers) {
            if (!u || !u.username) continue;
            const uname = normalizeDigits(u.username.trim()).toLowerCase();
            if (seenUsernames.has(uname)) continue;
            seenUsernames.add(uname);

            const existingUser = (u.id && existingById.get(String(u.id))) || existingByName.get(uname) || null;
            const cleanIncoming = { ...u };
            const rawNewPassword = typeof cleanIncoming.newPassword === 'string' ? cleanIncoming.newPassword.trim() : '';
            delete cleanIncoming.newPassword;
            delete cleanIncoming.password;
            delete cleanIncoming.salt;

            let nextHash = existingUser ? existingUser.passwordHash : '';
            if (rawNewPassword) {
              nextHash = await hashPasswordPBKDF2(rawNewPassword);
            } else if (typeof cleanIncoming.passwordHash === 'string' && cleanIncoming.passwordHash.startsWith('pbkdf2$')) {
              nextHash = cleanIncoming.passwordHash;
            } else if (!existingUser && typeof cleanIncoming.passwordHash === 'string' && cleanIncoming.passwordHash) {
              nextHash = cleanIncoming.passwordHash;
            }

            if (existingUser) {
              nextUsers.push({
                ...existingUser,
                ...cleanIncoming,
                passwordHash: nextHash || existingUser.passwordHash,
                ...(rawNewPassword ? { passwordUpdatedAt: Date.now() } : {}),
              });
            } else {
              nextUsers.push({
                ...cleanIncoming,
                passwordHash: nextHash,
                ...(rawNewPassword ? { passwordUpdatedAt: Date.now() } : {}),
              });
            }
          }
          mergedPayload.users = nextUsers;
        }
      }

      // هـ. تقييد تعديل الفروع لمدير الفرع والكاشير + دمج اليوميات والأيام المغلقة والحضور
      const isBranchScoped = (userRole === 'branch_manager' || userRole === 'cashier') && Boolean(userBranchId);

      let scopedIncomingDaily = incomingPayload.daily;
      let scopedIncomingClosed = incomingPayload.closedDays;
      let scopedIncomingAttendance = incomingPayload.attendance;

      if (isBranchScoped) {
        if (incomingPayload.daily && typeof incomingPayload.daily === 'object') {
          scopedIncomingDaily = {};
          Object.entries(incomingPayload.daily).forEach(([k, rec]) => {
            if (extractBranchFromDailyKey(k, rec) === userBranchId) {
              scopedIncomingDaily[k] = rec;
            }
          });
        }
        if (incomingPayload.closedDays && typeof incomingPayload.closedDays === 'object') {
          scopedIncomingClosed = {};
          Object.entries(incomingPayload.closedDays).forEach(([k, val]) => {
            if (extractBranchFromClosedKey(k) === userBranchId) {
              scopedIncomingClosed[k] = val;
            }
          });
        }
        const staffList = Array.isArray(mergedPayload.staff) ? mergedPayload.staff : (Array.isArray(oldData.staff) ? oldData.staff : []);
        const allowedStaffIds = new Set(staffList.filter(s => s && String(s.branchId || '') === userBranchId).map(s => String(s.id)));
        if (incomingPayload.attendance && typeof incomingPayload.attendance === 'object') {
          scopedIncomingAttendance = {};
          Object.entries(incomingPayload.attendance).forEach(([k, val]) => {
            const staffId = k.includes('|') ? k.split('|').slice(1).join('|') : '';
            if (allowedStaffIds.has(staffId)) {
              scopedIncomingAttendance[k] = val;
            }
          });
        }
      }

      mergedPayload.daily = mergeDailyRecords(oldData.daily, scopedIncomingDaily);
      if ((oldData.closedDays && typeof oldData.closedDays === 'object') || (scopedIncomingClosed && typeof scopedIncomingClosed === 'object')) {
        if (userRole !== 'admin') {
          // غير المسؤول لا يمكنه مسح إغلاقات سابقة؛ يضيف الإغلاق فقط
          mergedPayload.closedDays = {
            ...(oldData.closedDays && typeof oldData.closedDays === 'object' ? oldData.closedDays : {}),
            ...(scopedIncomingClosed && typeof scopedIncomingClosed === 'object' ? scopedIncomingClosed : {}),
          };
        } else {
          mergedPayload.closedDays = mergeClosedDays(oldData.closedDays, scopedIncomingClosed, mergedPayload.daily);
        }
      }

      if (userRole === 'admin' || userRole === 'manager') {
        if (oldData.monthlyTargets && typeof oldData.monthlyTargets === 'object') {
          mergedPayload.monthlyTargets = { ...oldData.monthlyTargets, ...(incomingPayload.monthlyTargets || {}) };
        }
        if (oldData.monthlyHeroesTargets && typeof oldData.monthlyHeroesTargets === 'object') {
          mergedPayload.monthlyHeroesTargets = { ...oldData.monthlyHeroesTargets, ...(incomingPayload.monthlyHeroesTargets || {}) };
        }
        if (oldData.monthlyChampionsTargets && typeof oldData.monthlyChampionsTargets === 'object') {
          mergedPayload.monthlyChampionsTargets = { ...oldData.monthlyChampionsTargets, ...(incomingPayload.monthlyChampionsTargets || {}) };
        }
        if (oldData.yoyManualTotals && typeof oldData.yoyManualTotals === 'object') {
          mergedPayload.yoyManualTotals = { ...oldData.yoyManualTotals, ...(incomingPayload.yoyManualTotals || {}) };
        }
      } else {
        // branch_manager & cashier: الحفاظ على التارجت العام وإعدادات الشركة والهوية من السحابة
        if (oldData.monthlyTargets) mergedPayload.monthlyTargets = oldData.monthlyTargets;
        if (oldData.monthlyHeroesTargets) mergedPayload.monthlyHeroesTargets = oldData.monthlyHeroesTargets;
        if (oldData.monthlyChampionsTargets) mergedPayload.monthlyChampionsTargets = oldData.monthlyChampionsTargets;
        if (oldData.yoyManualTotals) mergedPayload.yoyManualTotals = oldData.yoyManualTotals;
        if (oldData.branding) mergedPayload.branding = oldData.branding;
      }

      if (oldData.attendance && typeof oldData.attendance === 'object') {
        mergedPayload.attendance = { ...oldData.attendance, ...(scopedIncomingAttendance || {}) };
      } else if (scopedIncomingAttendance) {
        mergedPayload.attendance = scopedIncomingAttendance;
      }

      // و. دمج تراكمي لسجل التدقيق السحابي
      const existingAudit = Array.isArray(oldData.activityLog) ? oldData.activityLog : [];
      const incomingAudit = Array.isArray(incomingPayload.activityLog) ? incomingPayload.activityLog : [];
      const auditMap = new Map();

      [...incomingAudit, ...existingAudit].forEach(entry => {
        if (!entry) return;
        const key = entry.id || `${entry.timestamp}_${entry.action}`;
        if (!auditMap.has(key)) {
          auditMap.set(key, entry);
        }
      });

      mergedPayload.activityLog = Array.from(auditMap.values())
        .sort((a, b) => (Number(b.timestamp) || 0) - (Number(a.timestamp) || 0))
        .slice(0, 1000);

      const now = Date.now();
      const version = body.version || WORKER_VERSION;
      await writeCloudState(db, mergedPayload, now);

      return new Response(
        JSON.stringify({
          success: true,
          status: 'saved',
          bindingConfigured: true,
          updated_at: now,
          version,
          auditRecordsCount: mergedPayload.activityLog.length,
        }),
        { status: 200, headers }
      );
    }

    if (request.method === 'GET') {
      if (!state.data) {
        return new Response(
          JSON.stringify({
            success: true,
            status: 'empty',
            bindingConfigured: true,
            data: null,
            updated_at: null,
            version: WORKER_VERSION,
            message: 'Database is empty',
          }),
          { status: 200, headers }
        );
      }

      let parsedData = state.data;
      if (parsedData && typeof parsedData === 'object') {
        parsedData = {
          ...parsedData,
          users: Array.isArray(parsedData.users)
            ? sanitizeUserData(parsedData.users, userRole, userId, userName)
            : [],
        };
      }

      return new Response(
        JSON.stringify({
          success: true,
          status: 'ok',
          bindingConfigured: true,
          data: parsedData,
          version: WORKER_VERSION,
          updated_at: state.updatedAt || Date.now(),
        }),
        { status: 200, headers }
      );
    }

    return new Response(JSON.stringify({ success: false, error: 'Method not allowed' }), {
      status: 405,
      headers,
    });
  } catch (err) {
    console.error('[Worker D1 Error]:', err);
    return new Response(
      JSON.stringify({
        success: false,
        status: 'error',
        error: err.message || String(err),
        bindingConfigured: true,
        version: WORKER_VERSION,
      }),
      { status: 500, headers }
    );
  }
}

