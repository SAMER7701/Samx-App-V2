// ================================================================
//  SAMX Server-Side WebAuthn Verification (ES256 & RS256)
//  Pure Web Crypto + CBOR/COSE decoder (Node 22 & Cloudflare Workers)
// ================================================================

import { fromBase64Url, toBase64Url, sha256Bytes, timingSafeEqualBytes, getCrypto } from './crypto.js';

const decoder = new TextDecoder();

// Minimal deterministic CBOR decoder for WebAuthn attestationObject & COSE keys
export function decodeCbor(bytes, offset = 0) {
  if (!(bytes instanceof Uint8Array)) bytes = new Uint8Array(bytes);
  if (offset >= bytes.length) throw new Error('CBOR: unexpected end of buffer');

  const initial = bytes[offset++];
  const major = initial >> 5;
  const addl = initial & 0x1f;

  const readUint = (lenBytes) => {
    if (offset + lenBytes > bytes.length) throw new Error('CBOR: truncated integer');
    let val = 0;
    for (let i = 0; i < lenBytes; i++) {
      val = val * 256 + bytes[offset++];
    }
    return val;
  };

  let arg = 0;
  let indefinite = false;
  if (addl < 24) {
    arg = addl;
  } else if (addl === 24) {
    arg = readUint(1);
  } else if (addl === 25) {
    arg = readUint(2);
  } else if (addl === 26) {
    arg = readUint(4);
  } else if (addl === 27) {
    // 64-bit unsigned integer
    const hi = readUint(4);
    const lo = readUint(4);
    arg = hi * 4294967296 + lo;
  } else if (addl === 31) {
    indefinite = true;
  } else {
    throw new Error(`CBOR: unsupported additional info ${addl}`);
  }

  switch (major) {
    case 0: // Unsigned integer
      return { value: arg, offset };
    case 1: // Negative integer (-1 - arg)
      return { value: -1 - arg, offset };
    case 2: { // Byte string
      if (indefinite) {
        const chunks = [];
        let total = 0;
        while (bytes[offset] !== 0xff) {
          const item = decodeCbor(bytes, offset);
          chunks.push(item.value);
          total += item.value.length;
          offset = item.offset;
        }
        offset++;
        const out = new Uint8Array(total);
        let pos = 0;
        for (const c of chunks) { out.set(c, pos); pos += c.length; }
        return { value: out, offset };
      }
      if (offset + arg > bytes.length) throw new Error('CBOR: truncated byte string');
      const slice = bytes.slice(offset, offset + arg);
      return { value: slice, offset: offset + arg };
    }
    case 3: { // Text string
      if (offset + arg > bytes.length) throw new Error('CBOR: truncated text string');
      const text = decoder.decode(bytes.slice(offset, offset + arg));
      return { value: text, offset: offset + arg };
    }
    case 4: { // Array
      const arr = [];
      if (indefinite) {
        while (bytes[offset] !== 0xff) {
          const item = decodeCbor(bytes, offset);
          arr.push(item.value);
          offset = item.offset;
        }
        return { value: arr, offset: offset + 1 };
      }
      for (let i = 0; i < arg; i++) {
        const item = decodeCbor(bytes, offset);
        arr.push(item.value);
        offset = item.offset;
      }
      return { value: arr, offset };
    }
    case 5: { // Map (preserves numeric & string keys cleanly via Map)
      const map = new Map();
      if (indefinite) {
        while (bytes[offset] !== 0xff) {
          const k = decodeCbor(bytes, offset);
          const v = decodeCbor(bytes, k.offset);
          map.set(k.value, v.value);
          offset = v.offset;
        }
        return { value: map, offset: offset + 1 };
      }
      for (let i = 0; i < arg; i++) {
        const k = decodeCbor(bytes, offset);
        const v = decodeCbor(bytes, k.offset);
        map.set(k.value, v.value);
        offset = v.offset;
      }
      return { value: map, offset };
    }
    case 6: { // Tag
      return decodeCbor(bytes, offset);
    }
    case 7: { // Simple / break
      if (addl === 20) return { value: false, offset };
      if (addl === 21) return { value: true, offset };
      if (addl === 22) return { value: null, offset };
      if (addl === 23) return { value: undefined, offset };
      return { value: arg, offset };
    }
    default:
      throw new Error(`CBOR: unknown major type ${major}`);
  }
}

export function coseMapToJwk(coseMap) {
  if (!(coseMap instanceof Map)) {
    throw new Error('Invalid COSE public key structure');
  }
  const kty = coseMap.get(1);
  const alg = coseMap.get(3);

  // EC2 (P-256, ES256 = -7)
  if (kty === 2 && alg === -7) {
    const crv = coseMap.get(-1);
    const x = coseMap.get(-2);
    const y = coseMap.get(-3);
    if (crv !== 1 || !(x instanceof Uint8Array) || !(y instanceof Uint8Array) || x.length !== 32 || y.length !== 32) {
      throw new Error('Unsupported EC2 curve or key coordinates');
    }
    return {
      alg: -7,
      jwk: {
        kty: 'EC',
        crv: 'P-256',
        x: toBase64Url(x),
        y: toBase64Url(y),
        ext: true,
      },
    };
  }

  // RSA (RS256 = -257)
  if (kty === 3 && alg === -257) {
    const n = coseMap.get(-1);
    const e = coseMap.get(-2);
    if (!(n instanceof Uint8Array) || !(e instanceof Uint8Array) || n.length < 128) {
      throw new Error('Invalid RSA COSE public key');
    }
    return {
      alg: -257,
      jwk: {
        kty: 'RSA',
        n: toBase64Url(n),
        e: toBase64Url(e),
        ext: true,
      },
    };
  }

  throw new Error(`Unsupported WebAuthn key type/algorithm (kty=${kty}, alg=${alg})`);
}

export function parseAuthenticatorData(authData) {
  const bytes = authData instanceof Uint8Array ? authData : new Uint8Array(authData);
  if (bytes.length < 37) {
    throw new Error('AuthenticatorData is shorter than 37 bytes');
  }
  const rpIdHash = bytes.slice(0, 32);
  const flags = bytes[32];
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const signCount = view.getUint32(33, false);

  const up = (flags & 0x01) !== 0; // User Present
  const uv = (flags & 0x04) !== 0; // User Verified
  const at = (flags & 0x40) !== 0; // Attested credential data included
  const ed = (flags & 0x80) !== 0; // Extension data included

  let attestedCredential = null;
  if (at) {
    if (bytes.length < 55) throw new Error('AuthenticatorData missing attested credential header');
    const aaguid = bytes.slice(37, 53);
    const credLen = view.getUint16(53, false);
    if (55 + credLen >= bytes.length) throw new Error('AuthenticatorData truncated credentialId');
    const credentialIdBytes = bytes.slice(55, 55 + credLen);
    const coseResult = decodeCbor(bytes, 55 + credLen);
    attestedCredential = {
      aaguid,
      credentialIdBytes,
      credentialId: toBase64Url(credentialIdBytes),
      coseKeyMap: coseResult.value,
    };
  }

  return { rpIdHash, flags, signCount, up, uv, at, ed, attestedCredential };
}

export function derToP1363(derSig, componentSize = 32) {
  const bytes = derSig instanceof Uint8Array ? derSig : new Uint8Array(derSig);
  if (bytes.length < 8 || bytes[0] !== 0x30) {
    throw new Error('Invalid ASN.1 DER ECDSA signature');
  }
  let pos = 1;
  let seqLen = bytes[pos++];
  if (seqLen & 0x80) {
    const count = seqLen & 0x7f;
    seqLen = 0;
    for (let i = 0; i < count; i++) seqLen = (seqLen << 8) | bytes[pos++];
  }
  if (bytes[pos++] !== 0x02) throw new Error('DER ECDSA missing R integer');
  const rLen = bytes[pos++];
  let r = bytes.slice(pos, pos + rLen);
  pos += rLen;

  if (bytes[pos++] !== 0x02) throw new Error('DER ECDSA missing S integer');
  const sLen = bytes[pos++];
  let s = bytes.slice(pos, pos + sLen);

  while (r.length > componentSize && r[0] === 0) r = r.slice(1);
  while (s.length > componentSize && s[0] === 0) s = s.slice(1);
  if (r.length > componentSize || s.length > componentSize) {
    throw new Error('DER ECDSA component exceeds coordinate size');
  }

  const out = new Uint8Array(componentSize * 2);
  out.set(r, componentSize - r.length);
  out.set(s, componentSize * 2 - s.length);
  return out;
}

function validateClientData(clientDataB64, expectedType, expectedChallenge, expectedOrigins) {
  const clientDataBytes = fromBase64Url(clientDataB64);
  const clientData = JSON.parse(decoder.decode(clientDataBytes));
  if (!clientData || clientData.type !== expectedType) {
    throw new Error(`Invalid WebAuthn clientData type: ${clientData?.type}`);
  }
  if (clientData.challenge !== expectedChallenge) {
    throw new Error('WebAuthn challenge mismatch');
  }
  if (!Array.isArray(expectedOrigins) || !expectedOrigins.includes(clientData.origin)) {
    throw new Error(`WebAuthn origin not allowed: ${clientData.origin}`);
  }
  return { clientData, clientDataBytes };
}

export async function verifyRegistrationResponse({
  credential,
  expectedChallenge,
  expectedOrigins,
  expectedRpId,
}) {
  if (!credential || !credential.response) {
    throw new Error('Missing WebAuthn registration response');
  }
  const { clientDataJSON, attestationObject } = credential.response;
  if (!clientDataJSON || !attestationObject) {
    throw new Error('Missing clientDataJSON or attestationObject');
  }

  validateClientData(clientDataJSON, 'webauthn.create', expectedChallenge, expectedOrigins);

  const attBytes = fromBase64Url(attestationObject);
  const attDecoded = decodeCbor(attBytes, 0).value;
  if (!(attDecoded instanceof Map)) {
    throw new Error('Invalid attestationObject CBOR map');
  }
  const authDataBytes = attDecoded.get('authData');
  if (!(authDataBytes instanceof Uint8Array)) {
    throw new Error('Missing authData inside attestationObject');
  }

  const parsed = parseAuthenticatorData(authDataBytes);
  const expectedRpIdHash = await sha256Bytes(expectedRpId);
  if (!timingSafeEqualBytes(parsed.rpIdHash, expectedRpIdHash)) {
    throw new Error('WebAuthn RP ID hash mismatch');
  }
  if (!parsed.up) {
    throw new Error('WebAuthn user presence flag (UP) not set');
  }
  if (!parsed.uv) {
    throw new Error('WebAuthn user verification (UV / biometric) flag not set');
  }
  if (!parsed.at || !parsed.attestedCredential) {
    throw new Error('WebAuthn attested credential data missing');
  }

  const { jwk, alg } = coseMapToJwk(parsed.attestedCredential.coseKeyMap);
  return {
    credentialId: parsed.attestedCredential.credentialId,
    publicKeyJwk: jwk,
    alg,
    counter: parsed.signCount,
    rpId: expectedRpId,
  };
}

export async function verifyAssertionResponse({
  assertion,
  credentialRecord,
  expectedChallenge,
  expectedOrigins,
  expectedRpId,
}) {
  if (!assertion || !assertion.response || !credentialRecord) {
    throw new Error('Missing WebAuthn assertion or stored credential');
  }
  const { clientDataJSON, authenticatorData, signature } = assertion.response;
  if (!clientDataJSON || !authenticatorData || !signature) {
    throw new Error('Incomplete WebAuthn assertion payload');
  }

  const { clientDataBytes } = validateClientData(clientDataJSON, 'webauthn.get', expectedChallenge, expectedOrigins);

  const authDataBytes = fromBase64Url(authenticatorData);
  const parsed = parseAuthenticatorData(authDataBytes);
  const expectedRpIdHash = await sha256Bytes(expectedRpId);
  if (!timingSafeEqualBytes(parsed.rpIdHash, expectedRpIdHash)) {
    throw new Error('WebAuthn RP ID hash mismatch');
  }
  if (!parsed.up) {
    throw new Error('WebAuthn user presence flag (UP) not set');
  }
  if (!parsed.uv) {
    throw new Error('WebAuthn user verification (UV / biometric) flag not set');
  }
  if ((credentialRecord.counter > 0 || parsed.signCount > 0) && parsed.signCount <= credentialRecord.counter) {
    throw new Error('WebAuthn signature counter replay detected');
  }

  const clientDataHash = await sha256Bytes(clientDataBytes);
  const signedBytes = new Uint8Array(authDataBytes.length + clientDataHash.length);
  signedBytes.set(authDataBytes, 0);
  signedBytes.set(clientDataHash, authDataBytes.length);

  const subtle = getCrypto().subtle;
  const sigBytes = fromBase64Url(signature);
  const jwk = typeof credentialRecord.publicKeyJwk === 'string'
    ? JSON.parse(credentialRecord.publicKeyJwk)
    : credentialRecord.publicKeyJwk;

  let verified = false;
  if (credentialRecord.alg === -7 || jwk.kty === 'EC') {
    const pubKey = await subtle.importKey(
      'jwk',
      jwk,
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['verify']
    );
    const p1363Sig = derToP1363(sigBytes, 32);
    verified = await subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      pubKey,
      p1363Sig,
      signedBytes
    );
  } else if (credentialRecord.alg === -257 || jwk.kty === 'RSA') {
    const pubKey = await subtle.importKey(
      'jwk',
      jwk,
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['verify']
    );
    verified = await subtle.verify(
      { name: 'RSASSA-PKCS1-v1_5' },
      pubKey,
      sigBytes,
      signedBytes
    );
  } else {
    throw new Error(`Unsupported credential algorithm: ${credentialRecord.alg}`);
  }

  if (!verified) {
    throw new Error('WebAuthn cryptographic signature verification failed');
  }

  return {
    verified: true,
    newCounter: parsed.signCount,
  };
}
