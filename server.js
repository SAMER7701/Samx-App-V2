import express from 'express';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { webcrypto } from 'node:crypto';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const cryptoApi = (globalThis.crypto && globalThis.crypto.subtle) ? globalThis.crypto : webcrypto;

const app = express();
const cliArgs = process.argv.slice(2);
const readCliArg = (flag) => {
  const idx = cliArgs.indexOf(flag);
  if (idx !== -1 && cliArgs[idx + 1]) return cliArgs[idx + 1];
  const eq = cliArgs.find(a => a.startsWith(`${flag}=`));
  return eq ? eq.slice(flag.length + 1) : '';
};
const PORT = Number(readCliArg('--port') || process.env.PORT) || 3000;
const HOST = readCliArg('--host') || process.env.HOST || '0.0.0.0';
const SERVER_VERSION = '25.7.0';
const SESSION_TTL_DEFAULT_MS = 24 * 60 * 60 * 1000;
const SESSION_TTL_REMEMBER_MS = 30 * 24 * 60 * 60 * 1000;
const PBKDF2_ITERATIONS = 100000;
const MAX_AUDIT_RECORDS = 1000;
const AUDIT_CHUNK_SIZE = 250;
const MAX_PARTITION_BYTES = 950000;
const MAX_EXPORT_IMAGE_DATA_CHARS = 4500000;
const MAX_POS_OCR_BASE64_CHARS = 4000000;
const POS_OCR_ALLOWED_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);

const LOCAL_DATA_DIR = path.join(__dirname, '.samx-data');
const LOCAL_PARTITIONS_DIR = path.join(LOCAL_DATA_DIR, 'partitions');
const LOCAL_META_FILE = path.join(LOCAL_DATA_DIR, 'meta.json');
const LOCAL_SYNC_FILE = path.join(__dirname, '.samx-local-sync.json');
const LOCAL_AUTH_SECRET_FILE = path.join(__dirname, '.samx-auth-secret');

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
    rememberMe: Boolean(rememberMe),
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
app.use(express.urlencoded({ extended: false, limit: '10mb' }));

app.use((err, req, res, next) => {
  if (err && (err.type === 'entity.too.large' || err.status === 413)) {
    return res.status(413).json({ success: false, error: 'Payload Too Large' });
  }
  return next(err);
});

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
      part_key: 'users',
      part_type: 'users',
      payload: JSON.stringify({
        users: Array.isArray(safeData.users) ? safeData.users : [],
      }),
    },
    {
      part_key: 'core',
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
      part_key: 'branding',
      part_type: 'branding',
      payload: JSON.stringify({
        branding: safeData.branding !== undefined ? safeData.branding : null,
      }),
    },
  ];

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

    if (partKey === 'users' || partType === 'users') {
      if (parsed && Array.isArray(parsed.users)) assembled.users = parsed.users;
      else if (Array.isArray(parsed)) assembled.users = parsed;
    } else if (partKey === 'core' || partType === 'core') {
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
    } else if (partKey === 'branding' || partType === 'branding') {
      if (parsed && typeof parsed === 'object' && Object.prototype.hasOwnProperty.call(parsed, 'branding')) {
        assembled.branding = parsed.branding;
      } else {
        assembled.branding = parsed;
      }
    } else if (partType === 'month' || partKey.startsWith('month:')) {
      if (parsed && typeof parsed === 'object') {
        if (parsed.daily && typeof parsed.daily === 'object') Object.assign(assembled.daily, parsed.daily);
        if (parsed.attendance && typeof parsed.attendance === 'object') Object.assign(assembled.attendance, parsed.attendance);
        if (parsed.closedDays && typeof parsed.closedDays === 'object') Object.assign(assembled.closedDays, parsed.closedDays);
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
  return { data: assembled, updatedAt: maxUpdatedAt || null, rawByKey };
}

function getPartitionFilePath(partKey) {
  const safeName = String(partKey).replace(/[^a-zA-Z0-9._-]/g, '_') + '.json';
  return path.join(LOCAL_PARTITIONS_DIR, safeName);
}

function ensureLocalPartitionsReady() {
  fs.mkdirSync(LOCAL_PARTITIONS_DIR, { recursive: true });
  const existingFiles = fs.readdirSync(LOCAL_PARTITIONS_DIR).filter(f => f.endsWith('.json'));
  if (existingFiles.length > 0) return;

  if (!fs.existsSync(LOCAL_SYNC_FILE)) return;
  try {
    const legacy = JSON.parse(fs.readFileSync(LOCAL_SYNC_FILE, 'utf-8'));
    if (legacy && legacy.payload && typeof legacy.payload === 'object') {
      const ts = Number(legacy.updated_at) || Date.now();
      const parts = splitStateToPartitions(legacy.payload);
      for (const part of parts) {
        fs.writeFileSync(
          getPartitionFilePath(part.part_key),
          JSON.stringify({ part_key: part.part_key, part_type: part.part_type, payload: part.payload, updated_at: ts }),
          'utf-8'
        );
      }
      fs.writeFileSync(LOCAL_META_FILE, JSON.stringify({ version: legacy.version || SERVER_VERSION, updated_at: ts }), 'utf-8');
    }
  } catch (e) {}
}

function readLocalPartitionRows() {
  ensureLocalPartitionsReady();
  const files = fs.readdirSync(LOCAL_PARTITIONS_DIR).filter(f => f.endsWith('.json'));
  const rows = [];
  for (const file of files) {
    try {
      const row = JSON.parse(fs.readFileSync(path.join(LOCAL_PARTITIONS_DIR, file), 'utf-8'));
      if (row && row.part_key) rows.push(row);
    } catch (e) {}
  }
  let meta = null;
  try {
    if (fs.existsSync(LOCAL_META_FILE)) {
      meta = JSON.parse(fs.readFileSync(LOCAL_META_FILE, 'utf-8'));
    }
  } catch (e) {}
  return { rows, meta };
}

function readLocalUsersPartition() {
  ensureLocalPartitionsReady();
  const filePath = getPartitionFilePath('users');
  if (!fs.existsSync(filePath)) return [];
  try {
    const row = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
    const parsed = typeof row.payload === 'string' ? JSON.parse(row.payload) : row.payload;
    return (parsed && Array.isArray(parsed.users)) ? parsed.users : (Array.isArray(parsed) ? parsed : []);
  } catch (e) {
    return [];
  }
}

function writeLocalUsersPartition(users, updatedAt) {
  fs.mkdirSync(LOCAL_PARTITIONS_DIR, { recursive: true });
  const ts = Number(updatedAt) || Date.now();
  const payload = JSON.stringify({ users: Array.isArray(users) ? users : [] });
  fs.writeFileSync(
    getPartitionFilePath('users'),
    JSON.stringify({ part_key: 'users', part_type: 'users', payload, updated_at: ts }),
    'utf-8'
  );
}

function writeLocalPartitionedStore(partitions, oldRawMap, version, updatedAt) {
  fs.mkdirSync(LOCAL_PARTITIONS_DIR, { recursive: true });
  const nextKeySet = new Set(partitions.map(p => p.part_key));
  let writtenCount = 0;

  for (const part of partitions) {
    if (!oldRawMap || oldRawMap.get(part.part_key) !== part.payload) {
      fs.writeFileSync(
        getPartitionFilePath(part.part_key),
        JSON.stringify({ part_key: part.part_key, part_type: part.part_type, payload: part.payload, updated_at: updatedAt }),
        'utf-8'
      );
      writtenCount++;
    }
  }

  if (oldRawMap && oldRawMap.size > 0) {
    for (const oldKey of oldRawMap.keys()) {
      if (!nextKeySet.has(oldKey) && (oldKey.startsWith('audit:') || oldKey.startsWith('month:'))) {
        const oldPath = getPartitionFilePath(oldKey);
        if (fs.existsSync(oldPath)) {
          fs.unlinkSync(oldPath);
          writtenCount++;
        }
      }
    }
  }

  fs.writeFileSync(LOCAL_META_FILE, JSON.stringify({ version, updated_at: updatedAt }), 'utf-8');
  return {
    partitionsCount: partitions.length,
    writtenPartitionsCount: writtenCount,
  };
}

function readLocalStore() {
  const { rows, meta } = readLocalPartitionRows();
  if (rows.length === 0) return null;
  const assembled = assemblePartitionsToState(rows);
  if (!assembled.data) return null;
  return {
    payload: assembled.data,
    version: (meta && meta.version) || SERVER_VERSION,
    updated_at: assembled.updatedAt || (meta && meta.updated_at) || Date.now(),
    rows,
    rawByKey: assembled.rawByKey,
  };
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
    storageMode: 'local-partitioned',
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

    let users = readLocalUsersPartition();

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
      writeLocalUsersPartition([adminUser], now);
      users = [adminUser];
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
      writeLocalUsersPartition(nextUsers, Date.now());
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

// ================================================================
//  POST /api/auth/refresh — Renew Valid Signed Bearer Session Token
// ================================================================
app.post('/api/auth/refresh', async (req, res) => {
  res.set({
    'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
    'Pragma': 'no-cache',
    'Expires': '0',
  });

  try {
    const secret = getAuthSecret();
    const tokenPayload = await verifySessionToken(req.headers.authorization || '', secret);
    if (!tokenPayload) {
      return res.status(401).json({ success: false, status: 'unauthorized', error: 'Authentication required' });
    }

    const users = readLocalUsersPartition();
    const userId = String(tokenPayload.sub || '');
    const userName = normalizeDigits(String(tokenPayload.username || '')).trim().toLowerCase();

    let liveUser = null;
    if (Array.isArray(users) && users.length > 0) {
      liveUser = users.find(u =>
        u && (
          (userId && String(u.id || '') === userId) ||
          (userName && normalizeDigits(String(u.username || '')).trim().toLowerCase() === userName)
        )
      ) || null;
      if (!liveUser) {
        return res.status(401).json({ success: false, status: 'unauthorized', error: 'Authentication required' });
      }
    }

    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const rememberMe = Boolean(body.rememberMe === true || tokenPayload.rememberMe);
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

    return res.json({
      success: true,
      token,
      expiresAt,
      rememberMe,
      user: stripSensitiveUserFields(nextIdentity),
    });
  } catch (e) {
    console.error('[SAMX Auth Refresh Error]:', e);
    return res.status(500).json({ success: false, error: 'Token refresh error' });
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
      return res.json({
        success: true,
        status: 'empty',
        bindingConfigured: true,
        storageMode: 'local-partitioned',
        partitionsCount: 0,
        data: null,
        updated_at: null,
        version: SERVER_VERSION,
      });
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
      storageMode: 'local-partitioned',
      partitionsCount: content.rows ? content.rows.length : 0,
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

    const { content, existingData, existingUsers, userRole, userBranchId } = authCtx;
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

      // Block reopening closed days by non-admins (canonical keys, branch-scoped, ignore stale copies)
      const oldDaily = canonicalizeDailyMap(existingData.daily);
      const incDaily = canonicalizeDailyMap(incomingPayload.daily);
      const oldClosed = canonicalizeClosedDaysMap(existingData.closedDays, oldDaily);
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
        mergedPayload.closedDays = canonicalizeClosedDaysMap({
          ...canonicalizeClosedDaysMap(existingData.closedDays, mergedPayload.daily),
          ...canonicalizeClosedDaysMap(scopedIncomingClosed, mergedPayload.daily),
        }, mergedPayload.daily);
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
      if ((existingData.yoyManualTotals && typeof existingData.yoyManualTotals === 'object') || (incomingPayload.yoyManualTotals && typeof incomingPayload.yoyManualTotals === 'object')) {
        mergedPayload.yoyManualTotals = mergeYoYManualTotals(existingData.yoyManualTotals, incomingPayload.yoyManualTotals);
      }
      if ((existingData.yoyNotes && typeof existingData.yoyNotes === 'object') || (incomingPayload.yoyNotes && typeof incomingPayload.yoyNotes === 'object')) {
        mergedPayload.yoyNotes = mergeYoYNotes(existingData.yoyNotes, incomingPayload.yoyNotes);
      }
    } else {
      if (existingData.monthlyTargets) mergedPayload.monthlyTargets = existingData.monthlyTargets;
      if (existingData.monthlyHeroesTargets) mergedPayload.monthlyHeroesTargets = existingData.monthlyHeroesTargets;
      if (existingData.monthlyChampionsTargets) mergedPayload.monthlyChampionsTargets = existingData.monthlyChampionsTargets;
      if (existingData.yoyManualTotals) mergedPayload.yoyManualTotals = existingData.yoyManualTotals;
      if (existingData.yoyNotes) mergedPayload.yoyNotes = existingData.yoyNotes;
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
    const now = Math.max(Date.now(), (Number(content?.updated_at) || 0) + 1);
    const nextPartitions = splitStateToPartitions(mergedPayload);

    for (const part of nextPartitions) {
      const byteLength = Buffer.byteLength(part.payload, 'utf8');
      if (byteLength > MAX_PARTITION_BYTES) {
        return res.status(413).json({
          success: false,
          status: 'payload_too_large',
          part_key: part.part_key,
          bytes: byteLength,
          error: `Payload Too Large: partition "${part.part_key}" exceeds 950,000 bytes (${byteLength} bytes)`,
        });
      }
    }

    const writeStats = writeLocalPartitionedStore(nextPartitions, content ? content.rawByKey : null, version, now);

    return res.json({
      success: true,
      bindingConfigured: true,
      storageMode: 'local-partitioned',
      partitionsCount: writeStats.partitionsCount,
      writtenPartitionsCount: writeStats.writtenPartitionsCount,
      updated_at: now,
      version,
      auditRecordsCount: mergedPayload.activityLog.length,
    });
  } catch (e) {
    console.error('[SAMX Sync POST Error]:', e);
    return res.status(500).json({ success: false, error: e.message });
  }
});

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

app.post('/api/export-image', async (req, res) => {
  try {
    const body = (req.body && typeof req.body === 'object') ? req.body : {};
    const tokenField = typeof body.token === 'string' ? body.token : '';
    const imageData = typeof body.imageData === 'string' ? body.imageData : '';
    const filenameField = typeof body.filename === 'string' ? body.filename : '';

    const reqAuthHeader = String(req.headers.authorization || '');
    const authHeader = reqAuthHeader.startsWith('Bearer ')
      ? reqAuthHeader
      : (tokenField ? `Bearer ${tokenField.trim()}` : '');

    const secret = getAuthSecret();
    const tokenPayload = await verifySessionToken(authHeader, secret);
    if (!tokenPayload) {
      return res.status(401).json({ success: false, status: 'unauthorized', error: 'Authentication required' });
    }

    if (!imageData) {
      return res.status(400).json({ success: false, error: 'Missing imageData' });
    }

    if (imageData.length > MAX_EXPORT_IMAGE_DATA_CHARS) {
      return res.status(413).json({ success: false, error: 'Payload Too Large' });
    }

    const dataUrlMatch = imageData.match(/^data:(image\/jpeg|image\/png);base64,([A-Za-z0-9+/=\r\n]+)$/);
    if (!dataUrlMatch) {
      return res.status(400).json({ success: false, error: 'Unsupported MIME type or invalid imageData' });
    }

    const mimeType = dataUrlMatch[1];
    const base64Clean = dataUrlMatch[2].replace(/[\r\n]/g, '');
    if (!base64Clean || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64Clean) || (base64Clean.length % 4) !== 0) {
      return res.status(400).json({ success: false, error: 'Invalid base64 image data' });
    }

    const buffer = Buffer.from(base64Clean, 'base64');
    if (!buffer || buffer.length === 0) {
      return res.status(400).json({ success: false, error: 'Empty decoded image' });
    }

    const safeFilename = sanitizeExportFilename(filenameField);
    res.set({
      'Content-Type': mimeType,
      'Content-Disposition': `attachment; filename="${safeFilename}"`,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-store',
    });
    return res.status(200).send(buffer);
  } catch (e) {
    console.error('[SAMX Export Image Error]:', e);
    return res.status(500).json({ success: false, error: 'Image export failed' });
  }
});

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

const POS_OCR_DEFAULT_MODELS = ['gemini-helium', 'gemini-3.5-flash-lite'];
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

app.post('/api/pos-ocr', async (req, res) => {
  try {
    const secret = getAuthSecret();
    const tokenPayload = await verifySessionToken(String(req.headers.authorization || ''), secret);
    if (!tokenPayload) {
      return res.status(401).json({ success: false, code: 'UNAUTHORIZED', error: 'Authentication required' });
    }

    const role = String(tokenPayload.role || 'viewer');
    if (role === 'viewer') {
      return res.status(403).json({ success: false, code: 'FORBIDDEN', error: 'Daily sales entry permission required' });
    }
    if (role !== 'admin') {
      try {
        const usersPart = readUsersPartition();
        const userRec = (usersPart.users || []).find(u => u && (
          (tokenPayload.sub && String(u.id || '') === String(tokenPayload.sub)) ||
          (tokenPayload.username && String(u.username || '').toLowerCase() === String(tokenPayload.username).toLowerCase())
        ));
        if (userRec && userRec.permissions && userRec.permissions.enterDailySales === false) {
          return res.status(403).json({ success: false, code: 'FORBIDDEN', error: 'Daily sales entry permission required' });
        }
      } catch (e) {
        // Token role already checked as non-viewer
      }
    }

    const body = (req.body && typeof req.body === 'object') ? req.body : {};
    const rawBase64 = typeof body.imageBase64 === 'string' ? body.imageBase64.trim() : '';
    let mimeType = typeof body.mimeType === 'string' ? body.mimeType.trim().toLowerCase() : '';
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
      return res.status(400).json({ success: false, code: 'INVALID_MIME', reason: 'INVALID_MIME', error: 'Unsupported image MIME type' });
    }
    if (!cleanBase64) {
      return res.status(400).json({ success: false, code: 'MISSING_IMAGE', reason: 'MISSING_IMAGE', error: 'Missing image payload' });
    }
    if (cleanBase64.length > MAX_POS_OCR_BASE64_CHARS) {
      return res.status(413).json({ success: false, code: 'PAYLOAD_TOO_LARGE', reason: 'PAYLOAD_TOO_LARGE', error: 'Image is too large' });
    }
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(cleanBase64) || (cleanBase64.length % 4) !== 0) {
      return res.status(400).json({ success: false, code: 'INVALID_BASE64', reason: 'INVALID_BASE64', error: 'Invalid base64 image data' });
    }

    const apiKey = String(process.env.GEMINI_API_KEY || '').trim();
    if (!apiKey) {
      return res.status(503).json({
        success: false,
        code: 'OCR_UNAVAILABLE',
        reason: 'MISSING_KEY',
        error: 'POS OCR service is not configured',
      });
    }

    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });

    const envModel = String(process.env.GEMINI_POS_MODEL || '').trim();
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
        let timer = null;
        try {
          const reqParams = {
            model,
            system_instruction: POS_OCR_SYSTEM_INSTRUCTION,
            input: [
              { type: 'image', mime_type: mimeType, data: cleanBase64 },
              { type: 'text', text: POS_OCR_USER_PROMPT },
            ],
            response_format: {
              type: 'text',
              mime_type: 'application/json',
            },
            store: false,
          };
          if (model === 'gemini-helium' || model === 'gemini-3.5-flash-lite') {
            reqParams.generation_config = { thinking_level: 'minimal' };
          }
          const interaction = await Promise.race([
            ai.interactions.create(reqParams),
            new Promise((_, reject) => {
              timer = setTimeout(() => {
                const timeoutErr = new Error(`Request timed out after ${POS_OCR_TIMEOUT_MS}ms`);
                timeoutErr.name = 'TimeoutError';
                timeoutErr.status = 504;
                reject(timeoutErr);
              }, POS_OCR_TIMEOUT_MS);
            }),
          ]);

          const outText = stripJsonCodeFences(interaction?.output_text || '');
          if (!outText) {
            attempts.push(`${model}:empty`);
            console.error('[pos-ocr]', { model, status: 200, message: 'Empty output_text' });
            return res.status(422).json({
              success: false,
              code: 'OCR_EMPTY_RESULT',
              reason: 'EMPTY_RESULT',
              attempts,
              error: 'Could not extract data from the image',
            });
          }

          let parsed;
          try {
            parsed = JSON.parse(outText);
          } catch (parseErr) {
            attempts.push(`${model}:parse_error`);
            console.error('[pos-ocr]', { model, status: 200, message: 'JSON parse error' });
            return res.status(422).json({
              success: false,
              code: 'OCR_PARSE_ERROR',
              reason: 'PARSE_ERROR',
              attempts,
              error: 'Could not parse OCR response',
            });
          }

          attempts.push(`${model}:200`);
          const data = sanitizePosOcrResult(parsed);
          return res.status(200).json({ success: true, data });
        } catch (err) {
          const isTimeout = Boolean(err?.name === 'AbortError' || err?.name === 'TimeoutError');
          const statusNum = isTimeout ? 504 : Number(err?.status || err?.statusCode || err?.code || 0);
          const safeMsg = isTimeout
            ? `Request timed out after ${POS_OCR_TIMEOUT_MS}ms`
            : scrubPosOcrSecret(err?.message || 'Upstream request failed', apiKey);
          const isQuota = !isTimeout && (statusNum === 429 || /quota|rate.?limit|resource_exhausted/i.test(safeMsg));
          const reason = isTimeout
            ? 'UPSTREAM_TIMEOUT'
            : (isQuota ? 'UPSTREAM_429' : (statusNum > 0 ? toPosOcrErrorReason(statusNum) : 'NETWORK_ERROR'));
          const effectiveStatus = isQuota ? 429 : statusNum;
          lastReason = reason;
          lastStatus = effectiveStatus || 503;
          attempts.push(`${model}:${isTimeout ? 'timeout' : (effectiveStatus || 'network_error')}`);
          console.error('[pos-ocr]', { model, status: effectiveStatus || 0, message: safeMsg, attempt: tryIdx + 1 });

          if (!isTimeout && effectiveStatus === 503 && i === 0 && tryIdx === 0) {
            await new Promise(resolve => setTimeout(resolve, POS_OCR_503_RETRY_DELAY_MS));
            continue;
          }
          if (hasNext && (isTimeout || shouldFallbackPosOcrModel(effectiveStatus, safeMsg))) {
            break;
          }
          if (reason === 'UPSTREAM_429') {
            return res.status(429).json({
              success: false,
              code: 'OCR_QUOTA_EXCEEDED',
              reason: 'UPSTREAM_429',
              attempts,
              error: 'POS OCR quota exceeded',
            });
          }
          return res.status(503).json({
            success: false,
            code: 'OCR_UNAVAILABLE',
            reason,
            attempts,
            error: 'POS OCR service temporarily unavailable',
          });
        } finally {
          if (timer) clearTimeout(timer);
        }
      }
    }

    return res.status(lastStatus === 429 ? 429 : 503).json({
      success: false,
      code: lastStatus === 429 ? 'OCR_QUOTA_EXCEEDED' : 'OCR_UNAVAILABLE',
      reason: lastStatus === 429 ? 'UPSTREAM_429' : lastReason,
      attempts,
      error: lastStatus === 429 ? 'POS OCR quota exceeded' : 'POS OCR service temporarily unavailable',
    });
  } catch (e) {
    const safeMsg = scrubPosOcrSecret(e?.message || 'Unexpected error', process.env.GEMINI_API_KEY || '');
    console.error('[pos-ocr]', { model: 'init', status: 0, message: safeMsg });
    return res.status(503).json({
      success: false,
      code: 'OCR_UNAVAILABLE',
      reason: 'NETWORK_ERROR',
      error: 'POS OCR service temporarily unavailable',
    });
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

const server = app.listen(PORT, HOST, () => {
  console.log(`[SAMX Server v${SERVER_VERSION}] Serving SAMX app on http://${HOST}:${PORT}`);
});

const shutdown = () => {
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 2000).unref();
};
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

