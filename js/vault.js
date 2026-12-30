// Everything that touches a key lives here. No DOM, no storage.
//
// One random master key encrypts the diary. That key is never stored as it is: it is
// stored wrapped, once per way in (pattern / PIN / password, recovery code, fingerprint).
// Changing the lock rewraps the key and leaves every page as it was.

import { native } from './native.js';

const ROUNDS = 600_000;
const enc = new TextEncoder();
const dec = new TextDecoder();

export const toB64 = (buf) => {
  const b = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
};
export const fromB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
export const random = (n) => crypto.getRandomValues(new Uint8Array(n));
export const newId = () => [...random(12)].map((b) => b.toString(16).padStart(2, '0')).join('');

const AES = { name: 'AES-GCM', length: 256 };

async function keyFromSecret(kind, secret, salt, rounds) {
  const base = await crypto.subtle.importKey('raw', enc.encode(`${kind}:${secret.normalize('NFKC')}`), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: rounds }, base, AES, false, ['wrapKey', 'unwrapKey']);
}

async function keyFromPrf(output, salt) {
  const base = await crypto.subtle.importKey('raw', output, 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt, info: enc.encode('diary fingerprint') }, base, AES, false, ['wrapKey', 'unwrapKey']);
}

async function wrap(master, kek) {
  const iv = random(12);
  return { iv: toB64(iv), key: toB64(await crypto.subtle.wrapKey('raw', master, kek, { name: 'AES-GCM', iv })) };
}

function unwrap(box, kek) {
  return crypto.subtle.unwrapKey('raw', fromB64(box.key), kek, { name: 'AES-GCM', iv: fromB64(box.iv) }, AES, true, ['encrypt', 'decrypt']);
}

export async function createVault() {
  const master = await crypto.subtle.generateKey(AES, true, ['encrypt', 'decrypt']);
  return { master, vault: { v: 1, id: newId(), ways: {} } };
}

/** kind: 'pattern' | 'pin' | 'password'. Returns a new vault record. */
export async function setLock(vault, master, kind, secret, rounds = ROUNDS) {
  const salt = random(16);
  const box = await wrap(master, await keyFromSecret(kind, secret, salt, rounds));
  return { ...vault, ways: { ...vault.ways, lock: { kind, rounds, salt: toB64(salt), ...box } } };
}

/** Returns the master key, or null when the secret is wrong. */
export async function openLock(vault, secret) {
  const { kind, rounds, salt, ...box } = vault.ways.lock;
  try {
    return await unwrap(box, await keyFromSecret(kind, secret, fromB64(salt), rounds));
  } catch {
    return null;
  }
}

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'; // no I, L, O or U to misread

export async function setRecovery(vault, master, rounds = ROUNDS) {
  const code = [...random(24)].map((b) => ALPHABET[b % 32]).join('');
  const salt = random(16);
  const box = await wrap(master, await keyFromSecret('recovery', code, salt, rounds));
  return {
    code: code.match(/.{4}/g).join('-'),
    vault: { ...vault, ways: { ...vault.ways, recovery: { rounds, salt: toB64(salt), ...box } } },
  };
}

export async function openRecovery(vault, typed) {
  const way = vault.ways.recovery;
  if (!way) return null;
  const code = typed.toUpperCase().replace(/[IL]/g, '1').replace(/O/g, '0').replace(/[^0-9A-Z]/g, '');
  try {
    return await unwrap(way, await keyFromSecret('recovery', code, fromB64(way.salt), way.rounds));
  } catch {
    return null;
  }
}

/* Fingerprint (or face, or the device's own unlock).
   In the Android app, the phone's secure hardware holds a key that works only after the sensor says yes.
   In a browser it goes through a passkey.
   The passkey's PRF extension hands back a secret only after the sensor says yes,
   and that secret unwraps the master key. So the check cannot be skipped by editing the page. */

export async function fingerprintAvailable() {
  if (native) return native.fingerReady();
  try {
    return !!(await window.PublicKeyCredential?.isUserVerifyingPlatformAuthenticatorAvailable());
  } catch {
    return false;
  }
}

export class NoPrf extends Error {}

async function askPrf(credId, salt) {
  const got = await navigator.credentials.get({
    publicKey: {
      challenge: random(32),
      allowCredentials: [{ type: 'public-key', id: credId }],
      userVerification: 'required',
      extensions: { prf: { eval: { first: salt } } },
    },
  });
  const out = got.getClientExtensionResults().prf?.results?.first;
  if (!out) throw new NoPrf();
  return out;
}

export async function setFingerprint(vault, master) {
  if (native) {
    const secret = random(32), salt = random(32);
    const sealed = await native.fingerSeal(toB64(secret));
    const box = await wrap(master, await keyFromPrf(secret, salt));
    return { ...vault, ways: { ...vault.ways, finger: { sealed, salt: toB64(salt), ...box } } };
  }
  const salt = random(32);
  const made = await navigator.credentials.create({
    publicKey: {
      challenge: random(32),
      rp: { name: 'Diary' },
      user: { id: random(16), name: 'Diary', displayName: 'Diary' },
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
      authenticatorSelection: { authenticatorAttachment: 'platform', residentKey: 'required', userVerification: 'required' },
      extensions: { prf: { eval: { first: salt } } },
    },
  });
  const prf = made.getClientExtensionResults().prf;
  if (!prf?.enabled && !prf?.results) throw new NoPrf();
  const secret = prf.results?.first ?? (await askPrf(made.rawId, salt));
  const box = await wrap(master, await keyFromPrf(secret, salt));
  return { ...vault, ways: { ...vault.ways, finger: { cred: toB64(made.rawId), salt: toB64(salt), ...box } } };
}

export async function openFingerprint(vault) {
  const way = vault.ways.finger;
  const salt = fromB64(way.salt);
  if (native) return unwrap(way, await keyFromPrf(fromB64(await native.fingerOpen(way.sealed)), salt));
  return unwrap(way, await keyFromPrf(await askPrf(fromB64(way.cred), salt), salt));
}

export function dropFingerprint(vault) {
  const { finger, ...ways } = vault.ways;
  return { ...vault, ways };
}

/* Sealing pages and photos. The id is bound in, so sealed records cannot be swapped around. */

export async function seal(master, id, bytes) {
  const iv = random(12);
  return { id, iv, data: await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(id) }, master, bytes) };
}
export const open = (master, { id, iv, data }) =>
  crypto.subtle.decrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(id) }, master, data);

export const sealJSON = (master, id, value) => seal(master, id, enc.encode(JSON.stringify(value)));
export const openJSON = async (master, record) => JSON.parse(dec.decode(await open(master, record)));

/* After five wrong tries, waits: 30 s, 1 min, 2 min ... up to 15 min. */
export const waitAfter = (wrong) => (wrong < 5 ? 0 : Math.min(30_000 * 2 ** (wrong - 5), 900_000));
