import express from 'express';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { webcrypto } from 'node:crypto';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const cryptoApi = (globalThis.crypto && globalThis.crypto.subtle) ? globalThis.crypto : webcrypto;

const app = express();
const PORT = process.env.PORT || 3000;
const SERVER_VERSION = '25.3.7';
const SESSION_TTL_DEFAULT_MS = 24 * 60 * 60 * 1000;
const SESSION_TTL_REMEMBER_MS = 30 * 24 * 60 * 60 * 1000;
const PBKDF2_ITERATIONS = 100000;

const LOCAL_SYNC_FILE = path.join(__dirname, '.samx-local-sync.json');
const LOCAL_AUTH_SECRET_FILE = path.join(__dirname, '.samx-auth-secret');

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
  return Buffer.from(binary, 'binary').toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(b64u) {
  if (typeof b64u !== 'string' || !b64u) return null;
  try {
    let base64 = b64u.replace(/-/g, '+').replace(/_/g, '/');
    while (base64.length % 4) base64 += '=';
    return new Uint8Array(Buffer.from(base64, 'base64'));
  } catch (e) {
    return null;
  }
}

async function sha256Hex(text) {
  const buf = new TextEncoder().encode(String(text || ''));
  const digest = await cryptoApi.subtle.digest('SHA-256', buf);
  return bytesToHex(new Uint8Array(digest));
}

async function derivePBKDF2Hex(plain, saltBytes, iterations = PBKDF2_ITERATIONS) {
  const keyMaterial = await cryptoApi.subtle.importKey(
    'raw',
    new TextEncoder().encode(String(plain)),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const bits = await cryptoApi.subtle.deriveBits(
    { name: 'PBKDF2', salt: saltBytes, iterations, hash: 'SHA-256' },
    keyMaterial,
    256
  );
  return bytesToHex(new Uint8Array(bits));
}

async function hashPasswordPBKDF2(plainPassword) {
  const normalized = normalizeDigits(String(plainPassword || '').trim());
  const salt = new Uint8Array(16);
  cryptoApi.getRandomValues(salt);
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

  // Legacy SHA-256 compatibility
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

  // Legacy simpleHash compatibility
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

function getAuthSecret() {
  if (process.env.AUTH_SECRET && String(process.env.AUTH_SECRET).trim().length >= 16) {
    return String(process.env.AUTH_SECRET).trim();
  }
  try {
    if (fs.existsSync(LOCAL_AUTH_SECRET_FILE)) {
      const existing = fs.readFileSync(LOCAL_AUTH_SECRET_FILE, 'utf-8').trim();
      if (existing.length >= 32) return existing;
    }
  } catch (e) {}

  const bytes = new Uint8Array(32);
  cryptoApi.getRandomValues(bytes);
  const generated = bytesToHex(bytes);
  try {
    fs.writeFileSync(LOCAL_AUTH_SECRET_FILE, generated, { encoding: 'utf-8', mode: 0o600 });
  } catch (e) {}
  return generated;
}

async function importHmacKey(secret, usage) {
  return cryptoApi.subtle.importKey(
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
  const payloadB64 = bytesToBase64Url(new TextEncoder().encode(JSON.stringify(fullPayload)));
  const key = await importHmacKey(secret, 'sign');
  const sigBuf = await cryptoApi.subtle.sign('HMAC', key, new TextEncoder().encode(payloadB64));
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

  const expectedSigBuf = await cryptoApi.subtle.sign(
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

// ================================================================
//  Strict CORS & Standard Security Headers
// ================================================================
app.use((req, res, next) => {
  const reqOrigin = req.headers.origin || '';
  const reqHost = req.headers['x-forwarded-host'] || req.headers.host || '';
  const reqProto = (req.headers['x-forwarded-proto'] || req.protocol || 'http').split(',')[0].trim();
  const selfOrigin = reqHost ? `${reqProto}://${reqHost}` : '';
  const extraOrigins = String(process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map(s => s.trim())
    .filter(Boolean);

  let allowOrigin = '';
  if (reqOrigin) {
    try {
      const parsedOrigin = new URL(reqOrigin);
      if (
        (selfOrigin && reqOrigin === selfOrigin) ||
        parsedOrigin.hostname === 'localhost' ||
        parsedOrigin.hostname === '127.0.0.1' ||
        parsedOrigin.hostname === '[::1]' ||
        extraOrigins.includes(reqOrigin)
      ) {
        allowOrigin = reqOrigin;
      }
    } catch (e) {}
  }

  if (allowOrigin) {
    res.header('Access-Control-Allow-Origin', allowOrigin);
  }
  res.header('Vary', 'Origin');
  res.header('Access-Control-Allow-Headers', 'Content-Type, Authorization, Cache-Control, Pragma');
  res.header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.header('X-Content-Type-Options', 'nosniff');
  res.header('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.header('Content-Security-Policy', "frame-ancestors 'self' https://*.google.com https://*.run.app https://*.aistudio.google.com;");

  if (req.method === 'OPTIONS') {
    return res.sendStatus(204);
  }
  next();
});

// Rewrite subpath static asset requests
app.use((req, res, next) => {
  const libsIdx = req.path.indexOf('/libs/');
  if (libsIdx > 0) {
    const relativePath = req.path.slice(libsIdx);
    const targetFile = path.join(__dirname, relativePath);
    if (fs.existsSync(targetFile)) {
      return res.sendFile(targetFile);
    }
  }

  const baseName = path.basename(req.path);
  const rootFiles = ['app.js', 'db.js', 'styles.css', 'seed-data.js', 'manifest.json', 'samx-logo.svg', 'service-worker.js', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png'];
  if (rootFiles.includes(baseName) && req.path !== '/' + baseName) {
    const targetFile = path.join(__dirname, baseName);
    if (fs.existsSync(targetFile)) {
      return res.sendFile(targetFile);
    }
  }

  next();
});

app.use(express.json({ limit: '20mb' }));

function readLocalStore() {
  if (!fs.existsSync(LOCAL_SYNC_FILE)) return null;
  try {
    return JSON.parse(fs.readFileSync(LOCAL_SYNC_FILE, 'utf-8'));
  } catch (e) {
    return null;
  }
}

function writeLocalStore(payload, version, updatedAt) {
  fs.writeFileSync(LOCAL_SYNC_FILE, JSON.stringify({ payload, version, updated_at: updatedAt }, null, 2), 'utf-8');
}

// ================================================================
//  GET /api/health — Public Safe Health Check
// ================================================================
app.get('/api/health', (req, res) => {
  res.set({
    'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
    'Pragma': 'no-cache',
    'Expires': '0',
  });
  return res.json({
    success: true,
    ok: true,
    version: SERVER_VERSION,
    bindingConfigured: true,
  });
});

// ================================================================
//  POST /api/auth/login — Signed Bearer Authentication + PBKDF2 Upgrade
// ================================================================
app.post('/api/auth/login', async (req, res) => {
  res.set({
    'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
    'Pragma': 'no-cache',
    'Expires': '0',
  });

  try {
    const body = req.body || {};
    const usernameInput = normalizeDigits(String(body.username || '').trim()).toLowerCase();
    const passwordInput = String(body.password || '').trim();
    const rememberMe = Boolean(body.rememberMe);

    if (!usernameInput || !passwordInput) {
      return res.status(401).json({ success: false, error: 'Invalid credentials' });
    }

    let storeContent = readLocalStore() || {};
    let cloudData = (storeContent.payload && typeof storeContent.payload === 'object') ? storeContent.payload : {};
    let users = Array.isArray(cloudData.users) ? cloudData.users : [];

    // Empty database bootstrap (only when BOOTSTRAP_ADMIN_USER & BOOTSTRAP_ADMIN_PASS are set)
    if (users.length === 0) {
      const bootUser = normalizeDigits(String(process.env.BOOTSTRAP_ADMIN_USER || '').trim());
      const bootPass = String(process.env.BOOTSTRAP_ADMIN_PASS || '').trim();
      if (!bootUser || !bootPass) {
        return res.json({
          success: false,
          status: 'empty_db',
          bindingConfigured: true,
          error: 'No users configured in cloud database',
        });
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
      writeLocalStore(cloudData, storeContent.version || SERVER_VERSION, Date.now());
      users = cloudData.users;
    }

    const userIndex = users.findIndex(u =>
      u && normalizeDigits(String(u.username || '').trim()).toLowerCase() === usernameInput
    );
    if (userIndex === -1) {
      return res.status(401).json({ success: false, error: 'Invalid credentials' });
    }

    const targetUser = users[userIndex];
    const check = await verifyPasswordServer(passwordInput, targetUser.passwordHash);
    if (!check.ok) {
      return res.status(401).json({ success: false, error: 'Invalid credentials' });
    }

    if (check.needsUpgrade) {
      const upgradedHash = await hashPasswordPBKDF2(passwordInput);
      const upgradedUser = { ...targetUser, passwordHash: upgradedHash, passwordUpdatedAt: Date.now() };
      delete upgradedUser.salt;
      delete upgradedUser.password;
      const nextUsers = [...users];
      nextUsers[userIndex] = upgradedUser;
      writeLocalStore({ ...cloudData, users: nextUsers }, storeContent.version || SERVER_VERSION, storeContent.updated_at || Date.now());
    }

    const secret = getAuthSecret();
    const { token, expiresAt } = await signSessionToken({
      sub: targetUser.id,
      username: targetUser.username,
      role: targetUser.role || 'viewer',
      branchId: targetUser.branchId || '',
    }, secret, rememberMe);

    return res.json({
      success: true,
      token,
      expiresAt,
      user: stripSensitiveUserFields(targetUser),
    });
  } catch (e) {
    console.error('[SAMX Auth Error]:', e);
    return res.status(500).json({ success: false, error: 'Authentication error' });
  }
});

// Helper middleware for /api/sync Bearer Token Auth
async function authenticateSyncRequest(req, res) {
  const secret = getAuthSecret();
  const tokenPayload = await verifySessionToken(req.headers.authorization || '', secret);
  if (!tokenPayload) {
    res.status(401).json({ success: false, status: 'unauthorized', error: 'Authentication required' });
    return null;
  }

  const content = readLocalStore();
  const existingData = (content && content.payload && typeof content.payload === 'object') ? content.payload : {};
  const existingUsers = Array.isArray(existingData.users) ? existingData.users : [];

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
      res.status(401).json({ success: false, status: 'unauthorized', error: 'Authentication required' });
      return null;
    }
    userRole = String(liveUser.role || 'viewer').trim().toLowerCase();
    userId = String(liveUser.id || userId);
    userName = String(liveUser.username || userName);
    userBranchId = String(liveUser.branchId || '').trim();
  }

  return { content, existingData, existingUsers, userRole, userId, userName, userBranchId };
}

// ================================================================
//  GET /api/sync — Read Cloud State (Bearer Required, No Hashes)
// ================================================================
app.get('/api/sync', async (req, res) => {
  res.set({
    'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
    'Pragma': 'no-cache',
    'Expires': '0',
  });

  try {
    const authCtx = await authenticateSyncRequest(req, res);
    if (!authCtx) return;

    const { content, existingData, userRole, userId, userName } = authCtx;
    if (!content) {
      return res.json({ success: true, status: 'empty', bindingConfigured: true, data: null, updated_at: null, version: SERVER_VERSION });
    }

    const responsePayload = {
      ...existingData,
      users: Array.isArray(existingData.users)
        ? sanitizeUserData(existingData.users, userRole, userId, userName)
        : [],
    };

    return res.json({
      success: true,
      status: 'ok',
      bindingConfigured: true,
      data: responsePayload,
      version: content.version || SERVER_VERSION,
      updated_at: content.updated_at || Date.now(),
    });
  } catch (e) {
    console.error('[SAMX Sync GET Error]:', e);
    return res.status(500).json({ success: false, error: e.message });
  }
});

// ================================================================
//  POST /api/sync — Secure Write, RBAC Enforcement & Branch Scoping
// ================================================================
app.post('/api/sync', async (req, res) => {
  res.set({
    'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
    'Pragma': 'no-cache',
    'Expires': '0',
  });

  try {
    const authCtx = await authenticateSyncRequest(req, res);
    if (!authCtx) return;

    const { existingData, existingUsers, userRole, userBranchId } = authCtx;
    if (userRole === 'viewer') {
      return res.status(403).json({
        success: false,
        status: 'forbidden',
        error: 'Forbidden: Viewer role is read-only',
      });
    }

    const body = req.body;
    if (!body || typeof body !== 'object') {
      return res.status(400).json({ success: false, status: 'invalid_payload', error: 'Invalid or missing payload body' });
    }

    let incomingPayload = body.payload || body;
    if (typeof incomingPayload === 'string') {
      try { incomingPayload = JSON.parse(incomingPayload); } catch (e) {}
    }

    if (!incomingPayload || typeof incomingPayload !== 'object') {
      return res.status(400).json({ success: false, status: 'invalid_payload', error: 'Payload must be a valid JSON object' });
    }

    const hasExistingBranches = Array.isArray(existingData.branches) && existingData.branches.length > 0;
    const hasExistingStaff = Array.isArray(existingData.staff) && existingData.staff.length > 0;
    const incomingBranches = Array.isArray(incomingPayload.branches) ? incomingPayload.branches : [];
    const incomingStaff = Array.isArray(incomingPayload.staff) ? incomingPayload.staff : [];

    // 1. Zero-size wipe prevention
    if ((hasExistingBranches || hasExistingStaff) && incomingBranches.length === 0 && incomingStaff.length === 0) {
      return res.status(400).json({
        success: false,
        status: 'invalid_payload',
        error: 'Zero-size wipe rejected: Cannot overwrite existing cloud dataset with empty branches and staff',
      });
    }

    // 2. Server-side RBAC enforcement for non-admins
    if (userRole !== 'admin') {
      if (hasExistingBranches && incomingBranches.length < existingData.branches.length) {
        return res.status(403).json({
          success: false,
          status: 'forbidden',
          error: 'Forbidden: Admin role required to delete or restructure branches',
        });
      }

      const existingMonthly = existingData.monthlyTargets && typeof existingData.monthlyTargets === 'object' ? Object.keys(existingData.monthlyTargets) : [];
      const incomingMonthly = incomingPayload.monthlyTargets && typeof incomingPayload.monthlyTargets === 'object' ? Object.keys(incomingPayload.monthlyTargets) : [];
      if (existingMonthly.length > 0 && incomingMonthly.length === 0 && incomingPayload.monthlyTargets !== undefined) {
        return res.status(403).json({
          success: false,
          status: 'forbidden',
          error: 'Forbidden: Admin role required to reset company-wide monthly targets',
        });
      }

      // Block reopening closed days by non-admins
      const oldDaily = (existingData.daily && typeof existingData.daily === 'object') ? existingData.daily : {};
      const incDaily = (incomingPayload.daily && typeof incomingPayload.daily === 'object') ? incomingPayload.daily : {};
      const oldClosed = (existingData.closedDays && typeof existingData.closedDays === 'object') ? existingData.closedDays : {};
      for (const [dk, incRec] of Object.entries(incDaily)) {
        if (!incRec || typeof incRec !== 'object') continue;
        const prevRec = oldDaily[dk];
        const wasClosed = Boolean(prevRec?.isClosed === true || oldClosed[dk]);
        if (wasClosed && incRec.isClosed === false) {
          const incUpd = Number(incRec.updatedAt) || 0;
          const prevUpd = Number(prevRec?.updatedAt) || 0;
          if (incRec.reopenedAt || incUpd >= prevUpd) {
            return res.status(403).json({
              success: false,
              status: 'forbidden',
              error: 'Forbidden: Admin role required to reopen a closed day',
            });
          }
        }
      }
    }

    // 3. Merging with safeguards
    let mergedPayload = { ...incomingPayload };

    if (userRole !== 'admin' && hasExistingBranches) {
      mergedPayload.branches = existingData.branches;
    } else if (incomingBranches.length === 0 && hasExistingBranches) {
      mergedPayload.branches = existingData.branches;
    }

    if (incomingStaff.length === 0 && hasExistingStaff) {
      mergedPayload.staff = existingData.staff;
    }

    // User credential governance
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

    // Branch scoping for branch_manager & cashier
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
      const staffList = Array.isArray(mergedPayload.staff) ? mergedPayload.staff : (Array.isArray(existingData.staff) ? existingData.staff : []);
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

    mergedPayload.daily = mergeDailyRecords(existingData.daily, scopedIncomingDaily);
    if ((existingData.closedDays && typeof existingData.closedDays === 'object') || (scopedIncomingClosed && typeof scopedIncomingClosed === 'object')) {
      if (userRole !== 'admin') {
        mergedPayload.closedDays = {
          ...(existingData.closedDays && typeof existingData.closedDays === 'object' ? existingData.closedDays : {}),
          ...(scopedIncomingClosed && typeof scopedIncomingClosed === 'object' ? scopedIncomingClosed : {}),
        };
      } else {
        mergedPayload.closedDays = mergeClosedDays(existingData.closedDays, scopedIncomingClosed, mergedPayload.daily);
      }
    }

    if (userRole === 'admin' || userRole === 'manager') {
      if (existingData.monthlyTargets && typeof existingData.monthlyTargets === 'object') {
        mergedPayload.monthlyTargets = { ...existingData.monthlyTargets, ...(incomingPayload.monthlyTargets || {}) };
      }
      if (existingData.monthlyHeroesTargets && typeof existingData.monthlyHeroesTargets === 'object') {
        mergedPayload.monthlyHeroesTargets = { ...existingData.monthlyHeroesTargets, ...(incomingPayload.monthlyHeroesTargets || {}) };
      }
      if (existingData.monthlyChampionsTargets && typeof existingData.monthlyChampionsTargets === 'object') {
        mergedPayload.monthlyChampionsTargets = { ...existingData.monthlyChampionsTargets, ...(incomingPayload.monthlyChampionsTargets || {}) };
      }
      if (existingData.yoyManualTotals && typeof existingData.yoyManualTotals === 'object') {
        mergedPayload.yoyManualTotals = { ...existingData.yoyManualTotals, ...(incomingPayload.yoyManualTotals || {}) };
      }
    } else {
      if (existingData.monthlyTargets) mergedPayload.monthlyTargets = existingData.monthlyTargets;
      if (existingData.monthlyHeroesTargets) mergedPayload.monthlyHeroesTargets = existingData.monthlyHeroesTargets;
      if (existingData.monthlyChampionsTargets) mergedPayload.monthlyChampionsTargets = existingData.monthlyChampionsTargets;
      if (existingData.yoyManualTotals) mergedPayload.yoyManualTotals = existingData.yoyManualTotals;
      if (existingData.branding) mergedPayload.branding = existingData.branding;
    }

    if (existingData.attendance && typeof existingData.attendance === 'object') {
      mergedPayload.attendance = { ...existingData.attendance, ...(scopedIncomingAttendance || {}) };
    } else if (scopedIncomingAttendance) {
      mergedPayload.attendance = scopedIncomingAttendance;
    }

    // 4. Cumulative Cloud Audit Trail Merge
    const existingAudit = Array.isArray(existingData.activityLog) ? existingData.activityLog : [];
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

    const version = body.version || SERVER_VERSION;
    const now = Date.now();
    writeLocalStore(mergedPayload, version, now);

    return res.json({
      success: true,
      bindingConfigured: true,
      updated_at: now,
      version,
      auditRecordsCount: mergedPayload.activityLog.length,
    });
  } catch (e) {
    console.error('[SAMX Sync POST Error]:', e);
    return res.status(500).json({ success: false, error: e.message });
  }
});

// Enable static file serving
app.use(express.static(__dirname, {
  extensions: ['html', 'js', 'css', 'json', 'svg', 'png', 'ttf', 'woff', 'woff2'],
  index: 'index.html',
}));

// NEVER return index.html for static assets or source maps
app.use((req, res, next) => {
  const ext = path.extname(req.path).toLowerCase();
  const assetExts = ['.js', '.mjs', '.css', '.json', '.map', '.png', '.jpg', '.jpeg', '.svg', '.gif', '.ico', '.ttf', '.woff', '.woff2'];
  if (assetExts.includes(ext) || req.path.startsWith('/libs/')) {
    return res.status(404).type('text/plain').send(`Not found: ${req.path}`);
  }
  next();
});

// SPA Fallback: for HTML page navigation requests only, serve index.html
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`[SAMX Server v${SERVER_VERSION}] Serving SAMX app on http://0.0.0.0:${PORT}`);
});

