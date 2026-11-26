import { decryptDoor } from './crypto.js';

// Shuffled like a real calendar. Door 24 is big (2×2), door 6 (Nikolaus) is wide.
const ORDER = [17, 3, 22, 9, 14, 1, 20, 6, 11, 24, 4, 15, 8, 19, 2, 13, 23, 10, 5, 18, 12, 7, 21, 16];
const TONES = ['red', 'green', 'cream', 'blue'];

const params = new URLSearchParams(location.search);
const isLocal = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
// ?preview ignores the date lock – only when running locally, so it can't be used on the live site.
const PREVIEW = isLocal && params.has('preview');

const board = document.getElementById('board');
const dialog = document.getElementById('dialog');
const dialogDay = document.getElementById('dialog-day');
const dialogBody = document.getElementById('dialog-body');
const statusEl = document.getElementById('status');
const toastEl = document.getElementById('toast');

let calendar;
const doorsByDay = new Map();
let storageKey = 'adventskalender';

// ---------- helpers ----------

function h(tag, attrs = {}, children = []) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === false || v == null) continue;
    if (k === 'class') el.className = v;
    else if (k === 'text') el.textContent = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of [children].flat()) if (c != null) el.append(c);
  return el;
}

function loadAnswers() {
  try {
    return JSON.parse(localStorage.getItem(storageKey)) || {};
  } catch {
    return {};
  }
}

function storeAnswer(day, answer) {
  try {
    const all = loadAnswers();
    if (answer == null) delete all[day];
    else all[day] = answer;
    localStorage.setItem(storageKey, JSON.stringify(all));
  } catch {
    /* private mode etc. – she'll just have to answer again next time */
  }
}

const unlockDate = (day) => new Date(calendar.year, 11, day); // local midnight, Dec <day>
const isUnlocked = (day) => PREVIEW || new Date() >= unlockDate(day);

function isToday(day) {
  const now = new Date();
  return now.getFullYear() === calendar.year && now.getMonth() === 11 && now.getDate() === day;
}

let toastTimer;
function toast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.add('is-visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('is-visible'), 3200);
}

// ---------- rendering ----------

function renderBoard() {
  const answers = loadAnswers();
  board.replaceChildren(
    ...ORDER.map((day, i) => {
      const classes = ['door', `tone-${TONES[(i * 7 + day) % TONES.length]}`];
      if (day === 24) classes.push('door-big');
      if (day === 6) classes.push('door-wide');
      if (answers[day] != null) classes.push('is-open');
      if (!isUnlocked(day)) classes.push('is-locked');
      if (isToday(day)) classes.push('is-today');

      const btn = h('button', { type: 'button', class: classes.join(' '), 'data-day': day, 'aria-label': `Türchen ${day}` }, [
        h('span', { class: 'door-inside', 'aria-hidden': 'true' }, [h('span', { class: 'door-inside-star', text: day === 24 ? '🎄' : '★' })]),
        h('span', { class: 'door-front', 'aria-hidden': 'true' }, [h('span', { class: 'door-number', text: day })]),
      ]);
      btn.addEventListener('click', () => openDoor(day));
      return btn;
    }),
  );
  renderStatus();
}

function renderStatus() {
  const opened = Object.keys(loadAnswers()).length;
  const now = new Date();
  const first = unlockDate(1);
  let text;
  if (PREVIEW) text = '🔧 Vorschaumodus – alle Türchen sind freigeschaltet';
  else if (now < first) {
    const days = Math.ceil((first - now) / 86_400_000);
    text = days === 1 ? 'Morgen geht’s los! ✨' : `Noch ${days} Tage bis zum ersten Türchen ✨`;
  } else if (opened >= 24) text = 'Alle 24 Türchen geöffnet – Frohe Weihnachten! 🎄';
  else text = `${opened} von 24 Türchen geöffnet`;
  statusEl.textContent = text;
}

function markOpen(day) {
  const btn = board.querySelector(`[data-day="${day}"]`);
  btn?.classList.add('is-open');
  renderStatus();
}

// ---------- dialog ----------

function showDialog(day, content) {
  dialogDay.textContent = `${day}. Dezember`;
  dialogBody.replaceChildren(content);
  if (!dialog.open) dialog.showModal();
}

dialog.querySelector('.dialog-close').addEventListener('click', () => dialog.close());
dialog.addEventListener('click', (e) => {
  if (e.target === dialog) dialog.close(); // click on backdrop
});

async function openDoor(day) {
  if (!isUnlocked(day)) {
    toast(`Noch ein bisschen Geduld – dieses Türchen öffnet sich am ${day}. Dezember.`);
    return;
  }
  const door = doorsByDay.get(day);
  if (!door) {
    showDialog(day, h('p', { class: 'empty', text: 'Hinter diesem Türchen ist noch nichts versteckt … 🤫' }));
    return;
  }

  const saved = loadAnswers()[day];
  if (saved != null) {
    showDialog(day, h('p', { class: 'loading', text: 'Wird geöffnet …' }));
    const payload = await decryptDoor(door, saved).catch(() => null);
    if (payload) return showContent(day, payload, false);
    storeAnswer(day, null); // content changed since – ask again
  }
  showQuestion(day, door);
}

function showQuestion(day, door) {
  const input = h('input', {
    type: 'text',
    name: 'answer',
    class: 'quiz-input',
    placeholder: 'Deine Antwort',
    autocomplete: 'off',
    autocapitalize: 'none',
    autocorrect: 'off',
    spellcheck: 'false',
    enterkeyhint: 'go',
    'aria-label': 'Antwort',
  });
  const feedback = h('p', { class: 'quiz-feedback', 'aria-live': 'polite' });
  const button = h('button', { type: 'submit', class: 'btn', text: 'Türchen öffnen' });
  const form = h('form', { class: 'quiz' }, [
    h('p', { class: 'quiz-intro', text: 'Beantworte die Frage, um das Türchen zu öffnen:' }),
    h('p', { class: 'quiz-question', text: door.question }),
    input,
    feedback,
    button,
  ]);

  let attempts = 0;
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const answer = input.value;
    if (!answer.trim()) return input.focus();

    button.disabled = true;
    button.textContent = 'Einen Moment …';
    feedback.textContent = '';
    const payload = await decryptDoor(door, answer).catch(() => null);
    button.disabled = false;
    button.textContent = 'Türchen öffnen';

    if (payload) {
      storeAnswer(day, answer);
      markOpen(day);
      showContent(day, payload, true);
      return;
    }

    attempts++;
    feedback.replaceChildren(
      h('span', { text: attempts === 1 ? 'Leider falsch – versuch’s nochmal!' : 'Hmm, das ist es auch nicht …' }),
      door.hint && attempts >= 2 ? h('span', { class: 'quiz-hint', text: `Tipp: ${door.hint}` }) : null,
    );
    form.classList.remove('shake');
    void form.offsetWidth; // restart animation
    form.classList.add('shake');
    input.select();
  });

  showDialog(day, form);
  input.focus();
}

function showContent(day, payload, fresh) {
  const parts = [];
  if (payload.title) parts.push(h('h2', { class: 'content-title', text: payload.title }));
  for (const img of payload.images ?? []) {
    parts.push(
      h('figure', { class: 'content-figure' }, [
        h('img', { src: img.src, alt: img.alt ?? img.caption ?? '', loading: 'lazy' }),
        img.caption ? h('figcaption', { text: img.caption }) : null,
      ]),
    );
  }
  if (payload.text) parts.push(h('p', { class: 'content-text', text: payload.text }));
  if (payload.love) parts.push(h('p', { class: 'content-love', text: payload.love }));
  if (payload.link?.url) {
    parts.push(
      h('p', { class: 'content-link' }, [
        h('a', { href: payload.link.url, target: '_blank', rel: 'noopener', class: 'btn', text: payload.link.label ?? 'Öffnen' }),
      ]),
    );
  }
  const wrap = h('div', { class: `content${fresh ? ' is-fresh' : ''}` }, parts);
  showDialog(day, wrap);
  if (fresh) sparkle();
}

// ---------- effects ----------

const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

function sparkle() {
  if (reducedMotion) return;
  const host = dialog.querySelector('.dialog-inner');
  for (let i = 0; i < 26; i++) {
    const s = h('span', { class: 'sparkle', text: ['✦', '★', '❄', '♥'][i % 4] });
    const angle = Math.random() * Math.PI * 2;
    const dist = 90 + Math.random() * 160;
    s.style.setProperty('--dx', `${Math.cos(angle) * dist}px`);
    s.style.setProperty('--dy', `${Math.sin(angle) * dist}px`);
    s.style.animationDelay = `${Math.random() * 120}ms`;
    host.append(s);
    s.addEventListener('animationend', () => s.remove());
  }
}

function snow() {
  if (reducedMotion) return;
  const canvas = document.getElementById('snow');
  const ctx = canvas.getContext('2d');
  let flakes = [];
  let w, h_;
  function resize() {
    const dpr = Math.min(devicePixelRatio || 1, 2);
    w = innerWidth;
    h_ = innerHeight;
    canvas.width = w * dpr;
    canvas.height = h_ * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const count = Math.round((w * h_) / 14000);
    flakes = Array.from({ length: count }, () => ({
      x: Math.random() * w,
      y: Math.random() * h_,
      r: 0.6 + Math.random() * 2.2,
      vy: 0.25 + Math.random() * 0.7,
      phase: Math.random() * Math.PI * 2,
    }));
  }
  function tick(t) {
    ctx.clearRect(0, 0, w, h_);
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    for (const f of flakes) {
      f.y += f.vy * f.r * 0.6;
      f.x += Math.sin(t / 1800 + f.phase) * 0.3;
      if (f.y > h_ + 4) {
        f.y = -4;
        f.x = Math.random() * w;
      }
      ctx.beginPath();
      ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
      ctx.fill();
    }
    requestAnimationFrame(tick);
  }
  addEventListener('resize', resize);
  resize();
  requestAnimationFrame(tick);
}

// ---------- init ----------

async function init() {
  snow();
  try {
    const res = await fetch('doors.enc.json', { cache: 'no-cache' });
    if (!res.ok) throw new Error(res.status);
    calendar = await res.json();
  } catch {
    board.replaceChildren(h('p', { class: 'error', text: 'Der Kalender konnte nicht geladen werden. 😢' }));
    return;
  }
  calendar.year ??= new Date().getFullYear();
  storageKey = `adventskalender:${calendar.year}`;
  for (const d of calendar.doors) doorsByDay.set(d.day, d);

  if (calendar.title) {
    document.getElementById('title').textContent = calendar.title;
    document.title = calendar.title;
  }
  if (calendar.subtitle) document.getElementById('subtitle').textContent = calendar.subtitle;

  renderBoard();
  // Re-check locks when the date flips (e.g. tab left open overnight).
  let lastDate = new Date().toDateString();
  setInterval(() => {
    const today = new Date().toDateString();
    if (today !== lastDate) {
      lastDate = today;
      renderBoard();
    }
  }, 60_000);
}

init();
