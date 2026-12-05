// ================================================================
//  SAMX Shared Cryptography (Cross-Runtime: Node 22 & Cloudflare Workers)
//  Uses Web Crypto API (crypto.subtle) exclusively — zero native deps
// ================================================================

const PBKDF2_ITERATIONS = 100000;
const encoder = new TextEncoder();
const decoder = new TextDecoder();

export function getCrypto() {
  const c = globalThis.crypto;
  if (!c || !c.subtle) {
    throw new Error('Web Crypto API is unavailable in this runtime');
  }
  return c;
}

export function toBase64Url(input) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function fromBase64Url(str) {
  const clean = String(str || '').replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (clean.length % 4)) % 4;
  const padded = clean + '='.repeat(padLen);
  const bin = atob(padded);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

export function toHex(bytes) {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  return Array.from(arr, b => b.toString(16).padStart(2, '0')).join('');
}

export function timingSafeEqualBytes(a, b) {
  if (!(a instanceof Uint8Array) || !(b instanceof Uint8Array)) return false;
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

export function timingSafeEqualStr(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const ab = encoder.encode(a);
  const bb = encoder.encode(b);
  if (ab.length !== bb.length) return false;
  return timingSafeEqualBytes(ab, bb);
}

export function randomBytes(len = 32) {
  const arr = new Uint8Array(len);
  getCrypto().getRandomValues(arr);
  return arr;
}

export function randomBase64Url(len = 32) {
  return toBase64Url(randomBytes(len));
}

export function randomHex(len = 16) {
  return toHex(randomBytes(len));
}

export async function sha256Bytes(input) {
  const data = typeof input === 'string' ? encoder.encode(input) : (input instanceof Uint8Array ? input : new Uint8Array(input));
  const digest = await getCrypto().subtle.digest('SHA-256', data);
  return new Uint8Array(digest);
}

export async function sha256Hex(str) {
  return toHex(await sha256Bytes(String(str)));
}

export async function hashPasswordPBKDF2(password, saltB64Url = null, iterations = PBKDF2_ITERATIONS) {
  const clean = String(password ?? '');
  if (!clean) throw new Error('Password cannot be empty');
  const saltBytes = saltB64Url ? fromBase64Url(saltB64Url) : randomBytes(16);
  const saltStr = toBase64Url(saltBytes);
  const subtle = getCrypto().subtle;
  const keyMaterial = await subtle.importKey('raw', encoder.encode(clean), 'PBKDF2', false, ['deriveBits']);
  const derived = await subtle.deriveBits(
    { name: 'PBKDF2', salt: saltBytes, iterations, hash: 'SHA-256' },
    keyMaterial,
    256
  );
  const hashB64 = toBase64Url(new Uint8Array(derived));
  return {
    passwordHash: `pbkdf2_sha256$${iterations}$${saltStr}$${hashB64}`,
    salt: saltStr,
    hashAlg: 'pbkdf2',
  };
}

export async function verifyPassword(password, userRecord) {
  const input = String(password ?? '');
  if (!input || !userRecord || !userRecord.passwordHash) {
    return { valid: false, needsUpgrade: false };
  }
  const stored = String(userRecord.passwordHash);

  if (stored.startsWith('pbkdf2_sha256$')) {
    const parts = stored.split('$');
    if (parts.length !== 4) return { valid: false, needsUpgrade: false };
    const iterations = Number(parts[1]);
    const saltStr = parts[2];
    const expectedHashB64 = parts[3];
    if (!Number.isFinite(iterations) || iterations < 10000 || !saltStr || !expectedHashB64) {
      return { valid: false, needsUpgrade: false };
    }
    try {
      const saltBytes = fromBase64Url(saltStr);
      const subtle = getCrypto().subtle;
      const keyMaterial = await subtle.importKey('raw', encoder.encode(input), 'PBKDF2', false, ['deriveBits']);
      const derived = await subtle.deriveBits(
        { name: 'PBKDF2', salt: saltBytes, iterations, hash: 'SHA-256' },
        keyMaterial,
        256
      );
      const actualHash = new Uint8Array(derived);
      const expectedHash = fromBase64Url(expectedHashB64);
      const valid = timingSafeEqualBytes(actualHash, expectedHash);
      return { valid, needsUpgrade: false };
    } catch {
      return { valid: false, needsUpgrade: false };
    }
  }

  // Legacy SHA-256 migration path (`w_<hex>`): authenticate once and require rotation
  if (stored.startsWith('w_')) {
    const trimmed = input.trim();
    const candidates = [await sha256Hex(trimmed)];
    if (input !== trimmed) candidates.push(await sha256Hex(input));
    for (const hex of candidates) {
      if (timingSafeEqualStr(`w_${hex}`, stored)) {
        return { valid: true, needsUpgrade: true };
      }
    }
  }

  return { valid: false, needsUpgrade: false };
}

export async function signSessionToken(payloadObj, secretStr) {
  if (!secretStr || secretStr.length < 16) {
    throw new Error('SESSION_SECRET is missing or too short');
  }
  const headerB64 = toBase64Url(encoder.encode(JSON.stringify({ alg: 'HS256', typ: 'JWT' })));
  const payloadB64 = toBase64Url(encoder.encode(JSON.stringify(payloadObj)));
  const signingInput = `${headerB64}.${payloadB64}`;
  const subtle = getCrypto().subtle;
  const key = await subtle.importKey(
    'raw',
    encoder.encode(secretStr),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sigBuf = await subtle.sign('HMAC', key, encoder.encode(signingInput));
  return `${signingInput}.${toBase64Url(new Uint8Array(sigBuf))}`;
}

export async function verifySessionToken(token, secretStr) {
  if (!token || typeof token !== 'string' || !secretStr || secretStr.length < 16) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [headerB64, payloadB64, sigB64] = parts;
  try {
    const subtle = getCrypto().subtle;
    const key = await subtle.importKey(
      'raw',
      encoder.encode(secretStr),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['verify']
    );
    const sigBytes = fromBase64Url(sigB64);
    const ok = await subtle.verify('HMAC', key, sigBytes, encoder.encode(`${headerB64}.${payloadB64}`));
    if (!ok) return null;
    const parsed = JSON.parse(decoder.decode(fromBase64Url(payloadB64)));
    if (!parsed || typeof parsed !== 'object') return null;
    if (typeof parsed.exp !== 'number' || parsed.exp <= Date.now()) return null;
    if (!parsed.uid || !parsed.sid) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function parseCookies(cookieHeader) {
  const out = {};
  if (!cookieHeader || typeof cookieHeader !== 'string') return out;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (!k) continue;
    try {
      out[k] = decodeURIComponent(v);
    } catch {
      out[k] = v;
    }
  }
  return out;
}

export function formatSessionCookie({ name = 'samx_session', value, maxAgeSec, isSecure, sameSite = 'Lax' }) {
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    'Path=/',
    'HttpOnly',
    `SameSite=${sameSite}`,
  ];
  if (typeof maxAgeSec === 'number') {
    parts.push(`Max-Age=${Math.max(0, Math.floor(maxAgeSec))}`);
  }
  if (isSecure) {
    parts.push('Secure');
  }
  return parts.join('; ');
}
