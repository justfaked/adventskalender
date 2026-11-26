// Shared by the browser (app.js) and the encryption script (tools/encrypt.mjs).
//
// Scheme per door:
//   - a random 256-bit content key (CEK) encrypts the door's payload (AES-GCM)
//   - for every accepted answer, a key is derived with PBKDF2-SHA256(normalized answer, salt)
//     and used to encrypt ("wrap") the CEK. So several spellings can open the same door.

const subtle = globalThis.crypto.subtle;
const enc = new TextEncoder();
const dec = new TextDecoder();

export const DEFAULT_ITERATIONS = 300_000;

/**
 * Makes answers forgiving: case, spaces, punctuation and umlaut spelling don't matter.
 * "Dunkel-Blau!" -> "dunkelblau", "Grün" == "gruen", "Straße" == "strasse", "Café" == "cafe"
 */
export function normalizeAnswer(input) {
  return String(input)
    .normalize('NFKC')
    .toLocaleLowerCase('de-DE')
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '') // strip remaining accents
    .replace(/[^\p{L}\p{N}]+/gu, ''); // drop spaces & punctuation
}

export function toB64(bytes) {
  bytes = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  }
  return btoa(s);
}

export function fromB64(b64) {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

const random = (n) => globalThis.crypto.getRandomValues(new Uint8Array(n));

async function deriveKey(normalizedAnswer, salt, iterations) {
  const base = await subtle.importKey('raw', enc.encode(normalizedAnswer), 'PBKDF2', false, ['deriveKey']);
  return subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

/** Encrypts `payload` (any JSON value) so that any of `answers` can decrypt it. */
export async function encryptDoor(payload, answers, iterations = DEFAULT_ITERATIONS) {
  const normalized = [...new Set(answers.map(normalizeAnswer))];
  if (!normalized.length || normalized.some((a) => !a)) {
    throw new Error('Jede Antwort muss mindestens einen Buchstaben oder eine Ziffer enthalten.');
  }

  const salt = random(16);
  const cek = random(32);
  const cekKey = await subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const iv = random(12);
  const ct = await subtle.encrypt({ name: 'AES-GCM', iv }, cekKey, enc.encode(JSON.stringify(payload)));

  const keys = [];
  for (const answer of normalized) {
    const kek = await deriveKey(answer, salt, iterations);
    const wrapIv = random(12);
    const wrapped = await subtle.encrypt({ name: 'AES-GCM', iv: wrapIv }, kek, cek);
    keys.push({ iv: toB64(wrapIv), ct: toB64(wrapped) });
  }

  return { salt: toB64(salt), iterations, keys, iv: toB64(iv), ct: toB64(ct) };
}

/** Returns the decrypted payload, or null if the answer is wrong. */
export async function decryptDoor(door, answer) {
  const normalized = normalizeAnswer(answer);
  if (!normalized) return null;

  const kek = await deriveKey(normalized, fromB64(door.salt), door.iterations);
  for (const k of door.keys) {
    let cek;
    try {
      cek = await subtle.decrypt({ name: 'AES-GCM', iv: fromB64(k.iv) }, kek, fromB64(k.ct));
    } catch {
      continue; // wrong answer for this slot
    }
    const cekKey = await subtle.importKey('raw', cek, 'AES-GCM', false, ['decrypt']);
    const plain = await subtle.decrypt({ name: 'AES-GCM', iv: fromB64(door.iv) }, cekKey, fromB64(door.ct));
    return JSON.parse(dec.decode(plain));
  }
  return null;
}
