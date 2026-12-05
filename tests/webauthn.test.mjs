import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { webcrypto } from 'node:crypto';
import { createSamxApp } from '../server.js';
import { toBase64Url, sha256Bytes } from '../server-core/crypto.js';

const encoder = new TextEncoder();

// Minimal CBOR encoder for test attestationObject and COSE keys
function encodeCborInt(val) {
  const bytes = [];
  if (val >= 0) {
    if (val < 24) bytes.push(val);
    else if (val < 256) bytes.push(24, val);
    else bytes.push(25, (val >> 8) & 0xff, val & 0xff);
  } else {
    const encoded = -1 - val;
    if (encoded < 24) bytes.push(0x20 | encoded);
    else if (encoded < 256) bytes.push(0x38, encoded);
    else bytes.push(0x39, (encoded >> 8) & 0xff, encoded & 0xff);
  }
  return new Uint8Array(bytes);
}

function encodeCborBytes(u8) {
  const len = u8.length;
  const header = len < 24 ? [0x40 | len] : len < 256 ? [0x58, len] : [0x59, (len >> 8) & 0xff, len & 0xff];
  const out = new Uint8Array(header.length + len);
  out.set(header, 0);
  out.set(u8, header.length);
  return out;
}

function encodeCborText(str) {
  const utf8 = encoder.encode(str);
  const len = utf8.length;
  const header = len < 24 ? [0x60 | len] : [0x78, len];
  const out = new Uint8Array(header.length + len);
  out.set(header, 0);
  out.set(utf8, header.length);
  return out;
}

function encodeCborMap(entries) {
  const parts = [new Uint8Array([0xa0 | entries.length])];
  for (const [k, v] of entries) {
    parts.push(encodeCborValue(k));
    parts.push(encodeCborValue(v));
  }
  const total = parts.reduce((s, p) => s + p.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const p of parts) {
    out.set(p, offset);
    offset += p.length;
  }
  return out;
}

function encodeCborValue(v) {
  if (typeof v === 'number') return encodeCborInt(v);
  if (typeof v === 'string') return encodeCborText(v);
  if (v instanceof Uint8Array) return encodeCborBytes(v);
  if (Array.isArray(v)) return encodeCborMap(v);
  if (v && typeof v === 'object') return encodeCborMap(Object.entries(v));
  throw new Error('Unsupported CBOR test value');
}

// Convert IEEE P1363 (r || s, 64 bytes) from WebCrypto ECDSA into ASN.1 DER expected from authenticators
function p1363ToDer(sigBytes) {
  const encodeInt = (slice) => {
    let i = 0;
    while (i < slice.length - 1 && slice[i] === 0) i++;
    let trimmed = slice.slice(i);
    if (trimmed[0] & 0x80) {
      const prefixed = new Uint8Array(trimmed.length + 1);
      prefixed[0] = 0;
      prefixed.set(trimmed, 1);
      trimmed = prefixed;
    }
    return new Uint8Array([0x02, trimmed.length, ...trimmed]);
  };
  const r = encodeInt(sigBytes.slice(0, 32));
  const s = encodeInt(sigBytes.slice(32, 64));
  return new Uint8Array([0x30, r.length + s.length, ...r, ...s]);
}

function extractCookie(setCookieHeader) {
  if (!setCookieHeader) return '';
  const list = Array.isArray(setCookieHeader) ? setCookieHeader : [setCookieHeader];
  const sessionCookie = list.find(c => c.startsWith('samx_session='));
  return sessionCookie ? sessionCookie.split(';')[0] : '';
}

async function apiFetch(baseUrl, route, opts = {}) {
  const headers = { ...(opts.headers || {}) };
  if (opts.cookie) headers.Cookie = opts.cookie;
  if (opts.body && typeof opts.body === 'object') headers['Content-Type'] = 'application/json';
  const res = await fetch(`${baseUrl}${route}`, {
    method: opts.method || 'GET',
    headers,
    body: opts.body && typeof opts.body === 'object' ? JSON.stringify(opts.body) : opts.body,
  });
  const data = await res.json();
  const setCookie = res.headers.getSetCookie ? res.headers.getSetCookie() : res.headers.get('set-cookie');
  return { status: res.status, data, cookie: extractCookie(setCookie) };
}

describe('SAMX Server-Verified WebAuthn Registration & Assertion', () => {
  let tmpDir;
  let server;
  let baseUrl;
  let ownerCookie;
  let keyPair;
  let credIdBytes;
  let credIdB64;

  before(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'samx-webauthn-test-'));
    const app = createSamxApp({
      dataDir: tmpDir,
      sessionSecret: 'webauthn-test-secret-minimum-32-chars!',
      skipLegacyMigration: true,
    });
    await new Promise(resolve => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });

    const setup = await apiFetch(baseUrl, '/api/auth/setup', {
      method: 'POST',
      body: { username: 'bioowner', fullName: 'Bio Owner', password: 'StrongBioOwner#2026!' },
    });
    assert.equal(setup.status, 201);
    ownerCookie = setup.cookie;

    keyPair = await webcrypto.subtle.generateKey(
      { name: 'ECDSA', namedCurve: 'P-256' },
      true,
      ['sign', 'verify']
    );
    credIdBytes = webcrypto.getRandomValues(new Uint8Array(24));
    credIdB64 = toBase64Url(credIdBytes);
  });

  after(async () => {
    if (server) await new Promise(resolve => server.close(resolve));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  async function buildAuthData({ rpId = '127.0.0.1', flags = 0x05, signCount = 1, includeAttested = false }) {
    const rpHash = await sha256Bytes(rpId);
    const header = new Uint8Array(37);
    header.set(rpHash, 0);
    header[32] = flags;
    new DataView(header.buffer).setUint32(33, signCount, false);
    if (!includeAttested) return header;

    const jwk = await webcrypto.subtle.exportKey('jwk', keyPair.publicKey);
    const x = Buffer.from(jwk.x, 'base64url');
    const y = Buffer.from(jwk.y, 'base64url');
    const cose = encodeCborMap([
      [1, 2],   // kty: EC2
      [3, -7],  // alg: ES256
      [-1, 1],  // crv: P-256
      [-2, new Uint8Array(x)],
      [-3, new Uint8Array(y)],
    ]);
    const aaguid = new Uint8Array(16);
    const lenBuf = new Uint8Array(2);
    new DataView(lenBuf.buffer).setUint16(0, credIdBytes.length, false);
    const out = new Uint8Array(header.length + 16 + 2 + credIdBytes.length + cose.length);
    let pos = 0;
    out.set(header, pos); pos += header.length;
    out.set(aaguid, pos); pos += 16;
    out.set(lenBuf, pos); pos += 2;
    out.set(credIdBytes, pos); pos += credIdBytes.length;
    out.set(cose, pos);
    return out;
  }

  async function signAssertion(authData, clientDataBytes) {
    const clientHash = await sha256Bytes(clientDataBytes);
    const payload = new Uint8Array(authData.length + clientHash.length);
    payload.set(authData, 0);
    payload.set(clientHash, authData.length);
    const rawSig = new Uint8Array(await webcrypto.subtle.sign(
      { name: 'ECDSA', hash: 'SHA-256' },
      keyPair.privateKey,
      payload
    ));
    return p1363ToDer(rawSig);
  }

  it('verifies ECDSA P-256 WebAuthn registration and rejects challenge replay', async () => {
    const regOpts = await apiFetch(baseUrl, '/api/auth/webauthn/register-options', {
      method: 'POST',
      cookie: ownerCookie,
      body: {},
    });
    assert.equal(regOpts.status, 200);
    const { challengeId, options } = regOpts.data;

    const clientDataBytes = encoder.encode(JSON.stringify({
      type: 'webauthn.create',
      challenge: options.challenge,
      origin: baseUrl,
    }));
    const authData = await buildAuthData({
      rpId: options.rp.id,
      flags: 0x45, // UP + UV + AT
      signCount: 1,
      includeAttested: true,
    });
    const attestationObject = encodeCborMap([
      ['fmt', 'none'],
      ['attStmt', []],
      ['authData', authData],
    ]);

    const regPayload = {
      challengeId,
      deviceLabel: 'Test YubiKey',
      credential: {
        id: credIdB64,
        rawId: credIdB64,
        type: 'public-key',
        response: {
          clientDataJSON: toBase64Url(clientDataBytes),
          attestationObject: toBase64Url(attestationObject),
        },
      },
    };

    const verified = await apiFetch(baseUrl, '/api/auth/webauthn/register-verify', {
      method: 'POST',
      cookie: ownerCookie,
      body: regPayload,
    });
    assert.equal(verified.status, 200);
    assert.equal(verified.data.credentialId, credIdB64);

    // Replaying same challengeId must be rejected
    const replay = await apiFetch(baseUrl, '/api/auth/webauthn/register-verify', {
      method: 'POST',
      cookie: ownerCookie,
      body: regPayload,
    });
    assert.equal(replay.status, 400);
  });

  it('verifies ECDSA assertion login and rejects wrong origin, missing UV, counter replay, and forged signature', async () => {
    // 1. Valid login with incrementing counter (2 > 1)
    const opts1 = await apiFetch(baseUrl, '/api/auth/webauthn/login-options', {
      method: 'POST',
      body: { credentialId: credIdB64 },
    });
    assert.equal(opts1.status, 200);
    const clientData1 = encoder.encode(JSON.stringify({
      type: 'webauthn.get',
      challenge: opts1.data.options.challenge,
      origin: baseUrl,
    }));
    const authData1 = await buildAuthData({ rpId: opts1.data.options.rpId, flags: 0x05, signCount: 2 });
    const sig1 = await signAssertion(authData1, clientData1);

    const loginOk = await apiFetch(baseUrl, '/api/auth/webauthn/login-verify', {
      method: 'POST',
      body: {
        challengeId: opts1.data.challengeId,
        assertion: {
          id: credIdB64,
          rawId: credIdB64,
          type: 'public-key',
          response: {
            clientDataJSON: toBase64Url(clientData1),
            authenticatorData: toBase64Url(authData1),
            signature: toBase64Url(sig1),
          },
        },
      },
    });
    assert.equal(loginOk.status, 200);
    assert.equal(loginOk.data.user.username, 'bioowner');
    assert.ok(loginOk.cookie.startsWith('samx_session='));

    // 2. Counter replay rejected (signCount = 2 <= stored 2)
    const optsReplay = await apiFetch(baseUrl, '/api/auth/webauthn/login-options', { method: 'POST', body: {} });
    const clientReplay = encoder.encode(JSON.stringify({
      type: 'webauthn.get',
      challenge: optsReplay.data.options.challenge,
      origin: baseUrl,
    }));
    const authReplay = await buildAuthData({ rpId: optsReplay.data.options.rpId, flags: 0x05, signCount: 2 });
    const sigReplay = await signAssertion(authReplay, clientReplay);
    const resReplay = await apiFetch(baseUrl, '/api/auth/webauthn/login-verify', {
      method: 'POST',
      body: {
        challengeId: optsReplay.data.challengeId,
        assertion: {
          id: credIdB64,
          response: {
            clientDataJSON: toBase64Url(clientReplay),
            authenticatorData: toBase64Url(authReplay),
            signature: toBase64Url(sigReplay),
          },
        },
      },
    });
    assert.equal(resReplay.status, 401);
    assert.match(resReplay.data.error, /counter/i);

    // 3. UV=0 rejected (flags = 0x01 only UP)
    const optsNoUv = await apiFetch(baseUrl, '/api/auth/webauthn/login-options', { method: 'POST', body: {} });
    const clientNoUv = encoder.encode(JSON.stringify({
      type: 'webauthn.get',
      challenge: optsNoUv.data.options.challenge,
      origin: baseUrl,
    }));
    const authNoUv = await buildAuthData({ rpId: optsNoUv.data.options.rpId, flags: 0x01, signCount: 3 });
    const sigNoUv = await signAssertion(authNoUv, clientNoUv);
    const resNoUv = await apiFetch(baseUrl, '/api/auth/webauthn/login-verify', {
      method: 'POST',
      body: {
        challengeId: optsNoUv.data.challengeId,
        assertion: {
          id: credIdB64,
          response: {
            clientDataJSON: toBase64Url(clientNoUv),
            authenticatorData: toBase64Url(authNoUv),
            signature: toBase64Url(sigNoUv),
          },
        },
      },
    });
    assert.equal(resNoUv.status, 401);
    assert.match(resNoUv.data.error, /UV/i);

    // 4. Disallowed origin rejected
    const optsOrigin = await apiFetch(baseUrl, '/api/auth/webauthn/login-options', { method: 'POST', body: {} });
    const clientOrigin = encoder.encode(JSON.stringify({
      type: 'webauthn.get',
      challenge: optsOrigin.data.options.challenge,
      origin: 'https://phishing.example',
    }));
    const authOrigin = await buildAuthData({ rpId: optsOrigin.data.options.rpId, flags: 0x05, signCount: 4 });
    const sigOrigin = await signAssertion(authOrigin, clientOrigin);
    const resOrigin = await apiFetch(baseUrl, '/api/auth/webauthn/login-verify', {
      method: 'POST',
      body: {
        challengeId: optsOrigin.data.challengeId,
        assertion: {
          id: credIdB64,
          response: {
            clientDataJSON: toBase64Url(clientOrigin),
            authenticatorData: toBase64Url(authOrigin),
            signature: toBase64Url(sigOrigin),
          },
        },
      },
    });
    assert.equal(resOrigin.status, 401);
    assert.match(resOrigin.data.error, /origin/i);

    // 5. Forged signature rejected
    const optsForge = await apiFetch(baseUrl, '/api/auth/webauthn/login-options', { method: 'POST', body: {} });
    const clientForge = encoder.encode(JSON.stringify({
      type: 'webauthn.get',
      challenge: optsForge.data.options.challenge,
      origin: baseUrl,
    }));
    const authForge = await buildAuthData({ rpId: optsForge.data.options.rpId, flags: 0x05, signCount: 5 });
    const forgedSig = p1363ToDer(webcrypto.getRandomValues(new Uint8Array(64)));
    const resForge = await apiFetch(baseUrl, '/api/auth/webauthn/login-verify', {
      method: 'POST',
      body: {
        challengeId: optsForge.data.challengeId,
        assertion: {
          id: credIdB64,
          response: {
            clientDataJSON: toBase64Url(clientForge),
            authenticatorData: toBase64Url(authForge),
            signature: toBase64Url(forgedSig),
          },
        },
      },
    });
    assert.equal(resForge.status, 401);
    assert.match(resForge.data.error, /signature/i);
  });
});
