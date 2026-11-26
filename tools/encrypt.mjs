#!/usr/bin/env node
// Reads the plaintext calendar (private/doors.json, gitignored) and writes the
// encrypted version that gets published (docs/doors.enc.json).
//
//   node tools/encrypt.mjs [input.json] [output.json]

import { readFile, writeFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { encryptDoor, decryptDoor, DEFAULT_ITERATIONS } from '../docs/crypto.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const input = path.resolve(process.argv[2] ?? path.join(root, 'private/doors.json'));
const output = path.resolve(process.argv[3] ?? path.join(root, 'docs/doors.enc.json'));

const MIME = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.svg': 'image/svg+xml',
};

const fail = (msg) => {
  console.error(`\n✖ ${msg}\n`);
  process.exit(1);
};
const warnings = [];

let config;
try {
  config = JSON.parse(await readFile(input, 'utf8'));
} catch (e) {
  if (e.code === 'ENOENT') {
    fail(`${path.relative(root, input)} nicht gefunden.\n  Kopiere doors.example.json nach private/doors.json und befülle sie.`);
  }
  fail(`${path.relative(root, input)} konnte nicht gelesen werden: ${e.message}`);
}

const baseDir = path.dirname(input);
const year = config.year ?? new Date().getFullYear();
const iterations = config.iterations ?? DEFAULT_ITERATIONS;
if (!Array.isArray(config.doors)) fail('"doors" muss eine Liste sein.');

async function loadImage(entry, day) {
  const { file, caption, alt } = typeof entry === 'string' ? { file: entry } : entry;
  if (!file) fail(`Türchen ${day}: Bild ohne "file".`);
  const full = path.resolve(baseDir, file);
  const mime = MIME[path.extname(full).toLowerCase()];
  if (!mime) fail(`Türchen ${day}: unbekanntes Bildformat "${file}".`);
  let buf;
  try {
    buf = await readFile(full);
  } catch {
    fail(`Türchen ${day}: Bild "${file}" nicht gefunden (relativ zu ${path.relative(root, baseDir) || '.'}/).`);
  }
  if (buf.length > 1.5 * 1024 * 1024) {
    warnings.push(`Türchen ${day}: "${file}" ist ${(buf.length / 1024 / 1024).toFixed(1)} MB groß – verkleinern lädt schneller.`);
  }
  return { src: `data:${mime};base64,${buf.toString('base64')}`, caption, alt };
}

const seen = new Set();
const out = [];

for (const door of config.doors) {
  const day = door.day;
  if (!Number.isInteger(day) || day < 1 || day > 24) fail(`Ungültiger Tag: ${JSON.stringify(day)} (erlaubt: 1–24).`);
  if (seen.has(day)) fail(`Türchen ${day} ist doppelt vorhanden.`);
  seen.add(day);

  if (!door.question?.trim()) fail(`Türchen ${day}: "question" fehlt.`);
  const answers = [door.answers ?? door.answer].flat().filter((a) => a != null && String(a).trim());
  if (!answers.length) fail(`Türchen ${day}: "answers" fehlt.`);

  const images = [];
  for (const img of [door.images ?? door.image ?? []].flat()) images.push(await loadImage(img, day));

  const payload = {
    title: door.title,
    text: door.text,
    images,
    link: door.link,
    love: (door.liebe ?? config.liebe?.[day])?.trim() || undefined,
  };
  if (!payload.text && !images.length && !payload.title && !payload.love) warnings.push(`Türchen ${day}: hat keinen Inhalt.`);

  const encrypted = await encryptDoor(payload, answers.map(String), iterations);

  // Self-test: every answer must decrypt, a wrong one must not.
  for (const a of answers) {
    const back = await decryptDoor(encrypted, a);
    if (JSON.stringify(back) !== JSON.stringify(payload)) fail(`Türchen ${day}: Selbsttest fehlgeschlagen für Antwort "${a}".`);
  }
  if (await decryptDoor(encrypted, '__definitiv falsch__')) fail(`Türchen ${day}: Selbsttest fehlgeschlagen.`);

  out.push({ day, question: door.question.trim(), hint: door.hint?.trim() || undefined, ...encrypted });
  process.stdout.write(`  ✔ Türchen ${String(day).padStart(2)}  (${answers.length} Antwort${answers.length > 1 ? 'en' : ''}${images.length ? `, ${images.length} Bild${images.length > 1 ? 'er' : ''}` : ''})\n`);
}

const missing = Array.from({ length: 24 }, (_, i) => i + 1).filter((d) => !seen.has(d));
if (missing.length) warnings.push(`Noch leer: Türchen ${missing.join(', ')}`);

out.sort((a, b) => a.day - b.day);
await writeFile(
  output,
  JSON.stringify({ version: 1, title: config.title, subtitle: config.subtitle, year, doors: out }, null, 2) + '\n',
);

const size = (await stat(output)).size;
console.log(`\n→ ${path.relative(root, output)} geschrieben (${out.length} Türchen, ${(size / 1024).toFixed(0)} KB, Jahr ${year})`);
for (const w of warnings) console.log(`⚠ ${w}`);
