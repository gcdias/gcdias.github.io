'use strict';

const $ = id => document.getElementById(id);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/* ---------- Settings ---------- */

const settings = { bpr: '0', blank: '.', offbase: '16', theme: 'auto', endian: 'le', base: '10' };
try { Object.assign(settings, JSON.parse(localStorage.getItem('hexv-settings'))); } catch { /* use defaults */ }

function applyTheme() {
  document.documentElement.dataset.theme = settings.theme;
  document.querySelector('meta[name="theme-color"]').content = getComputedStyle(document.body).backgroundColor;
}
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);

for (const name of Object.keys(settings)) {
  for (const input of document.getElementsByName(name)) {
    input.checked = input.value === settings[name];
    input.addEventListener('change', () => {
      settings[name] = input.value;
      try { localStorage.setItem('hexv-settings', JSON.stringify(settings)); } catch { /* private mode */ }
      if (name === 'theme') applyTheme();
      else if (name === 'endian' || name === 'base') renderInspector();
      else { layout(); renderInspector(); }
    });
  }
}

/* ---------- Messages ---------- */

let toastTimer;
function toast(text, action) {
  const box = $('toast');
  box.textContent = text;
  if (action) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = action.label;
    b.onclick = action.run;
    box.append(b);
  }
  box.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => box.classList.remove('on'), action ? 12000 : 3000);
}

const fmtOffset = n => settings.offbase === '16' ? '0x' + n.toString(16).toUpperCase() : String(n);

function fmtSize(n) {
  if (n < 1024) return `${n} ${n === 1 ? 'byte' : 'bytes'}`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let u = -1;
  do { n /= 1024; u++; } while (n >= 1024 && u < 3);
  return `${n.toFixed(n < 10 ? 1 : 0)} ${units[u]}`;
}

/* ---------- File: read in chunks, so size does not matter ---------- */

const CHUNK = 65536;
const MAX_CHUNKS = 64;
let file = null; // { blob, size, name, handle?, url?, chunks: Map }

function chunkAt(index) {
  const f = file;
  const hit = f.chunks.get(index);
  if (hit !== undefined) return hit; // null while loading or unreadable
  if (f.chunks.size >= MAX_CHUNKS) f.chunks.delete(f.chunks.keys().next().value);
  f.chunks.set(index, null);
  f.blob.slice(index * CHUNK, (index + 1) * CHUNK).arrayBuffer().then(buf => {
    if (file !== f) return;
    f.chunks.set(index, new Uint8Array(buf));
    clearRows();
    render();
  }, () => {
    if (file === f) readFailed();
  });
  return null;
}

function byteAt(offset) {
  const chunk = chunkAt(Math.floor(offset / CHUNK));
  return chunk ? chunk[offset % CHUNK] : -1;
}

const readBytes = async (from, to) => new Uint8Array(await file.blob.slice(from, to).arrayBuffer());

function readFailed() {
  toast(file.handle ? 'The file changed on disk. Use Menu, Reload file.' : 'The file can no longer be read. Open it again.');
}

function openBlob(blob, name, origin = {}) {
  const keep = file && origin.reload ? topRow() * bpr : 0;
  stopSearch();
  file = { blob, name, size: blob.size, chunks: new Map(), handle: origin.handle, url: origin.url };
  $('fileName').textContent = name;
  $('fileName').title = name;
  $('fileSize').textContent = fmtSize(blob.size);
  document.title = `${name} · HexView`;
  $('reloadFile').hidden = !(file.handle || file.url);
  $('updateHint').textContent = 'Download the latest version of the app. The open file will close.';
  if (!blob.size) {
    showEmpty('This file is empty', `${name} has no bytes to show.`);
    return;
  }
  $('app').dataset.state = 'file';
  select(null);
  base = 0;
  layout(keep);
  if (!origin.reload) $('scroller').focus({ preventScroll: true });
}

function showEmpty(title, text) {
  $('app').dataset.state = 'empty';
  $('emptyTitle').textContent = title;
  $('emptyText').textContent = text;
  select(null);
}

async function pickFile() {
  if (!window.showOpenFilePicker) { $('fileInput').click(); return; }
  try {
    const [handle] = await window.showOpenFilePicker();
    await openHandle(handle);
  } catch (error) {
    if (error.name !== 'AbortError') toast('Could not open that file.');
  }
}

async function openHandle(handle, reload = false) {
  const f = await handle.getFile();
  openBlob(f, f.name, { handle, reload });
}

async function openUrl(url, reload = false) {
  if (!reload) showEmpty('Loading…', url);
  try {
    const response = await fetch(url, { cache: 'no-store' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const name = decodeURIComponent(new URL(url, location.href).pathname.split('/').pop()) || url;
    openBlob(await response.blob(), name, { url, reload });
  } catch (error) {
    console.error('Could not load', url, error);
    if (reload) toast('Could not reload the file.');
    else showEmpty('Could not load the file', `${url} is unreachable or does not allow other sites to read it.`);
  }
}

$('openBtn').onclick = $('openBig').onclick = pickFile;
$('fileInput').onchange = event => {
  const f = event.target.files[0];
  if (f) openBlob(f, f.name);
  event.target.value = '';
};
$('reloadFile').onclick = async () => {
  $('menu').close();
  try {
    if (file.handle) await openHandle(file.handle, true);
    else await openUrl(file.url, true);
  } catch { toast('Could not reload the file.'); }
};

let dragDepth = 0;
const hasFiles = event => event.dataTransfer?.types.includes('Files');
addEventListener('dragenter', event => { if (hasFiles(event)) { dragDepth++; $('drop').hidden = false; } });
addEventListener('dragleave', event => { if (hasFiles(event) && --dragDepth <= 0) { dragDepth = 0; $('drop').hidden = true; } });
addEventListener('dragover', event => { if (hasFiles(event)) event.preventDefault(); });
addEventListener('drop', async event => {
  if (!hasFiles(event)) return;
  event.preventDefault();
  dragDepth = 0;
  $('drop').hidden = true;
  $('menu').close();
  const dropped = event.dataTransfer.files[0];
  const pending = event.dataTransfer.items[0]?.getAsFileSystemHandle?.();
  let handle = null;
  try { handle = await pending; } catch { /* fall back to the plain file */ }
  if (handle?.kind === 'directory') { toast('Drop a file, not a folder.'); return; }
  if (dropped) openBlob(dropped, dropped.name, { handle });
});

/* ---------- Byte view ----------
   Only visible rows exist in the DOM. Browsers cap element height, so the
   scroller covers a window of at most SEG rows starting at `base`, which is
   moved when scrolling settles near an edge. The track shows the whole file. */

const SEG = 200000;
const scroller = $('scroller');
const rowsEl = $('rows');
const rows = new Map(); // row index -> element
let bpr = 16, rowH = 24, digits = 4, total = 0, base = 0, charRatio = 0.6;

function measureChar() {
  const probe = document.createElement('span');
  probe.textContent = '0'.repeat(20);
  probe.style.cssText = 'position:absolute;visibility:hidden;font-size:100px';
  scroller.append(probe);
  charRatio = probe.getBoundingClientRect().width / 2000 || 0.6;
  probe.remove();
}

const rowCh = n => digits + 1.5 + n * 2.8 + (Math.ceil(n / 4) - 1) * 0.8 + 1.5 + n * 1.1;
const visibleRows = () => Math.max(1, (scroller.clientHeight - rowH - 1) / rowH);
const topRow = () => base + scroller.scrollTop / rowH;
const segRows = () => Math.min(SEG, total);

function layout(keepOffset = topRow() * bpr) {
  if (!file?.size) return;
  measureChar();
  const width = scroller.clientWidth - 32;
  digits = Math.max(4, (file.size - 1).toString(Number(settings.offbase)).length);
  bpr = Number(settings.bpr) || [32, 24, 16, 12].find(n => rowCh(n) * charRatio * 14 <= width) || 8;
  const font = clamp(Math.floor(width / (rowCh(bpr) * charRatio) * 10) / 10, 9, 15);
  rowH = Math.max(matchMedia('(pointer: coarse)').matches ? 26 : 20, Math.round(font * 1.6));
  total = Math.ceil(file.size / bpr);
  scroller.style.fontSize = `${font}px`;
  scroller.style.setProperty('--rh', `${rowH}px`);
  scroller.style.setProperty('--digits', digits);

  let head = '';
  for (let i = 0; i < bpr; i++) head += `<i>${i.toString(Number(settings.offbase)).toUpperCase().padStart(2, '0')}</i>`;
  $('colhead').innerHTML = `<span class="off"></span><span class="hex">${head}</span>`;
  rowsEl.style.height = `${segRows() * rowH}px`;
  base = clamp(base, 0, total - segRows());
  clearRows();
  scrollToRow(Math.floor(keepOffset / bpr));
}

function clearRows() {
  rows.clear();
  rowsEl.replaceChildren();
}

function buildRow(index) {
  const start = index * bpr;
  const end = Math.min(start + bpr, file.size);
  let hex = '', asc = '';
  for (let o = start; o < end; o++) {
    const b = byteAt(o);
    const text = b > 32 && b < 127;
    const cls = b === 0 ? 'z' : text ? 't' : '';
    const ch = b < 0 ? ' ' : text ? String.fromCharCode(b) : settings.blank;
    hex += `<i class="${cls}">${b < 0 ? '··' : b.toString(16).toUpperCase().padStart(2, '0')}</i>`;
    asc += `<i class="${cls}">${ch === '<' ? '&lt;' : ch === '&' ? '&amp;' : ch}</i>`;
  }
  const pad = '<i></i>'.repeat(start + bpr - end);
  const el = document.createElement('div');
  el.className = 'row';
  el.style.top = `${(index - base) * rowH}px`;
  el.dataset.start = start;
  el.innerHTML = `<span class="off">${start.toString(Number(settings.offbase)).toUpperCase().padStart(digits, '0')}</span>`
    + `<span class="hex">${hex}${pad}</span><span class="asc">${asc}${pad}</span>`;
  return el;
}

function render() {
  if (!file?.size) return;
  const top = topRow();
  const first = clamp(Math.floor(top) - 4, base, total);
  const last = Math.min(base + segRows(), total, Math.ceil(top + visibleRows()) + 4);
  for (const [index, el] of rows) {
    if (index < first || index >= last) { el.remove(); rows.delete(index); }
  }
  const added = document.createDocumentFragment();
  for (let index = first; index < last; index++) {
    if (rows.has(index)) continue;
    const el = buildRow(index);
    rows.set(index, el);
    paintRow(el);
    added.append(el);
  }
  rowsEl.append(added);

  const input = $('gotoInput');
  if (document.activeElement !== input) input.value = fmtOffset(Math.floor(top + 0.01) * bpr);
  const trackH = $('track').clientHeight;
  const vis = visibleRows();
  const thumbH = Math.max(36, trackH * Math.min(1, vis / total));
  $('track').hidden = total <= vis;
  $('thumb').style.height = `${thumbH}px`;
  $('thumb').style.top = `${(trackH - thumbH) * clamp(top / Math.max(1, total - vis), 0, 1)}px`;
}

function scrollToRow(row) {
  row = clamp(row, 0, Math.max(0, total - visibleRows()));
  const seg = segRows();
  if (row < base || row + visibleRows() > base + seg) {
    base = clamp(Math.floor(row - seg / 2), 0, total - seg);
    clearRows();
  }
  scroller.scrollTop = (row - base) * rowH;
  render();
}

let settle;
scroller.addEventListener('scroll', () => {
  render();
  clearTimeout(settle);
  if (total > SEG) {
    settle = setTimeout(() => {
      const top = topRow();
      const local = top - base;
      if ((local < SEG / 4 && base > 0) || (local > SEG * 0.75 && base + SEG < total)) {
        base = clamp(Math.floor(top - SEG / 2), 0, total - SEG);
        clearRows();
        scroller.scrollTop = (top - base) * rowH;
        render();
      }
    }, 200);
  }
}, { passive: true });

let lastWidth = 0;
new ResizeObserver(() => {
  if (!file?.size || !scroller.clientWidth) return;
  if (scroller.clientWidth !== lastWidth) { lastWidth = scroller.clientWidth; layout(); }
  else render();
}).observe(scroller);

/* Position track */
const track = $('track');
let grab = 0;
function dragTrack(event) {
  const box = track.getBoundingClientRect();
  const thumbH = $('thumb').offsetHeight;
  const ratio = clamp((event.clientY - box.top - grab) / (box.height - thumbH), 0, 1);
  scrollToRow(Math.round(ratio * (total - visibleRows())));
}
track.addEventListener('pointerdown', event => {
  const thumb = $('thumb').getBoundingClientRect();
  const onThumb = event.clientY >= thumb.top && event.clientY <= thumb.bottom;
  grab = onThumb ? event.clientY - thumb.top : thumb.height / 2;
  track.setPointerCapture(event.pointerId);
  track.classList.add('drag');
  dragTrack(event);
});
track.addEventListener('pointermove', event => { if (track.hasPointerCapture(event.pointerId)) dragTrack(event); });
track.addEventListener('lostpointercapture', () => track.classList.remove('drag'));
track.addEventListener('wheel', event => scroller.scrollBy(0, event.deltaY), { passive: true });

/* Offset bar */
const page = dir => scrollToRow(Math.round(topRow()) + dir * Math.max(1, Math.floor(visibleRows())));
$('navFirst').onclick = () => scrollToRow(0);
$('navLast').onclick = () => scrollToRow(total);
$('navPrev').onclick = () => page(-1);
$('navNext').onclick = () => page(1);

function parseOffset(text) {
  const t = text.trim().toLowerCase();
  if (/^0x[0-9a-f]+$/.test(t)) return parseInt(t, 16);
  if (settings.offbase === '16' && /^[0-9a-f]+$/.test(t)) return parseInt(t, 16);
  return /^\d+$/.test(t) ? parseInt(t, 10) : NaN;
}
$('gotoInput').onfocus = event => event.target.select();
$('gotoInput').oninput = event => event.target.removeAttribute('aria-invalid');
$('gotoInput').onblur = event => { event.target.removeAttribute('aria-invalid'); render(); };
$('gotoForm').onsubmit = event => {
  event.preventDefault();
  const offset = parseOffset($('gotoInput').value);
  if (!(offset < file.size)) {
    $('gotoInput').setAttribute('aria-invalid', 'true');
    toast(Number.isNaN(offset) ? 'Enter an offset such as 0x1F0.' : `The last offset is ${fmtOffset(file.size - 1)}.`);
    return;
  }
  goTo(offset);
  scroller.focus({ preventScroll: true });
};

function goTo(offset, end = offset) {
  select(offset, end);
  reveal(offset, true);
}

function reveal(offset, center = false) {
  const row = Math.floor(offset / bpr);
  const top = topRow();
  const vis = Math.floor(visibleRows());
  if (row >= top && row < top + vis) return;
  if (center) scrollToRow(row - Math.floor(vis / 3));
  else scrollToRow(row < top ? row : row - vis + 1);
}

/* ---------- Selection ---------- */

let sel = null; // { a: anchor, c: cursor }
const selRange = () => [Math.min(sel.a, sel.c), Math.max(sel.a, sel.c)];

function paintRow(el) {
  const start = Number(el.dataset.start);
  const [lo, hi] = sel ? selRange() : [-1, -1];
  for (const group of [el.children[1], el.children[2]]) {
    for (let k = 0; k < group.children.length; k++) {
      const o = start + k;
      const cell = group.children[k].classList;
      const on = sel !== null && o >= lo && o <= hi;
      cell.toggle('c', on && o === sel.c);
      cell.toggle('s', on && o !== sel.c);
    }
  }
}

function select(anchor, cursor = anchor) {
  sel = anchor === null ? null : { a: anchor, c: cursor };
  if (!sel) setExtend(false);
  for (const el of rows.values()) paintRow(el);
  $('inspector').hidden = !sel;
  renderInspector();
}

function setExtend(on) { $('extendBtn').setAttribute('aria-pressed', String(on)); }
const extending = () => $('extendBtn').getAttribute('aria-pressed') === 'true';
$('extendBtn').onclick = () => setExtend(!extending());
$('inspClose').onclick = () => select(null);

function offsetFrom(target) {
  const cell = target?.closest?.('.row i');
  if (!cell) return -1;
  const o = Number(cell.closest('.row').dataset.start) + [...cell.parentNode.children].indexOf(cell);
  return o < file.size ? o : -1;
}

// Mouse selects on press and drags a range. Touch selects on tap, leaving swipes to scroll.
let pointer = 'mouse', dragging = false;
scroller.addEventListener('pointerdown', event => {
  pointer = event.pointerType;
  if (pointer === 'touch' || event.button !== 0) return;
  const o = offsetFrom(event.target);
  if (o < 0) return;
  dragging = true;
  if (event.shiftKey && sel) select(sel.a, o); else select(o);
});
addEventListener('pointermove', event => {
  if (!dragging) return;
  const o = offsetFrom(document.elementFromPoint(event.clientX, event.clientY));
  if (o >= 0 && o !== sel?.c) select(sel ? sel.a : o, o);
});
addEventListener('pointerup', () => { dragging = false; });
addEventListener('pointercancel', () => { dragging = false; });
scroller.addEventListener('click', event => {
  if (pointer !== 'touch') return;
  const o = offsetFrom(event.target);
  if (o < 0) return;
  if (extending() && sel) { select(sel.a, o); setExtend(false); } else select(o);
  // The inspector takes space from the view, so keep the tapped byte on screen.
  requestAnimationFrame(() => reveal(o));
});

scroller.addEventListener('keydown', event => {
  const ctrl = event.ctrlKey || event.metaKey;
  if (event.altKey) return;
  if (ctrl && event.key === 'c' && sel) { event.preventDefault(); copyAs('hex'); return; }
  if (ctrl && event.key === 'a') { event.preventDefault(); select(0, file.size - 1); return; }
  const cur = sel ? sel.c : Math.ceil(topRow()) * bpr;
  const pageBytes = Math.max(1, Math.floor(visibleRows())) * bpr;
  let next;
  switch (event.key) {
    case 'ArrowLeft': next = cur - 1; break;
    case 'ArrowRight': next = cur + 1; break;
    case 'ArrowUp': next = cur - bpr; break;
    case 'ArrowDown': next = cur + bpr; break;
    case 'PageUp': next = cur - pageBytes; break;
    case 'PageDown': next = cur + pageBytes; break;
    case 'Home': next = ctrl ? 0 : cur - cur % bpr; break;
    case 'End': next = ctrl ? file.size - 1 : cur - cur % bpr + bpr - 1; break;
    default: return;
  }
  event.preventDefault();
  next = clamp(sel ? next : event.key.startsWith('Arrow') ? cur : next, 0, file.size - 1);
  if (event.shiftKey && sel) select(sel.a, next); else select(next);
  reveal(next);
});

/* ---------- Inspector ---------- */

function toBase(value, bits) {
  const b = Number(settings.base);
  const text = value.toString(b);
  if (b === 16) return '0x' + text.toUpperCase().padStart(bits / 4, '0');
  if (b === 8) return '0o' + text;
  if (b === 2) return text.padStart(bits, '0').match(/.{8}/g).join(' ');
  return text;
}

function valueCell(text, { color, jump } = {}) {
  const td = document.createElement('td');
  const wrap = document.createElement('div');
  td.append(wrap);
  if (text === null) {
    const none = document.createElement('span');
    none.className = 'none';
    none.textContent = '—';
    wrap.append(none);
    return td;
  }
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'val';
  b.title = 'Copy';
  if (color) {
    const s = document.createElement('span');
    s.className = 'swatch';
    s.style.background = color;
    b.append(s);
  }
  b.append(text);
  b.onclick = () => copyText(text);
  wrap.append(b);
  if (jump !== undefined) {
    const j = document.createElement('button');
    j.type = 'button';
    j.className = 'jump';
    j.title = `Go to offset ${fmtOffset(jump)}`;
    j.setAttribute('aria-label', j.title);
    j.innerHTML = '<svg><use href="#i-jump"/></svg>';
    j.onclick = () => goTo(jump);
    wrap.append(j);
  }
  return td;
}

function utf8Char(bytes) {
  const b = bytes[0];
  const len = b < 0x80 ? 1 : b >= 0xc2 && b < 0xe0 ? 2 : b >= 0xe0 && b < 0xf0 ? 3 : b >= 0xf0 && b < 0xf5 ? 4 : 0;
  if (!len || bytes.length < len) return null;
  try {
    const ch = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes.subarray(0, len));
    const cp = 'U+' + ch.codePointAt(0).toString(16).toUpperCase().padStart(4, '0');
    return /[\p{C}\p{Z}]/u.test(ch) ? cp : `${ch}  ${cp}`;
  } catch { return null; }
}

let inspectId = 0;
async function renderInspector() {
  const id = ++inspectId;
  if (!sel) return;
  const [lo, hi] = selRange();
  const count = hi - lo + 1;
  $('selRange').textContent = count > 1 ? `${fmtOffset(lo)} – ${fmtOffset(hi)}` : fmtOffset(lo);
  $('selCount').textContent = fmtSize(count);

  let bytes;
  try { bytes = await readBytes(lo, lo + 8); } catch { readFailed(); return; }
  if (id !== inspectId) return;

  const view = new DataView(bytes.buffer);
  const le = settings.endian === 'le';
  const dec = settings.base === '10';
  const has = n => bytes.length >= n;
  const uint = n => {
    let v = 0n;
    for (let i = 0; i < n; i++) v = v << 8n | BigInt(bytes[le ? n - 1 - i : i]);
    return v;
  };

  const headRow = document.createElement('tr');
  for (const label of dec ? ['', 'Unsigned', 'Signed'] : ['', 'Value']) {
    const th = document.createElement('th');
    th.textContent = label;
    headRow.append(th);
  }
  const out = [];
  const add = (name, ...cells) => {
    const tr = document.createElement('tr');
    const th = document.createElement('th');
    th.textContent = name;
    if (dec && cells.length === 1) cells[0].colSpan = 2;
    tr.append(th, ...cells);
    out.push(tr);
  };

  for (const bits of [8, 16, 24, 32, 64]) {
    const n = bits / 8;
    if (!has(n)) { add(`int${bits}`, valueCell(null)); continue; }
    const u = uint(n);
    const jump = bits > 8 && u > 0n && u < BigInt(file.size) ? Number(u) : undefined;
    const cells = [valueCell(toBase(u, bits), { jump })];
    if (dec) cells.push(valueCell(BigInt.asIntN(bits, u).toString()));
    add(`int${bits}`, ...cells);
  }
  // toPrecision(9) is enough to identify any float32 without showing float64 noise.
  add('fp32', valueCell(has(4) ? String(Number(view.getFloat32(0, le).toPrecision(9))) : null));
  add('fp64', valueCell(has(8) ? String(view.getFloat64(0, le)) : null));
  add('utf-8', valueCell(utf8Char(bytes)));
  for (const [name, n] of [['rgb', 3], ['rgba', 4]]) {
    const color = has(n) ? '#' + uint(n).toString(16).padStart(n * 2, '0') : null;
    add(name, valueCell(color, { color }));
  }
  add('unix time', valueCell(has(4) ? new Date(Number(uint(4)) * 1000).toISOString().slice(0, 19).replace('T', ' ') + ' UTC' : null));

  $('valHead').replaceChildren(headRow);
  $('valBody').replaceChildren(...out);
}

/* ---------- Copy and save ---------- */

async function copyText(text, message = 'Copied') {
  try { await navigator.clipboard.writeText(text); toast(message); }
  catch { toast('The browser blocked copying.'); }
}

const COPY_LIMIT = 4 * 1024 * 1024;
async function copyAs(kind) {
  const [lo, hi] = selRange();
  const count = hi - lo + 1;
  if (count > COPY_LIMIT) { toast('Too large to copy. Use Save bytes instead.'); return; }
  let bytes;
  try { bytes = await readBytes(lo, hi + 1); } catch { readFailed(); return; }
  let text;
  if (kind === 'text') text = new TextDecoder().decode(bytes);
  else {
    const hex = Array.from(bytes, b => b.toString(16).toUpperCase().padStart(2, '0'));
    if (kind === 'hex') text = hex.join(' ');
    else {
      const lines = [];
      for (let i = 0; i < hex.length; i += 12) lines.push('  ' + hex.slice(i, i + 12).map(h => '0x' + h).join(', '));
      text = `const unsigned char data[${count}] = {\n${lines.join(',\n')}\n};`;
    }
  }
  copyText(text, `Copied ${fmtSize(count)}`);
}
for (const b of document.querySelectorAll('[data-copy]')) b.onclick = () => copyAs(b.dataset.copy);

$('saveBtn').onclick = () => {
  const [lo, hi] = selRange();
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file.blob.slice(lo, hi + 1, 'application/octet-stream'));
  a.download = `${file.name}_${lo.toString(16)}-${hi.toString(16)}.bin`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
};

/* ---------- Search ---------- */

const SEARCH_BLOCK = 1 << 20;
let searchId = 0;

function stopSearch() {
  searchId++;
  $('searchInfo').textContent = '';
}

function needle() {
  const text = $('searchInput').value;
  if (document.querySelector('[name="smode"]:checked').value === 'text') return new TextEncoder().encode(text);
  const hex = text.replace(/0x/gi, '').replace(/[\s,]/g, '');
  if (!/^([0-9a-f]{2})*$/i.test(hex)) return null;
  return Uint8Array.from(hex.match(/../g) || [], h => parseInt(h, 16));
}

function indexIn(hay, pat, forward) {
  const max = hay.length - pat.length;
  if (max < 0) return -1;
  let i = forward ? hay.indexOf(pat[0]) : hay.lastIndexOf(pat[0], max);
  while (i >= 0 && i <= max) {
    let j = 1;
    while (j < pat.length && hay[i + j] === pat[j]) j++;
    if (j === pat.length) return i;
    if (!forward && i === 0) return -1;
    i = forward ? hay.indexOf(pat[0], i + 1) : hay.lastIndexOf(pat[0], i - 1);
  }
  return -1;
}

// Finds a match that starts in [from, to), reading one block at a time.
async function scan(pat, from, to, forward, id) {
  let done = 0;
  while (done < to - from) {
    const step = Math.min(SEARCH_BLOCK, to - from - done);
    const start = forward ? from + done : to - done - step;
    const hay = await readBytes(start, start + step + pat.length - 1);
    if (id !== searchId) return -1;
    const hit = indexIn(hay, pat, forward);
    if (hit >= 0) return start + hit;
    done += step;
    if (to - from > SEARCH_BLOCK * 8) $('searchInfo').textContent = `${Math.floor(done / (to - from) * 100)}%`;
  }
  return -1;
}

async function search(forward) {
  stopSearch();
  const id = searchId;
  const pat = needle();
  const input = $('searchInput');
  input.toggleAttribute('aria-invalid', false);
  if (!pat) {
    input.setAttribute('aria-invalid', 'true');
    $('searchInfo').textContent = 'Use pairs, e.g. 89 50';
    return;
  }
  if (!pat.length) return;
  const at = sel ? selRange()[0] : -1;
  const f = file;
  try {
    let hit = forward ? await scan(pat, at + 1, f.size, true, id) : at > 0 ? await scan(pat, 0, at, false, id) : -1;
    let wrapped = false;
    if (hit < 0 && id === searchId) {
      hit = forward ? await scan(pat, 0, at + 1, true, id) : await scan(pat, Math.max(at, 0), f.size, false, id);
      wrapped = at >= 0 && hit >= 0;
    }
    if (id !== searchId) return;
    $('searchInfo').textContent = hit < 0 ? 'Not found' : wrapped ? 'Wrapped' : '';
    if (hit >= 0) goTo(hit, hit + pat.length - 1);
  } catch { if (id === searchId) readFailed(); }
}

function toggleSearch(open) {
  $('searchBar').hidden = !open;
  $('searchBtn').setAttribute('aria-expanded', String(open));
  if (open) { $('searchInput').focus(); $('searchInput').select(); }
  else { stopSearch(); scroller.focus({ preventScroll: true }); }
}
$('searchBtn').onclick = () => toggleSearch($('searchBar').hidden);
$('searchClose').onclick = () => toggleSearch(false);
$('searchPrev').onclick = () => search(false);
$('searchBar').onsubmit = event => { event.preventDefault(); search(true); };
$('searchInput').oninput = event => { event.target.removeAttribute('aria-invalid'); stopSearch(); };
$('searchInput').onkeydown = event => {
  if (event.key === 'Enter' && event.shiftKey) { event.preventDefault(); search(false); }
};
for (const r of document.getElementsByName('smode')) {
  r.onchange = () => {
    $('searchInput').placeholder = r.value === 'hex' ? 'Bytes, e.g. 89 50 4E 47' : 'Case-sensitive text';
    $('searchInput').removeAttribute('aria-invalid');
    stopSearch();
  };
}

addEventListener('keydown', event => {
  if ($('menu').open) return;
  const ctrl = event.ctrlKey || event.metaKey;
  const open = $('app').dataset.state === 'file';
  if (ctrl && event.key === 'o') { event.preventDefault(); pickFile(); }
  else if (open && ctrl && event.key === 'f') { event.preventDefault(); toggleSearch(true); }
  else if (open && ctrl && event.key === 'g') { event.preventDefault(); $('gotoInput').focus(); }
  else if (open && event.key === 'Escape') {
    if (!$('searchBar').hidden) toggleSearch(false);
    else if (document.activeElement === $('gotoInput')) scroller.focus({ preventScroll: true });
    else select(null);
  }
});

/* ---------- Menu, install, update ---------- */

const menu = $('menu');
$('menuBtn').onclick = () => menu.showModal();
$('menuClose').onclick = () => menu.close();
menu.addEventListener('click', event => {
  if (event.target !== menu) return;
  const r = menu.getBoundingClientRect();
  if (event.clientY < r.top || event.clientY > r.bottom || event.clientX < r.left || event.clientX > r.right) menu.close();
});

let installPrompt = null;
const standalone = matchMedia('(display-mode: standalone)');
const syncInstall = () => { $('installBtn').hidden = standalone.matches || navigator.standalone === true; };
standalone.addEventListener('change', syncInstall);
syncInstall();

addEventListener('beforeinstallprompt', event => { event.preventDefault(); installPrompt = event; });
addEventListener('appinstalled', () => {
  installPrompt = null;
  $('installBtn').hidden = true;
  toast('HexView installed');
});
$('installBtn').onclick = async () => {
  if (installPrompt) {
    const prompt = installPrompt;
    installPrompt = null; // a prompt can be used only once
    menu.close();
    await prompt.prompt();
    return;
  }
  // Safari and Firefox have no install prompt, and Chrome withholds it once the app is installed.
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  $('installHint').textContent = ios
    ? 'Tap Share, then Add to Home Screen.'
    : 'This browser offers no install prompt here. Look for Install or Add to Home screen in its own menu. If HexView is already installed, open it from your apps.';
};

const CACHE_PREFIX = 'hexv-static-';
const APP_FILES = ['./', 'style.css', 'main.js', 'site.webmanifest', 'icon.svg', 'icon-180.png', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png'];

// Download everything before touching the cache, so a failed update leaves the offline copy intact.
async function reloadFromSource() {
  const button = $('updateBtn');
  const hint = $('updateHint');
  button.disabled = true;
  hint.textContent = 'Downloading…';
  try {
    const fresh = await Promise.all(APP_FILES.map(async path => {
      const response = await fetch(path, { cache: 'reload' });
      if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
      return [path, response];
    }));
    if ('caches' in window) {
      for (const key of (await caches.keys()).filter(k => k.startsWith(CACHE_PREFIX))) {
        const cache = await caches.open(key);
        await Promise.all(fresh.map(([path, response]) => cache.put(path, response.clone())));
      }
    }
    const reg = await navigator.serviceWorker?.getRegistration();
    if (reg) {
      await reg.update().catch(() => {});
      await activateWaiting(reg);
    }
    location.reload();
  } catch (error) {
    console.error('Reload from source failed:', error);
    hint.textContent = 'Could not download the app. Check your connection and try again.';
    button.disabled = false;
  }
}
$('updateBtn').onclick = reloadFromSource;

// Resolves once a newly downloaded worker controls the page, or right away when there is none.
function activateWaiting(reg) {
  const worker = reg.installing || reg.waiting;
  if (!worker) return Promise.resolve();
  return new Promise(resolve => {
    const go = () => {
      if (worker.state === 'installed') worker.postMessage('skip-waiting');
      if (worker.state === 'activated' || worker.state === 'redundant') resolve();
    };
    worker.addEventListener('statechange', go);
    go();
    setTimeout(resolve, 8000);
  });
}

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('serviceWorker.js').then(reg => {
    const offer = () => {
      if (!reg.waiting || !navigator.serviceWorker.controller || $('updateBtn').disabled) return;
      toast('A new version is ready.', {
        label: 'Reload',
        run: async () => { await activateWaiting(reg); location.reload(); }
      });
    };
    offer();
    reg.addEventListener('updatefound', () => {
      reg.installing?.addEventListener('statechange', () => setTimeout(offer));
    });
  }).catch(error => console.error('Service worker registration failed:', error));
}

/* ---------- Start ---------- */

applyTheme();
window.launchQueue?.setConsumer(params => {
  if (params.files?.length) openHandle(params.files[0]).catch(() => toast('Could not open that file.'));
});
const path = new URLSearchParams(location.search).get('path');
if (path) openUrl(path);
