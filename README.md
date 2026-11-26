# Adventskalender 🎄

A static advent calendar for GitHub Pages. The content behind each door is encrypted.
The key is the answer to a quiz question only she can answer.

## How it works

- `private/doors.json`: the **plaintext** content. It's gitignored and never committed, so keep a backup!
- `tools/encrypt.mjs`: encrypts it into `docs/doors.enc.json` (AES-256-GCM, key from PBKDF2-SHA256).
- `docs/`: the website that GitHub Pages serves. It only ever sees the encrypted file.

Answers are forgiving: case, spaces, punctuation and umlaut spelling are ignored
(`"Dunkel-Blau!"` = `"dunkelblau"`, `"Grün"` = `"gruen"`). You can list several accepted answers per door.

Doors unlock on their date (local time, December of `year`). Her browser remembers the doors she has opened.

## Workflow

```bash
# 1. edit private/doors.json (see doors.example.json); put photos in private/bilder/
npm run encrypt          # -> docs/doors.enc.json, self-tests every answer
npm run serve            # http://localhost:8080/?preview  (preview skips the date lock, localhost only)
```

Door fields: `day` (1–24), `question`, `answers` (list), optional `hint` (shown after 2 wrong tries),
`title`, `text` (line breaks are kept), `images` (`"bilder/x.jpg"` or `{ "file": ..., "caption": ... }`),
`link` (`{ "url": ..., "label": ... }`), `liebe` (a short love note shown at the end, encrypted too).
The top-level `"liebe"` map holds one note per day (`"1"`–`"24"`); a door's own `liebe` field overrides it. Days you haven't filled show "Hinter diesem Türchen ist noch nichts versteckt".

Run `npm run encrypt` again after every change, then commit `docs/doors.enc.json`.

## Publish on GitHub Pages

```bash
git init && git add . && git status   # double-check that private/ is NOT listed!
git commit -m "Adventskalender"
git remote add origin git@github.com:<you>/<repo>.git && git push -u origin main
```

Repo → Settings → Pages → Deploy from branch → `main`, folder `/docs`.

## What this protects (and what it doesn't)

- ✅ Nobody browsing the site or the repo can read the content without the answer.
- ⚠️ **Questions and hints are public plaintext.** Don't put anything private in them.
- ⚠️ An answer like a colour is easy to guess, because someone could just try all the colours.
  This keeps out casual eyes, not a motivated person who knows you.
  Prefer answers with more possibilities (a place, a name, a date like `14.02.2023`).
- ⚠️ The date lock only runs in the browser. A tech-savvy person could get around it
  (but they'd still need the answer).
- ⚠️ Once `doors.enc.json` is pushed it stays in git history, so treat old versions as published.
