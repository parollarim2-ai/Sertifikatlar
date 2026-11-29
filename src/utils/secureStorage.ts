// Client-side sealed localStorage helper (obscures cached records at rest with integrity tag)

const SEAL_PREFIX = 'b1m_enc_v1:';
const SEAL_SEED = 'B1M-Uz-School-Vault-2026!#9f3a';

function fnv1a32(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

function getOriginSalt(): string {
  if (typeof window !== 'undefined' && window.location?.host) {
    return `${SEAL_SEED}:${window.location.host}`;
  }
  return SEAL_SEED;
}

function xorKeystream(bytes: Uint8Array, keyStr: string): Uint8Array {
  const out = new Uint8Array(bytes.length);
  let state = 0x9e3779b9;
  for (let i = 0; i < keyStr.length; i++) {
    state ^= keyStr.charCodeAt(i) + ((state << 5) >>> 0);
    state = Math.imul(state, 0x85ebca6b) >>> 0;
  }
  for (let i = 0; i < bytes.length; i++) {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    const k = (state ^ keyStr.charCodeAt(i % keyStr.length)) & 0xff;
    out[i] = bytes[i] ^ k;
  }
  return out;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export function sealJson<T>(value: T, scopeKey = 'default'): string {
  const json = JSON.stringify(value);
  const encoder = new TextEncoder();
  const rawBytes = encoder.encode(json);
  const secret = `${getOriginSalt()}:${scopeKey}`;
  const cipherBytes = xorKeystream(rawBytes, secret);
  const b64 = bytesToBase64(cipherBytes);
  const mac = fnv1a32(`${secret}:${b64}`);
  return `${SEAL_PREFIX}${mac}.${b64}`;
}

export function unsealJson<T>(raw: string | null, scopeKey = 'default'): T | null {
  if (!raw || typeof raw !== 'string') return null;

  if (!raw.startsWith(SEAL_PREFIX)) {
    try {
      return JSON.parse(raw) as T;
    } catch {
      return null;
    }
  }

  try {
    const body = raw.slice(SEAL_PREFIX.length);
    const dotIdx = body.indexOf('.');
    if (dotIdx <= 0) return null;
    const mac = body.slice(0, dotIdx);
    const b64 = body.slice(dotIdx + 1);
    const secret = `${getOriginSalt()}:${scopeKey}`;
    if (fnv1a32(`${secret}:${b64}`) !== mac) {
      return null;
    }
    const cipherBytes = base64ToBytes(b64);
    const plainBytes = xorKeystream(cipherBytes, secret);
    const decoder = new TextDecoder();
    return JSON.parse(decoder.decode(plainBytes)) as T;
  } catch {
    return null;
  }
}

export function setSealedItem<T>(storageKey: string, value: T): void {
  try {
    localStorage.setItem(storageKey, sealJson(value, storageKey));
  } catch {
    // ignore quota errors
  }
}

export function getSealedItem<T>(storageKey: string): T | null {
  try {
    const raw = localStorage.getItem(storageKey);
    return unsealJson<T>(raw, storageKey);
  } catch {
    return null;
  }
}
