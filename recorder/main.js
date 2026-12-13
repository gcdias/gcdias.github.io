'use strict';

/*
 * Recorder: stereo audio recorder PWA.
 * Same capture options as audio-rec (channels, AGC, echo, noise, bitrate, format, timer),
 * plus tags written into the file (WebM: Matroska Tags, MP4: iTunes ilst) and
 * "save & new" takes that keep the microphone open between recordings.
 */

const VERSION = new URL(document.currentScript.src).searchParams.get('v') || 'dev';
const APP_PATH = '/recorder';
const STORE_KEY = 'recorder-settings';

const $ = id => document.getElementById(id);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/* ---------- Options ---------- */

const FORMATS = [
  { name: 'webm', codec: 'Opus', mimes: ['audio/webm;codecs=opus', 'audio/webm'] },
  { name: 'mp4', codec: 'AAC', mimes: ['audio/mp4;codecs=mp4a.40.2', 'audio/mp4'] },
];
const BITRATES = [32000, 56000, 128000, 192000, 256000, 320000, 512000];
const DURATIONS = [0, 60, 180, 300, 600, 1200]; // seconds; 0 = no limit
const TAG_FIELDS = [
  { key: 'artist', label: 'Artist', placeholder: 'Who is performing' },
  { key: 'title', label: 'Track name', placeholder: 'Leave empty for “Recording N”' },
  { key: 'genre', label: 'Genre', placeholder: 'e.g. Jazz, Interview', list: 'genreList' },
  { key: 'date', label: 'Date', type: 'date' },
  { key: 'location', label: 'Location', placeholder: 'Place, or “lat, lon”' },
];

const DEFAULTS = {
  channelCount: 2,
  autoGainControl: false,
  echoCancellation: false,
  noiseSuppression: false,
  bitrate: 256000,
  format: 'webm',
  duration: 300,
  splitOnTimer: false,
  autoSave: false,
  numberTakes: true,
  meta: { artist: '', title: '', genre: '', date: '', location: '' },
};

const INPUT_CHIPS = [
  { key: 'channelCount', label: 'CHANNELS', fmt: v => (v === 1 ? 'Mono' : 'Stereo'), next: v => (v === 1 ? 2 : 1), on: v => v === 2 },
  { key: 'autoGainControl', label: 'AGC', fmt: v => (v ? 'On' : 'Off'), next: v => !v, on: v => v },
  { key: 'echoCancellation', label: 'ECHO', fmt: v => (v ? 'On' : 'Off'), next: v => !v, on: v => v },
  { key: 'noiseSuppression', label: 'NOISE', fmt: v => (v ? 'On' : 'Off'), next: v => !v, on: v => v },
];

const el = {
  app: $('app'),
  settingsBtn: $('settingsBtn'),
  tagsBtn: $('tagsBtn'),
  timerChip: $('timerChip'),
  timerVal: $('timerVal'),
  formatChip: $('formatChip'),
  formatVal: $('formatVal'),
  elapsed: $('elapsedTime'),
  tagLine: $('tagLine'),
  takeNo: $('takeNo'),
  takeSize: $('takeSize'),
  leftKey: $('leftKey'),
  timeLeft: $('timeLeft'),
  scope: $('scope'),
  bigClock: $('bigClock'),
  meterL: $('meterL'),
  meterR: $('meterR'),
  peakL: $('peakL'),
  peakR: $('peakR'),
  dbL: $('dbL'),
  dbR: $('dbR'),
  stageMessageText: $('stageMessageText'),
  toast: $('toast'),
  proRow: $('proRow'),
  carousel: $('bitrateCarousel'),
  hint: $('hint'),
  thumbBtn: $('thumbBtn'),
  thumbImg: $('thumbImg'),
  thumbCount: $('thumbCount'),
  shutter: $('shutterBtn'),
  ring: $('ringProgress'),
  monitorBtn: $('monitorBtn'),
  splitBtn: $('splitBtn'),
  player: $('player'),
  playerTitle: $('playerTitle'),
  playerMeta: $('playerMeta'),
  playerWave: $('playerWave'),
  playerTags: $('playerTags'),
  playerAudio: $('playerAudio'),
  playerStrip: $('playerStrip'),
  shareBtn: $('shareBtn'),
  saveBtn: $('saveBtn'),
  editTagsBtn: $('editTagsBtn'),
  deleteBtn: $('deleteBtn'),
  deleteLabel: $('deleteLabel'),
  saveNewBtn: $('saveNewBtn'),
  sheet: $('sheet'),
  sheetTitle: $('sheetTitle'),
  sheetBody: $('sheetBody'),
};

/* ---------- Helpers ---------- */

function h(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value == null || value === false) continue;
    if (key === 'class') node.className = value;
    else if (key === 'text') node.textContent = value;
    else if (key.startsWith('on') && typeof value === 'function') node.addEventListener(key.slice(2), value);
    else if (key in node && typeof value !== 'string') node[key] = value;
    else node.setAttribute(key, value === true ? '' : value);
  }
  for (const child of children.flat()) {
    if (child != null && child !== false) node.append(child);
  }
  return node;
}

function icon(name, cls = 'icon') {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('class', cls);
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS(ns, 'use');
  use.setAttribute('href', `#i-${name}`);
  svg.append(use);
  return svg;
}

const pad2 = n => String(n).padStart(2, '0');

function fmtClock(seconds, withHours = false) {
  const s = Math.max(0, Math.floor(seconds));
  const hh = Math.floor(s / 3600);
  const mm = Math.floor((s % 3600) / 60);
  const ss = s % 60;
  if (withHours) return `${pad2(hh)}:${pad2(mm)}:${pad2(ss)}`;
  return hh ? `${hh}:${pad2(mm)}:${pad2(ss)}` : `${mm}:${pad2(ss)}`;
}

function fmtBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(0)} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
}

const fmtKbps = bps => `${Math.round(bps / 1000)}k`;
const fmtLimit = s => (s ? (s % 60 ? fmtClock(s) : `${s / 60} min`) : 'No limit');
const isoDate = d => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
const stamp = d => `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}-${pad2(d.getHours())}${pad2(d.getMinutes())}${pad2(d.getSeconds())}`;

function toDb(amplitude) {
  return amplitude > 0 ? 20 * Math.log10(amplitude) : -Infinity;
}
// -60 dBFS → 0, 0 dBFS → 1
const dbNorm = db => clamp((db + 60) / 60, 0, 1);

let toastTimer;
function toast(message, ms = 2600) {
  el.toast.textContent = message;
  el.toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.toast.classList.remove('show'), ms);
}

/* ---------- Settings ---------- */

const settings = loadSettings();

function loadSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORE_KEY) || '{}');
    const s = { ...DEFAULTS, ...(saved && typeof saved === 'object' ? saved : {}) };
    s.meta = { ...DEFAULTS.meta, ...(s.meta && typeof s.meta === 'object' ? s.meta : {}) };
    return s;
  } catch {
    return { ...DEFAULTS, meta: { ...DEFAULTS.meta } };
  }
}

function saveSettings() {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(settings));
  } catch (error) {
    console.warn('Could not save settings:', error);
  }
}

const supportedFormats = typeof MediaRecorder === 'undefined' || !MediaRecorder.isTypeSupported
  ? []
  : FORMATS.map(f => ({ ...f, mime: f.mimes.find(m => MediaRecorder.isTypeSupported(m)) })).filter(f => f.mime);

const currentFormat = () => supportedFormats.find(f => f.name === settings.format) || supportedFormats[0] || null;
if (!supportedFormats.some(f => f.name === settings.format) && supportedFormats[0]) settings.format = supportedFormats[0].name;
if (!BITRATES.includes(settings.bitrate)) settings.bitrate = DEFAULTS.bitrate;

const hasTags = m => TAG_FIELDS.some(f => String(m[f.key] || '').trim());

/* ---------- UI state ---------- */

const ui = {
  installPrompt: null,
  takes: [],
  takeCounter: 0,
  current: null, // take shown in the player
};

function setState(state) {
  el.app.dataset.state = state;
  const recording = state === 'recording';
  el.shutter.setAttribute('aria-label', recording ? 'Stop recording' : 'Start recording');
  el.app.classList.toggle('unbounded', !settings.duration);
  if (!recording) {
    el.ring.style.strokeDashoffset = '';
    el.elapsed.textContent = '00:00:00';
  }
  refreshTagLine();
}

function refreshChips() {
  const f = currentFormat();
  el.formatVal.textContent = f ? f.name.toUpperCase() : 'None';
  el.timerVal.textContent = settings.duration ? fmtClock(settings.duration) : '∞';
  el.app.classList.toggle('unbounded', !settings.duration);
  el.app.classList.toggle('has-tags', hasTags(settings.meta));
  const mbPerMin = (settings.bitrate / 8) * 60 / 1e6;
  el.hint.textContent = f
    ? `${f.name.toUpperCase()} · ${f.codec} · ${fmtKbps(settings.bitrate)}b/s · ≈ ${mbPerMin.toFixed(1)} MB/min · ${settings.channelCount === 1 ? 'mono' : 'stereo'}`
    : 'This browser cannot record WEBM or MP4 audio';
  refreshTagLine();
}

function refreshTagLine() {
  const m = rec.cur ? takeMeta(rec.cur.n, new Date(rec.cur.startedAt)) : settings.meta;
  el.tagLine.replaceChildren();
  if (!hasTags(settings.meta) && !rec.cur) {
    el.tagLine.textContent = 'No tags set';
    return;
  }
  const title = m.title || (rec.cur ? '' : 'Untitled');
  if (m.artist) el.tagLine.append(h('strong', { text: m.artist }), title ? ' — ' : '');
  el.tagLine.append(title);
  const extra = [m.genre, m.location].filter(Boolean).join(' · ');
  if (extra) el.tagLine.append(` · ${extra}`);
}

/* ---------- Input option chips ---------- */

function renderProRow() {
  el.proRow.replaceChildren();
  for (const chip of INPUT_CHIPS) {
    const v = settings[chip.key];
    el.proRow.append(h('button', {
      class: 'pro-chip',
      type: 'button',
      'data-on': String(chip.on(v)),
      'aria-label': `${chip.label}: ${chip.fmt(v)}`,
      onclick: () => {
        settings[chip.key] = chip.next(settings[chip.key]);
        saveSettings();
        renderProRow();
        refreshChips();
        inputChanged();
      },
    }, h('span', { class: 'pro-k', text: chip.label }), h('span', { class: 'pro-v', text: chip.fmt(v) })));
  }
}

// Input constraints only apply when the mic is opened, so reopen it if it is live.
function inputChanged() {
  if (audio.stream && !rec.cur) {
    openStream().catch(error => toast(`Microphone: ${error.message}`));
  }
}

/* ---------- Bitrate carousel ---------- */

let carouselTimer;
let carouselSilent = false;

function renderBitrates() {
  el.carousel.replaceChildren();
  for (const b of BITRATES) {
    el.carousel.append(h('button', {
      class: 'speed',
      type: 'button',
      'data-value': String(b),
      'aria-pressed': String(b === settings.bitrate),
      onclick: () => setBitrate(b, true),
    }, fmtKbps(b)));
  }
  requestAnimationFrame(() => centerBitrate(false));
}

function setBitrate(b, smooth) {
  settings.bitrate = b;
  saveSettings();
  for (const btn of el.carousel.children) btn.setAttribute('aria-pressed', String(Number(btn.dataset.value) === b));
  refreshChips();
  centerBitrate(smooth);
}

function centerBitrate(smooth) {
  const btn = [...el.carousel.children].find(b => Number(b.dataset.value) === settings.bitrate);
  if (!btn) return;
  carouselSilent = true;
  const left = btn.offsetLeft + btn.offsetWidth / 2 - el.carousel.clientWidth / 2;
  el.carousel.scrollTo({ left, behavior: smooth ? 'smooth' : 'auto' });
  setTimeout(() => { carouselSilent = false; }, smooth ? 450 : 50);
}

el.carousel.addEventListener('scroll', () => {
  if (carouselSilent) return;
  clearTimeout(carouselTimer);
  carouselTimer = setTimeout(() => {
    const mid = el.carousel.scrollLeft + el.carousel.clientWidth / 2;
    let best = null;
    let bestDist = Infinity;
    for (const btn of el.carousel.children) {
      const d = Math.abs(btn.offsetLeft + btn.offsetWidth / 2 - mid);
      if (d < bestDist) { bestDist = d; best = btn; }
    }
    if (best && Number(best.dataset.value) !== settings.bitrate) setBitrate(Number(best.dataset.value), true);
  }, 140);
}, { passive: true });

/* ---------- Audio input & meters ---------- */

const audio = {
  stream: null,
  ctx: null,
  analysers: [],
  channels: 2,
  monitoring: false,
  raf: 0,
  buf: null,
  level: [0, 0], // displayed level, 0..1 (dB-normalised), falls back slowly
  hold: [{ v: 0, t: 0 }, { v: 0, t: 0 }],
  clipAt: [0, 0],
  history: [], // recent [l, r] peaks for the scope
  lastFrame: 0,
};

async function openStream() {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('this browser cannot access the microphone');
  closeStream();
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      channelCount: settings.channelCount,
      autoGainControl: settings.autoGainControl,
      echoCancellation: settings.echoCancellation,
      noiseSuppression: settings.noiseSuppression,
    },
  });
  audio.stream = stream;
  const track = stream.getAudioTracks()[0];
  const actual = track?.getSettings?.().channelCount;
  audio.channels = actual || settings.channelCount;
  if (actual && actual !== settings.channelCount) {
    toast(`Asked for ${settings.channelCount === 1 ? 'mono' : 'stereo'}, the microphone gives ${actual === 1 ? 'mono' : `${actual} channels`}`, 3600);
  }
  track?.addEventListener('ended', () => {
    if (rec.cur) stopRecording('device');
    else closeStream();
    toast('The microphone was disconnected');
  });

  const Ctx = window.AudioContext || window.webkitAudioContext;
  audio.ctx = new Ctx();
  if (audio.ctx.state === 'suspended') await audio.ctx.resume().catch(() => {});
  const source = audio.ctx.createMediaStreamSource(stream);
  const splitter = audio.ctx.createChannelSplitter(2);
  source.connect(splitter);
  audio.analysers = [0, 1].map(ch => {
    const a = audio.ctx.createAnalyser();
    a.fftSize = 2048;
    splitter.connect(a, ch);
    return a;
  });
  audio.buf = new Float32Array(audio.analysers[0].fftSize);
  audio.history = [];
  el.app.classList.add('live');
  audio.lastFrame = performance.now();
  cancelAnimationFrame(audio.raf);
  audio.raf = requestAnimationFrame(drawFrame);
  return stream;
}

function closeStream() {
  cancelAnimationFrame(audio.raf);
  audio.raf = 0;
  audio.stream?.getTracks().forEach(t => t.stop());
  audio.stream = null;
  if (audio.ctx && audio.ctx.state !== 'closed') audio.ctx.close().catch(() => {});
  audio.ctx = null;
  audio.analysers = [];
  audio.level = [0, 0];
  el.app.classList.remove('live');
  paintMeters([-Infinity, -Infinity], performance.now());
  clearScope();
}

function setMonitoring(on) {
  audio.monitoring = on;
  el.monitorBtn.setAttribute('aria-pressed', String(on));
  if (on && !audio.stream) {
    openStream().catch(error => {
      audio.monitoring = false;
      el.monitorBtn.setAttribute('aria-pressed', 'false');
      el.stageMessageText.textContent = `Could not open the microphone: ${error.message}`;
    });
  } else if (!on && !rec.cur) {
    closeStream();
  }
}

function readPeaks() {
  const peaks = [0, 0];
  audio.analysers.forEach((a, ch) => {
    a.getFloatTimeDomainData(audio.buf);
    let max = 0;
    for (let i = 0; i < audio.buf.length; i++) {
      const v = Math.abs(audio.buf[i]);
      if (v > max) max = v;
    }
    peaks[ch] = max;
  });
  // A mono source only feeds the splitter's first output.
  if (audio.channels === 1) peaks[1] = peaks[0];
  return peaks;
}

function drawFrame(now) {
  if (!audio.ctx) return;
  const dt = Math.min(0.1, (now - audio.lastFrame) / 1000);
  audio.lastFrame = now;
  const peaks = readPeaks();
  const dbs = peaks.map(toDb);
  paintMeters(dbs, now, dt);

  audio.history.push(peaks);
  if (audio.history.length > 900) audio.history.splice(0, audio.history.length - 900);
  drawScope();

  const take = rec.cur;
  if (take) {
    take.acc[0] = Math.max(take.acc[0], peaks[0]);
    take.acc[1] = Math.max(take.acc[1], peaks[1]);
    if (now - take.accAt >= 50) {
      take.peaks.push(take.acc);
      take.acc = [0, 0];
      take.accAt = now;
    }
  }
  audio.raf = requestAnimationFrame(drawFrame);
}

function paintMeters(dbs, now, dt = 1) {
  const fills = [el.meterL, el.meterR];
  const holds = [el.peakL, el.peakR];
  const labels = [el.dbL, el.dbR];
  dbs.forEach((db, ch) => {
    const n = dbNorm(db);
    // Instant attack, ~24 dB/s release.
    audio.level[ch] = Math.max(n, audio.level[ch] - dt * 0.4);
    fills[ch].style.clipPath = `inset(0 ${(1 - audio.level[ch]) * 100}% 0 0)`;
    const hold = audio.hold[ch];
    if (n >= hold.v || now - hold.t > 1500) { hold.v = n; hold.t = now; }
    holds[ch].style.left = `calc(${hold.v * 100}% - 2px)`;
    holds[ch].style.opacity = hold.v > 0.02 ? '1' : '0';
    if (db >= -0.1) audio.clipAt[ch] = now;
    const clipping = now - audio.clipAt[ch] < 1200;
    labels[ch].classList.toggle('clip', clipping);
    labels[ch].textContent = clipping ? 'CLIP' : Number.isFinite(db) && db > -90 ? db.toFixed(1) : '-∞';
  });
}

function fitCanvas(canvas) {
  const dpr = window.devicePixelRatio || 1;
  const w = Math.round(canvas.clientWidth * dpr);
  const hgt = Math.round(canvas.clientHeight * dpr);
  if (canvas.width !== w || canvas.height !== hgt) {
    canvas.width = w;
    canvas.height = hgt;
  }
  return { ctx: canvas.getContext('2d'), w, h: hgt, dpr };
}

function clearScope() {
  const { ctx, w, h: hh } = fitCanvas(el.scope);
  ctx.clearRect(0, 0, w, hh);
  ctx.fillStyle = 'rgba(255,255,255,0.12)';
  ctx.fillRect(0, Math.round(hh / 2), w, 1);
}

// Scrolling level history: left channel above the centre line, right below, newest on the right.
function drawScope() {
  const { ctx, w, h: hh, dpr } = fitCanvas(el.scope);
  ctx.clearRect(0, 0, w, hh);
  const mid = hh / 2;
  const step = 3 * dpr;
  const bar = Math.max(1, 2 * dpr);
  const cols = Math.floor(w / step);
  const data = audio.history.slice(-cols);
  const recording = !!rec.cur;
  const offset = cols - data.length;
  for (let i = 0; i < data.length; i++) {
    const x = (offset + i) * step;
    const age = (data.length - i) / cols;
    const alpha = 0.25 + 0.75 * (1 - age);
    const [l, r] = data[i];
    const hl = Math.max(1, dbNorm(toDb(l)) * (mid - 2));
    const hr = Math.max(1, dbNorm(toDb(r)) * (mid - 2));
    ctx.fillStyle = recording ? `rgba(255,69,58,${alpha})` : `rgba(48,209,88,${alpha})`;
    ctx.fillRect(x, mid - hl, bar, hl);
    ctx.fillRect(x, mid + 1, bar, hr);
  }
  ctx.fillStyle = 'rgba(255,255,255,0.12)';
  ctx.fillRect(0, Math.round(mid), w, 1);
}

/* ---------- Recording ---------- */

const rec = {
  cur: null, // the take being recorded
  tick: null,
  busy: false,
};

function createRecorder() {
  const f = currentFormat();
  const recorder = new MediaRecorder(audio.stream, { mimeType: f.mime, audioBitsPerSecond: settings.bitrate });
  const take = {
    n: ++ui.takeCounter,
    recorder,
    chunks: [],
    bytes: 0,
    startedAt: Date.now(),
    stoppedAt: 0,
    mime: f.mime,
    format: f,
    bitrate: settings.bitrate,
    channels: audio.channels,
    peaks: [],
    acc: [0, 0],
    accAt: performance.now(),
  };
  recorder.ondataavailable = event => {
    if (event.data.size > 0) {
      take.chunks.push(event.data);
      take.bytes += event.data.size;
    }
  };
  recorder.onerror = event => {
    console.error('MediaRecorder error:', event.error || event);
    toast(`Recording error: ${event.error?.message || 'unknown'}`);
  };
  take.done = new Promise(resolve => {
    recorder.onstop = () => {
      take.stoppedAt = Date.now();
      resolve();
    };
  });
  recorder.start(1000);
  return take;
}

async function startRecording() {
  if (rec.busy || rec.cur) return;
  const f = currentFormat();
  if (!f) {
    toast('This browser cannot record WEBM or MP4 audio');
    return;
  }
  rec.busy = true;
  try {
    if (!audio.stream) await openStream();
    rec.cur = createRecorder();
  } catch (error) {
    console.error('Could not start recording:', error);
    el.stageMessageText.textContent = `Could not start recording: ${error.message}`;
    toast(`Could not start: ${error.message}`, 4000);
    if (!audio.monitoring) closeStream();
    rec.busy = false;
    return;
  }
  rec.busy = false;
  setState('recording');
  wake.acquire();
  clearInterval(rec.tick);
  rec.tick = setInterval(tick, 250);
  tick();
}

function tick() {
  const take = rec.cur;
  if (!take) return;
  const elapsed = (Date.now() - take.startedAt) / 1000;
  const clock = fmtClock(elapsed, true);
  el.elapsed.textContent = clock;
  el.bigClock.textContent = clock;
  el.takeNo.textContent = String(take.n);
  el.takeSize.textContent = fmtBytes(take.bytes);
  if (settings.duration) {
    el.leftKey.textContent = settings.splitOnTimer ? 'next' : 'left';
    el.timeLeft.textContent = fmtClock(settings.duration - elapsed);
    el.ring.style.strokeDashoffset = String(232.5 * (1 - clamp(elapsed / settings.duration, 0, 1)));
    if (elapsed >= settings.duration) {
      if (settings.splitOnTimer) splitTake();
      else stopRecording('timer');
    }
  } else {
    el.leftKey.textContent = 'left';
    el.timeLeft.textContent = '∞';
  }
}

async function finalizeTake(take) {
  if (take.recorder.state !== 'inactive') take.recorder.stop();
  await take.done;
  if (take.acc[0] || take.acc[1]) take.peaks.push(take.acc);
  const blob = new Blob(take.chunks, { type: take.recorder.mimeType || take.mime });
  take.chunks = [];
  if (!blob.size) return null;
  const created = new Date(take.startedAt);
  const item = {
    n: take.n,
    blob,
    url: URL.createObjectURL(blob),
    mime: blob.type,
    format: take.format,
    bitrate: take.bitrate,
    channels: take.channels,
    duration: (take.stoppedAt - take.startedAt) / 1000,
    created,
    meta: takeMeta(take.n, created),
    peaks: take.peaks,
    wave: null,
    saved: false,
  };
  item.thumb = makeThumb(item.peaks);
  ui.takes.push(item);
  updateThumb();
  return item;
}

async function stopRecording(reason = 'manual') {
  const take = rec.cur;
  if (!take || rec.busy) return;
  rec.busy = true;
  clearInterval(rec.tick);
  setState('finishing');
  let item = null;
  try {
    item = await finalizeTake(take);
  } finally {
    rec.cur = null;
    rec.busy = false;
  }
  wake.release();
  if (!audio.monitoring) closeStream();
  el.bigClock.textContent = '00:00:00';
  setState('idle');
  if (!item) {
    toast('No audio was captured');
    return;
  }
  if (reason === 'timer') toast(`Time limit reached · take ${item.n} kept`);
  else if (reason !== 'device') toast(`Take ${item.n} kept · ${fmtClock(item.duration)}`);
  if (settings.autoSave) await saveTake(item);
}

// Save the running take and carry straight on with a new one on the same open microphone.
async function splitTake() {
  const old = rec.cur;
  if (!old || rec.busy) return;
  rec.busy = true;
  try {
    rec.cur = createRecorder(); // start the next take before stopping the old one: no gap
    tick();
    refreshTagLine();
    const item = await finalizeTake(old);
    if (item) {
      await saveTake(item);
      toast(`Take ${item.n} saved · recording take ${rec.cur?.n ?? ''}`);
    }
  } catch (error) {
    console.error('Split failed:', error);
    toast(`Could not start a new take: ${error.message}`);
  } finally {
    rec.busy = false;
  }
}

function toggleRecording() {
  if (rec.cur) stopRecording();
  else startRecording();
}

/* ---------- Tags ---------- */

function takeMeta(n, created) {
  const m = { ...settings.meta };
  for (const k of Object.keys(m)) m[k] = String(m[k] || '').trim();
  if (!m.title) m.title = `Recording ${n}`;
  else if (settings.numberTakes) m.title = `${m.title} ${n}`;
  if (!m.date) m.date = isoDate(created);
  return m;
}

function parseCoords(text) {
  const m = String(text || '').match(/^\s*([+-]?\d{1,2}(?:\.\d+)?)\s*[,;\s]\s*([+-]?\d{1,3}(?:\.\d+)?)\s*$/);
  if (!m) return null;
  const lat = Number(m[1]);
  const lon = Number(m[2]);
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  return { lat, lon };
}

// ISO 6709, as used by the QuickTime ©xyz atom: +DD.DDDD+DDD.DDDD/
function iso6709({ lat, lon }) {
  const part = (v, width) => (v < 0 ? '-' : '+') + Math.abs(v).toFixed(4).padStart(width, '0');
  return `${part(lat, 7)}${part(lon, 8)}/`;
}

const utf8 = s => new TextEncoder().encode(s);

function concatBytes(parts) {
  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

/* WebM / Matroska: rebuild the segment head (everything before the first Cluster)
 * with a Duration in Info (MediaRecorder leaves it out, which breaks seeking) and a Tags element. */

const MKV = {
  EBML: 0x1A45DFA3, Segment: 0x18538067, SeekHead: 0x114D9B74, Info: 0x1549A966,
  Cluster: 0x1F43B675, Cues: 0x1C53BB6B, Tags: 0x1254C367, Void: 0xEC,
  TimecodeScale: 0x2AD7B1, Duration: 0x4489,
  Tag: 0x7373, Targets: 0x63C0, TargetTypeValue: 0x68CA, SimpleTag: 0x67C8,
  TagName: 0x45A3, TagLanguage: 0x447A, TagString: 0x4487,
};

function ebmlReadId(b, p) {
  const first = b[p];
  let len = 1;
  while (len <= 4 && !(first & (0x80 >> (len - 1)))) len++;
  if (len > 4) throw new Error('bad EBML id');
  let id = 0;
  for (let i = 0; i < len; i++) id = id * 256 + b[p + i];
  return { id, len };
}

function ebmlReadSize(b, p) {
  const first = b[p];
  let len = 1;
  while (len <= 8 && !(first & (0x80 >> (len - 1)))) len++;
  if (len > 8) throw new Error('bad EBML size');
  let value = first & ((0x80 >> (len - 1)) - 1);
  let allOnes = value === (0x80 >> (len - 1)) - 1;
  for (let i = 1; i < len; i++) {
    value = value * 256 + b[p + i];
    if (b[p + i] !== 0xFF) allOnes = false;
  }
  return { value, len, unknown: allOnes };
}

function ebmlReadEl(b, p) {
  if (p >= b.length) throw new Error('truncated EBML');
  const id = ebmlReadId(b, p);
  const size = ebmlReadSize(b, p + id.len);
  const dataStart = p + id.len + size.len;
  return {
    id: id.id,
    idLen: id.len,
    start: p,
    dataStart,
    size: size.unknown ? null : size.value,
    end: size.unknown ? null : dataStart + size.value,
  };
}

function ebmlId(id) {
  const bytes = [];
  for (let v = id; v > 0; v = Math.floor(v / 256)) bytes.unshift(v % 256);
  return new Uint8Array(bytes);
}

function ebmlSize(n, len = 0) {
  if (!len) {
    len = 1;
    while (len < 8 && n >= 2 ** (7 * len) - 1) len++;
  }
  const out = new Uint8Array(len);
  let v = n;
  for (let i = len - 1; i >= 0; i--) {
    out[i] = v % 256;
    v = Math.floor(v / 256);
  }
  out[0] |= 0x80 >> (len - 1);
  return out;
}

function ebmlEl(id, ...parts) {
  const data = concatBytes(parts);
  return concatBytes([ebmlId(id), ebmlSize(data.length), data]);
}

function ebmlUint(n) {
  const bytes = [];
  for (let v = n; v > 0; v = Math.floor(v / 256)) bytes.unshift(v % 256);
  return new Uint8Array(bytes.length ? bytes : [0]);
}

function ebmlFloat(f) {
  const out = new Uint8Array(8);
  new DataView(out.buffer).setFloat64(0, f);
  return out;
}

function readUintBytes(b, start, end) {
  let v = 0;
  for (let i = start; i < end; i++) v = v * 256 + b[i];
  return v;
}

function readFloatBytes(b, start, end) {
  const dv = new DataView(b.buffer, b.byteOffset + start, end - start);
  return end - start === 4 ? dv.getFloat32(0) : end - start === 8 ? dv.getFloat64(0) : 0;
}

function rebuildInfo(b, info, duration) {
  let scale = 1e6;
  let hasDuration = false;
  const kids = [];
  for (let p = info.dataStart; p < info.end;) {
    const c = ebmlReadEl(b, p);
    if (c.end === null) throw new Error('unknown-size element in Info');
    if (c.id === MKV.TimecodeScale) scale = readUintBytes(b, c.dataStart, c.end) || 1e6;
    if (c.id === MKV.Duration) {
      if (readFloatBytes(b, c.dataStart, c.end) > 0) {
        hasDuration = true;
        kids.push(b.subarray(c.start, c.end));
      }
    } else {
      kids.push(b.subarray(c.start, c.end));
    }
    p = c.end;
  }
  if (!hasDuration && duration > 0) kids.push(ebmlEl(MKV.Duration, ebmlFloat(duration * 1e9 / scale)));
  return ebmlEl(MKV.Info, ...kids);
}

function buildMkvTags(meta) {
  const pairs = [
    ['TITLE', meta.title],
    ['ARTIST', meta.artist],
    ['GENRE', meta.genre],
    ['DATE_RECORDED', meta.date],
    ['RECORDING_LOCATION', meta.location],
    ['ENCODER', `Recorder ${VERSION}`],
  ].filter(([, v]) => v);
  const simple = pairs.map(([name, value]) => ebmlEl(MKV.SimpleTag,
    ebmlEl(MKV.TagName, utf8(name)),
    ebmlEl(MKV.TagLanguage, utf8('und')),
    ebmlEl(MKV.TagString, utf8(value))));
  return ebmlEl(MKV.Tags, ebmlEl(MKV.Tag, ebmlEl(MKV.Targets, ebmlEl(MKV.TargetTypeValue, ebmlUint(50))), ...simple));
}

async function writeWebmTags(blob, meta, duration) {
  let headLen = Math.min(blob.size, 256 * 1024);
  for (;;) {
    const b = new Uint8Array(await blob.slice(0, headLen).arrayBuffer());
    try {
      return buildWebm(blob, b, meta, duration);
    } catch (error) {
      if (error.message !== 'need-more' || headLen >= blob.size) throw error;
      headLen = Math.min(blob.size, headLen * 4);
    }
  }
}

function buildWebm(blob, b, meta, duration) {
  const need = p => { if (p >= b.length && b.length < blob.size) throw new Error('need-more'); };
  const head = ebmlReadEl(b, 0);
  if (head.id !== MKV.EBML || head.end === null) throw new Error('not a WebM file');
  need(head.end + 12);
  const seg = ebmlReadEl(b, head.end);
  if (seg.id !== MKV.Segment) throw new Error('no Segment');

  const children = [];
  let p = seg.dataStart;
  for (;;) {
    if (p >= blob.size) break;
    need(p + 12);
    const c = ebmlReadEl(b, p);
    if (c.id === MKV.Cluster) break;
    if (c.end === null) throw new Error('unknown-size element before first Cluster');
    need(c.end);
    children.push(c);
    p = c.end;
  }
  const clusterStart = p;

  const parts = [];
  let wroteInfo = false;
  for (const c of children) {
    // SeekHead/Cues would point at the old offsets, so they are dropped; players scan instead.
    if ([MKV.SeekHead, MKV.Void, MKV.Tags, MKV.Cues].includes(c.id)) continue;
    if (c.id === MKV.Info && !wroteInfo) {
      parts.push(rebuildInfo(b, c, duration));
      wroteInfo = true;
    } else {
      parts.push(b.subarray(c.start, c.end));
    }
  }
  parts.push(buildMkvTags(meta));

  const newHeadLen = parts.reduce((n, x) => n + x.length, 0);
  const oldHeadLen = clusterStart - seg.dataStart;
  const segSize = seg.size === null
    ? b.subarray(seg.start + seg.idLen, seg.dataStart) // keep "unknown size"
    : ebmlSize(seg.size + newHeadLen - oldHeadLen, 8);

  return new Blob([
    b.subarray(0, seg.start),
    ebmlId(MKV.Segment),
    segSize,
    ...parts,
    blob.slice(clusterStart),
  ], { type: blob.type });
}

/* MP4: add moov/udta/meta/ilst (iTunes-style tags) and ©xyz for coordinates. */

function u32(n) {
  const out = new Uint8Array(4);
  new DataView(out.buffer).setUint32(0, n);
  return out;
}

function u16(n) {
  const out = new Uint8Array(2);
  new DataView(out.buffer).setUint16(0, n);
  return out;
}

// Box types are 4 bytes of Latin-1 ("©" is 0xA9).
const fourcc = type => Uint8Array.from(type, ch => ch.charCodeAt(0));
const fourccOf = (b, p) => String.fromCharCode(b[p], b[p + 1], b[p + 2], b[p + 3]);

function mp4Box(type, ...parts) {
  const data = concatBytes(parts);
  return concatBytes([u32(8 + data.length), fourcc(type), data]);
}

function mp4Children(b, start, end) {
  const out = [];
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  for (let p = start; p + 8 <= end;) {
    let size = dv.getUint32(p);
    const type = fourccOf(b, p + 4);
    let hdr = 8;
    if (size === 1) {
      size = dv.getUint32(p + 8) * 2 ** 32 + dv.getUint32(p + 12);
      hdr = 16;
    } else if (size === 0) {
      size = end - p;
    }
    if (size < hdr || p + size > end) throw new Error(`bad MP4 box ${type}`);
    out.push({ type, start: p, hdr, end: p + size });
    p += size;
  }
  return out;
}

async function mp4TopLevel(blob) {
  const out = [];
  for (let p = 0; p + 8 <= blob.size;) {
    const head = new Uint8Array(await blob.slice(p, p + 16).arrayBuffer());
    const dv = new DataView(head.buffer);
    let size = dv.getUint32(0);
    const type = fourccOf(head, 4);
    let hdr = 8;
    if (size === 1) {
      size = dv.getUint32(8) * 2 ** 32 + dv.getUint32(12);
      hdr = 16;
    } else if (size === 0) {
      size = blob.size - p;
    }
    if (size < hdr) throw new Error(`bad MP4 box ${type}`);
    out.push({ type, start: p, hdr, end: Math.min(p + size, blob.size) });
    if (type === 'moov') break; // nothing after moov is needed (fragmented files have many boxes)
    p += size;
  }
  return out;
}

function ilstText(type, value) {
  return mp4Box(type, mp4Box('data', u32(1), u32(0), utf8(value)));
}

function ilstFreeform(name, value) {
  return mp4Box('----',
    mp4Box('mean', u32(0), utf8('com.apple.iTunes')),
    mp4Box('name', u32(0), utf8(name)),
    mp4Box('data', u32(1), u32(0), utf8(value)));
}

function buildMp4Meta(meta) {
  const items = [];
  if (meta.title) items.push(ilstText('©nam', meta.title));
  if (meta.artist) items.push(ilstText('©ART', meta.artist));
  if (meta.genre) items.push(ilstText('©gen', meta.genre));
  if (meta.date) items.push(ilstText('©day', meta.date));
  items.push(ilstText('©too', `Recorder ${VERSION}`));
  if (meta.location) items.push(ilstFreeform('LOCATION', meta.location));
  const hdlr = mp4Box('hdlr', u32(0), u32(0), fourcc('mdir'), fourcc('appl'), u32(0), u32(0), new Uint8Array([0]));
  return mp4Box('meta', u32(0), hdlr, mp4Box('ilst', ...items));
}

// Moving moov changes the absolute offsets stored in stco/co64 for data placed after it.
function patchChunkOffsets(b, start, end, threshold, delta) {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  for (const box of mp4Children(b, start, end)) {
    const body = box.start + box.hdr;
    if (['trak', 'mdia', 'minf', 'stbl'].includes(box.type)) {
      patchChunkOffsets(b, body, box.end, threshold, delta);
    } else if (box.type === 'stco') {
      const count = dv.getUint32(body + 4);
      for (let i = 0; i < count; i++) {
        const at = body + 8 + i * 4;
        const v = dv.getUint32(at);
        if (v >= threshold) dv.setUint32(at, v + delta);
      }
    } else if (box.type === 'co64') {
      const count = dv.getUint32(body + 4);
      for (let i = 0; i < count; i++) {
        const at = body + 8 + i * 8;
        const v = dv.getUint32(at) * 2 ** 32 + dv.getUint32(at + 4);
        if (v >= threshold) {
          const nv = v + delta;
          dv.setUint32(at, Math.floor(nv / 2 ** 32));
          dv.setUint32(at + 4, nv % 2 ** 32);
        }
      }
    }
  }
}

async function writeMp4Tags(blob, meta) {
  const top = await mp4TopLevel(blob);
  const moovBox = top.find(x => x.type === 'moov');
  if (!moovBox) throw new Error('no moov box');
  const moov = new Uint8Array(await blob.slice(moovBox.start, moovBox.end).arrayBuffer());
  const kids = mp4Children(moov, moovBox.hdr, moov.length);

  const oldUdta = kids.find(k => k.type === 'udta');
  const udtaKids = oldUdta
    ? mp4Children(moov, oldUdta.start + oldUdta.hdr, oldUdta.end)
      .filter(k => k.type !== 'meta' && k.type !== '©xyz')
      .map(k => moov.subarray(k.start, k.end))
    : [];
  udtaKids.push(buildMp4Meta(meta));
  const coords = parseCoords(meta.location);
  if (coords) {
    const text = utf8(iso6709(coords));
    udtaKids.push(mp4Box('©xyz', u16(text.length), u16(0x15C7), text));
  }

  const newMoov = mp4Box('moov',
    ...kids.filter(k => k.type !== 'udta').map(k => moov.subarray(k.start, k.end)),
    mp4Box('udta', ...udtaKids));
  // Offsets pointing past the old moov move by delta; those before it are unchanged.
  const delta = newMoov.length - (moovBox.end - moovBox.start);
  if (delta) patchChunkOffsets(newMoov, 8, newMoov.length, moovBox.end, delta);
  return new Blob([blob.slice(0, moovBox.start), newMoov, blob.slice(moovBox.end)], { type: blob.type });
}

async function writeTags(blob, meta, duration) {
  const head = new Uint8Array(await blob.slice(0, 12).arrayBuffer());
  if (head[0] === 0x1A && head[1] === 0x45 && head[2] === 0xDF && head[3] === 0xA3) {
    return writeWebmTags(blob, meta, duration);
  }
  if (fourccOf(head, 4) === 'ftyp') return writeMp4Tags(blob, meta);
  throw new Error('unknown container');
}

async function taggedBlob(take) {
  try {
    return await writeTags(take.blob, take.meta, take.duration);
  } catch (error) {
    console.warn('Could not write tags:', error);
    toast('Could not write tags; saving the file without them', 3600);
    return take.blob;
  }
}

function fileName(take) {
  const clean = s => s.replace(/[\\/:*?"<>|\u0000-\u001F]+/g, '_').replace(/\s+/g, ' ').trim().slice(0, 120);
  const ext = take.format.name === 'mp4' ? 'm4a' : 'webm';
  const base = [take.meta.artist, take.meta.title].filter(Boolean).map(clean).join(' - ');
  return `${base || 'recording'} ${stamp(take.created)}.${ext}`;
}

/* ---------- Takes: save, share, thumbs ---------- */

async function saveTake(take) {
  const blob = await taggedBlob(take);
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: fileName(take), style: 'display:none' });
  document.body.append(a);
  a.click();
  setTimeout(() => {
    a.remove();
    URL.revokeObjectURL(url);
  }, 60000);
  take.saved = true;
  updateThumb();
  if (ui.current === take) renderPlayer();
}

function canShareFiles() {
  try {
    const file = new File([new Blob(['x'], { type: 'audio/webm' })], 'x.webm', { type: 'audio/webm' });
    return !!navigator.canShare?.({ files: [file] });
  } catch {
    return false;
  }
}

function makeThumb(peaks) {
  const c = document.createElement('canvas');
  c.width = 96;
  c.height = 96;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#1c1c1e';
  ctx.fillRect(0, 0, 96, 96);
  const cols = 24;
  const buckets = bucketPeaks(peaks, cols);
  ctx.fillStyle = '#30d158';
  buckets.forEach(([l, r], i) => {
    const v = dbNorm(toDb(Math.max(l, r)));
    const hh = Math.max(2, v * 72);
    ctx.fillRect(6 + i * 3.5, 48 - hh / 2, 2, hh);
  });
  return c.toDataURL('image/png');
}

function bucketPeaks(peaks, cols) {
  const out = [];
  if (!peaks.length) return out;
  const per = peaks.length / cols;
  for (let i = 0; i < cols; i++) {
    const from = Math.floor(i * per);
    const to = Math.max(from + 1, Math.floor((i + 1) * per));
    let l = 0;
    let r = 0;
    for (let j = from; j < to && j < peaks.length; j++) {
      l = Math.max(l, peaks[j][0]);
      r = Math.max(r, peaks[j][1]);
    }
    out.push([l, r]);
  }
  return out;
}

function updateThumb() {
  const last = ui.takes[ui.takes.length - 1];
  el.thumbBtn.disabled = !last;
  if (last) el.thumbImg.src = last.thumb;
  else el.thumbImg.removeAttribute('src');
  el.thumbCount.textContent = ui.takes.length > 1 ? String(ui.takes.length) : '';
  el.thumbBtn.classList.remove('pop');
  void el.thumbBtn.offsetWidth;
  if (last) el.thumbBtn.classList.add('pop');
}

/* ---------- Player ---------- */

async function decodeWave(take) {
  const Offline = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  if (!Offline) return null;
  const ctx = new Offline(1, 1, 48000);
  const buffer = await ctx.decodeAudioData(await take.blob.arrayBuffer());
  const cols = 600;
  const l = buffer.getChannelData(0);
  const r = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : l;
  const per = Math.max(1, Math.floor(l.length / cols));
  const out = [];
  for (let i = 0; i < cols; i++) {
    let ml = 0;
    let mr = 0;
    const end = Math.min(l.length, (i + 1) * per);
    for (let j = i * per; j < end; j++) {
      const a = Math.abs(l[j]);
      const b = Math.abs(r[j]);
      if (a > ml) ml = a;
      if (b > mr) mr = b;
    }
    out.push([ml, mr]);
  }
  return out;
}

function drawPlayerWave() {
  const take = ui.current;
  if (!take || el.player.hidden) return;
  const { ctx, w, h: hh, dpr } = fitCanvas(el.playerWave);
  ctx.clearRect(0, 0, w, hh);
  const step = 3 * dpr;
  const bar = Math.max(1, 2 * dpr);
  const cols = Math.max(1, Math.floor(w / step));
  const data = bucketPeaks(take.wave || take.peaks, cols);
  const mid = hh / 2;
  const audioEl = el.playerAudio;
  const dur = Number.isFinite(audioEl.duration) && audioEl.duration > 0 ? audioEl.duration : take.duration;
  const played = dur ? audioEl.currentTime / dur : 0;
  data.forEach(([l, r], i) => {
    const x = i * step;
    const hl = Math.max(1, dbNorm(toDb(l)) * (mid - 2));
    const hr = Math.max(1, dbNorm(toDb(r)) * (mid - 2));
    ctx.fillStyle = i / data.length <= played ? '#30d158' : 'rgba(255,255,255,0.35)';
    ctx.fillRect(x, mid - hl, bar, hl);
    ctx.fillRect(x, mid + 1, bar, hr);
  });
  ctx.fillStyle = '#fff';
  ctx.fillRect(Math.round(played * w), 0, Math.max(1, dpr), hh);
}

let playerRaf = 0;
function playerLoop() {
  drawPlayerWave();
  if (!el.playerAudio.paused) playerRaf = requestAnimationFrame(playerLoop);
}
el.playerAudio.addEventListener('play', () => {
  cancelAnimationFrame(playerRaf);
  playerRaf = requestAnimationFrame(playerLoop);
});
el.playerAudio.addEventListener('seeked', drawPlayerWave);
el.playerAudio.addEventListener('pause', drawPlayerWave);
el.playerAudio.addEventListener('loadedmetadata', drawPlayerWave);

el.playerWave.addEventListener('click', event => {
  const take = ui.current;
  if (!take) return;
  const rect = el.playerWave.getBoundingClientRect();
  const frac = clamp((event.clientX - rect.left) / rect.width, 0, 1);
  const dur = Number.isFinite(el.playerAudio.duration) && el.playerAudio.duration > 0 ? el.playerAudio.duration : take.duration;
  el.playerAudio.currentTime = frac * dur;
  drawPlayerWave();
});

function openPlayer(take) {
  ui.current = take;
  el.player.hidden = false;
  if (el.playerAudio.getAttribute('src') !== take.url) {
    el.playerAudio.src = take.url;
  }
  renderPlayer();
  if (!take.wave) {
    decodeWave(take).then(wave => {
      if (wave) take.wave = wave;
      if (ui.current === take) drawPlayerWave();
    }).catch(error => console.warn('Could not decode for waveform:', error.message));
  }
}

function renderPlayer() {
  const take = ui.current;
  if (!take) return;
  el.playerTitle.textContent = take.meta.title;
  el.playerMeta.textContent = [
    fmtClock(take.duration),
    `${take.format.name.toUpperCase()} · ${take.format.codec}`,
    `${fmtKbps(take.bitrate)}b/s`,
    take.channels === 1 ? 'mono' : 'stereo',
    fmtBytes(take.blob.size),
    take.saved ? 'saved' : 'not saved',
  ].join(' · ');

  el.playerTags.replaceChildren();
  for (const f of TAG_FIELDS) {
    const v = take.meta[f.key];
    el.playerTags.append(h('dt', { text: f.label }), h('dd', { class: v ? null : 'empty', text: v || '—' }));
  }

  el.shareBtn.hidden = !canShareFiles();
  el.saveBtn.classList.toggle('done', take.saved);
  el.saveBtn.querySelector('span').textContent = take.saved ? 'Saved' : 'Save';
  resetDeleteButton();

  el.playerStrip.replaceChildren();
  if (ui.takes.length > 1) {
    for (const t of [...ui.takes].reverse()) {
      el.playerStrip.append(h('button', {
        type: 'button',
        'aria-label': `Open ${t.meta.title}`,
        'aria-pressed': String(t === take),
        onclick: () => openPlayer(t),
      }, h('img', { src: t.thumb, alt: '' }), h('span', { class: 'n', text: String(t.n) }), t.saved && h('span', { class: 'saved' })));
    }
  }
  requestAnimationFrame(drawPlayerWave);
}

function closePlayer() {
  el.playerAudio.pause();
  el.playerAudio.removeAttribute('src');
  el.playerAudio.load();
  el.player.hidden = true;
  ui.current = null;
}

let deleteTimer;
function resetDeleteButton() {
  clearTimeout(deleteTimer);
  el.deleteBtn.classList.remove('confirm');
  el.deleteLabel.textContent = 'Delete';
}

el.deleteBtn.addEventListener('click', () => {
  const take = ui.current;
  if (!take) return;
  if (!el.deleteBtn.classList.contains('confirm')) {
    el.deleteBtn.classList.add('confirm');
    el.deleteLabel.textContent = take.saved ? 'Confirm' : 'Not saved!';
    deleteTimer = setTimeout(resetDeleteButton, 3000);
    return;
  }
  resetDeleteButton();
  ui.takes = ui.takes.filter(t => t !== take);
  closePlayer();
  URL.revokeObjectURL(take.url);
  updateThumb();
  if (ui.takes.length) openPlayer(ui.takes[ui.takes.length - 1]);
  toast('Recording deleted');
});

el.shareBtn.addEventListener('click', async () => {
  const take = ui.current;
  if (!take) return;
  try {
    const blob = await taggedBlob(take);
    const file = new File([blob], fileName(take), { type: blob.type });
    await navigator.share({ files: [file], title: take.meta.title });
  } catch (error) {
    if (error.name !== 'AbortError') toast('Could not share this recording');
  }
});

el.saveBtn.addEventListener('click', () => {
  if (ui.current) saveTake(ui.current);
});
el.editTagsBtn.addEventListener('click', () => {
  if (ui.current) openTagsSheet(ui.current);
});
el.saveNewBtn.addEventListener('click', async () => {
  const take = ui.current;
  if (take && !take.saved) await saveTake(take);
  closePlayer();
  startRecording();
});
$('playerClose').addEventListener('click', closePlayer);
el.thumbBtn.addEventListener('click', () => {
  const last = ui.takes[ui.takes.length - 1];
  if (last) openPlayer(last);
});

/* ---------- Bottom sheet ---------- */

const sheet = {
  onClose: null,
  open(title, build, onClose = null) {
    el.sheetTitle.textContent = title;
    el.sheetBody.replaceChildren();
    build(el.sheetBody);
    this.onClose = onClose;
    if (!el.sheet.open) el.sheet.showModal();
    el.sheetBody.scrollTop = 0;
  },
  close() {
    if (el.sheet.open) el.sheet.close();
  },
};
$('sheetClose').addEventListener('click', () => sheet.close());
el.sheet.addEventListener('click', event => {
  if (event.target === el.sheet) sheet.close();
});
el.sheet.addEventListener('close', () => {
  const cb = sheet.onClose;
  sheet.onClose = null;
  cb?.();
});

const groupTitle = text => h('div', { class: 'group-title', text });
const note = text => h('p', { class: 'note', text });

function segmented(options, current, onChange) {
  const wrap = h('div', { class: 'segmented', role: 'group' });
  for (const opt of options) {
    wrap.append(h('button', {
      type: 'button',
      'aria-pressed': String(opt.value === current),
      onclick: () => {
        for (const b of wrap.children) b.setAttribute('aria-pressed', 'false');
        wrap.children[options.indexOf(opt)].setAttribute('aria-pressed', 'true');
        onChange(opt.value);
      },
    }, opt.label));
  }
  return wrap;
}

function stackRow(label, control, sub) {
  return h('div', { class: 'row stack' },
    h('div', { class: 'row-main' }, h('span', { class: 'row-label', text: label }), sub && h('span', { class: 'row-sub', text: sub })),
    control);
}

function switchRow(label, sub, checked, onChange) {
  const input = h('input', { type: 'checkbox', class: 'switch', role: 'switch', checked, onchange: () => onChange(input.checked) });
  return h('label', { class: 'row' },
    h('div', { class: 'row-main' }, h('span', { class: 'row-label', text: label }), sub && h('span', { class: 'row-sub', text: sub })),
    input);
}

function linkRow(iconName, label, value, onClick) {
  return h('button', { class: 'row', type: 'button', onclick: onClick },
    iconName && icon(iconName, 'icon lead'),
    h('div', { class: 'row-main' }, h('span', { class: 'row-label', text: label })),
    value != null && h('span', { class: 'row-value', text: value }),
    icon('chevron', 'icon trail'));
}

function radioRow(label, sub, checked, onClick) {
  return h('button', { class: 'row', type: 'button', role: 'radio', 'aria-checked': String(checked), onclick: onClick },
    h('div', { class: 'row-main' }, h('span', { class: 'row-label', text: label }), sub && h('span', { class: 'row-sub', text: sub })),
    icon('check', 'icon check'));
}

function field(label, input, extra) {
  const id = `f-${Math.random().toString(36).slice(2, 8)}`;
  input.id = id;
  return h('div', { class: 'field' }, h('label', { for: id, text: label }), extra ? h('div', { class: 'field-row' }, input, extra) : input);
}

/* ---------- Sheets ---------- */

function openTagsSheet(take = null) {
  const target = take ? take.meta : settings.meta;
  const commit = () => {
    if (take) {
      renderPlayer();
    } else {
      saveSettings();
      refreshChips();
    }
  };
  sheet.open(take ? `Tags · take ${take.n}` : 'Tags', body => {
    const inputs = {};
    for (const f of TAG_FIELDS) {
      const input = h('input', {
        type: f.type || 'text',
        value: target[f.key] || '',
        placeholder: f.placeholder || '',
        list: f.list || null,
        autocomplete: 'off',
        autocapitalize: f.key === 'genre' || f.key === 'location' ? 'words' : 'sentences',
        enterkeyhint: 'next',
        oninput: () => { target[f.key] = input.value; commit(); },
      });
      inputs[f.key] = input;
      let extra = null;
      if (f.key === 'date') {
        extra = h('button', {
          class: 'icon-btn round', type: 'button', 'aria-label': 'Today', title: 'Today',
          onclick: () => { input.value = isoDate(new Date()); target.date = input.value; commit(); },
        }, icon('timer'));
      } else if (f.key === 'location' && navigator.geolocation) {
        extra = h('button', {
          class: 'icon-btn round', type: 'button', 'aria-label': 'Use my location', title: 'Use my location',
          onclick: () => {
            toast('Finding your location…');
            navigator.geolocation.getCurrentPosition(pos => {
              input.value = `${pos.coords.latitude.toFixed(5)}, ${pos.coords.longitude.toFixed(5)}`;
              target.location = input.value;
              commit();
              toast('Location set');
            }, error => toast(`Location unavailable: ${error.message}`), { enableHighAccuracy: true, timeout: 15000 });
          },
        }, icon('pin'));
      }
      body.append(field(f.label, input, extra));
    }
    if (!take) {
      body.append(
        h('div', { class: 'group', style: 'margin-top:16px' },
          switchRow('Number takes', 'Adds the take number to the track name: “Song 1”, “Song 2”…', settings.numberTakes, v => { settings.numberTakes = v; saveSettings(); refreshTagLine(); })),
        note('These tags go into every new recording. An empty date uses the day of recording. Coordinates (“38.72, -9.14”) are also written as GPS location in MP4 files.'),
      );
    } else {
      body.append(note('Tags are written into the file when you save or share it.'));
    }
    body.append(h('div', { class: 'btn-pair' },
      h('button', {
        class: 'btn', type: 'button', onclick: () => {
          for (const f of TAG_FIELDS) {
            if (take && f.key === 'title') continue;
            target[f.key] = '';
            inputs[f.key].value = '';
          }
          commit();
        },
      }, 'Clear'),
      h('button', { class: 'btn primary', type: 'button', onclick: () => sheet.close() }, 'Done'),
    ));
  }, commit);
}

function openFormatSheet(back) {
  sheet.open('Audio format', body => {
    if (!supportedFormats.length) {
      body.append(note('This browser cannot record audio with MediaRecorder in WEBM or MP4.'));
      return;
    }
    const group = h('div', { class: 'group', role: 'radiogroup' });
    for (const f of FORMATS) {
      const sup = supportedFormats.find(s => s.name === f.name);
      const row = radioRow(`${f.name.toUpperCase()} · ${f.codec}`, sup ? sup.mime : 'Not supported by this browser', settings.format === f.name, () => {
        if (!sup) return;
        settings.format = f.name;
        saveSettings();
        refreshChips();
        if (back) back(); else sheet.close();
      });
      row.disabled = !sup;
      group.append(row);
    }
    body.append(
      groupTitle('Container'), group,
      groupTitle('Bitrate'),
      h('div', { class: 'group' }, stackRow('Target bitrate', segmented(
        BITRATES.map(b => ({ value: b, label: fmtKbps(b) })), settings.bitrate,
        v => setBitrate(v, false),
      ), 'Higher keeps more detail and makes bigger files')),
      note('Tags are written into both formats. MP4 files are saved as .m4a.'),
    );
  });
}

function openTimerSheet(back) {
  sheet.open('Time limit', body => {
    const group = h('div', { class: 'group', role: 'radiogroup' });
    for (const d of DURATIONS) {
      group.append(radioRow(fmtLimit(d), d ? null : 'Record until you press stop', settings.duration === d, () => {
        settings.duration = d;
        saveSettings();
        refreshChips();
        if (back) back(); else sheet.close();
      }));
    }
    const custom = h('input', { type: 'number', inputmode: 'decimal', min: '0.1', step: 'any', placeholder: 'Minutes', value: DURATIONS.includes(settings.duration) ? '' : String(+(settings.duration / 60).toFixed(2)) });
    body.append(
      groupTitle('Stop after'), group,
      field('Custom (minutes)', custom),
      h('button', {
        class: 'btn', type: 'button', onclick: () => {
          const v = Math.round(parseFloat(custom.value) * 60);
          if (!(v > 0)) { custom.focus(); return; }
          settings.duration = v;
          saveSettings();
          refreshChips();
          sheet.close();
        },
      }, 'Use custom limit'),
      h('div', { class: 'group', style: 'margin-top:16px' },
        switchRow('Then start a new take', 'When the limit is reached, save the take and keep recording a new one', settings.splitOnTimer, v => { settings.splitOnTimer = v; saveSettings(); })),
    );
  });
}

function openSettings() {
  sheet.open('Settings', body => {
    body.append(
      groupTitle('Input'),
      h('div', { class: 'group' },
        stackRow('Channels', segmented([{ value: 1, label: 'Mono' }, { value: 2, label: 'Stereo' }], settings.channelCount,
          v => { settings.channelCount = v; saveSettings(); renderProRow(); refreshChips(); inputChanged(); })),
        switchRow('Automatic gain control', 'Lets the browser adjust the input level', settings.autoGainControl, v => { settings.autoGainControl = v; saveSettings(); renderProRow(); inputChanged(); }),
        switchRow('Echo cancellation', 'Meant for calls; colours music', settings.echoCancellation, v => { settings.echoCancellation = v; saveSettings(); renderProRow(); inputChanged(); }),
        switchRow('Noise suppression', 'Removes steady background noise', settings.noiseSuppression, v => { settings.noiseSuppression = v; saveSettings(); renderProRow(); inputChanged(); }),
      ),
      groupTitle('Output'),
      h('div', { class: 'group' },
        linkRow('wave', 'Format', currentFormat() ? `${currentFormat().name.toUpperCase()} · ${fmtKbps(settings.bitrate)}` : 'None', () => openFormatSheet(openSettings)),
        linkRow('timer', 'Time limit', fmtLimit(settings.duration), () => openTimerSheet(openSettings)),
      ),
      groupTitle('Takes'),
      h('div', { class: 'group' },
        linkRow('tag', 'Tags for new recordings', hasTags(settings.meta) ? (settings.meta.title || settings.meta.artist || 'Set') : 'None', () => openTagsSheet()),
        switchRow('Save automatically', 'Download each recording as soon as it stops', settings.autoSave, v => { settings.autoSave = v; saveSettings(); }),
      ),
      note('While recording, the button next to record saves the current take and starts a new one without closing the microphone.'),
      groupTitle('App'),
      h('div', { class: 'group' },
        ui.installPrompt && linkRow('install', 'Install app', null, installApp),
        linkRow('refresh', 'Update from source', null, refreshApp),
      ),
      note(`Recorder · version ${VERSION}`),
    );
  });
}

async function installApp() {
  const prompt = ui.installPrompt;
  if (!prompt) return;
  ui.installPrompt = null;
  sheet.close();
  prompt.prompt();
  try { await prompt.userChoice; } catch { /* ignore */ }
}

async function refreshApp() {
  toast('Updating…');
  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration(`${APP_PATH}/`);
      if (reg) await reg.update();
    }
    if ('caches' in window) {
      const names = await caches.keys();
      await Promise.all(names.filter(n => n.startsWith('recorder-static-')).map(n => caches.delete(n)));
    }
    const response = await fetch(window.location.href, { cache: 'reload' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    window.location.reload();
  } catch (error) {
    console.error('Refresh failed:', error);
    toast('Could not update. Check your connection.');
  }
}

/* ---------- Wake lock ---------- */

const wake = {
  lock: null,
  wanted: false,
  async acquire() {
    this.wanted = true;
    await this.request();
  },
  async request() {
    if (!('wakeLock' in navigator) || this.lock || document.visibilityState !== 'visible') return;
    try {
      this.lock = await navigator.wakeLock.request('screen');
      this.lock.addEventListener('release', () => { this.lock = null; });
    } catch (error) {
      console.warn('Wake lock failed:', error.message);
    }
  },
  release() {
    this.wanted = false;
    this.lock?.release().catch(() => {});
    this.lock = null;
  },
};

/* ---------- Wiring ---------- */

el.shutter.addEventListener('click', toggleRecording);
el.splitBtn.addEventListener('click', splitTake);
el.monitorBtn.addEventListener('click', () => setMonitoring(!audio.monitoring));
$('monitorLink').addEventListener('click', () => setMonitoring(true));
el.settingsBtn.addEventListener('click', openSettings);
el.tagsBtn.addEventListener('click', () => openTagsSheet());
el.timerChip.addEventListener('click', () => openTimerSheet());
el.formatChip.addEventListener('click', () => openFormatSheet());

document.addEventListener('keydown', event => {
  if (el.sheet.open || !el.player.hidden) return;
  if (event.target.closest?.('input, textarea, select')) return;
  if (event.code === 'Space' || event.code === 'Enter') {
    if (event.target.closest?.('button')) return;
    event.preventDefault();
    toggleRecording();
  } else if (event.key === 'n' || event.key === 'N') {
    if (rec.cur) splitTake();
  }
});

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && wake.wanted) wake.request();
});

window.addEventListener('resize', () => {
  if (audio.ctx) drawScope(); else clearScope();
  drawPlayerWave();
});

window.addEventListener('beforeunload', event => {
  if (rec.cur || ui.takes.some(t => !t.saved)) {
    event.preventDefault();
    event.returnValue = '';
  }
});

window.addEventListener('beforeinstallprompt', event => {
  event.preventDefault();
  ui.installPrompt = event;
});
window.addEventListener('appinstalled', () => {
  ui.installPrompt = null;
  toast('Recorder installed');
});

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register(`${APP_PATH}/serviceWorker.js`).catch(error => {
      console.error('Service worker registration failed:', error);
    });
  });
}

/* ---------- Boot ---------- */

renderProRow();
renderBitrates();
refreshChips();
setState('idle');
clearScope();
if (!supportedFormats.length) {
  el.stageMessageText.textContent = 'This browser cannot record WEBM or MP4 audio.';
}
