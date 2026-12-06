import 'dotenv/config';
import express from 'express';
import path from 'path';
import fs from 'fs';
import { fileURLToPath, pathToFileURL } from 'url';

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

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SERVER_VERSION = '26.0.0';

function getSessionSecret(dataDir) {
  if (process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16) {
    return process.env.SESSION_SECRET;
  }
  const secretFile = path.join(dataDir, '.session-secret');
  try {
    if (fs.existsSync(secretFile)) {
      const existing = fs.readFileSync(secretFile, 'utf8').trim();
      if (existing.length >= 32) return existing;
    }
    fs.mkdirSync(dataDir, { recursive: true });
    const generated = randomBase64Url(48);
    fs.writeFileSync(secretFile, generated, { mode: 0o600 });
    return generated;
  } catch {
    return randomBase64Url(48);
  }
}

export function createSamxApp(options = {}) {
  const app = express();
  app.set('trust proxy', 1);

  const dataDir = options.dataDir || path.join(__dirname, '.samx-data');
  const storeFile = path.join(dataDir, 'samx-store.json');
  const authMetaFile = path.join(dataDir, 'samx-auth.json');
  const legacySyncFile = path.join(__dirname, '.samx-local-sync.json');

  fs.mkdirSync(dataDir, { recursive: true });

  const sessionSecret = options.sessionSecret || getSessionSecret(dataDir);
  const allowedOrigins = parseAllowedOrigins(options.allowedOrigins ?? process.env.ALLOWED_ORIGINS ?? '');
  const rateLimiter = new MemoryRateLimiter();

  // Migrate legacy .samx-local-sync.json out of static web root on startup if found
  if (!options.skipLegacyMigration && fs.existsSync(legacySyncFile) && !fs.existsSync(storeFile)) {
    try {
      const raw = fs.readFileSync(legacySyncFile, 'utf8');
      const parsed = JSON.parse(raw);
      if (parsed && parsed.payload && Array.isArray(parsed.payload.users)) {
        parsed.payload.users = parsed.payload.users.map(u => {
          if (!u) return u;
          const isPbkdf2 = typeof u.passwordHash === 'string' && u.passwordHash.startsWith('pbkdf2_sha256$');
          return {
            ...u,
            hashAlg: isPbkdf2 ? 'pbkdf2' : 'legacy-sha256',
            mustChangePassword: !isPbkdf2,
          };
        });
      }
      if (!parsed.revision) parsed.revision = 1;
      fs.writeFileSync(path.join(dataDir, 'pre-migration-backup.json'), raw, 'utf8');
      fs.writeFileSync(storeFile, JSON.stringify(parsed, null, 2), 'utf8');
      fs.unlinkSync(legacySyncFile);
    } catch (e) {
      console.error('[SAMX Migration Error]:', e);
    }
  }

  function readStore() {
    const emptyState = {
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
    try {
      if (!fs.existsSync(storeFile)) {
        return { version: SERVER_VERSION, revision: 0, updated_at: null, payload: emptyState };
      }
      const raw = JSON.parse(fs.readFileSync(storeFile, 'utf8'));
      const payload = raw.payload && typeof raw.payload === 'object' ? { ...emptyState, ...raw.payload } : { ...emptyState };
      const revision = Number(raw.revision ?? payload.revision ?? (payload.branches.length || payload.users.length ? 1 : 0));
      payload.revision = revision;
      return {
        version: raw.version || SERVER_VERSION,
        revision,
        updated_at: raw.updated_at || payload.updated_at || null,
        payload,
      };
    } catch {
      return { version: SERVER_VERSION, revision: 0, updated_at: null, payload: emptyState };
    }
  }

  function writeStore(payload, version = SERVER_VERSION) {
    const now = Date.now();
    const revision = Number(payload.revision || 1);
    const out = {
      version,
      revision,
      updated_at: now,
      payload: {
        ...payload,
        revision,
        updated_at: now,
      },
    };
    const tmp = `${storeFile}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(out, null, 2), 'utf8');
    fs.renameSync(tmp, storeFile);
    return out;
  }

  function readAuthMeta() {
    const def = { sessions: {}, challenges: {}, webauthnCredentials: {} };
    try {
      if (!fs.existsSync(authMetaFile)) return def;
      const raw = JSON.parse(fs.readFileSync(authMetaFile, 'utf8'));
      const now = Date.now();
      // Prune expired sessions and challenges
      const sessions = {};
      for (const [sid, s] of Object.entries(raw.sessions || {})) {
        if (s && s.exp > now) sessions[sid] = s;
      }
      const challenges = {};
      for (const [cid, c] of Object.entries(raw.challenges || {})) {
        if (c && !c.used && c.expiresAt > now) challenges[cid] = c;
      }
      return {
        sessions,
        challenges,
        webauthnCredentials: raw.webauthnCredentials || {},
      };
    } catch {
      return def;
    }
  }

  function writeAuthMeta(meta) {
    const tmp = `${authMetaFile}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(meta, null, 2), 'utf8');
    fs.renameSync(tmp, authMetaFile);
  }

  async function ensureOwnerEnvBootstrap() {
    const store = readStore();
    const users = store.payload.users || [];
    if (users.length > 0) return store;

    const envUser = cleanSafeText(options.ownerUser ?? process.env.SAMX_OWNER_USER ?? '', 40).toLowerCase();
    const envPass = String(options.ownerPassword ?? process.env.SAMX_OWNER_PASSWORD ?? '');
    const envName = cleanSafeText(options.ownerName ?? process.env.SAMX_OWNER_NAME ?? 'System Owner', 80);

    if (envUser && envPass) {
      const check = validatePasswordComplexity(envPass);
      if (!check.ok) {
        console.warn('[SAMX Bootstrap] SAMX_OWNER_PASSWORD rejected:', check.error);
        return store;
      }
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
      store.payload.users = [owner];
      store.payload.revision = Math.max(1, Number(store.payload.revision || 0));
      return writeStore(store.payload);
    }
    return store;
  }

  function getSelfOrigin(req) {
    const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'http').split(',')[0].trim();
    const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
    return host ? `${proto}://${host}` : '';
  }

  function isRequestSecure(req) {
    const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'http').split(',')[0].trim().toLowerCase();
    return req.secure || proto === 'https';
  }

  function getRpId(req) {
    const host = String(req.headers['x-forwarded-host'] || req.headers.host || 'localhost').split(',')[0].trim();
    return host.replace(/:\d+$/, '').toLowerCase() || 'localhost';
  }

  function getClientIp(req) {
    const fwd = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
    return fwd || req.ip || req.socket?.remoteAddress || 'unknown';
  }

  // Strict CORS + Enterprise Security Headers
  app.use((req, res, next) => {
    const requestOrigin = req.headers.origin;
    const selfOrigin = getSelfOrigin(req);

    if (requestOrigin && !isOriginAllowed(requestOrigin, selfOrigin, allowedOrigins)) {
      if (req.path.startsWith('/api/')) {
        return res.status(403).json({ success: false, error: 'Origin not allowed by CORS policy' });
      }
    }

    const corsHeaders = buildCorsHeaders(requestOrigin, selfOrigin, allowedOrigins);
    for (const [k, v] of Object.entries(corsHeaders)) {
      res.setHeader(k, v);
    }

    res.setHeader('Content-Security-Policy', "frame-ancestors 'self' https://*.google.com https://*.run.app https://*.aistudio.google.com;");
    if (isRequestSecure(req)) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }

    if (req.method === 'OPTIONS') {
      return res.sendStatus(204);
    }
    next();
  });

  // Subpath static rewrites (SPA deep links like /dashboard/app.js -> /app.js)
  app.use((req, res, next) => {
    if (req.path.startsWith('/api/')) return next();

    const libsIdx = req.path.indexOf('/libs/');
    if (libsIdx > 0) {
      const relativePath = path.normalize(req.path.slice(libsIdx));
      if (!relativePath.includes('..') && !relativePath.includes('INVENTORY.md')) {
        const targetFile = path.join(__dirname, relativePath);
        if (fs.existsSync(targetFile) && fs.statSync(targetFile).isFile()) {
          return res.sendFile(targetFile);
        }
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

  // Security Gate: Block sensitive files, dotfiles, server modules, migrations, fixtures, tests, docs from static serving
  const BLOCKED_PREFIXES = ['/.', '/server-core', '/migrations', '/dev-fixtures', '/tests', '/tools', '/backups', '/app', '/public'];
  const BLOCKED_EXACT = new Set([
    '/server.js', '/worker.js', '/package.json', '/package-lock.json', '/bun.lock',
    '/tsconfig.json', '/wrangler.toml', '/wrangler.jsonc', '/metadata.json', '/README.md',
    '/.assetsignore', '/.gitignore', '/.env.example', '/libs/i18n/INVENTORY.md',
  ]);
  app.use((req, res, next) => {
    if (req.path.startsWith('/api/')) return next();
    const normPath = req.path.replace(/\/+/g, '/');
    if (
      BLOCKED_EXACT.has(normPath) ||
      BLOCKED_PREFIXES.some(p => normPath === p || normPath.startsWith(p + '/')) ||
      /\.bak/i.test(normPath)
    ) {
      return res.status(404).type('text/plain').send('Not found');
    }
    next();
  });

  // Bounded JSON parsers
  const authJsonParser = express.json({ limit: '512kb' });
  const syncJsonParser = express.json({ limit: '10mb' });

  function noStore(res) {
    res.set({
      'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
      'Pragma': 'no-cache',
      'Expires': '0',
    });
  }

  async function authenticateRequest(req) {
    const cookies = parseCookies(req.headers.cookie);
    const token = cookies.samx_session;
    if (!token) return null;
    const payload = await verifySessionToken(token, sessionSecret);
    if (!payload) return null;

    const authMeta = readAuthMeta();
    const sessRecord = authMeta.sessions[payload.sid];
    if (!sessRecord || sessRecord.uid !== payload.uid || sessRecord.exp <= Date.now()) {
      return null;
    }

    const store = readStore();
    const user = (store.payload.users || []).find(u => u && u.id === payload.uid);
    if (!user) return null;

    // Ensure tombstoned users cannot retain sessions
    const isDeleted = (store.payload.deletedUsers || []).some(
      d => d.id === user.id || (d.username && d.username.toLowerCase() === String(user.username || '').toLowerCase())
    );
    if (isDeleted) return null;

    return { user, sid: payload.sid, store, authMeta };
  }

  async function createSessionCookieForUser(req, res, user, rememberMe = false) {
    const authMeta = readAuthMeta();
    const sid = 'sess_' + randomBase64Url(18);
    const maxAgeSec = rememberMe ? 30 * 24 * 60 * 60 : 24 * 60 * 60;
    const exp = Date.now() + maxAgeSec * 1000;
    authMeta.sessions[sid] = { uid: user.id, exp, createdAt: Date.now() };
    writeAuthMeta(authMeta);

    const token = await signSessionToken({
      sid,
      uid: user.id,
      role: user.role,
      iat: Date.now(),
      exp,
    }, sessionSecret);

    res.setHeader('Set-Cookie', formatSessionCookie({
      name: 'samx_session',
      value: token,
      maxAgeSec,
      isSecure: isRequestSecure(req),
      sameSite: 'Lax',
    }));
  }

  function appendServerAudit(store, action, details, actor, category = 'security', level = 'info') {
    const logEntry = {
      id: 'log_' + randomBase64Url(8),
      timestamp: Date.now(),
      time: new Date().toLocaleString('en-GB'),
      action: cleanSafeText(action, 160),
      details: cleanSafeText(details, 400),
      user: actor ? (actor.fullName || actor.username) : 'System',
      username: actor ? actor.username : 'system',
      role: actor ? actor.role : '',
      branchId: actor ? (actor.branchId || '') : '',
      category,
      level,
    };
    store.payload.activityLog = [logEntry, ...(store.payload.activityLog || [])].slice(0, 1000);
  }

  // ================================================================
  //  AUTH ROUTES
  // ================================================================

  app.get('/api/auth/session', async (req, res) => {
    noStore(res);
    try {
      const store = await ensureOwnerEnvBootstrap();
      const users = store.payload.users || [];
      const needsSetup = users.length === 0;
      const auth = await authenticateRequest(req);

      if (!auth) {
        return res.json({
          success: true,
          authenticated: false,
          needsSetup,
          mustChangePassword: false,
          user: null,
          bindingConfigured: true,
          revision: store.revision,
        });
      }

      const safeUser = sanitizeUserForClient(auth.user, auth.user.role, auth.user.id);
      return res.json({
        success: true,
        authenticated: true,
        needsSetup: false,
        mustChangePassword: Boolean(auth.user.mustChangePassword),
        user: safeUser,
        usersCount: auth.user.role === 'admin' ? (auth.store.payload.users || []).length : undefined,
        bindingConfigured: true,
        revision: auth.store.revision,
      });
    } catch (e) {
      console.error('[SAMX Session Error]:', e);
      return res.status(500).json({ success: false, error: 'Session inspection failed' });
    }
  });

  app.post('/api/auth/setup', authJsonParser, async (req, res) => {
    noStore(res);
    const ip = getClientIp(req);
    const rl = rateLimiter.check(`setup:${ip}`, 10, 60000);
    if (!rl.allowed) {
      res.setHeader('Retry-After', String(rl.retryAfterSec));
      return res.status(429).json({ success: false, error: 'Too many requests, try again later' });
    }

    try {
      const store = await ensureOwnerEnvBootstrap();
      if ((store.payload.users || []).length > 0) {
        return res.status(409).json({ success: false, error: 'System already initialized' });
      }

      const username = cleanSafeText(req.body?.username || '', 40).toLowerCase();
      const fullName = cleanSafeText(req.body?.fullName || '', 80);
      const password = String(req.body?.password ?? '');
      if (!username || !/^[a-z0-9_.-]{3,32}$/.test(username)) {
        return res.status(400).json({ success: false, error: 'Username must be 3-32 valid characters (a-z, 0-9, _, ., -)' });
      }
      if (!fullName) {
        return res.status(400).json({ success: false, error: 'Full name is required' });
      }
      const pwCheck = validatePasswordComplexity(password);
      if (!pwCheck.ok) {
        return res.status(400).json({ success: false, error: pwCheck.error });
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
      store.payload.users = [owner];
      store.payload.revision = Math.max(1, Number(store.payload.revision || 0) + 1);
      appendServerAudit(store, 'Initial Owner Setup', `Created admin @${username}`, owner, 'security', 'info');
      const saved = writeStore(store.payload);

      await createSessionCookieForUser(req, res, owner, true);
      return res.status(201).json({
        success: true,
        user: sanitizeUserForClient(owner, 'admin', owner.id),
        usersCount: (saved.payload.users || []).length,
        mustChangePassword: false,
        revision: saved.revision,
      });
    } catch (e) {
      console.error('[SAMX Setup Error]:', e);
      return res.status(500).json({ success: false, error: 'Setup failed' });
    }
  });

  app.post('/api/auth/login', authJsonParser, async (req, res) => {
    noStore(res);
    const ip = getClientIp(req);
    const rl = rateLimiter.check(`login:${ip}`, 15, 60000);
    if (!rl.allowed) {
      res.setHeader('Retry-After', String(rl.retryAfterSec));
      return res.status(429).json({ success: false, error: 'Too many login attempts, please wait' });
    }

    try {
      const store = await ensureOwnerEnvBootstrap();
      const username = cleanSafeText(req.body?.username || '', 40).toLowerCase();
      const password = String(req.body?.password ?? '');
      const rememberMe = Boolean(req.body?.rememberMe);

      if (!username || !password) {
        return res.status(400).json({ success: false, error: 'Username and password are required' });
      }

      const user = (store.payload.users || []).find(
        u => u && String(u.username || '').trim().toLowerCase() === username
      );
      if (!user) {
        return res.status(401).json({ success: false, error: 'Invalid username or password' });
      }

      const check = await verifyPassword(password, user);
      if (!check.valid) {
        appendServerAudit(store, 'Failed Login', `Failed login for @${username}`, null, 'security', 'warning');
        writeStore(store.payload);
        return res.status(401).json({ success: false, error: 'Invalid username or password' });
      }

      if (check.needsUpgrade && !user.mustChangePassword) {
        user.mustChangePassword = true;
        writeStore(store.payload);
      }

      await createSessionCookieForUser(req, res, user, rememberMe);
      appendServerAudit(store, 'User Login', `Signed in @${user.username}`, user, 'security', 'info');
      const saved = writeStore(store.payload);

      return res.json({
        success: true,
        user: sanitizeUserForClient(user, user.role, user.id),
        usersCount: user.role === 'admin' ? (saved.payload.users || []).length : undefined,
        mustChangePassword: Boolean(user.mustChangePassword || check.needsUpgrade),
        revision: saved.revision,
      });
    } catch (e) {
      console.error('[SAMX Login Error]:', e);
      return res.status(500).json({ success: false, error: 'Login failed' });
    }
  });

  app.post('/api/auth/rotate-password', authJsonParser, async (req, res) => {
    noStore(res);
    const ip = getClientIp(req);
    const rl = rateLimiter.check(`rotate:${ip}`, 10, 60000);
    if (!rl.allowed) {
      res.setHeader('Retry-After', String(rl.retryAfterSec));
      return res.status(429).json({ success: false, error: 'Too many attempts' });
    }

    try {
      const auth = await authenticateRequest(req);
      if (!auth) {
        return res.status(401).json({ success: false, error: 'Authentication required' });
      }

      const { user, store } = auth;
      const currentPassword = String(req.body?.currentPassword ?? '');
      const newPassword = String(req.body?.newPassword ?? '');

      if (!user.mustChangePassword) {
        const currentOk = await verifyPassword(currentPassword, user);
        if (!currentOk.valid) {
          return res.status(401).json({ success: false, error: 'Current password is incorrect' });
        }
      } else if (currentPassword) {
        const currentOk = await verifyPassword(currentPassword, user);
        if (!currentOk.valid) {
          return res.status(401).json({ success: false, error: 'Current password is incorrect' });
        }
      }

      if (currentPassword && newPassword === currentPassword) {
        return res.status(400).json({ success: false, error: 'New password must differ from current password' });
      }

      const complexity = validatePasswordComplexity(newPassword);
      if (!complexity.ok) {
        return res.status(400).json({ success: false, error: complexity.error });
      }

      const hashed = await hashPasswordPBKDF2(newPassword);
      user.passwordHash = hashed.passwordHash;
      user.salt = hashed.salt;
      user.hashAlg = 'pbkdf2';
      user.mustChangePassword = false;
      user.updatedAt = Date.now();

      store.payload.revision = Number(store.payload.revision || 0) + 1;
      appendServerAudit(store, 'Password Rotated', `Upgraded password hash for @${user.username}`, user, 'security', 'info');
      const saved = writeStore(store.payload);

      return res.json({
        success: true,
        user: sanitizeUserForClient(user, user.role, user.id),
        usersCount: user.role === 'admin' ? (saved.payload.users || []).length : undefined,
        mustChangePassword: false,
        revision: saved.revision,
      });
    } catch (e) {
      console.error('[SAMX Rotate Password Error]:', e);
      return res.status(500).json({ success: false, error: 'Failed to update password' });
    }
  });

  app.post('/api/auth/logout', async (req, res) => {
    noStore(res);
    try {
      const cookies = parseCookies(req.headers.cookie);
      const token = cookies.samx_session;
      if (token) {
        const payload = await verifySessionToken(token, sessionSecret);
        if (payload?.sid) {
          const authMeta = readAuthMeta();
          delete authMeta.sessions[payload.sid];
          writeAuthMeta(authMeta);
        }
      }
      res.setHeader('Set-Cookie', formatSessionCookie({
        name: 'samx_session',
        value: '',
        maxAgeSec: 0,
        isSecure: isRequestSecure(req),
        sameSite: 'Lax',
      }));
      return res.json({ success: true });
    } catch {
      return res.status(500).json({ success: false, error: 'Logout failed' });
    }
  });

  // Admin User Management API (Authoritative Credentials + Tombstones)
  app.get('/api/auth/users', async (req, res) => {
    noStore(res);
    const auth = await authenticateRequest(req);
    if (!auth) return res.status(401).json({ success: false, error: 'Authentication required' });
    if (auth.user.mustChangePassword) return res.status(403).json({ success: false, error: 'Password upgrade required' });
    if (auth.user.role !== 'admin') return res.status(403).json({ success: false, error: 'Admin role required' });

    const safeUsers = sanitizeUsersForClient(auth.store.payload.users || [], 'admin', auth.user.id);
    return res.json({
      success: true,
      users: safeUsers,
      totalCount: safeUsers.length,
      deletedUsers: auth.store.payload.deletedUsers || [],
      revision: auth.store.revision,
    });
  });

  app.post('/api/auth/users', authJsonParser, async (req, res) => {
    noStore(res);
    const auth = await authenticateRequest(req);
    if (!auth) return res.status(401).json({ success: false, error: 'Authentication required' });
    if (auth.user.mustChangePassword) return res.status(403).json({ success: false, error: 'Password upgrade required' });
    if (auth.user.role !== 'admin') return res.status(403).json({ success: false, error: 'Admin role required' });

    const fullName = cleanSafeText(req.body?.fullName || '', 80);
    const username = cleanSafeText(req.body?.username || '', 40).toLowerCase();
    const password = String(req.body?.password ?? '');
    const role = ROLE_PERMISSIONS[req.body?.role] ? req.body.role : 'manager';
    const branchId = cleanSafeText(req.body?.branchId || '', 64);
    const permissions = normalizePermissions(role, req.body?.permissions);

    if (!fullName || !username) {
      return res.status(400).json({ success: false, error: 'Full name and username are required' });
    }
    const pwCheck = validatePasswordComplexity(password);
    if (!pwCheck.ok) {
      return res.status(400).json({ success: false, error: pwCheck.error });
    }

    const users = auth.store.payload.users || [];
    if (users.some(u => String(u.username || '').trim().toLowerCase() === username)) {
      return res.status(409).json({ success: false, error: 'Username already exists' });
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
    users.push(newUser);
    auth.store.payload.users = users;
    // Clear matching username tombstone if admin intentionally re-creates an account
    auth.store.payload.deletedUsers = (auth.store.payload.deletedUsers || []).filter(
      d => String(d.username || '').toLowerCase() !== username
    );
    auth.store.payload.revision = Number(auth.store.payload.revision || 0) + 1;
    appendServerAudit(auth.store, 'Created User', `@${username} (${role})`, auth.user, 'users', 'info');
    const saved = writeStore(auth.store.payload);

    return res.status(201).json({
      success: true,
      user: sanitizeUserForClient(newUser, 'admin', auth.user.id),
      users: sanitizeUsersForClient(saved.payload.users, 'admin', auth.user.id),
      revision: saved.revision,
    });
  });

  app.put('/api/auth/users/:id', authJsonParser, async (req, res) => {
    noStore(res);
    const auth = await authenticateRequest(req);
    if (!auth) return res.status(401).json({ success: false, error: 'Authentication required' });
    if (auth.user.mustChangePassword) return res.status(403).json({ success: false, error: 'Password upgrade required' });
    if (auth.user.role !== 'admin') return res.status(403).json({ success: false, error: 'Admin role required' });

    const targetId = String(req.params.id || '');
    const users = auth.store.payload.users || [];
    const target = users.find(u => u && u.id === targetId);
    if (!target) return res.status(404).json({ success: false, error: 'User not found' });

    const fullName = cleanSafeText(req.body?.fullName ?? target.fullName, 80);
    const username = cleanSafeText(req.body?.username ?? target.username, 40).toLowerCase();
    const role = ROLE_PERMISSIONS[req.body?.role] ? req.body.role : target.role;
    const branchId = req.body?.branchId !== undefined ? cleanSafeText(req.body.branchId, 64) : target.branchId;
    const permissions = normalizePermissions(role, req.body?.permissions ?? target.permissions);

    if (!fullName || !username) {
      return res.status(400).json({ success: false, error: 'Full name and username are required' });
    }
    if (users.some(u => u.id !== targetId && String(u.username || '').trim().toLowerCase() === username)) {
      return res.status(409).json({ success: false, error: 'Username already exists' });
    }
    if (target.role === 'admin' && role !== 'admin') {
      const otherAdmins = users.filter(u => u.role === 'admin' && u.id !== targetId);
      if (otherAdmins.length === 0) {
        return res.status(400).json({ success: false, error: 'Cannot demote the last admin account' });
      }
    }

    if (req.body?.password) {
      const pwCheck = validatePasswordComplexity(String(req.body.password));
      if (!pwCheck.ok) return res.status(400).json({ success: false, error: pwCheck.error });
      const hashed = await hashPasswordPBKDF2(String(req.body.password));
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

    auth.store.payload.revision = Number(auth.store.payload.revision || 0) + 1;
    appendServerAudit(auth.store, 'Updated User', `@${username} (${role})`, auth.user, 'users', 'info');
    const saved = writeStore(auth.store.payload);

    return res.json({
      success: true,
      user: sanitizeUserForClient(target, 'admin', auth.user.id),
      users: sanitizeUsersForClient(saved.payload.users, 'admin', auth.user.id),
      revision: saved.revision,
    });
  });

  app.delete('/api/auth/users/:id', async (req, res) => {
    noStore(res);
    const auth = await authenticateRequest(req);
    if (!auth) return res.status(401).json({ success: false, error: 'Authentication required' });
    if (auth.user.mustChangePassword) return res.status(403).json({ success: false, error: 'Password upgrade required' });
    if (auth.user.role !== 'admin') return res.status(403).json({ success: false, error: 'Admin role required' });

    const targetId = String(req.params.id || '');
    const users = auth.store.payload.users || [];
    const target = users.find(u => u && u.id === targetId);
    if (!target) return res.status(404).json({ success: false, error: 'User not found' });
    if (target.id === auth.user.id) {
      return res.status(400).json({ success: false, error: 'Cannot delete your own active account' });
    }
    if (target.role === 'admin' && users.filter(u => u.role === 'admin' && u.id !== targetId).length === 0) {
      return res.status(400).json({ success: false, error: 'Cannot delete the last admin account' });
    }

    auth.store.payload.users = users.filter(u => u.id !== targetId);
    const deleted = Array.isArray(auth.store.payload.deletedUsers) ? auth.store.payload.deletedUsers : [];
    deleted.push({
      id: target.id,
      username: String(target.username || '').toLowerCase(),
      deletedBy: auth.user.username,
      deletedAt: Date.now(),
    });
    auth.store.payload.deletedUsers = deleted.slice(-500);
    auth.store.payload.revision = Number(auth.store.payload.revision || 0) + 1;
    appendServerAudit(auth.store, 'Deleted User', `@${target.username}`, auth.user, 'users', 'warning');
    const saved = writeStore(auth.store.payload);

    // Revoke active sessions & passkeys for deleted user
    const authMeta = readAuthMeta();
    for (const [sid, s] of Object.entries(authMeta.sessions)) {
      if (s && s.uid === targetId) delete authMeta.sessions[sid];
    }
    for (const [cid, c] of Object.entries(authMeta.webauthnCredentials)) {
      if (c && c.userId === targetId) delete authMeta.webauthnCredentials[cid];
    }
    writeAuthMeta(authMeta);

    return res.json({
      success: true,
      users: sanitizeUsersForClient(saved.payload.users, 'admin', auth.user.id),
      deletedUsers: saved.payload.deletedUsers,
      revision: saved.revision,
    });
  });

  // ================================================================
  //  WEBAUTHN SERVER-VERIFIED PASSKEY ROUTES
  // ================================================================

  app.post('/api/auth/webauthn/register-options', authJsonParser, async (req, res) => {
    noStore(res);
    const auth = await authenticateRequest(req);
    if (!auth) return res.status(401).json({ success: false, error: 'Authentication required' });
    if (auth.user.mustChangePassword) return res.status(403).json({ success: false, error: 'Password upgrade required' });

    const rpId = getRpId(req);
    const origin = getSelfOrigin(req);
    const challenge = randomBase64Url(32);
    const cid = 'ch_' + randomBase64Url(12);
    const authMeta = readAuthMeta();
    authMeta.challenges[cid] = {
      challenge,
      kind: 'register',
      userId: auth.user.id,
      rpId,
      origin,
      expiresAt: Date.now() + 5 * 60 * 1000,
      used: false,
    };
    writeAuthMeta(authMeta);

    const existingCreds = Object.values(authMeta.webauthnCredentials || {})
      .filter(c => c && c.userId === auth.user.id && c.rpId === rpId)
      .map(c => ({ id: c.credentialId, type: 'public-key' }));

    return res.json({
      success: true,
      challengeId: cid,
      options: {
        challenge,
        rp: { name: 'SAMX Sales System', id: rpId },
        user: {
          id: auth.user.id,
          name: auth.user.username,
          displayName: auth.user.fullName || auth.user.username,
        },
        pubKeyCredParams: [
          { type: 'public-key', alg: -7 },
          { type: 'public-key', alg: -257 },
        ],
        excludeCredentials: existingCreds,
        authenticatorSelection: {
          userVerification: 'required',
          residentKey: 'preferred',
        },
        timeout: 60000,
        attestation: 'none',
      },
    });
  });

  app.post('/api/auth/webauthn/register-verify', authJsonParser, async (req, res) => {
    noStore(res);
    const auth = await authenticateRequest(req);
    if (!auth) return res.status(401).json({ success: false, error: 'Authentication required' });
    if (auth.user.mustChangePassword) return res.status(403).json({ success: false, error: 'Password upgrade required' });

    try {
      const { challengeId, credential, deviceLabel } = req.body || {};
      const authMeta = readAuthMeta();
      const ch = authMeta.challenges[String(challengeId || '')];
      if (!ch || ch.used || ch.kind !== 'register' || ch.userId !== auth.user.id || ch.expiresAt <= Date.now()) {
        return res.status(400).json({ success: false, error: 'WebAuthn registration challenge expired or invalid' });
      }
      ch.used = true;
      delete authMeta.challenges[String(challengeId)];
      writeAuthMeta(authMeta);

      const rpId = ch.rpId || getRpId(req);
      const expectedOrigins = Array.from(new Set([ch.origin, getSelfOrigin(req), ...allowedOrigins].filter(Boolean)));
      const verified = await verifyRegistrationResponse({
        credential,
        expectedChallenge: ch.challenge,
        expectedOrigins,
        expectedRpId: rpId,
      });

      const latestMeta = readAuthMeta();
      latestMeta.webauthnCredentials[verified.credentialId] = {
        credentialId: verified.credentialId,
        userId: auth.user.id,
        rpId: verified.rpId,
        publicKeyJwk: verified.publicKeyJwk,
        alg: verified.alg,
        counter: verified.counter,
        transports: Array.isArray(credential?.transports) ? credential.transports : [],
        deviceLabel: cleanSafeText(deviceLabel || 'Personal Passkey', 80),
        createdAt: Date.now(),
        lastUsedAt: Date.now(),
      };
      writeAuthMeta(latestMeta);

      appendServerAudit(auth.store, 'Passkey Enrolled', `Bound WebAuthn credential for @${auth.user.username}`, auth.user, 'security', 'info');
      writeStore(auth.store.payload);

      return res.json({
        success: true,
        credentialId: verified.credentialId,
        username: auth.user.username,
        userName: auth.user.fullName,
      });
    } catch (e) {
      return res.status(400).json({ success: false, error: e.message || 'WebAuthn registration verification failed' });
    }
  });

  app.post('/api/auth/webauthn/login-options', authJsonParser, async (req, res) => {
    noStore(res);
    const ip = getClientIp(req);
    const rl = rateLimiter.check(`webauthn_opts:${ip}`, 20, 60000);
    if (!rl.allowed) {
      res.setHeader('Retry-After', String(rl.retryAfterSec));
      return res.status(429).json({ success: false, error: 'Too many requests' });
    }

    const rpId = getRpId(req);
    const origin = getSelfOrigin(req);
    const challenge = randomBase64Url(32);
    const cid = 'ch_' + randomBase64Url(12);
    const authMeta = readAuthMeta();

    const requestedCredId = String(req.body?.credentialId || '').trim();
    const requestedUsername = String(req.body?.username || '').trim().toLowerCase();
    const store = readStore();

    let allowCredentials = [];
    if (requestedCredId && authMeta.webauthnCredentials[requestedCredId]) {
      allowCredentials = [{ id: requestedCredId, type: 'public-key' }];
    } else if (requestedUsername) {
      const targetUser = (store.payload.users || []).find(u => String(u.username || '').toLowerCase() === requestedUsername);
      if (targetUser) {
        allowCredentials = Object.values(authMeta.webauthnCredentials || {})
          .filter(c => c && c.userId === targetUser.id && c.rpId === rpId)
          .map(c => ({ id: c.credentialId, type: 'public-key' }));
      }
    }

    authMeta.challenges[cid] = {
      challenge,
      kind: 'login',
      userId: '',
      rpId,
      origin,
      expiresAt: Date.now() + 5 * 60 * 1000,
      used: false,
    };
    writeAuthMeta(authMeta);

    return res.json({
      success: true,
      challengeId: cid,
      options: {
        challenge,
        rpId,
        allowCredentials,
        userVerification: 'required',
        timeout: 60000,
      },
    });
  });

  app.post('/api/auth/webauthn/login-verify', authJsonParser, async (req, res) => {
    noStore(res);
    const ip = getClientIp(req);
    const rl = rateLimiter.check(`webauthn_login:${ip}`, 15, 60000);
    if (!rl.allowed) {
      res.setHeader('Retry-After', String(rl.retryAfterSec));
      return res.status(429).json({ success: false, error: 'Too many biometric login attempts' });
    }

    try {
      const { challengeId, assertion, rememberMe } = req.body || {};
      const authMeta = readAuthMeta();
      const ch = authMeta.challenges[String(challengeId || '')];
      if (!ch || ch.used || ch.kind !== 'login' || ch.expiresAt <= Date.now()) {
        return res.status(400).json({ success: false, error: 'WebAuthn challenge expired or already used' });
      }
      ch.used = true;
      delete authMeta.challenges[String(challengeId)];
      writeAuthMeta(authMeta);

      const credId = String(assertion?.id || assertion?.rawId || '');
      const credRecord = authMeta.webauthnCredentials[credId];
      if (!credRecord) {
        return res.status(401).json({ success: false, error: 'Passkey is not registered on server' });
      }

      const store = readStore();
      const user = (store.payload.users || []).find(u => u && u.id === credRecord.userId);
      if (!user) {
        return res.status(401).json({ success: false, error: 'Passkey owner account not found' });
      }

      const rpId = ch.rpId || getRpId(req);
      const expectedOrigins = Array.from(new Set([ch.origin, getSelfOrigin(req), ...allowedOrigins].filter(Boolean)));
      const result = await verifyAssertionResponse({
        assertion,
        credentialRecord: credRecord,
        expectedChallenge: ch.challenge,
        expectedOrigins,
        expectedRpId: rpId,
      });

      const latestMeta = readAuthMeta();
      if (latestMeta.webauthnCredentials[credId]) {
        latestMeta.webauthnCredentials[credId].counter = result.newCounter;
        latestMeta.webauthnCredentials[credId].lastUsedAt = Date.now();
        writeAuthMeta(latestMeta);
      }

      await createSessionCookieForUser(req, res, user, rememberMe !== false);
      appendServerAudit(store, 'Passkey Sign-In', `Verified WebAuthn login for @${user.username}`, user, 'security', 'info');
      const saved = writeStore(store.payload);

      return res.json({
        success: true,
        user: sanitizeUserForClient(user, user.role, user.id),
        usersCount: user.role === 'admin' ? (saved.payload.users || []).length : undefined,
        mustChangePassword: Boolean(user.mustChangePassword),
        revision: saved.revision,
      });
    } catch (e) {
      return res.status(401).json({ success: false, error: e.message || 'Biometric verification failed' });
    }
  });

  app.post('/api/auth/webauthn/unlink', authJsonParser, async (req, res) => {
    noStore(res);
    const auth = await authenticateRequest(req);
    if (!auth) return res.status(401).json({ success: false, error: 'Authentication required' });

    const credId = String(req.body?.credentialId || '').trim();
    const authMeta = readAuthMeta();
    if (credId && authMeta.webauthnCredentials[credId]) {
      if (authMeta.webauthnCredentials[credId].userId === auth.user.id || auth.user.role === 'admin') {
        delete authMeta.webauthnCredentials[credId];
      }
    } else {
      for (const [cid, c] of Object.entries(authMeta.webauthnCredentials)) {
        if (c && c.userId === auth.user.id) delete authMeta.webauthnCredentials[cid];
      }
    }
    writeAuthMeta(authMeta);
    appendServerAudit(auth.store, 'Passkey Removed', `Unlinked WebAuthn credential for @${auth.user.username}`, auth.user, 'security', 'info');
    writeStore(auth.store.payload);
    return res.json({ success: true });
  });

  // ================================================================
  //  SYNC ROUTES (Authenticated + RBAC + Branch Scoped + Revisioned)
  // ================================================================

  app.get('/api/sync', async (req, res) => {
    noStore(res);
    const auth = await authenticateRequest(req);
    if (!auth) {
      return res.status(401).json({ success: false, status: 'unauthorized', error: 'Authentication required' });
    }
    if (auth.user.mustChangePassword) {
      return res.status(403).json({ success: false, status: 'password_upgrade_required', error: 'Password upgrade required' });
    }

    try {
      const store = auth.store;
      const scoped = scopeDataForUser(store.payload, auth.user);
      const hasData = scoped.branches.length > 0 || scoped.staff.length > 0 || scoped.users.length > 0 || Object.keys(scoped.daily).length > 0 || Object.keys(scoped.closedDays || {}).length > 0;

      return res.json({
        success: true,
        status: hasData ? 'ok' : 'empty',
        bindingConfigured: true,
        revision: store.revision,
        data: hasData ? scoped : null,
        version: store.version || SERVER_VERSION,
        updated_at: store.updated_at || Date.now(),
      });
    } catch (e) {
      console.error('[SAMX Sync GET Error]:', e);
      return res.status(500).json({ success: false, status: 'error', error: 'Sync read failed' });
    }
  });

  app.post('/api/sync', syncJsonParser, async (req, res) => {
    noStore(res);
    const ip = getClientIp(req);
    const rl = rateLimiter.check(`sync:${ip}`, 60, 60000);
    if (!rl.allowed) {
      res.setHeader('Retry-After', String(rl.retryAfterSec));
      return res.status(429).json({ success: false, status: 'rate_limited', error: 'Sync rate limit exceeded' });
    }

    const auth = await authenticateRequest(req);
    if (!auth) {
      return res.status(401).json({ success: false, status: 'unauthorized', error: 'Authentication required' });
    }
    if (auth.user.mustChangePassword) {
      return res.status(403).json({ success: false, status: 'password_upgrade_required', error: 'Password upgrade required' });
    }

    try {
      const body = req.body;
      if (!body || typeof body !== 'object') {
        return res.status(400).json({ success: false, status: 'invalid_payload', error: 'Invalid or missing payload body' });
      }
      let incomingPayload = body.payload || body;
      if (typeof incomingPayload === 'string') {
        try { incomingPayload = JSON.parse(incomingPayload); } catch {}
      }

      const result = enforceSyncAndMerge({
        actorUser: auth.user,
        existingState: auth.store.payload,
        incomingPayload,
        baseRevision: body.baseRevision,
        forceResolveConflict: Boolean(body.forceResolveConflict),
      });

      if (result.status !== 200) {
        return res.status(result.status).json({
          success: false,
          status: result.code,
          error: result.error,
          currentRevision: result.currentRevision,
          data: result.serverData,
        });
      }

      const saved = writeStore(result.mergedState, body.version || SERVER_VERSION);
      return res.json({
        success: true,
        status: 'saved',
        bindingConfigured: true,
        revision: saved.revision,
        updated_at: saved.updated_at,
        version: saved.version,
        auditRecordsCount: saved.payload.activityLog.length,
        data: scopeDataForUser(saved.payload, auth.user),
      });
    } catch (e) {
      console.error('[SAMX Sync POST Error]:', e);
      return res.status(500).json({ success: false, status: 'error', error: 'Sync write failed' });
    }
  });

  // Static files (never serve dotfiles or unknown assets as HTML)
  app.use(express.static(__dirname, {
    dotfiles: 'deny',
    extensions: ['html', 'js', 'css', 'json', 'svg', 'png', 'ttf', 'woff', 'woff2'],
    index: 'index.html',
  }));

  app.use((req, res, next) => {
    const ext = path.extname(req.path).toLowerCase();
    const assetExts = ['.js', '.mjs', '.css', '.json', '.map', '.png', '.jpg', '.jpeg', '.svg', '.gif', '.ico', '.ttf', '.woff', '.woff2'];
    if (assetExts.includes(ext) || req.path.startsWith('/libs/')) {
      return res.status(404).type('text/plain').send(`Not found: ${req.path}`);
    }
    next();
  });

  app.get('*', (req, res) => {
    res.sendFile(path.join(__dirname, 'index.html'));
  });

  return app;
}

// Start server when launched directly (`node server.js`)
const isMainModule = process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;
if (isMainModule) {
  const PORT = Number(process.env.PORT || 3000);
  const app = createSamxApp();
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[SAMX Server v${SERVER_VERSION}] Listening on http://0.0.0.0:${PORT}`);
  });
}
