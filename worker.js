// ================================================================
//  SAMX Cloudflare Worker — worker.js
//  المالك: Smeer.S.A | المطور: SAMX Team
//  © 2026 SAMX - جميع الحقوق محفوظة
//  يدمج تقديم الأصول الثابتة (Static Assets) مع نقاط المصادقة والمزامنة وتصدير الصور والاستيراد الذكي (/api/auth/login, /api/auth/refresh, /api/sync, /api/health, /api/export-image, /api/pos-ocr)
//  إصدار: v25.7.0 — ذكاء إحصائي فوري للمقارنة السنوية، ملاحظات تشغيلية متزامنة، وتقرير تنفيذي للمدراء
// ================================================================

const WORKER_VERSION = '25.7.0';
const MAX_POS_OCR_BASE64_CHARS = 4000000;
const POS_OCR_ALLOWED_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_EXPORT_IMAGE_DATA_CHARS = 4500000;
const MAX_EXPORT_REQUEST_CHARS = 7000000;
const SESSION_TTL_DEFAULT_MS = 24 * 60 * 60 * 1000;
const SESSION_TTL_REMEMBER_MS = 30 * 24 * 60 * 60 * 1000;
const PBKDF2_ITERATIONS = 100000;
const PART_KEY_USERS = 'users';
const PART_KEY_CORE = 'core';
const PART_KEY_BRANDING = 'branding';
const MAX_AUDIT_RECORDS = 1000;
const AUDIT_CHUNK_SIZE = 250;
const MAX_PARTITION_BYTES = 950000;
const D1_BATCH_LIMIT = 40;
const TEXT_ENCODER = new TextEncoder();

function normalizeDigits(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/[\u0660-\u0669]/g, d => '0123456789'['٠١٢٣٤٥٦٧٨٩'.indexOf(d)])
    .replace(/[\u06F0-\u06F9]/g, d => '0123456789'['۰۱۲۳۴۵۶۷۸۹'.indexOf(d)]);
}

function normalizeDateStr(val) {
  if (val === null || val === undefined || val === '') return null;
  const str = normalizeDigits(val).trim();
  if (!str) return null;
  const ymd = str.match(/^(\d{4})[\/\-\.](\d{1,2})[\/\-\.](\d{1,2})/);
  if (ymd) {
    const y = Number(ymd[1]);
    const m = Number(ymd[2]);
    const d = Number(ymd[3]);
    if (y >= 2000 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
  }
  const dmy = str.match(/^(\d{1,2})[\/\-\.](\d{1,2})[\/\-\.](\d{2,4})/);
  if (dmy) {
    const a = Number(dmy[1]);
    const b = Number(dmy[2]);
    let y = Number(dmy[3].length === 2 ? ('20' + dmy[3]) : dmy[3]);
    let day = a;
    let month = b;
    if (b > 12 && a <= 12) { day = b; month = a; }
    if (y >= 2000 && y <= 2100 && month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${y}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }
  return null;
}

function parseDailyKey(key) {
  if (typeof key !== 'string') return null;
  const raw = key.trim();
  if (!raw) return null;
  const clean = normalizeDigits(raw);

  const patterns = [
    { re: /^(\d{4}-\d{2}-\d{2})\|(.+)$/, dateIdx: 1, branchIdx: 2 },
    { re: /^(.+)\|(\d{4}-\d{2}-\d{2})$/, dateIdx: 2, branchIdx: 1 },
    { re: /^(\d{4}-\d{2}-\d{2})_(.+)$/, dateIdx: 1, branchIdx: 2 },
    { re: /^(.+)_(\d{4}-\d{2}-\d{2})$/, dateIdx: 2, branchIdx: 1 },
  ];

  for (const { re, dateIdx, branchIdx } of patterns) {
    const m = clean.match(re);
    if (m) {
      const mOrig = raw.match(re);
      const normDate = normalizeDateStr(m[dateIdx]);
      const branchId = String((mOrig ? mOrig[branchIdx] : m[branchIdx]) || '').trim();
      if (normDate && branchId) {
        return { date: normDate, branchId, canonicalKey: `${normDate}|${branchId}` };
      }
    }
  }

  // Fallback for non-zero-padded or slash dates separated by '|' (never using split('_'))
  if (raw.includes('|')) {
    const firstSep = raw.indexOf('|');
    const lastSep = raw.lastIndexOf('|');
    const candidates = [
      [raw.slice(0, firstSep), raw.slice(firstSep + 1)],
      [raw.slice(lastSep + 1), raw.slice(0, lastSep)],
    ];
    for (const [dPart, bPart] of candidates) {
      const normDate = normalizeDateStr(dPart);
      const branchId = String(bPart || '').trim();
      if (normDate && branchId) {
        return { date: normDate, branchId, canonicalKey: `${normDate}|${branchId}` };
      }
    }
  }

  return null;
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
    rememberMe: Boolean(rememberMe),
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

function scoreDailyRecordRichness(rec) {
  if (!rec || typeof rec !== 'object') return 0;
  const staffCount = (rec.staffData && typeof rec.staffData === 'object') ? Object.keys(rec.staffData).length : 0;
  return (
    staffCount * 10 +
    (Number(rec.invoices) > 0 ? 5 : 0) +
    (Number(rec.pieces) > 0 ? 5 : 0) +
    (Number(rec.baseTarget) > 0 ? 2 : 0) +
    (Number(rec.externalReturn) < 0 ? 3 : 0) +
    (rec.isClosed === true ? 3 : 0)
  );
}

function getDailySalesSum(rec) {
  if (!rec || typeof rec !== 'object') return 0;
  let total = 0;
  if (rec.staffData && typeof rec.staffData === 'object') {
    for (const s of Object.values(rec.staffData)) {
      total += Number(s?.sales) || 0;
    }
  }
  total += Number(rec.manualExtra) || 0;
  if (total === 0 && Number(rec.sales) > 0) total = Number(rec.sales);
  const extRet = Number(rec.externalReturn) || 0;
  if (extRet < 0) total += extRet;
  return total;
}

function getEffectiveDailyTimestamp(rec) {
  if (!rec || typeof rec !== 'object') return 0;
  return Math.max(
    Number(rec.updatedAt) || 0,
    Number(rec.closedAt) || 0,
    Number(rec.reopenedAt) || 0
  );
}

function isPlaceholderDailyRecord(rec) {
  if (!rec || typeof rec !== 'object') return true;
  if (rec.isClosed === true || Number(rec.closedAt) > 0 || Number(rec.reopenedAt) > 0) return false;
  if (getDailySalesSum(rec) > 0) return false;
  if ((Number(rec.externalReturn) || 0) < 0) return false;
  if (Number(rec.invoices) > 0 || Number(rec.pieces) > 0) return false;
  return true;
}

function mergeTwoDailyRecords(existingRec, incomingRec, incomingPreferred = false) {
  if (!existingRec || typeof existingRec !== 'object') return incomingRec;
  if (!incomingRec || typeof incomingRec !== 'object') return existingRec;

  const oldTs = getEffectiveDailyTimestamp(existingRec);
  const incTs = getEffectiveDailyTimestamp(incomingRec);
  const oldIsPlaceholder = isPlaceholderDailyRecord(existingRec);
  const incIsPlaceholder = isPlaceholderDailyRecord(incomingRec);
  let base = existingRec;
  let top = incomingRec;

  // Never let an empty auto-distributed placeholder overwrite real sales or close/reopen state
  if (oldIsPlaceholder && !incIsPlaceholder) {
    base = existingRec;
    top = incomingRec;
  } else if (incIsPlaceholder && !oldIsPlaceholder) {
    base = incomingRec;
    top = existingRec;
  } else if (oldTs !== incTs) {
    if (incTs > oldTs) {
      base = existingRec;
      top = incomingRec;
    } else {
      base = incomingRec;
      top = existingRec;
    }
  } else {
    const oldScore = scoreDailyRecordRichness(existingRec);
    const incScore = scoreDailyRecordRichness(incomingRec);
    if (incScore > oldScore || (incScore === oldScore && incomingPreferred)) {
      base = existingRec;
      top = incomingRec;
    } else {
      base = incomingRec;
      top = existingRec;
    }
  }

  const merged = { ...base, ...top };
  const baseStaff = (base.staffData && typeof base.staffData === 'object') ? base.staffData : {};
  const topStaff = (top.staffData && typeof top.staffData === 'object') ? top.staffData : {};
  const mergedStaff = { ...baseStaff };
  Object.entries(topStaff).forEach(([sId, tVal]) => {
    if (!tVal || typeof tVal !== 'object') return;
    const bVal = mergedStaff[sId];
    if (!bVal) {
      mergedStaff[sId] = { ...tVal };
    } else {
      mergedStaff[sId] = {
        ...bVal,
        ...tVal,
        sales: Number(tVal.sales) > 0 ? Number(tVal.sales) : (Number(bVal.sales) || 0),
        target: Number(tVal.target) > 0 ? Number(tVal.target) : (Number(bVal.target) || 0),
      };
    }
  });
  merged.staffData = mergedStaff;
  if (!(Number(top.invoices) > 0) && Number(base.invoices) > 0 && (oldTs === incTs || top === incomingRec && incIsPlaceholder)) {
    merged.invoices = Number(base.invoices);
  }
  if (!(Number(top.pieces) > 0) && Number(base.pieces) > 0 && (oldTs === incTs || top === incomingRec && incIsPlaceholder)) {
    merged.pieces = Number(base.pieces);
  }
  if (!(Number(merged.baseTarget) > 0) && Number(base.baseTarget) > 0) merged.baseTarget = Number(base.baseTarget);
  if (!(Number(merged.heroesTarget) > 0) && Number(base.heroesTarget) > 0) merged.heroesTarget = Number(base.heroesTarget);
  if (!(Number(merged.championsTarget) > 0) && Number(base.championsTarget) > 0) merged.championsTarget = Number(base.championsTarget);

  // Preserve consistent close/reopen metadata by comparing closedAt vs reopenedAt
  const closedAtMax = Math.max(Number(base.closedAt) || 0, Number(top.closedAt) || 0);
  const reopenedAtMax = Math.max(Number(base.reopenedAt) || 0, Number(top.reopenedAt) || 0);
  if (top.isClosed === true && closedAtMax >= reopenedAtMax) {
    merged.isClosed = true;
    if (closedAtMax > 0) merged.closedAt = closedAtMax;
  } else if (base.isClosed === true && top.isClosed !== false && closedAtMax >= reopenedAtMax) {
    merged.isClosed = true;
    if (closedAtMax > 0) merged.closedAt = closedAtMax;
  } else if (reopenedAtMax > closedAtMax && (top.isClosed === false || base.isClosed === false)) {
    merged.isClosed = false;
    merged.reopenedAt = reopenedAtMax;
  }

  merged.updatedAt = Math.max(oldTs, incTs, closedAtMax, reopenedAtMax);
  return merged;
}

function canonicalizeDailyMap(dailyObj = {}) {
  const clean = {};
  if (!dailyObj || typeof dailyObj !== 'object') return clean;

  const entries = Object.entries(dailyObj).sort(([kA], [kB]) => {
    const pA = parseDailyKey(kA);
    const pB = parseDailyKey(kB);
    const canonA = (pA && pA.canonicalKey === kA) ? 0 : 1;
    const canonB = (pB && pB.canonicalKey === kB) ? 0 : 1;
    return canonA - canonB;
  });

  entries.forEach(([key, rec]) => {
    if (!rec || typeof rec !== 'object') return;
    const parsed = parseDailyKey(key);
    const targetKey = parsed ? parsed.canonicalKey : key;
    if (!clean[targetKey]) {
      clean[targetKey] = rec;
    } else {
      const isCanon = parsed ? (key === parsed.canonicalKey) : false;
      clean[targetKey] = mergeTwoDailyRecords(clean[targetKey], rec, isCanon);
    }
  });

  return clean;
}

function canonicalizeClosedDaysMap(closedObj = {}, canonicalDaily = {}) {
  const clean = {};
  if (!closedObj || typeof closedObj !== 'object') return clean;

  Object.entries(closedObj).forEach(([k, meta]) => {
    if (!meta || typeof meta !== 'object') return;
    const parsed = parseDailyKey(k);
    const targetKey = parsed ? parsed.canonicalKey : k;
    const existing = clean[targetKey];
    if (!existing || (Number(meta.closedAt) || 0) >= (Number(existing.closedAt) || 0)) {
      clean[targetKey] = meta;
    }
  });

  if (canonicalDaily && typeof canonicalDaily === 'object') {
    // Remove closedDays entries only when the canonical daily record was reopened AFTER closing
    Object.keys(clean).forEach(ck => {
      const closedAt = Number(clean[ck]?.closedAt) || 0;
      const rec = canonicalDaily[ck];
      if (rec && rec.isClosed === false) {
        const reopenedAt = Number(rec.reopenedAt) || 0;
        const recClosedAt = Number(rec.closedAt) || 0;
        if (reopenedAt > Math.max(closedAt, recClosedAt)) {
          delete clean[ck];
        }
      }
    });

    // Ensure every daily record with isClosed === true has a matching closedDays entry
    Object.entries(canonicalDaily).forEach(([ck, rec]) => {
      if (!rec || rec.isClosed !== true) return;
      const recClosedAt = Number(rec.closedAt) || 0;
      const recReopenedAt = Number(rec.reopenedAt) || 0;
      if (recReopenedAt > recClosedAt) return;
      const existing = clean[ck];
      if (!existing || (recClosedAt > (Number(existing.closedAt) || 0))) {
        clean[ck] = {
          closedAt: recClosedAt || Number(rec.updatedAt) || 0,
          closedBy: rec.closedBy || existing?.closedBy || '',
          closedRole: rec.closedRole || existing?.closedRole || '',
          closedSales: Number(rec.closedSales ?? existing?.closedSales ?? getDailySalesSum(rec)) || 0,
          closedInvoices: Number(rec.closedInvoices ?? existing?.closedInvoices ?? rec.invoices) || 0,
          closeNote: rec.closeNote || existing?.closeNote || '',
        };
      }
    });
  }

  return clean;
}

function mergeDailyRecords(oldDaily = {}, incomingDaily = {}) {
  const merged = canonicalizeDailyMap(oldDaily);
  const cleanIncoming = canonicalizeDailyMap(incomingDaily);

  Object.entries(cleanIncoming).forEach(([key, incRec]) => {
    if (!incRec || typeof incRec !== 'object') return;
    const oldRec = merged[key];
    if (!oldRec || typeof oldRec !== 'object') {
      merged[key] = incRec;
      return;
    }
    merged[key] = mergeTwoDailyRecords(oldRec, incRec, true);
  });

  return merged;
}

function mergeYoYManualTotals(existingMap = {}, incomingMap = null) {
  const merged = {};
  if (existingMap && typeof existingMap === 'object') {
    for (const [k, v] of Object.entries(existingMap)) {
      if (v === null || v === undefined || v === '') continue;
      const num = Number(v);
      if (Number.isFinite(num) && num >= 0) merged[k] = num;
    }
  }
  if (incomingMap && typeof incomingMap === 'object') {
    for (const [k, v] of Object.entries(incomingMap)) {
      if (v === null) {
        delete merged[k];
      } else if (v !== undefined && v !== '') {
        const num = Number(v);
        if (Number.isFinite(num) && num >= 0) merged[k] = num;
      }
    }
  }
  return merged;
}

const YOY_NOTE_MAX_LEN = 120;

function mergeYoYNotes(existingMap = {}, incomingMap = null) {
  const merged = {};
  if (existingMap && typeof existingMap === 'object') {
    for (const [k, v] of Object.entries(existingMap)) {
      if (v === null || v === undefined) continue;
      const clean = String(v).trim().slice(0, YOY_NOTE_MAX_LEN);
      if (clean) merged[k] = clean;
    }
  }
  if (incomingMap && typeof incomingMap === 'object') {
    for (const [k, v] of Object.entries(incomingMap)) {
      if (v === null) {
        delete merged[k];
      } else if (v !== undefined) {
        const clean = String(v).trim().slice(0, YOY_NOTE_MAX_LEN);
        if (clean) merged[k] = clean;
        else delete merged[k];
      }
    }
  }
  return merged;
}

function mergeClosedDays(oldClosed = {}, incomingClosed = {}, mergedDaily = {}) {
  const cleanDaily = canonicalizeDailyMap(mergedDaily);
  const cleanOld = canonicalizeClosedDaysMap(oldClosed, cleanDaily);
  const cleanInc = canonicalizeClosedDaysMap(incomingClosed, cleanDaily);
  return canonicalizeClosedDaysMap({ ...cleanOld, ...cleanInc }, cleanDaily);
}

function extractBranchFromDailyKey(key, rec) {
  if (rec && typeof rec === 'object' && rec.branchId) return String(rec.branchId).trim();
  const parsed = parseDailyKey(key);
  if (parsed && parsed.branchId) return parsed.branchId;
  if (typeof key === 'string' && key.includes('|')) {
    const parts = key.split('|');
    return String(parts.slice(1).join('|')).trim();
  }
  return '';
}

function extractBranchFromClosedKey(key) {
  const parsed = parseDailyKey(key);
  if (parsed && parsed.branchId) return parsed.branchId;
  if (typeof key !== 'string') return '';
  if (key.includes('|')) {
    const parts = key.split('|');
    if (/^\d{4}[\/\-\.]/.test(parts[1]) || /^\d{1,2}[\/\-\.]/.test(parts[1])) {
      return String(parts[0]).trim();
    }
    return String(parts.slice(1).join('|')).trim();
  }
  return '';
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

    if (url.pathname === '/api/auth/refresh') {
      return handleAuthRefresh(request, env);
    }

    if (url.pathname === '/api/sync') {
      return handleSync(request, env);
    }

    if (url.pathname === '/api/export-image') {
      return handleExportImage(request, env);
    }

    if (url.pathname === '/api/pos-ocr') {
      return handlePosOcr(request, env);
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
    storageMode: 'partitioned',
  }), { status: 200, headers });
}

function sanitizeExportFilename(rawName) {
  const fallback = 'SAMX-Daily-Report.jpg';
  if (typeof rawName !== 'string') return fallback;
  const trimmed = rawName.trim();
  if (!trimmed || trimmed.length > 120) return fallback;
  const cleaned = trimmed.replace(/[^A-Za-z0-9.-]/g, '').replace(/\.{2,}/g, '.').replace(/^\.+/, '');
  if (!/^[A-Za-z0-9][A-Za-z0-9.-]*\.(jpg|png)$/i.test(cleaned)) {
    return fallback;
  }
  return cleaned;
}

const POS_OCR_SYSTEM_INSTRUCTION = [
  'You are a strict POS retail report OCR extractor.',
  'Extract ONLY visible numbers and names from the uploaded POS screenshot.',
  'Convert Arabic-Indic digits to Western digits.',
  'Preserve negative signs for returns (e.g. -250 or (250) becomes -250).',
  'Normalize reportDate to YYYY-MM-DD when visible, otherwise null.',
  'Extract branchNetSales (total branch/store net sales) when visible, otherwise null.',
  'Extract each row in the performers table into performers: { name, upt, atv, netSales }.',
  'Never invent missing figures; use null for missing upt, atv, reportDate, or branchNetSales.',
  'Return strictly valid JSON with keys: {"reportDate": string|null, "branchNetSales": number|null, "performers": [{"name": string, "upt": number|null, "atv": number|null, "netSales": number}]}.',
].join(' ');

const POS_OCR_USER_PROMPT = 'Extract reportDate, branchNetSales, and the performers rows (name, upt, atv, netSales) from this POS report screenshot.';

const POS_OCR_DEFAULT_MODELS = ['gemini-flash-latest', 'gemini-flash-lite-latest'];
const POS_OCR_TIMEOUT_MS = 25000;
const POS_OCR_503_RETRY_DELAY_MS = 1000;
const POS_OCR_RETRYABLE_STATUSES = new Set([400, 404, 429, 500, 502, 503, 504]);

function scrubPosOcrSecret(msg, apiKey) {
  let out = String(msg || '').replace(/[\r\n]+/g, ' ').trim();
  if (apiKey && apiKey.length >= 4) {
    out = out.split(apiKey).join('[REDACTED]');
  }
  out = out.replace(/AIza[A-Za-z0-9_-]{10,}/g, '[REDACTED]');
  return out.slice(0, 220);
}

function extractUpstreamErrorMessage(rawText, apiKey) {
  let msg = '';
  try {
    const parsed = JSON.parse(rawText);
    msg = parsed?.error?.message || parsed?.message || '';
  } catch (e) {
    msg = String(rawText || '');
  }
  return scrubPosOcrSecret(msg || 'Upstream request failed', apiKey);
}

function toPosOcrErrorReason(status) {
  const code = Number(status) || 0;
  if (code === 400) return 'UPSTREAM_400';
  if (code === 401) return 'UPSTREAM_401';
  if (code === 403) return 'UPSTREAM_403';
  if (code === 404) return 'UPSTREAM_404';
  if (code === 429) return 'UPSTREAM_429';
  if (code >= 400 && code <= 599) return `UPSTREAM_${code}`;
  return 'UPSTREAM_ERROR';
}

function shouldFallbackPosOcrModel(status, safeMessage) {
  if (status === 400 && /api[_\s-]?key|key[_\s-]?invalid|invalid.*key|permission/i.test(safeMessage)) {
    return false;
  }
  return POS_OCR_RETRYABLE_STATUSES.has(Number(status));
}

function stripJsonCodeFences(text) {
  return String(text || '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
}

function sanitizePosOcrNumber(val, allowNegative = true) {
  if (val === null || val === undefined || val === '') return null;
  if (typeof val === 'number') {
    if (!Number.isFinite(val)) return null;
    return allowNegative ? val : Math.max(0, val);
  }
  let s = normalizeDigits(String(val)).trim();
  const isParenNeg = /^\(.*\)$/.test(s);
  s = s.replace(/[(),\s]/g, '').replace(/[^\d.-]/g, '');
  if (!s) return null;
  const num = Number(s);
  if (!Number.isFinite(num)) return null;
  const signed = isParenNeg ? -Math.abs(num) : num;
  return allowNegative ? signed : Math.max(0, signed);
}

function sanitizePosOcrResult(raw) {
  const obj = (raw && typeof raw === 'object') ? raw : {};
  const reportDate = obj.reportDate ? normalizeDateStr(obj.reportDate) : null;
  const rawBranchNet = sanitizePosOcrNumber(obj.branchNetSales, true);
  const branchNetSales = rawBranchNet !== null ? Math.round(rawBranchNet * 100) / 100 : null;
  const rawPerformers = Array.isArray(obj.performers) ? obj.performers : [];
  const performers = [];
  for (const row of rawPerformers.slice(0, 40)) {
    if (!row || typeof row !== 'object') continue;
    const name = String(row.name || '').trim().slice(0, 120);
    if (!name) continue;
    const netSalesRaw = sanitizePosOcrNumber(row.netSales, true);
    if (netSalesRaw === null) continue;
    const uptRaw = sanitizePosOcrNumber(row.upt, false);
    const atvRaw = sanitizePosOcrNumber(row.atv, false);
    performers.push({
      name,
      upt: uptRaw !== null ? Math.round(uptRaw * 100) / 100 : null,
      atv: atvRaw !== null ? Math.round(atvRaw * 100) / 100 : null,
      netSales: Math.round(netSalesRaw * 100) / 100,
    });
  }
  return { reportDate, branchNetSales, performers };
}

async function handlePosOcr(request, env) {
  const headers = buildCorsHeaders(request, env);
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers });
  }
  if (request.method !== 'POST') {
    return new Response(JSON.stringify({ success: false, code: 'METHOD_NOT_ALLOWED', error: 'Method not allowed' }), { status: 405, headers });
  }

  const db = env && env.DB ? env.DB : null;
  const secret = await getAuthSecret(env, db);
  const tokenPayload = await verifySessionToken(request.headers.get('Authorization') || '', secret);
  if (!tokenPayload) {
    return new Response(JSON.stringify({ success: false, code: 'UNAUTHORIZED', error: 'Authentication required' }), { status: 401, headers });
  }

  const role = String(tokenPayload.role || 'viewer');
  if (role === 'viewer') {
    return new Response(JSON.stringify({ success: false, code: 'FORBIDDEN', error: 'Daily sales entry permission required' }), { status: 403, headers });
  }
  if (role !== 'admin' && db) {
    try {
      await ensureCloudPartitionsSchema(db);
      const authPart = await readUsersPartition(db);
      const userRec = (authPart.users || []).find(u => u && (
        (tokenPayload.sub && String(u.id || '') === String(tokenPayload.sub)) ||
        (tokenPayload.username && String(u.username || '').toLowerCase() === String(tokenPayload.username).toLowerCase())
      ));
      if (userRec && userRec.permissions && userRec.permissions.enterDailySales === false) {
        return new Response(JSON.stringify({ success: false, code: 'FORBIDDEN', error: 'Daily sales entry permission required' }), { status: 403, headers });
      }
    } catch (e) {
      // Proceed only when token role already verified as non-viewer
    }
  }

  let body = null;
  try {
    body = await request.json();
  } catch (e) {
    return new Response(JSON.stringify({ success: false, code: 'INVALID_JSON', error: 'Invalid JSON payload' }), { status: 400, headers });
  }

  const rawBase64 = typeof body?.imageBase64 === 'string' ? body.imageBase64.trim() : '';
  let mimeType = typeof body?.mimeType === 'string' ? body.mimeType.trim().toLowerCase() : '';
  let cleanBase64 = rawBase64;
  const dataUrlMatch = rawBase64.match(/^data:(image\/[^;]+);base64,(.+)$/si);
  if (dataUrlMatch) {
    const detectedMime = dataUrlMatch[1].toLowerCase();
    mimeType = detectedMime === 'image/jpg' ? 'image/jpeg' : detectedMime;
    cleanBase64 = dataUrlMatch[2];
  } else {
    cleanBase64 = rawBase64.replace(/^data:image\/[^;]+;base64,/i, '');
  }
  if (mimeType === 'image/jpg') mimeType = 'image/jpeg';
  cleanBase64 = cleanBase64.replace(/[\r\n\s]/g, '');

  if (!POS_OCR_ALLOWED_MIMES.has(mimeType)) {
    return new Response(JSON.stringify({ success: false, code: 'INVALID_MIME', reason: 'INVALID_MIME', error: 'Unsupported image MIME type' }), { status: 400, headers });
  }
  if (!cleanBase64) {
    return new Response(JSON.stringify({ success: false, code: 'MISSING_IMAGE', reason: 'MISSING_IMAGE', error: 'Missing image payload' }), { status: 400, headers });
  }
  if (cleanBase64.length > MAX_POS_OCR_BASE64_CHARS) {
    return new Response(JSON.stringify({ success: false, code: 'PAYLOAD_TOO_LARGE', reason: 'PAYLOAD_TOO_LARGE', error: 'Image is too large' }), { status: 413, headers });
  }
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(cleanBase64) || (cleanBase64.length % 4) !== 0) {
    return new Response(JSON.stringify({ success: false, code: 'INVALID_BASE64', reason: 'INVALID_BASE64', error: 'Invalid base64 image data' }), { status: 400, headers });
  }

  const apiKey = String((env && env.GEMINI_API_KEY) || '').trim();
  if (!apiKey) {
    return new Response(JSON.stringify({
      success: false,
      code: 'OCR_UNAVAILABLE',
      reason: 'MISSING_KEY',
      error: 'POS OCR service is not configured',
    }), { status: 503, headers });
  }

  const envModel = String((env && env.GEMINI_POS_MODEL) || '').trim();
  const modelCandidates = Array.from(new Set(
    envModel ? [envModel, ...POS_OCR_DEFAULT_MODELS] : POS_OCR_DEFAULT_MODELS
  ));

  let lastReason = 'UPSTREAM_ERROR';
  let lastStatus = 503;
  const attempts = [];

  for (let i = 0; i < modelCandidates.length; i++) {
    const model = modelCandidates[i];
    const hasNext = i < modelCandidates.length - 1;
    const maxTries = i === 0 ? 2 : 1;

    for (let tryIdx = 0; tryIdx < maxTries; tryIdx++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), POS_OCR_TIMEOUT_MS);
      try {
        const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
        const generationConfig = {
          responseMimeType: 'application/json',
          temperature: 0.1,
        };
        const apiRes = await fetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': apiKey,
          },
          signal: controller.signal,
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: POS_OCR_SYSTEM_INSTRUCTION }] },
            contents: [{
              role: 'user',
              parts: [
                { inlineData: { mimeType, data: cleanBase64 } },
                { text: POS_OCR_USER_PROMPT },
              ],
            }],
            generationConfig,
          }),
        });

        if (!apiRes.ok) {
          const rawErr = await apiRes.text().catch(() => '');
          const safeMsg = extractUpstreamErrorMessage(rawErr, apiKey);
          const reason = toPosOcrErrorReason(apiRes.status);
          lastReason = reason;
          lastStatus = apiRes.status;
          attempts.push(`${model}:${apiRes.status}`);
          console.error('[pos-ocr]', { model, status: apiRes.status, message: safeMsg, attempt: tryIdx + 1 });

          // Quick single retry on primary model 503 congestion before falling back
          if (apiRes.status === 503 && i === 0 && tryIdx === 0) {
            await new Promise(resolve => setTimeout(resolve, POS_OCR_503_RETRY_DELAY_MS));
            continue;
          }
          if (hasNext && shouldFallbackPosOcrModel(apiRes.status, safeMsg)) {
            break;
          }
          if (apiRes.status === 429) {
            return new Response(JSON.stringify({
              success: false,
              code: 'OCR_QUOTA_EXCEEDED',
              reason: 'UPSTREAM_429',
              attempts,
              error: 'POS OCR quota exceeded',
            }), { status: 429, headers });
          }
          return new Response(JSON.stringify({
            success: false,
            code: 'OCR_UNAVAILABLE',
            reason,
            attempts,
            error: 'POS OCR service temporarily unavailable',
          }), { status: 503, headers });
        }

        const apiJson = await apiRes.json();
        const rawOutText = apiJson?.candidates?.[0]?.content?.parts?.[0]?.text || '';
        const outText = stripJsonCodeFences(rawOutText);
        if (!outText) {
          attempts.push(`${model}:empty`);
          console.error('[pos-ocr]', { model, status: apiRes.status, message: 'Empty candidate text' });
          return new Response(JSON.stringify({
            success: false,
            code: 'OCR_EMPTY_RESULT',
            reason: 'EMPTY_RESULT',
            attempts,
            error: 'Could not extract data from the image',
          }), { status: 422, headers });
        }

        let parsed;
        try {
          parsed = JSON.parse(outText);
        } catch (e) {
          attempts.push(`${model}:parse_error`);
          console.error('[pos-ocr]', { model, status: apiRes.status, message: 'JSON parse error' });
          return new Response(JSON.stringify({
            success: false,
            code: 'OCR_PARSE_ERROR',
            reason: 'PARSE_ERROR',
            attempts,
            error: 'Could not parse OCR response',
          }), { status: 422, headers });
        }

        attempts.push(`${model}:200`);
        const data = sanitizePosOcrResult(parsed);
        return new Response(JSON.stringify({ success: true, data }), { status: 200, headers });
      } catch (e) {
        const isTimeout = Boolean(controller.signal.aborted || e?.name === 'AbortError' || e?.name === 'TimeoutError');
        const safeMsg = isTimeout
          ? `Request timed out after ${POS_OCR_TIMEOUT_MS}ms`
          : scrubPosOcrSecret(e?.message || 'Network error', apiKey);
        lastReason = isTimeout ? 'UPSTREAM_TIMEOUT' : 'NETWORK_ERROR';
        lastStatus = isTimeout ? 504 : 0;
        attempts.push(`${model}:${isTimeout ? 'timeout' : 'network_error'}`);
        console.error('[pos-ocr]', { model, status: lastStatus, message: safeMsg, attempt: tryIdx + 1 });
        if (isTimeout && hasNext) {
          break;
        }
        return new Response(JSON.stringify({
          success: false,
          code: 'OCR_UNAVAILABLE',
          reason: lastReason,
          attempts,
          error: 'POS OCR service temporarily unavailable',
        }), { status: 503, headers });
      } finally {
        clearTimeout(timer);
      }
    }
  }

  return new Response(JSON.stringify({
    success: false,
    code: lastStatus === 429 ? 'OCR_QUOTA_EXCEEDED' : 'OCR_UNAVAILABLE',
    reason: lastStatus === 429 ? 'UPSTREAM_429' : lastReason,
    attempts,
    error: lastStatus === 429 ? 'POS OCR quota exceeded' : 'POS OCR service temporarily unavailable',
  }), { status: lastStatus === 429 ? 429 : 503, headers });
}

async function handleExportImage(request, env) {
  const headers = buildCorsHeaders(request, env);
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers });
  }
  if (request.method !== 'POST') {
    return new Response(JSON.stringify({ success: false, error: 'Method not allowed' }), { status: 405, headers });
  }

  // Stateless: verify strictly against env.AUTH_SECRET without touching D1
  const secret = (env && env.AUTH_SECRET && String(env.AUTH_SECRET).trim().length >= 16)
    ? String(env.AUTH_SECRET).trim()
    : '';
  if (!secret) {
    return new Response(JSON.stringify({ success: false, status: 'unauthorized', error: 'Authentication required' }), {
      status: 401,
      headers,
    });
  }

  const contentLength = Number(request.headers.get('Content-Length') || 0);
  if (Number.isFinite(contentLength) && contentLength > MAX_EXPORT_REQUEST_CHARS) {
    return new Response(JSON.stringify({ success: false, error: 'Payload Too Large' }), { status: 413, headers });
  }

  let rawText = '';
  try {
    rawText = await request.text();
  } catch (e) {
    return new Response(JSON.stringify({ success: false, error: 'Invalid request body' }), { status: 400, headers });
  }

  if (rawText.length > MAX_EXPORT_REQUEST_CHARS) {
    return new Response(JSON.stringify({ success: false, error: 'Payload Too Large' }), { status: 413, headers });
  }

  const contentType = (request.headers.get('Content-Type') || '').toLowerCase();
  let tokenField = '';
  let imageData = '';
  let filenameField = '';

  try {
    if (contentType.includes('application/json')) {
      const parsed = JSON.parse(rawText || '{}');
      if (!parsed || typeof parsed !== 'object') {
        return new Response(JSON.stringify({ success: false, error: 'Invalid JSON payload' }), { status: 400, headers });
      }
      tokenField = typeof parsed.token === 'string' ? parsed.token : '';
      imageData = typeof parsed.imageData === 'string' ? parsed.imageData : '';
      filenameField = typeof parsed.filename === 'string' ? parsed.filename : '';
    } else if (contentType.includes('application/x-www-form-urlencoded') || !contentType) {
      const params = new URLSearchParams(rawText);
      tokenField = params.get('token') || '';
      imageData = params.get('imageData') || '';
      filenameField = params.get('filename') || '';
    } else if (rawText.trim().startsWith('{')) {
      const parsed = JSON.parse(rawText);
      tokenField = typeof parsed?.token === 'string' ? parsed.token : '';
      imageData = typeof parsed?.imageData === 'string' ? parsed.imageData : '';
      filenameField = typeof parsed?.filename === 'string' ? parsed.filename : '';
    } else {
      const params = new URLSearchParams(rawText);
      tokenField = params.get('token') || '';
      imageData = params.get('imageData') || '';
      filenameField = params.get('filename') || '';
    }
  } catch (e) {
    return new Response(JSON.stringify({ success: false, error: 'Malformed request body' }), { status: 400, headers });
  }

  const reqAuthHeader = request.headers.get('Authorization') || '';
  const authHeader = reqAuthHeader.startsWith('Bearer ')
    ? reqAuthHeader
    : (tokenField ? `Bearer ${tokenField.trim()}` : '');

  const tokenPayload = await verifySessionToken(authHeader, secret);
  if (!tokenPayload) {
    return new Response(JSON.stringify({ success: false, status: 'unauthorized', error: 'Authentication required' }), {
      status: 401,
      headers,
    });
  }

  if (typeof imageData !== 'string' || imageData.length === 0) {
    return new Response(JSON.stringify({ success: false, error: 'Missing imageData' }), { status: 400, headers });
  }

  if (imageData.length > MAX_EXPORT_IMAGE_DATA_CHARS) {
    return new Response(JSON.stringify({ success: false, error: 'Payload Too Large' }), { status: 413, headers });
  }

  const dataUrlMatch = imageData.match(/^data:(image\/jpeg|image\/png);base64,([A-Za-z0-9+/=\r\n]+)$/);
  if (!dataUrlMatch) {
    return new Response(JSON.stringify({ success: false, error: 'Unsupported MIME type or invalid imageData' }), {
      status: 400,
      headers,
    });
  }

  const mimeType = dataUrlMatch[1];
  const base64Clean = dataUrlMatch[2].replace(/[\r\n]/g, '');
  if (!base64Clean) {
    return new Response(JSON.stringify({ success: false, error: 'Empty image payload' }), { status: 400, headers });
  }

  let bytes;
  try {
    const binaryStr = atob(base64Clean);
    if (!binaryStr || binaryStr.length === 0) {
      return new Response(JSON.stringify({ success: false, error: 'Empty decoded image' }), { status: 400, headers });
    }
    bytes = new Uint8Array(binaryStr.length);
    for (let i = 0; i < binaryStr.length; i++) {
      bytes[i] = binaryStr.charCodeAt(i);
    }
  } catch (e) {
    return new Response(JSON.stringify({ success: false, error: 'Invalid base64 image data' }), { status: 400, headers });
  }

  const safeFilename = sanitizeExportFilename(filenameField);
  const responseHeaders = {
    ...headers,
    'Content-Type': mimeType,
    'Content-Disposition': `attachment; filename="${safeFilename}"`,
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'no-store',
  };

  return new Response(bytes, { status: 200, headers: responseHeaders });
}

function extractPartitionMonth(key, rec) {
  const parsed = parseDailyKey(key);
  if (parsed && parsed.date && parsed.date.length >= 7) {
    return parsed.date.slice(0, 7);
  }
  const candidates = [];
  if (typeof key === 'string' && key.trim()) {
    candidates.push(key.trim());
    if (key.includes('|')) {
      key.split('|').forEach(part => {
        if (part && part.trim()) candidates.push(part.trim());
      });
    }
  }
  if (rec && typeof rec === 'object' && typeof rec.date === 'string' && rec.date.trim()) {
    candidates.push(rec.date.trim());
  }

  for (const raw of candidates) {
    const clean = normalizeDigits(raw);
    const ymd = clean.match(/(?:^|[^0-9])(\d{4})[-\/.](\d{1,2})(?:[-\/.]\d{1,2})?(?:$|[^0-9])/);
    if (ymd) {
      const y = Number(ymd[1]);
      const m = Number(ymd[2]);
      if (y >= 2000 && y <= 2100 && m >= 1 && m <= 12) {
        return `${y}-${String(m).padStart(2, '0')}`;
      }
    }
    const dmy = clean.match(/(?:^|[^0-9])\d{1,2}[-\/.](\d{1,2})[-\/.](\d{4})(?:$|[^0-9])/);
    if (dmy) {
      const m = Number(dmy[1]);
      const y = Number(dmy[2]);
      if (y >= 2000 && y <= 2100 && m >= 1 && m <= 12) {
        return `${y}-${String(m).padStart(2, '0')}`;
      }
    }
  }
  return 'other';
}

function splitStateToPartitions(fullState) {
  const safeData = (fullState && typeof fullState === 'object') ? fullState : {};
  const partitions = [
    {
      part_key: PART_KEY_USERS,
      part_type: 'users',
      payload: JSON.stringify({
        users: Array.isArray(safeData.users) ? safeData.users : [],
      }),
    },
    {
      part_key: PART_KEY_CORE,
      part_type: 'core',
      payload: JSON.stringify({
        branches: Array.isArray(safeData.branches) ? safeData.branches : [],
        staff: Array.isArray(safeData.staff) ? safeData.staff : [],
        monthlyTargets: (safeData.monthlyTargets && typeof safeData.monthlyTargets === 'object') ? safeData.monthlyTargets : {},
        monthlyHeroesTargets: (safeData.monthlyHeroesTargets && typeof safeData.monthlyHeroesTargets === 'object') ? safeData.monthlyHeroesTargets : {},
        monthlyChampionsTargets: (safeData.monthlyChampionsTargets && typeof safeData.monthlyChampionsTargets === 'object') ? safeData.monthlyChampionsTargets : {},
        yoyManualTotals: mergeYoYManualTotals(safeData.yoyManualTotals, null),
        yoyNotes: mergeYoYNotes(safeData.yoyNotes, null),
      }),
    },
    {
      part_key: PART_KEY_BRANDING,
      part_type: 'branding',
      payload: JSON.stringify({
        branding: safeData.branding !== undefined ? safeData.branding : null,
      }),
    },
  ];

  // Monthly sharded partitions: month:YYYY-MM (or month:other for non-standard keys)
  const monthBuckets = new Map();
  const ensureBucket = (ym) => {
    if (!monthBuckets.has(ym)) {
      monthBuckets.set(ym, { daily: {}, attendance: {}, closedDays: {} });
    }
    return monthBuckets.get(ym);
  };

  const cleanDaily = canonicalizeDailyMap(safeData.daily);
  Object.entries(cleanDaily).forEach(([k, val]) => {
    const ym = extractPartitionMonth(k, val);
    ensureBucket(ym).daily[k] = val;
  });
  if (safeData.attendance && typeof safeData.attendance === 'object') {
    Object.entries(safeData.attendance).forEach(([k, val]) => {
      const ym = extractPartitionMonth(k, val);
      ensureBucket(ym).attendance[k] = val;
    });
  }
  const cleanClosed = canonicalizeClosedDaysMap(safeData.closedDays, cleanDaily);
  Object.entries(cleanClosed).forEach(([k, val]) => {
    const ym = extractPartitionMonth(k, val);
    ensureBucket(ym).closedDays[k] = val;
  });

  Array.from(monthBuckets.keys()).sort().forEach(ym => {
    partitions.push({
      part_key: `month:${ym}`,
      part_type: 'month',
      payload: JSON.stringify(monthBuckets.get(ym)),
    });
  });

  // Audit slices: audit:0 .. audit:3 (max 1000 records, 250 per slice)
  const auditList = Array.isArray(safeData.activityLog) ? safeData.activityLog.slice(0, MAX_AUDIT_RECORDS) : [];
  for (let offset = 0, chunkIdx = 0; offset < auditList.length && chunkIdx < 4; offset += AUDIT_CHUNK_SIZE, chunkIdx++) {
    partitions.push({
      part_key: `audit:${chunkIdx}`,
      part_type: 'audit',
      payload: JSON.stringify({
        activityLog: auditList.slice(offset, offset + AUDIT_CHUNK_SIZE),
      }),
    });
  }

  return partitions;
}

function assemblePartitionsToState(rows) {
  if (!Array.isArray(rows) || rows.length === 0) {
    return { data: null, updatedAt: null, rawByKey: new Map() };
  }

  const rawByKey = new Map();
  const auditSlices = new Map();
  const assembled = {
    branches: [],
    staff: [],
    daily: {},
    closedDays: {},
    monthlyTargets: {},
    monthlyHeroesTargets: {},
    monthlyChampionsTargets: {},
    yoyManualTotals: {},
    yoyNotes: {},
    attendance: {},
    activityLog: [],
    users: [],
    branding: null,
    updated_at: 0,
  };
  let maxUpdatedAt = 0;

  for (const row of rows) {
    if (!row || !row.part_key) continue;
    const partKey = String(row.part_key);
    const partType = String(row.part_type || '');
    const rawStr = typeof row.payload === 'string' ? row.payload : JSON.stringify(row.payload || null);
    rawByKey.set(partKey, rawStr);
    const rowTs = Number(row.updated_at) || 0;
    if (rowTs > maxUpdatedAt) maxUpdatedAt = rowTs;

    let parsed = null;
    try {
      parsed = typeof row.payload === 'string' ? JSON.parse(row.payload) : row.payload;
    } catch (e) {
      continue;
    }

    if (partKey === PART_KEY_USERS || partType === 'users') {
      if (parsed && Array.isArray(parsed.users)) assembled.users = parsed.users;
      else if (Array.isArray(parsed)) assembled.users = parsed;
    } else if (partKey === PART_KEY_CORE || partType === 'core') {
      if (parsed && typeof parsed === 'object') {
        if (Array.isArray(parsed.branches)) assembled.branches = parsed.branches;
        if (Array.isArray(parsed.staff)) assembled.staff = parsed.staff;
        if (parsed.monthlyTargets && typeof parsed.monthlyTargets === 'object') {
          assembled.monthlyTargets = Object.assign(assembled.monthlyTargets, parsed.monthlyTargets);
        }
        if (parsed.monthlyHeroesTargets && typeof parsed.monthlyHeroesTargets === 'object') {
          assembled.monthlyHeroesTargets = Object.assign(assembled.monthlyHeroesTargets, parsed.monthlyHeroesTargets);
        }
        if (parsed.monthlyChampionsTargets && typeof parsed.monthlyChampionsTargets === 'object') {
          assembled.monthlyChampionsTargets = Object.assign(assembled.monthlyChampionsTargets, parsed.monthlyChampionsTargets);
        }
        if (parsed.yoyManualTotals && typeof parsed.yoyManualTotals === 'object') {
          assembled.yoyManualTotals = Object.assign(assembled.yoyManualTotals, parsed.yoyManualTotals);
        }
        if (parsed.yoyNotes && typeof parsed.yoyNotes === 'object') {
          assembled.yoyNotes = Object.assign(assembled.yoyNotes, parsed.yoyNotes);
        }
      }
    } else if (partKey === PART_KEY_BRANDING || partType === 'branding') {
      if (parsed && typeof parsed === 'object' && Object.prototype.hasOwnProperty.call(parsed, 'branding')) {
        assembled.branding = parsed.branding;
      } else {
        assembled.branding = parsed;
      }
    } else if (partType === 'month' || partKey.startsWith('month:')) {
      if (parsed && typeof parsed === 'object') {
        if (parsed.daily && typeof parsed.daily === 'object') {
          Object.assign(assembled.daily, parsed.daily);
        }
        if (parsed.attendance && typeof parsed.attendance === 'object') {
          Object.assign(assembled.attendance, parsed.attendance);
        }
        if (parsed.closedDays && typeof parsed.closedDays === 'object') {
          Object.assign(assembled.closedDays, parsed.closedDays);
        }
      }
    } else if (partType === 'audit' || partKey.startsWith('audit:')) {
      const idx = Number(partKey.split(':')[1]);
      const sliceIdx = Number.isFinite(idx) ? idx : auditSlices.size;
      const sliceArr = Array.isArray(parsed)
        ? parsed
        : (parsed && Array.isArray(parsed.activityLog) ? parsed.activityLog : []);
      auditSlices.set(sliceIdx, sliceArr);
    }
  }

  Array.from(auditSlices.keys()).sort((a, b) => a - b).forEach(idx => {
    assembled.activityLog.push(...auditSlices.get(idx));
  });

  assembled.daily = canonicalizeDailyMap(assembled.daily);
  assembled.closedDays = canonicalizeClosedDaysMap(assembled.closedDays, assembled.daily);
  assembled.updated_at = maxUpdatedAt || Date.now();
  return {
    data: assembled,
    updatedAt: maxUpdatedAt || null,
    rawByKey,
  };
}

async function executeD1Batch(db, statements) {
  if (!statements || statements.length === 0) return;
  for (let i = 0; i < statements.length; i += D1_BATCH_LIMIT) {
    const chunk = statements.slice(i, i + D1_BATCH_LIMIT);
    if (typeof db.batch === 'function') {
      await db.batch(chunk);
    } else {
      for (const stmt of chunk) {
        await stmt.run();
      }
    }
  }
}

async function readLegacyCloudState(db) {
  let row = null;
  try {
    row = await db.prepare('SELECT payload, updated_at FROM samx_cloud_state WHERE id = ?').bind('latest').first();
  } catch (e) {
    try {
      row = await db.prepare('SELECT payload, updated_at FROM samx_sync WHERE id = ?').bind('latest').first();
    } catch (e2) {}
  }
  if (!row || !row.payload) {
    try {
      row = await db.prepare('SELECT payload, updated_at FROM samx_sync WHERE id = ?').bind('latest').first();
    } catch (e3) {}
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

async function ensurePartitionsInitialized(db) {
  await db.prepare(
    'CREATE TABLE IF NOT EXISTS samx_cloud_partitions (part_key TEXT PRIMARY KEY, part_type TEXT NOT NULL, payload TEXT NOT NULL, updated_at INTEGER NOT NULL)'
  ).run();
  await db.prepare(
    'CREATE INDEX IF NOT EXISTS idx_samx_part_type ON samx_cloud_partitions(part_type)'
  ).run();

  const existingPartition = await db.prepare('SELECT part_key FROM samx_cloud_partitions LIMIT 1').first();
  if (existingPartition && existingPartition.part_key) {
    return;
  }

  // Automatic non-destructive migration from legacy samx_cloud_state (or samx_sync) — legacy table stays intact as cold backup
  const legacy = await readLegacyCloudState(db);
  if (legacy.data) {
    const ts = Number(legacy.updatedAt) || Date.now();
    const partitions = splitStateToPartitions(legacy.data);
    const stmts = partitions.map(part =>
      db.prepare(
        'INSERT INTO samx_cloud_partitions (part_key, part_type, payload, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(part_key) DO NOTHING'
      ).bind(part.part_key, part.part_type, part.payload, ts)
    );
    await executeD1Batch(db, stmts);
  }
}

async function readUsersPartition(db) {
  const row = await db.prepare('SELECT payload, updated_at FROM samx_cloud_partitions WHERE part_key = ?').bind(PART_KEY_USERS).first();
  if (!row || !row.payload) return { users: [], updatedAt: null };
  let parsed = null;
  try {
    parsed = typeof row.payload === 'string' ? JSON.parse(row.payload) : row.payload;
  } catch (e) {}
  const users = (parsed && Array.isArray(parsed.users))
    ? parsed.users
    : (Array.isArray(parsed) ? parsed : []);
  return { users, updatedAt: row.updated_at || null };
}

async function writeUsersPartition(db, users, updatedAt) {
  const ts = Number(updatedAt) || Date.now();
  const payloadStr = JSON.stringify({ users: Array.isArray(users) ? users : [] });
  await db.prepare(
    'INSERT INTO samx_cloud_partitions (part_key, part_type, payload, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(part_key) DO UPDATE SET part_type = excluded.part_type, payload = excluded.payload, updated_at = excluded.updated_at'
  ).bind(PART_KEY_USERS, 'users', payloadStr, ts).run();
}

async function readAllPartitionsState(db) {
  const result = await db.prepare('SELECT part_key, part_type, payload, updated_at FROM samx_cloud_partitions').all();
  const rows = (result && Array.isArray(result.results)) ? result.results : (Array.isArray(result) ? result : []);
  return { rows, ...assemblePartitionsToState(rows) };
}

function validatePartitionsSizeLimit(partitions) {
  for (const part of partitions) {
    const byteLength = TEXT_ENCODER.encode(part.payload).length;
    if (byteLength > MAX_PARTITION_BYTES) {
      return { ok: false, part_key: part.part_key, bytes: byteLength };
    }
  }
  return { ok: true };
}

async function writeDirtyPartitions(db, partitions, oldRawMap, updatedAt) {
  const nextKeySet = new Set(partitions.map(p => p.part_key));
  const stmts = [];

  for (const part of partitions) {
    if (!oldRawMap || oldRawMap.get(part.part_key) !== part.payload) {
      stmts.push(
        db.prepare(
          'INSERT INTO samx_cloud_partitions (part_key, part_type, payload, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(part_key) DO UPDATE SET part_type = excluded.part_type, payload = excluded.payload, updated_at = excluded.updated_at'
        ).bind(part.part_key, part.part_type, part.payload, updatedAt)
      );
    }
  }

  // Delete excess audit:* slices (and any emptied month:* partitions)
  if (oldRawMap && oldRawMap.size > 0) {
    for (const oldKey of oldRawMap.keys()) {
      if (!nextKeySet.has(oldKey) && (oldKey.startsWith('audit:') || oldKey.startsWith('month:'))) {
        stmts.push(db.prepare('DELETE FROM samx_cloud_partitions WHERE part_key = ?').bind(oldKey));
      }
    }
  }

  await executeD1Batch(db, stmts);
  return {
    partitionsCount: partitions.length,
    writtenPartitionsCount: stmts.length,
  };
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
    await ensurePartitionsInitialized(db);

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

    const authPart = await readUsersPartition(db);
    let users = Array.isArray(authPart.users) ? authPart.users : [];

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
      const now = Date.now();
      const adminUser = {
        id: 'u_admin_' + now,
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
        passwordUpdatedAt: now,
      };
      await writeUsersPartition(db, [adminUser], now);
      users = [adminUser];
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

    // Silent transparent upgrade from legacy hashes to PBKDF2 + Salt (writes only `users` partition)
    if (check.needsUpgrade) {
      const upgradedHash = await hashPasswordPBKDF2(passwordInput);
      const upgradedUser = { ...targetUser, passwordHash: upgradedHash, passwordUpdatedAt: Date.now() };
      delete upgradedUser.salt;
      delete upgradedUser.password;
      const nextUsers = [...users];
      nextUsers[userIndex] = upgradedUser;
      await writeUsersPartition(db, nextUsers, Date.now());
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

async function handleAuthRefresh(request, env) {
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
      error: 'Cloudflare D1 binding (DB) is not configured',
    }), { status: 200, headers });
  }

  const db = env.DB;
  try {
    await ensurePartitionsInitialized(db);
    const secret = await getAuthSecret(env, db);
    const tokenPayload = await verifySessionToken(request.headers.get('Authorization') || '', secret);
    if (!tokenPayload) {
      return new Response(JSON.stringify({
        success: false,
        status: 'unauthorized',
        error: 'Authentication required',
      }), { status: 401, headers });
    }

    let body = {};
    try {
      const rawText = await request.text();
      if (rawText) body = JSON.parse(rawText);
    } catch (e) {
      body = {};
    }

    const authPart = await readUsersPartition(db);
    const users = Array.isArray(authPart.users) ? authPart.users : [];
    const userId = String(tokenPayload.sub || '');
    const userName = normalizeDigits(String(tokenPayload.username || '')).trim().toLowerCase();

    let liveUser = null;
    if (users.length > 0) {
      liveUser = users.find(u =>
        u && (
          (userId && String(u.id || '') === userId) ||
          (userName && normalizeDigits(String(u.username || '')).trim().toLowerCase() === userName)
        )
      ) || null;
      if (!liveUser) {
        return new Response(JSON.stringify({
          success: false,
          status: 'unauthorized',
          error: 'Authentication required',
        }), { status: 401, headers });
      }
    }

    const rememberMe = Boolean((body && body.rememberMe === true) || tokenPayload.rememberMe);
    const nextIdentity = liveUser || {
      id: tokenPayload.sub,
      username: tokenPayload.username,
      role: tokenPayload.role || 'viewer',
      branchId: tokenPayload.branchId || '',
    };

    const { token, expiresAt } = await signSessionToken({
      sub: nextIdentity.id,
      username: nextIdentity.username,
      role: nextIdentity.role || 'viewer',
      branchId: nextIdentity.branchId || '',
    }, secret, rememberMe);

    return new Response(JSON.stringify({
      success: true,
      token,
      expiresAt,
      rememberMe,
      user: stripSensitiveUserFields(nextIdentity),
    }), { status: 200, headers });
  } catch (err) {
    console.error('[Worker Auth Refresh Error]:', err);
    return new Response(JSON.stringify({ success: false, error: 'Token refresh error' }), { status: 500, headers });
  }
}

async function handleSync(request, env) {
  const headers = buildCorsHeaders(request, env);

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers });
  }

  if (!env || !env.DB) {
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
    await ensurePartitionsInitialized(db);
    const secret = await getAuthSecret(env, db);
    const tokenPayload = await verifySessionToken(request.headers.get('Authorization') || '', secret);
    if (!tokenPayload) {
      return new Response(JSON.stringify({
        success: false,
        status: 'unauthorized',
        error: 'Authentication required',
      }), { status: 401, headers });
    }

    const state = await readAllPartitionsState(db);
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

        // منع إعادة فتح يومية مغلقة لغير المسؤول العام (مع توحيد المفاتيح وتقييد الفرع وتجاهل النسخ القديمة)
        const oldDaily = canonicalizeDailyMap(oldData.daily);
        const incDaily = canonicalizeDailyMap(incomingPayload.daily);
        const oldClosed = canonicalizeClosedDaysMap(oldData.closedDays, oldDaily);
        const scopedCheck = (userRole === 'branch_manager' || userRole === 'cashier') && Boolean(userBranchId);
        for (const [dk, incRec] of Object.entries(incDaily)) {
          if (!incRec || typeof incRec !== 'object') continue;
          if (scopedCheck && extractBranchFromDailyKey(dk, incRec) !== userBranchId) continue;
          const prevRec = oldDaily[dk];
          const prevClosedMeta = oldClosed[dk];
          const wasClosed = Boolean(prevRec?.isClosed === true || prevClosedMeta);
          if (wasClosed && incRec.isClosed === false) {
            const prevClosedAt = Math.max(Number(prevRec?.closedAt) || 0, Number(prevClosedMeta?.closedAt) || 0);
            const prevEffTs = Math.max(getEffectiveDailyTimestamp(prevRec), prevClosedAt);
            const incReopenedAt = Number(incRec.reopenedAt) || 0;
            const incEffTs = getEffectiveDailyTimestamp(incRec);
            const isExplicitNewReopen = incReopenedAt > prevClosedAt;
            const isNewerOpenOverwrite = incEffTs > prevEffTs && !isPlaceholderDailyRecord(incRec);
            if (isExplicitNewReopen || isNewerOpenOverwrite) {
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
          mergedPayload.closedDays = canonicalizeClosedDaysMap({
            ...canonicalizeClosedDaysMap(oldData.closedDays, mergedPayload.daily),
            ...canonicalizeClosedDaysMap(scopedIncomingClosed, mergedPayload.daily),
          }, mergedPayload.daily);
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
        if ((oldData.yoyManualTotals && typeof oldData.yoyManualTotals === 'object') || (incomingPayload.yoyManualTotals && typeof incomingPayload.yoyManualTotals === 'object')) {
          mergedPayload.yoyManualTotals = mergeYoYManualTotals(oldData.yoyManualTotals, incomingPayload.yoyManualTotals);
        }
        if ((oldData.yoyNotes && typeof oldData.yoyNotes === 'object') || (incomingPayload.yoyNotes && typeof incomingPayload.yoyNotes === 'object')) {
          mergedPayload.yoyNotes = mergeYoYNotes(oldData.yoyNotes, incomingPayload.yoyNotes);
        }
      } else {
        // branch_manager & cashier: الحفاظ على التارجت العام وإعدادات الشركة والهوية من السحابة
        if (oldData.monthlyTargets) mergedPayload.monthlyTargets = oldData.monthlyTargets;
        if (oldData.monthlyHeroesTargets) mergedPayload.monthlyHeroesTargets = oldData.monthlyHeroesTargets;
        if (oldData.monthlyChampionsTargets) mergedPayload.monthlyChampionsTargets = oldData.monthlyChampionsTargets;
        if (oldData.yoyManualTotals) mergedPayload.yoyManualTotals = oldData.yoyManualTotals;
        if (oldData.yoyNotes) mergedPayload.yoyNotes = oldData.yoyNotes;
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

      const now = Math.max(Date.now(), (Number(state.updatedAt) || 0) + 1);
      const version = body.version || WORKER_VERSION;
      const nextPartitions = splitStateToPartitions(mergedPayload);

      const sizeCheck = validatePartitionsSizeLimit(nextPartitions);
      if (!sizeCheck.ok) {
        return new Response(
          JSON.stringify({
            success: false,
            status: 'payload_too_large',
            part_key: sizeCheck.part_key,
            bytes: sizeCheck.bytes,
            error: `Payload Too Large: partition "${sizeCheck.part_key}" exceeds 950,000 bytes (${sizeCheck.bytes} bytes)`,
          }),
          { status: 413, headers }
        );
      }

      const writeStats = await writeDirtyPartitions(db, nextPartitions, state.rawByKey, now);

      return new Response(
        JSON.stringify({
          success: true,
          status: 'saved',
          bindingConfigured: true,
          storageMode: 'partitioned',
          partitionsCount: writeStats.partitionsCount,
          writtenPartitionsCount: writeStats.writtenPartitionsCount,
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
            storageMode: 'partitioned',
            partitionsCount: 0,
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
          storageMode: 'partitioned',
          partitionsCount: state.rows ? state.rows.length : 0,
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

