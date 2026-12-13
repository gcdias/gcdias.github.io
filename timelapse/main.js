'use strict';

/* Timelapse Camera
 * Captures still frames from the camera at a fixed interval, then encodes them
 * into a video with MediaRecorder at the chosen output frame rate.
 * speed = interval × fps  (e.g. 1 frame every 2 s played at 30 fps = 60×)
 */

const VERSION = new URL(document.currentScript.src).searchParams.get('v') || 'dev';
const APP_PATH = '/timelapse';
const STORE_KEY = 'timelapse-settings';
const MIN_INTERVAL = 0.1; // seconds

const $ = id => document.getElementById(id);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const round = (v, digits = 6) => Number(Number(v).toFixed(digits));

/* ---------- Constants ---------- */

const MIME_CANDIDATES = [
  'video/mp4;codecs=avc1.64003E,mp4a.40.2',
  'video/mp4;codecs=avc1.64003E,opus',
  'video/mp4;codecs=avc3.64003E,mp4a.40.2',
  'video/mp4;codecs=avc3.64003E,opus',
  'video/mp4;codecs=hvc1.1.6.L186.B0,mp4a.40.2',
  'video/mp4;codecs=hvc1.1.6.L186.B0,opus',
  'video/mp4;codecs=hev1.1.6.L186.B0,mp4a.40.2',
  'video/mp4;codecs=hev1.1.6.L186.B0,opus',
  'video/mp4;codecs=av01.0.19M.08,mp4a.40.2',
  'video/mp4;codecs=av01.0.19M.08,opus',
  'video/mp4;codecs=vp9,mp4a.40.2',
  'video/mp4;codecs=vp9,opus',
  'video/mp4',
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm;codecs=h264,opus',
  'video/webm;codecs=av01,opus',
  'video/webm',
  'video/x-matroska;codecs=hvc1.1.6.L186.B0,opus',
];

const RESOLUTIONS = {
  '720sq': { label: '720²', width: 720, height: 720 },
  '720p': { label: 'HD', width: 1280, height: 720 },
  '1080p': { label: 'Full HD', width: 1920, height: 1080 },
  '2160p': { label: '4K', width: 3840, height: 2160 },
};

const SPEEDS = [5, 10, 15, 30, 60, 120, 300, 600, 1800];
const DURATIONS = [10, 30, 60, 120, 300, 600, 0]; // seconds of output; 0 = no limit
const FRAME_RATES = [24, 25, 30, 60];
const JPEG_QUALITIES = [0.7, 0.8, 0.9, 0.95, 1];
const BITRATES = [0, 4, 8, 16, 32]; // Mbps; 0 = browser default

const DEFAULTS = {
  speed: 60,
  maxDuration: 60,
  resolution: '720sq',
  fps: 30,
  jpegQuality: 0.9,
  mime: '',
  bitrate: 0,
  autoSave: true,
  grid: false,
  facing: 'environment',
};

/* Camera controls exposed through MediaStreamTrack capabilities.
 * `mode` names the companion *Mode capability that must be "manual" for the value to stick. */
const CONTROLS = [
  { key: 'zoom', label: 'ZOOM', name: 'Zoom', showValue: true, fmt: v => `${round(v, 1).toFixed(1)}×` },
  { key: 'exposureCompensation', label: 'EV', name: 'Exposure compensation', fmt: v => `${v > 0 ? '+' : ''}${round(v, 1)}` },
  { key: 'iso', label: 'ISO', name: 'ISO', mode: 'exposureMode', log: true, fmt: v => `${Math.round(v)}` },
  { key: 'exposureTime', label: 'SHUTTER', name: 'Shutter (exposure time)', mode: 'exposureMode', log: true, fmt: fmtExposure },
  { key: 'colorTemperature', label: 'WB', name: 'White balance', mode: 'whiteBalanceMode', fmt: v => `${Math.round(v)}K` },
  { key: 'focusDistance', label: 'FOCUS', name: 'Focus distance', mode: 'focusMode', fmt: v => round(v, 2).toFixed(2) },
  { key: 'brightness', label: 'BRIGHT', name: 'Brightness' },
  { key: 'contrast', label: 'CONTRAST', name: 'Contrast' },
  { key: 'saturation', label: 'SAT', name: 'Saturation' },
  { key: 'sharpness', label: 'SHARP', name: 'Sharpness' },
];

/* ---------- Elements ---------- */

const el = {
  app: $('app'),
  video: $('videoFeed'),
  viewfinder: $('viewfinder'),
  frame: $('frame'),
  focusRing: $('focusRing'),
  zoomBadge: $('zoomBadge'),
  toast: $('toast'),
  camMessage: $('camMessage'),
  camMessageText: $('camMessageText'),
  canvas: $('captureCanvas'),
  proRow: $('proRow'),
  adjuster: $('adjuster'),
  adjName: $('adjName'),
  adjValue: $('adjValue'),
  adjAuto: $('adjAuto'),
  adjRange: $('adjRange'),
  adjMin: $('adjMin'),
  adjMax: $('adjMax'),
  carousel: $('speedCarousel'),
  hint: $('hint'),
  shutter: $('shutterBtn'),
  ring: $('ringProgress'),
  thumbBtn: $('thumbBtn'),
  thumbImg: $('thumbImg'),
  flipBtn: $('flipBtn'),
  dimBtn: $('dimBtn'),
  gridBtn: $('gridBtn'),
  settingsBtn: $('settingsBtn'),
  durationChip: $('durationChip'),
  durationVal: $('durationVal'),
  formatChip: $('formatChip'),
  formatVal: $('formatVal'),
  elapsed: $('elapsedTime'),
  recorded: $('recordedTime'),
  frameCount: $('frameCount'),
  nextIn: $('nextIn'),
  renderOverlay: $('renderOverlay'),
  renderRing: $('renderRing'),
  renderPct: $('renderPct'),
  renderSub: $('renderSub'),
  dimOverlay: $('dimOverlay'),
  dimTime: $('dimTime'),
  dimSub: $('dimSub'),
  player: $('player'),
  playerVideo: $('playerVideo'),
  playerTitle: $('playerTitle'),
  playerMeta: $('playerMeta'),
  playerStrip: $('playerStrip'),
  shareBtn: $('shareBtn'),
  saveBtn: $('saveBtn'),
  deleteBtn: $('deleteBtn'),
  deleteLabel: $('deleteLabel'),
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
    else if (key === 'dataset') Object.assign(node.dataset, value);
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

function fmtSpan(seconds) {
  if (seconds < 60) return `${round(seconds, 1)} s`;
  if (seconds < 3600) {
    const m = Math.floor(seconds / 60);
    const s = Math.round(seconds % 60);
    return s && m < 10 ? `${m} min ${s} s` : `${Math.round(seconds / 60)} min`;
  }
  const hh = Math.floor(seconds / 3600);
  const mm = Math.round((seconds % 3600) / 60);
  return mm ? `${hh} h ${mm} min` : `${hh} h`;
}

function fmtInterval(seconds) {
  return seconds < 1 ? `${Math.round(seconds * 1000)} ms` : fmtSpan(seconds);
}

function fmtBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(0)} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
}

// exposureTime is expressed in units of 100 µs
function fmtExposure(v) {
  const seconds = v / 10000;
  if (seconds >= 0.95) return `${round(seconds, 1)}″`;
  return `1/${Math.round(1 / seconds)}`;
}

function fmtControl(ctl, value) {
  if (value == null || Number.isNaN(value)) return '—';
  return ctl.fmt ? ctl.fmt(value) : `${round(value, 2)}`;
}

function mimeInfo(mime) {
  const [type, params = ''] = mime.split(';');
  const container = (type.split('/')[1] || 'video').toLowerCase();
  const codecs = (params.match(/codecs=([^,]+)/) || [])[1] || '';
  const ext = container === 'x-matroska' ? 'mkv' : container;
  let codec = '';
  if (/^vp9/i.test(codecs)) codec = 'VP9';
  else if (/^vp8/i.test(codecs)) codec = 'VP8';
  else if (/^(h264|avc[13])/i.test(codecs)) codec = 'H.264';
  else if (/^(hvc1|hev1)/i.test(codecs)) codec = 'HEVC';
  else if (/^av01/i.test(codecs)) codec = 'AV1';
  return { ext, codec, label: codec ? `${ext.toUpperCase()} · ${codec}` : ext.toUpperCase() };
}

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
    return { ...DEFAULTS, ...(saved && typeof saved === 'object' ? saved : {}) };
  } catch {
    return { ...DEFAULTS };
  }
}

function saveSettings() {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(settings));
  } catch (error) {
    console.warn('Could not save settings:', error);
  }
}

const supportedMimes = typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported
  ? MIME_CANDIDATES.filter(m => MediaRecorder.isTypeSupported(m))
  : [];

if (!supportedMimes.includes(settings.mime)) {
  settings.mime = supportedMimes.find(m => /^video\/mp4;codecs=avc/.test(m)) || supportedMimes[0] || '';
}
if (!RESOLUTIONS[settings.resolution]) settings.resolution = DEFAULTS.resolution;
if (!FRAME_RATES.includes(settings.fps)) settings.fps = DEFAULTS.fps;
if (!(settings.speed > 0)) settings.speed = DEFAULTS.speed;
settings.speed = Math.max(settings.speed, minSpeed());

function minSpeed(fps = settings.fps) {
  return round(MIN_INTERVAL * fps, 2);
}

const captureInterval = () => settings.speed / settings.fps; // seconds between captured frames

/* ---------- Camera ---------- */

const cam = {
  stream: null,
  track: null,
  caps: {},
  initial: {},
  controls: [],
  manual: {},
  supported: navigator.mediaDevices?.getSupportedConstraints?.() || {},
  cameraCount: 0,
  applying: false,
  queued: false,
  starting: null,
};

function stopStream() {
  cam.stream?.getTracks().forEach(t => t.stop());
  cam.stream = null;
  cam.track = null;
}

function startCamera() {
  cam.starting = (async () => {
    stopStream();
    el.camMessage.hidden = true;

    if (!navigator.mediaDevices?.getUserMedia) {
      showCamMessage('This browser cannot access the camera. Open the app over HTTPS in a recent browser.', false);
      return;
    }

    const res = RESOLUTIONS[settings.resolution];
    const constraints = {
      audio: false,
      video: {
        facingMode: settings.facing,
        width: { ideal: res.width },
        height: { ideal: res.height },
        frameRate: { ideal: 30, max: 60 },
      },
    };

    try {
      cam.stream = await navigator.mediaDevices.getUserMedia(constraints);
    } catch (error) {
      console.error('Error accessing camera:', error);
      const denied = error.name === 'NotAllowedError' || error.name === 'SecurityError';
      showCamMessage(denied
        ? 'Camera access was blocked. Allow camera permission for this site, then try again.'
        : `Could not start the camera (${error.name || 'error'}).`, true);
      return;
    }

    cam.track = cam.stream.getVideoTracks()[0];
    el.video.srcObject = cam.stream;
    cam.caps = cam.track.getCapabilities?.() || {};
    cam.initial = cam.track.getSettings?.() || {};

    cam.controls = CONTROLS
      .filter(def => {
        const cap = cam.caps[def.key];
        return cap && typeof cap.min === 'number' && typeof cap.max === 'number' && cap.max > cap.min;
      })
      .map(def => {
        const modes = cam.caps[def.mode];
        const hasMode = def.mode && Array.isArray(modes) && modes.includes('manual');
        return { ...def, mode: hasMode ? def.mode : null };
      });

    for (const key of Object.keys(cam.manual)) {
      if (!cam.controls.some(c => c.key === key)) delete cam.manual[key];
    }
    if (!cam.controls.some(c => c.key === ui.activeControl)) ui.activeControl = null;

    const facing = cam.initial.facingMode || settings.facing;
    el.app.classList.toggle('mirror', facing === 'user');

    if (Object.keys(cam.manual).length) await applyCameraControls();
    renderProRow();
    refreshAdjuster();
    countCameras();
  })();
  return cam.starting;
}

function showCamMessage(text, retry) {
  el.camMessageText.textContent = text;
  $('camRetry').hidden = !retry;
  el.camMessage.hidden = false;
  renderProRow();
}

async function countCameras() {
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    cam.cameraCount = devices.filter(d => d.kind === 'videoinput').length;
  } catch {
    cam.cameraCount = 1;
  }
  el.flipBtn.hidden = cam.cameraCount < 2;
}

function currentValue(key) {
  if (key in cam.manual) return cam.manual[key];
  const live = cam.track?.getSettings?.()[key];
  return live ?? cam.initial[key] ?? cam.caps[key]?.min;
}

function buildAdvancedConstraint() {
  const c = {};
  const modes = new Set(cam.controls.filter(ctl => ctl.mode).map(ctl => ctl.mode));
  for (const mode of modes) {
    const options = cam.caps[mode] || [];
    const manual = cam.controls.some(ctl => ctl.mode === mode && ctl.key in cam.manual);
    if (manual) c[mode] = 'manual';
    else if (options.includes('continuous')) c[mode] = 'continuous';
  }
  for (const ctl of cam.controls) {
    if (ctl.key in cam.manual) c[ctl.key] = cam.manual[ctl.key];
    else if (!ctl.mode && ctl.key in cam.initial) c[ctl.key] = cam.initial[ctl.key];
  }
  return c;
}

// Applies the manual control values, coalescing rapid slider updates.
async function applyCameraControls() {
  if (!cam.track) return;
  if (cam.applying) {
    cam.queued = true;
    return;
  }
  cam.applying = true;
  try {
    await cam.track.applyConstraints({ advanced: [buildAdvancedConstraint()] });
  } catch (error) {
    console.warn('applyConstraints failed:', error);
    toast(`Camera rejected the setting${error.constraint ? ` (${error.constraint})` : ''}`);
  } finally {
    cam.applying = false;
    if (cam.queued) {
      cam.queued = false;
      applyCameraControls();
    } else {
      renderProRow();
      refreshAdjuster();
    }
  }
}

/* ---------- Pro controls ---------- */

const ui = {
  activeControl: null,
  dragging: false,
  clips: [],
  currentClip: null,
  installPrompt: null,
};

function renderProRow() {
  el.proRow.replaceChildren();
  for (const ctl of cam.controls) {
    const manual = ctl.key in cam.manual;
    const text = manual || ctl.showValue ? fmtControl(ctl, currentValue(ctl.key)) : 'AUTO';
    el.proRow.append(h('button', {
      class: 'pro-chip',
      type: 'button',
      'aria-pressed': String(ui.activeControl === ctl.key),
      'aria-label': `${ctl.name}: ${text}`,
      dataset: { manual: String(manual) },
      onclick: () => toggleAdjuster(ctl.key),
    }, h('span', { class: 'pro-k', text: ctl.label }), h('span', { class: 'pro-v', text })));
  }
  el.proRow.hidden = !cam.controls.length;
}

function toggleAdjuster(key) {
  ui.activeControl = ui.activeControl === key ? null : key;
  renderProRow();
  refreshAdjuster();
}

const activeCtl = () => cam.controls.find(c => c.key === ui.activeControl);

function toSlider(ctl, value) {
  const { min, max } = cam.caps[ctl.key];
  const v = clamp(value, min, max);
  if (ctl.log && min > 0) return (1000 * Math.log(v / min)) / Math.log(max / min);
  return (1000 * (v - min)) / (max - min);
}

function fromSlider(ctl, pos) {
  const { min, max, step } = cam.caps[ctl.key];
  let v = ctl.log && min > 0 ? min * Math.pow(max / min, pos / 1000) : min + ((max - min) * pos) / 1000;
  if (step > 0) v = min + Math.round((v - min) / step) * step;
  return round(clamp(v, min, max));
}

function refreshAdjuster() {
  const ctl = activeCtl();
  el.adjuster.hidden = !ctl;
  if (!ctl) return;
  const cap = cam.caps[ctl.key];
  const manual = ctl.key in cam.manual;
  const value = currentValue(ctl.key);
  const auto = !!ctl.mode && !manual;

  el.adjName.textContent = ctl.name;
  el.adjValue.textContent = fmtControl(ctl, value);
  el.adjMin.textContent = fmtControl(ctl, cap.min);
  el.adjMax.textContent = fmtControl(ctl, cap.max);
  el.adjuster.classList.toggle('is-auto', auto);
  el.adjAuto.textContent = ctl.mode ? 'AUTO' : 'RESET';
  el.adjAuto.setAttribute('aria-pressed', String(auto));
  el.adjAuto.disabled = !ctl.mode && !manual;
  if (!ui.dragging && value != null) el.adjRange.value = String(toSlider(ctl, value));
}

el.adjRange.addEventListener('input', () => {
  const ctl = activeCtl();
  if (!ctl) return;
  ui.dragging = true;
  cam.manual[ctl.key] = fromSlider(ctl, Number(el.adjRange.value));
  el.adjValue.textContent = fmtControl(ctl, cam.manual[ctl.key]);
  el.adjuster.classList.remove('is-auto');
  el.adjAuto.setAttribute('aria-pressed', 'false');
  el.adjAuto.disabled = false;
  applyCameraControls();
});
el.adjRange.addEventListener('change', () => {
  ui.dragging = false;
  renderProRow();
});

el.adjAuto.addEventListener('click', () => {
  const ctl = activeCtl();
  if (!ctl) return;
  if (ctl.mode && !(ctl.key in cam.manual)) cam.manual[ctl.key] = round(currentValue(ctl.key));
  else delete cam.manual[ctl.key];
  applyCameraControls();
  renderProRow();
  refreshAdjuster();
});

/* ---------- Viewfinder: frame box, gestures ---------- */

function videoRect() {
  const box = el.viewfinder.getBoundingClientRect();
  const vw = el.video.videoWidth;
  const vh = el.video.videoHeight;
  if (!vw || !vh) return { left: 0, top: 0, width: box.width, height: box.height, box };
  const scale = Math.min(box.width / vw, box.height / vh);
  const width = vw * scale;
  const height = vh * scale;
  return { left: (box.width - width) / 2, top: (box.height - height) / 2, width, height, box };
}

function layoutFrame() {
  const r = videoRect();
  Object.assign(el.frame.style, {
    left: `${r.left}px`,
    top: `${r.top}px`,
    width: `${r.width}px`,
    height: `${r.height}px`,
  });
}

el.video.addEventListener('loadedmetadata', layoutFrame);
el.video.addEventListener('resize', layoutFrame);
window.addEventListener('resize', layoutFrame);
if ('ResizeObserver' in window) new ResizeObserver(layoutFrame).observe(el.viewfinder);

const gesture = { pointers: new Map(), pinch: null, tap: null };
let zoomBadgeTimer;

function pointerDistance() {
  const [a, b] = [...gesture.pointers.values()];
  return Math.hypot(a.x - b.x, a.y - b.y);
}

el.viewfinder.addEventListener('pointerdown', event => {
  if (event.target.closest('button')) return;
  gesture.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  if (gesture.pointers.size === 1) {
    gesture.tap = { x: event.clientX, y: event.clientY, t: Date.now() };
  } else if (gesture.pointers.size === 2) {
    gesture.tap = null;
    const zoom = cam.controls.find(c => c.key === 'zoom');
    if (zoom) gesture.pinch = { d0: pointerDistance(), z0: currentValue('zoom') };
  }
});

el.viewfinder.addEventListener('pointermove', event => {
  if (!gesture.pointers.has(event.pointerId)) return;
  gesture.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  if (gesture.pinch && gesture.pointers.size === 2) {
    const cap = cam.caps.zoom;
    let z = clamp(gesture.pinch.z0 * (pointerDistance() / gesture.pinch.d0), cap.min, cap.max);
    if (cap.step > 0) z = cap.min + Math.round((z - cap.min) / cap.step) * cap.step;
    z = round(z, 3);
    if (z !== cam.manual.zoom) {
      cam.manual.zoom = z;
      showZoomBadge(z);
      applyCameraControls();
    }
  }
});

function endPointer(event) {
  if (!gesture.pointers.has(event.pointerId)) return;
  gesture.pointers.delete(event.pointerId);
  if (gesture.pinch) {
    if (gesture.pointers.size < 2) {
      gesture.pinch = null;
      renderProRow();
      refreshAdjuster();
    }
    return;
  }
  const tap = gesture.tap;
  gesture.tap = null;
  if (!tap || event.type === 'pointercancel' || gesture.pointers.size) return;
  const dx = event.clientX - tap.x;
  const dy = event.clientY - tap.y;
  if (Math.abs(dx) > 50 && Math.abs(dy) < 60 && el.app.dataset.state === 'idle') {
    stepSpeed(dx < 0 ? 1 : -1);
  } else if (Math.hypot(dx, dy) < 12 && Date.now() - tap.t < 500) {
    tapToFocus(event.clientX, event.clientY);
  }
}
el.viewfinder.addEventListener('pointerup', endPointer);
el.viewfinder.addEventListener('pointercancel', endPointer);

function showZoomBadge(z) {
  el.zoomBadge.textContent = `${round(z, 1).toFixed(1)}×`;
  el.zoomBadge.classList.add('show');
  clearTimeout(zoomBadgeTimer);
  zoomBadgeTimer = setTimeout(() => el.zoomBadge.classList.remove('show'), 900);
}

async function tapToFocus(clientX, clientY) {
  if (ui.activeControl) {
    ui.activeControl = null;
    renderProRow();
    refreshAdjuster();
    return;
  }
  if (!cam.track || !cam.supported.pointsOfInterest) return;
  const r = videoRect();
  const localX = clientX - r.box.left;
  const localY = clientY - r.box.top;
  let x = (localX - r.left) / r.width;
  const y = (localY - r.top) / r.height;
  if (x < 0 || x > 1 || y < 0 || y > 1) return;
  if (el.app.classList.contains('mirror')) x = 1 - x;

  el.focusRing.style.left = `${localX}px`;
  el.focusRing.style.top = `${localY}px`;
  el.focusRing.classList.remove('show');
  void el.focusRing.offsetWidth;
  el.focusRing.classList.add('show');

  try {
    await cam.track.applyConstraints({ advanced: [{ pointsOfInterest: [{ x, y }] }] });
  } catch (error) {
    console.warn('pointsOfInterest failed:', error);
  }
}

/* ---------- Speed, duration, hint ---------- */

function setSpeed(speed, { quiet = false } = {}) {
  speed = round(speed, 2);
  if (!(speed > 0)) return false;
  if (speed < minSpeed()) {
    if (!quiet) toast(`At ${settings.fps} fps the fastest capture is ${minSpeed()}× (one frame every ${MIN_INTERVAL * 1000} ms)`);
    syncSpeeds(true);
    return false;
  }
  settings.speed = speed;
  saveSettings();
  syncSpeeds(true);
  updateHint();
  return true;
}

function stepSpeed(delta) {
  let index = SPEEDS.indexOf(settings.speed);
  if (index < 0) {
    const above = SPEEDS.findIndex(s => s > settings.speed);
    index = (above < 0 ? SPEEDS.length : above) - (delta > 0 ? 1 : 0);
  }
  const next = SPEEDS[clamp(index + delta, 0, SPEEDS.length - 1)];
  if (next !== settings.speed) setSpeed(next);
}

function renderSpeeds() {
  el.carousel.replaceChildren(
    ...SPEEDS.map(s => h('button', { class: 'speed', type: 'button', dataset: { speed: String(s) }, onclick: () => setSpeed(s) }, `${s}×`)),
    h('button', { class: 'speed', type: 'button', dataset: { speed: 'custom' }, onclick: openCustomSpeed }, 'CUSTOM'),
  );
  syncSpeeds(false);
}

function syncSpeeds(smooth) {
  const preset = SPEEDS.includes(settings.speed);
  let selected;
  for (const btn of el.carousel.children) {
    const isCustom = btn.dataset.speed === 'custom';
    const on = isCustom ? !preset : Number(btn.dataset.speed) === settings.speed;
    btn.setAttribute('aria-pressed', String(on));
    btn.disabled = !isCustom && Number(btn.dataset.speed) < minSpeed();
    if (isCustom) btn.textContent = preset ? 'CUSTOM' : `${settings.speed}×`;
    if (on) selected = btn;
  }
  if (selected) {
    const left = selected.offsetLeft + selected.offsetWidth / 2 - el.carousel.clientWidth / 2;
    el.carousel.scrollTo({ left, behavior: smooth ? 'smooth' : 'auto' });
  }
}

// Selecting by swiping the carousel: pick the preset nearest the centre when scrolling settles.
let carouselTimer;
el.carousel.addEventListener('scroll', () => {
  clearTimeout(carouselTimer);
  carouselTimer = setTimeout(() => {
    const mid = el.carousel.getBoundingClientRect().left + el.carousel.clientWidth / 2;
    let best;
    let bestDist = Infinity;
    for (const btn of el.carousel.children) {
      const r = btn.getBoundingClientRect();
      const d = Math.abs(r.left + r.width / 2 - mid);
      if (d < bestDist) { bestDist = d; best = btn; }
    }
    if (!best || best.dataset.speed === 'custom' || best.disabled) {
      syncSpeeds(true);
      return;
    }
    const s = Number(best.dataset.speed);
    if (s !== settings.speed) setSpeed(s);
  }, 160);
}, { passive: true });

function updateHint() {
  const interval = captureInterval();
  const parts = [`${settings.speed}×`, `1 frame every ${fmtInterval(interval)}`];
  if (settings.maxDuration) {
    parts.push(`${fmtClock(settings.maxDuration)} clip ≈ ${fmtSpan(settings.maxDuration * settings.speed)}`);
  } else {
    parts.push(`no limit · 1:00 clip ≈ ${fmtSpan(60 * settings.speed)}`);
  }
  el.hint.textContent = parts.join(' · ');
  el.durationVal.textContent = settings.maxDuration ? fmtClock(settings.maxDuration) : '∞';
  el.formatVal.textContent = settings.mime ? mimeInfo(settings.mime).label : 'No encoder';
  el.app.classList.toggle('unbounded', !settings.maxDuration);
}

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

function segmented(options, current, onChange, isDisabled = () => false) {
  const wrap = h('div', { class: 'segmented', role: 'group' });
  for (const opt of options) {
    wrap.append(h('button', {
      type: 'button',
      'aria-pressed': String(opt.value === current),
      disabled: isDisabled(opt.value),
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

function field(label, input) {
  const id = `f-${Math.random().toString(36).slice(2, 8)}`;
  input.id = id;
  return h('div', { class: 'field' }, h('label', { for: id, text: label }), input);
}

/* ---------- Sheets ---------- */

function openDurationSheet() {
  sheet.open('Clip length', body => {
    const group = h('div', { class: 'group', role: 'radiogroup' });
    for (const d of DURATIONS) {
      const label = d ? `${fmtClock(d)}  ·  ${fmtSpan(d)} of video` : 'No limit';
      const sub = d
        ? `Stops after ≈ ${fmtSpan(d * settings.speed)} of recording at ${settings.speed}×`
        : 'Record until you press stop';
      group.append(radioRow(label, sub, settings.maxDuration === d, () => {
        settings.maxDuration = d;
        saveSettings();
        updateHint();
        sheet.close();
      }));
    }
    const custom = h('input', { type: 'number', inputmode: 'numeric', min: '1', step: '1', placeholder: 'Seconds of output video', value: DURATIONS.includes(settings.maxDuration) ? '' : String(settings.maxDuration) });
    body.append(
      groupTitle('Maximum output length'), group,
      field('Custom (seconds)', custom),
      h('button', {
        class: 'btn', type: 'button', onclick: () => {
          const v = Math.round(parseFloat(custom.value));
          if (!(v > 0)) { custom.focus(); return; }
          settings.maxDuration = v;
          saveSettings();
          updateHint();
          sheet.close();
        },
      }, 'Use custom length'),
      note('Recording stops automatically once the rendered clip reaches this length.'),
    );
  });
}

function openFormatSheet(back) {
  sheet.open('Video format', body => {
    if (!supportedMimes.length) {
      body.append(note('This browser cannot encode video with MediaRecorder, so timelapses cannot be rendered here.'));
      return;
    }
    const group = h('div', { class: 'group', role: 'radiogroup' });
    for (const m of supportedMimes) {
      group.append(radioRow(mimeInfo(m).label, m, settings.mime === m, () => {
        settings.mime = m;
        saveSettings();
        updateHint();
        if (back) back(); else sheet.close();
      }));
    }
    body.append(
      groupTitle('Encoder'), group,
      groupTitle('Bitrate'),
      h('div', { class: 'group' }, stackRow('Target bitrate', segmented(
        BITRATES.map(b => ({ value: b, label: b ? `${b} Mb/s` : 'Auto' })), settings.bitrate,
        v => { settings.bitrate = v; saveSettings(); },
      ), 'Higher keeps more detail, makes bigger files')),
      note('MP4 · H.264 plays almost everywhere. WEBM and AV1 give smaller files on Android and desktop.'),
    );
  });
}

function openCustomSpeed() {
  sheet.open('Custom speed', body => {
    const speedIn = h('input', { type: 'number', inputmode: 'decimal', min: String(minSpeed()), step: 'any', value: String(settings.speed) });
    const intervalIn = h('input', { type: 'number', inputmode: 'decimal', min: String(MIN_INTERVAL), step: 'any', value: String(round(captureInterval(), 3)) });
    const info = note('');
    const sync = () => {
      const s = parseFloat(speedIn.value);
      info.textContent = s > 0
        ? `1 minute of video ≈ ${fmtSpan(60 * s)} of real time at ${settings.fps} fps.`
        : '';
    };
    speedIn.addEventListener('input', () => {
      const s = parseFloat(speedIn.value);
      if (s > 0) intervalIn.value = String(round(s / settings.fps, 3));
      sync();
    });
    intervalIn.addEventListener('input', () => {
      const i = parseFloat(intervalIn.value);
      if (i > 0) speedIn.value = String(round(i * settings.fps, 2));
      sync();
    });
    sync();
    const submit = () => {
      if (setSpeed(parseFloat(speedIn.value))) sheet.close();
    };
    for (const input of [speedIn, intervalIn]) {
      input.addEventListener('keydown', e => { if (e.key === 'Enter') submit(); });
    }
    body.append(
      field('Speed (×)', speedIn),
      field('Capture a frame every (seconds)', intervalIn),
      info,
      h('button', { class: 'btn primary', type: 'button', onclick: submit }, 'Set speed'),
    );
    setTimeout(() => speedIn.select(), 320);
  });
}

function openSettings() {
  sheet.open('Settings', body => {
    body.append(
      groupTitle('Capture'),
      h('div', { class: 'group' },
        stackRow('Resolution', segmented(
          Object.entries(RESOLUTIONS).map(([value, r]) => ({ value, label: r.label })), settings.resolution,
          v => { settings.resolution = v; saveSettings(); startCamera(); },
        ), 'Requested from the camera; it may pick the closest size it supports'),
        stackRow('Output frame rate', segmented(
          FRAME_RATES.map(f => ({ value: f, label: `${f} fps` })), settings.fps,
          v => {
            settings.fps = v;
            if (settings.speed < minSpeed()) {
              settings.speed = minSpeed();
              toast(`Speed raised to ${settings.speed}× for ${v} fps`);
            }
            saveSettings();
            syncSpeeds(false);
            updateHint();
          },
        )),
        stackRow('Frame quality (JPEG)', segmented(
          JPEG_QUALITIES.map(q => ({ value: q, label: `${Math.round(q * 100)}%` })), settings.jpegQuality,
          v => { settings.jpegQuality = v; saveSettings(); },
        ), 'Frames are kept in memory until the video is rendered'),
      ),
      groupTitle('Video'),
      h('div', { class: 'group' },
        linkRow('film', 'Format', settings.mime ? mimeInfo(settings.mime).label : 'None', () => openFormatSheet(openSettings)),
        linkRow('timer', 'Clip length', settings.maxDuration ? fmtClock(settings.maxDuration) : 'No limit', openDurationSheet),
        switchRow('Save automatically', 'Download each timelapse as soon as it is ready', settings.autoSave, v => { settings.autoSave = v; saveSettings(); }),
      ),
      groupTitle('Display'),
      h('div', { class: 'group' },
        switchRow('Grid', 'Rule-of-thirds guide over the preview', settings.grid, v => setGrid(v)),
      ),
      groupTitle('Camera'),
      h('div', { class: 'group' },
        linkRow('info', 'Camera details', cam.track?.label ? cam.track.label.slice(0, 22) : null, openInfoSheet),
        cam.controls.length > 0 && linkRow('refresh', 'Reset camera controls', null, () => {
          cam.manual = {};
          applyCameraControls();
          sheet.close();
          toast('Camera controls reset to auto');
        }),
      ),
      groupTitle('App'),
      h('div', { class: 'group' },
        ui.installPrompt && linkRow('install', 'Install app', null, installApp),
        linkRow('refresh', 'Update from source', null, refreshApp),
      ),
      note(`Timelapse Camera · version ${VERSION}`),
    );
  });
}

function openInfoSheet() {
  const info = {
    camera: cam.track?.label || null,
    settings: cam.track?.getSettings?.() || null,
    advancedConstraints: buildAdvancedConstraint(),
    capabilities: cam.caps,
    supportedMimeTypes: supportedMimes,
    app: { version: VERSION, ...settings },
  };
  const text = JSON.stringify(info, null, 2);
  sheet.open('Camera details', body => {
    body.append(
      h('pre', { class: 'info', text }),
      h('button', {
        class: 'btn', type: 'button', onclick: async () => {
          try {
            await navigator.clipboard.writeText(text);
            toast('Copied to clipboard');
          } catch {
            toast('Could not copy');
          }
        },
      }, icon('copy'), 'Copy'),
    );
  }, null);
}

function setGrid(on) {
  settings.grid = on;
  saveSettings();
  el.app.classList.toggle('show-grid', on);
  el.gridBtn.setAttribute('aria-pressed', String(on));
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
      await Promise.all(names.filter(n => n.startsWith('timelapse-static-')).map(n => caches.delete(n)));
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

/* ---------- Recording ---------- */

const rec = {
  active: false,
  frames: [],
  pending: [],
  count: 0,
  width: 0,
  height: 0,
  timer: null,
  statsTimer: null,
  startTime: 0,
  lastFrameAt: 0,
  interval: 0,
  hiddenAt: 0,
};

const captureCtx = el.canvas.getContext('2d');

function setState(state) {
  el.app.dataset.state = state;
  el.shutter.setAttribute('aria-label', state === 'recording' ? 'Stop timelapse' : 'Start timelapse');
  el.shutter.disabled = state === 'rendering';
}

async function toggleRecording() {
  if (el.app.dataset.state === 'rendering') return;
  if (rec.active) await stopRecording();
  else startRecording();
}

function startRecording() {
  if (!cam.track || el.video.readyState < 2 || !el.video.videoWidth) {
    toast('Camera is not ready yet');
    return;
  }
  if (!settings.mime) {
    toast('This browser cannot encode video');
    return;
  }
  const interval = captureInterval();
  if (!(interval >= MIN_INTERVAL - 1e-9)) {
    toast(`Capture interval must be at least ${MIN_INTERVAL * 1000} ms`);
    return;
  }

  sheet.close();
  rec.frames = [];
  rec.pending = [];
  rec.count = 0;
  rec.width = el.video.videoWidth;
  rec.height = el.video.videoHeight;
  rec.interval = interval;
  rec.speed = settings.speed;
  rec.fps = settings.fps;
  rec.maxFrames = settings.maxDuration ? Math.round(settings.maxDuration * settings.fps) : Infinity;
  rec.hiddenAt = 0;
  el.canvas.width = rec.width;
  el.canvas.height = rec.height;

  rec.active = true;
  setState('recording');
  wake.acquire();

  rec.startTime = Date.now();
  captureFrame();
  rec.timer = setInterval(captureFrame, interval * 1000);
  rec.statsTimer = setInterval(updateStats, 250);
  updateStats();
}

function captureFrame() {
  if (!rec.active || rec.count >= rec.maxFrames) return;
  // Mirror nothing: frames are stored exactly as the sensor delivers them.
  captureCtx.drawImage(el.video, 0, 0, rec.width, rec.height);
  const index = rec.count++;
  rec.lastFrameAt = Date.now();
  const job = new Promise(resolve => {
    el.canvas.toBlob(blob => {
      if (blob) rec.frames[index] = blob;
      resolve();
    }, 'image/jpeg', settings.jpegQuality);
  });
  rec.pending.push(job);

  el.shutter.classList.add('tick');
  el.frame.classList.add('flash');
  setTimeout(() => {
    el.shutter.classList.remove('tick');
    el.frame.classList.remove('flash');
  }, 120);

  updateStats();
  if (rec.count >= rec.maxFrames) stopRecording();
}

function updateStats() {
  if (!rec.active) return;
  const now = Date.now();
  const elapsed = (now - rec.startTime) / 1000;
  const clip = rec.count / rec.fps;
  const next = Math.max(0, rec.interval - (now - rec.lastFrameAt) / 1000);
  el.elapsed.textContent = fmtClock(elapsed, true);
  el.recorded.textContent = fmtClock(clip);
  el.frameCount.textContent = String(rec.count);
  el.nextIn.textContent = rec.interval < 1 ? '—' : `${next.toFixed(next < 10 ? 1 : 0)} s`;
  if (Number.isFinite(rec.maxFrames)) {
    const p = clamp(rec.count / rec.maxFrames, 0, 1);
    el.ring.style.strokeDashoffset = String(232.5 * (1 - p));
  } else {
    el.ring.style.strokeDashoffset = '';
  }
  if (!el.dimOverlay.hidden) {
    el.dimTime.textContent = fmtClock(elapsed, true);
    el.dimSub.textContent = `${rec.count} frames · ${fmtClock(clip)} clip`;
  }
}

async function stopRecording() {
  if (!rec.active) return;
  rec.active = false;
  clearInterval(rec.timer);
  clearInterval(rec.statsTimer);
  setDim(false);
  setState('rendering');

  await Promise.all(rec.pending);
  const frames = rec.frames.filter(Boolean);
  rec.frames = [];
  rec.pending = [];

  if (frames.length < 2) {
    wake.release();
    setState('idle');
    el.ring.style.strokeDashoffset = '';
    toast('Need at least 2 frames to create a video');
    return;
  }

  try {
    const { blob, thumb } = await renderVideo(frames, rec.width, rec.height, rec.fps);
    addClip(blob, thumb, { frames: frames.length, fps: rec.fps, speed: rec.speed, width: rec.width, height: rec.height });
  } catch (error) {
    console.error('Rendering failed:', error);
    toast(`Could not create the video: ${error.message || error.name || error}`, 5000);
  } finally {
    el.renderOverlay.hidden = true;
    wake.release();
    setState('idle');
    el.ring.style.strokeDashoffset = '';
  }
}

function decodeFrame(blob) {
  if ('createImageBitmap' in window) return createImageBitmap(blob);
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Could not decode frame')); };
    img.src = url;
  });
}

function setRenderProgress(done, total) {
  const p = total ? done / total : 0;
  el.renderRing.style.strokeDashoffset = String(339.3 * (1 - p));
  el.renderPct.textContent = `${Math.round(p * 100)}%`;
  const remaining = (total - done) / rec.fps;
  el.renderSub.textContent = `${done} / ${total} frames · ${fmtClock(remaining)} left`;
}

// Replays the stored frames onto a canvas in real time while MediaRecorder encodes it.
async function renderVideo(frames, width, height, fps) {
  el.renderOverlay.hidden = false;
  setRenderProgress(0, frames.length);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');

  let stream = canvas.captureStream(0);
  let track = stream.getVideoTracks()[0];
  const manualFrames = typeof track?.requestFrame === 'function';
  if (!manualFrames) {
    stream.getTracks().forEach(t => t.stop());
    stream = canvas.captureStream(fps);
    track = stream.getVideoTracks()[0];
  }

  const mime = settings.mime;
  const options = { mimeType: mime };
  if (settings.bitrate) options.videoBitsPerSecond = settings.bitrate * 1e6;
  const recorder = new MediaRecorder(stream, options);
  const chunks = [];
  recorder.ondataavailable = event => {
    if (event.data.size > 0) chunks.push(event.data);
  };
  const finished = new Promise((resolve, reject) => {
    recorder.onstop = resolve;
    recorder.onerror = event => reject(event.error || new Error('MediaRecorder error'));
  });

  const draw = image => {
    ctx.drawImage(image, 0, 0, width, height);
    image.close?.();
    if (manualFrames) track.requestFrame();
  };

  draw(await decodeFrame(frames[0]));
  recorder.start(1000);
  const frameMs = 1000 / fps;
  const t0 = performance.now();

  for (let i = 1; i < frames.length; i++) {
    const image = await decodeFrame(frames[i]);
    const wait = t0 + i * frameMs - performance.now();
    if (wait > 0) await sleep(wait);
    draw(image);
    if (i % 5 === 0 || i === frames.length - 1) setRenderProgress(i + 1, frames.length);
  }
  await sleep(frameMs * 2); // hold the last frame so it is not dropped
  recorder.stop();
  await finished;
  stream.getTracks().forEach(t => t.stop());

  const thumb = await makeThumb(frames[frames.length - 1]);
  return { blob: new Blob(chunks, { type: (recorder.mimeType || mime).split(';')[0] }), thumb };
}

async function makeThumb(blob) {
  try {
    const image = await decodeFrame(blob);
    const size = 160;
    const w = image.width || image.naturalWidth;
    const hgt = image.height || image.naturalHeight;
    const s = size / Math.min(w, hgt);
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    c.getContext('2d').drawImage(image, (size - w * s) / 2, (size - hgt * s) / 2, w * s, hgt * s);
    image.close?.();
    return c.toDataURL('image/jpeg', 0.75);
  } catch {
    return '';
  }
}

/* ---------- Clips & player ---------- */

function addClip(blob, thumb, meta) {
  const created = new Date();
  const stamp = `${created.getFullYear()}${pad2(created.getMonth() + 1)}${pad2(created.getDate())}-${pad2(created.getHours())}${pad2(created.getMinutes())}${pad2(created.getSeconds())}`;
  const info = mimeInfo(settings.mime);
  const clip = {
    id: `${created.getTime()}`,
    blob,
    url: URL.createObjectURL(blob),
    thumb,
    name: `TL-${stamp}.${info.ext}`,
    label: info.label,
    created,
    ...meta,
  };
  ui.clips.push(clip);
  updateThumb();
  if (settings.autoSave) saveClip(clip);
  openPlayer(clip);
}

function updateThumb() {
  const last = ui.clips[ui.clips.length - 1];
  el.thumbBtn.disabled = !last;
  if (last?.thumb) el.thumbImg.src = last.thumb;
  else el.thumbImg.removeAttribute('src');
  el.thumbBtn.classList.remove('pop');
  void el.thumbBtn.offsetWidth;
  if (last) el.thumbBtn.classList.add('pop');
}

function saveClip(clip) {
  const a = h('a', { href: clip.url, download: clip.name, style: 'display:none' });
  document.body.append(a);
  a.click();
  setTimeout(() => a.remove(), 100);
}

function canShareFiles(clip) {
  try {
    const file = new File([clip.blob], clip.name, { type: clip.blob.type });
    return !!navigator.canShare?.({ files: [file] });
  } catch {
    return false;
  }
}

function openPlayer(clip) {
  ui.currentClip = clip;
  el.player.hidden = false;
  el.playerVideo.src = clip.url;
  el.playerVideo.play().catch(() => {});
  const duration = clip.frames / clip.fps;
  el.playerTitle.textContent = clip.created.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
  el.playerMeta.textContent = [
    fmtClock(duration),
    `${clip.speed}×`,
    `${clip.frames} frames`,
    `${clip.width}×${clip.height}`,
    clip.label,
    fmtBytes(clip.blob.size),
  ].join(' · ');
  el.shareBtn.hidden = !canShareFiles(clip);
  resetDeleteButton();

  el.playerStrip.replaceChildren();
  if (ui.clips.length > 1) {
    for (const c of [...ui.clips].reverse()) {
      el.playerStrip.append(h('button', {
        type: 'button',
        'aria-label': `Open ${c.name}`,
        'aria-pressed': String(c === clip),
        onclick: () => openPlayer(c),
      }, h('img', { src: c.thumb || '', alt: '' })));
    }
  }
}

function closePlayer() {
  el.playerVideo.pause();
  el.playerVideo.removeAttribute('src');
  el.playerVideo.load();
  el.player.hidden = true;
  ui.currentClip = null;
}

let deleteTimer;
function resetDeleteButton() {
  clearTimeout(deleteTimer);
  el.deleteBtn.classList.remove('confirm');
  el.deleteLabel.textContent = 'Delete';
}

el.deleteBtn.addEventListener('click', () => {
  const clip = ui.currentClip;
  if (!clip) return;
  if (!el.deleteBtn.classList.contains('confirm')) {
    el.deleteBtn.classList.add('confirm');
    el.deleteLabel.textContent = 'Confirm';
    deleteTimer = setTimeout(resetDeleteButton, 3000);
    return;
  }
  resetDeleteButton();
  ui.clips = ui.clips.filter(c => c !== clip);
  closePlayer();
  URL.revokeObjectURL(clip.url);
  updateThumb();
  if (ui.clips.length) openPlayer(ui.clips[ui.clips.length - 1]);
  toast('Timelapse deleted');
});

el.shareBtn.addEventListener('click', async () => {
  const clip = ui.currentClip;
  if (!clip) return;
  try {
    const file = new File([clip.blob], clip.name, { type: clip.blob.type });
    await navigator.share({ files: [file], title: 'Timelapse' });
  } catch (error) {
    if (error.name !== 'AbortError') toast('Could not share this video');
  }
});

el.saveBtn.addEventListener('click', () => {
  if (ui.currentClip) saveClip(ui.currentClip);
});
$('playerClose').addEventListener('click', closePlayer);
el.thumbBtn.addEventListener('click', () => {
  const last = ui.clips[ui.clips.length - 1];
  if (last) openPlayer(last);
});

/* ---------- Dim mode ---------- */

function setDim(on) {
  el.dimOverlay.hidden = !on;
  if (on) updateStats();
}
el.dimBtn.addEventListener('click', () => setDim(true));
el.dimOverlay.addEventListener('click', () => setDim(false));

/* ---------- Wiring ---------- */

el.shutter.addEventListener('click', toggleRecording);
el.settingsBtn.addEventListener('click', openSettings);
el.durationChip.addEventListener('click', openDurationSheet);
el.formatChip.addEventListener('click', () => openFormatSheet());
el.gridBtn.addEventListener('click', () => setGrid(!settings.grid));
$('camRetry').addEventListener('click', startCamera);

el.flipBtn.addEventListener('click', async () => {
  if (rec.active) return;
  settings.facing = settings.facing === 'user' ? 'environment' : 'user';
  saveSettings();
  cam.manual = {};
  ui.activeControl = null;
  el.flipBtn.disabled = true;
  await startCamera();
  el.flipBtn.disabled = false;
});

document.addEventListener('keydown', event => {
  if (el.sheet.open || !el.player.hidden) return;
  if (event.target.closest?.('input, textarea, select')) return;
  if (event.code === 'Space' || event.code === 'Enter') {
    if (event.target.closest?.('button')) return; // native activation handles focused buttons
    event.preventDefault();
    toggleRecording();
  } else if (event.key === 'ArrowLeft' && el.app.dataset.state === 'idle') {
    stepSpeed(-1);
  } else if (event.key === 'ArrowRight' && el.app.dataset.state === 'idle') {
    stepSpeed(1);
  }
});

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    if (wake.wanted) wake.request();
    if (rec.hiddenAt && rec.active) {
      toast('The app was in the background, so capture may have paused', 4000);
    }
    rec.hiddenAt = 0;
  } else if (rec.active || el.app.dataset.state === 'rendering') {
    rec.hiddenAt = Date.now();
  }
});

window.addEventListener('beforeunload', event => {
  if (rec.active || el.app.dataset.state === 'rendering') {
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
  toast('Timelapse installed');
});

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register(`${APP_PATH}/serviceWorker.js`).catch(error => {
      console.error('Service worker registration failed:', error);
    });
  });
}

/* ---------- Boot ---------- */

setGrid(settings.grid);
renderSpeeds();
updateHint();
setState('idle');
el.flipBtn.hidden = true;
startCamera();
