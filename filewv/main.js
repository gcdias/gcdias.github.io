'use strict';

const $ = id => document.getElementById(id);

function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k in el) el[k] = v; else el.setAttribute(k, v);
  }
  el.append(...kids.filter(k => k !== null && k !== undefined));
  return el;
}

function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  use.setAttribute('href', `#i-${name}`);
  svg.append(use);
  return svg;
}
const KIND_ICON = { image: 'image', audio: 'audio', video: 'video', font: 'font', zip: 'zip', text: 'text', pdf: 'text', binary: 'file' };

/* ---------- Settings and messages ---------- */

const settings = { theme: 'auto', sort: 'name', wrap: false };
try { Object.assign(settings, JSON.parse(localStorage.getItem('filewv-settings'))); } catch { /* use defaults */ }
function save(key, value) {
  settings[key] = value;
  try { localStorage.setItem('filewv-settings', JSON.stringify(settings)); } catch { /* private mode */ }
}

function applyTheme() {
  document.documentElement.dataset.theme = settings.theme;
  document.querySelector('meta[name="theme-color"]').content = getComputedStyle(document.body).backgroundColor;
}
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);
for (const input of document.getElementsByName('theme')) {
  input.checked = input.value === settings.theme;
  input.onchange = () => { save('theme', input.value); applyTheme(); };
}

let toastTimer;
function toast(text, action) {
  $('toast').replaceChildren(text, action ? h('button', { type: 'button', onclick: action.run }, action.label) : '');
  $('toast').classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('toast').classList.remove('on'), action ? 12000 : 3500);
}

function fmtSize(n) {
  if (n < 1024) return `${n} ${n === 1 ? 'byte' : 'bytes'}`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let u = -1;
  do { n /= 1024; u++; } while (n >= 1024 && u < 3);
  return `${n.toFixed(n < 10 ? 1 : 0)} ${units[u]}`;
}

const relative = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
function fmtAge(ms) {
  const s = (ms - Date.now()) / 1000, a = Math.abs(s);
  if (a > 2592000) return new Date(ms).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
  const [unit, div] = a < 60 ? ['second', 1] : a < 3600 ? ['minute', 60] : a < 86400 ? ['hour', 3600] : a < 604800 ? ['day', 86400] : ['week', 604800];
  return relative.format(Math.round(s / div), unit);
}

function fmtDuration(s) {
  const parts = [Math.floor(s / 3600), Math.floor(s / 60) % 60, Math.floor(s) % 60];
  if (!parts[0]) parts.shift();
  return parts.map((n, i) => i ? String(n).padStart(2, '0') : n).join(':');
}

/* ---------- Tree ----------
   A node is a folder or a file. Its data comes from a File (inputs, drops),
   or from a handle (folder picker), which is read again each time it is opened. */

let root = null;     // folder on top of the breadcrumbs
let folder = null;   // folder shown in the list
let current = null;  // file shown in the inspector
const nodes = [];    // history entries refer to nodes by index

const makeNode = (name, props) => ({ name, parent: null, ...props });
const isDir = node => Boolean(node.children || node.handle?.kind === 'directory');
const pathOf = node => node.parent && node.parent !== root ? `${pathOf(node.parent)}/${node.name}` : node.name;

async function childrenOf(node) {
  if (!node.handle) return node.children;
  const kids = [];
  for await (const handle of node.handle.values()) kids.push(makeNode(handle.name, { handle, parent: node }));
  await Promise.all(kids.filter(k => !isDir(k)).map(async k => {
    try { k.file = await k.handle.getFile(); } catch { k.unreadable = true; }
  }));
  return kids;
}

function addPath(top, parts, file) {
  let dir = top;
  for (const name of parts.slice(0, -1)) {
    let next = dir.children.find(c => c.children && c.name === name);
    if (!next) dir.children.push(next = makeNode(name, { children: [], parent: dir }));
    dir = next;
  }
  dir.children.push(makeNode(parts.at(-1), { file, parent: dir }));
}

const onlyFile = node => node.children?.length === 1 && !isDir(node.children[0]) ? node.children[0] : null;

function openRoot(node) {
  visit(node, !current);
  const only = onlyFile(node);
  if (only) visit(only);
}

function openFileList(files) {
  if (!files.length) return;
  const top = makeNode('Files', { children: [] });
  for (const file of files) top.children.push(makeNode(file.name, { file, parent: top }));
  openRoot(top);
}

/* ---------- Navigation ---------- */

function visit(node, replace = false) {
  const id = nodes.push(node) - 1;
  history[replace ? 'replaceState' : 'pushState']({ id }, '', location.pathname);
  show(node);
}
addEventListener('popstate', event => {
  const node = nodes[event.state?.id];
  if (node) show(node);
});

function show(node) {
  for (root = node; root.parent;) root = root.parent;
  $('app').toggleAttribute('data-single', !isDir(node) && onlyFile(root) === node);
  if (isDir(node)) {
    current = null;
    $('app').dataset.view = 'list';
    if (node !== folder) { folder = node; $('filter').value = ''; renderList(); }
    renderInspector();
  } else {
    current = node;
    $('app').dataset.view = 'file';
    if (node.parent !== folder) { folder = node.parent; $('filter').value = ''; renderList(); }
    renderInspector();
  }
  markCurrent();
}

/* ---------- List ---------- */

let listed = [];
let listId = 0;

async function renderList() {
  const id = ++listId;
  const trail = [];
  for (let n = folder; n; n = n.parent) trail.unshift(n);
  $('crumbs').replaceChildren(...trail.flatMap((n, i) => [
    i ? icon('next') : '',
    h('button', { type: 'button', onclick: () => { if (n !== folder || current) visit(n); } }, n.name)]));
  $('crumbs').scrollLeft = $('crumbs').scrollWidth;
  $('list').replaceChildren();
  $('listNote').textContent = 'Reading…';
  try {
    const kids = await childrenOf(folder);
    if (id !== listId) return;
    listed = kids;
    drawList();
  } catch (error) {
    if (id !== listId) return;
    console.error(error);
    listed = [];
    $('listNote').textContent = 'This folder could not be read. Access may have been denied or it was moved.';
  }
}

const byName = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
const SORTS = {
  name: () => 0,
  date: (a, b) => (b.file?.lastModified || 0) - (a.file?.lastModified || 0),
  size: (a, b) => (b.file?.size || 0) - (a.file?.size || 0)
};

const thumbs = new IntersectionObserver(entries => {
  for (const { isIntersecting, target } of entries) {
    if (!isIntersecting) continue;
    thumbs.unobserve(target);
    const url = URL.createObjectURL(target.file);
    const img = h('img', { alt: '' });
    img.onload = () => { target.replaceChildren(img); URL.revokeObjectURL(url); };
    img.onerror = () => URL.revokeObjectURL(url); // keep the icon
    img.src = url;
  }
}, { root: $('list'), rootMargin: '200px' });

function drawList() {
  const query = $('filter').value.trim().toLowerCase();
  const shown = listed
    .filter(n => n.name.toLowerCase().includes(query))
    .sort((a, b) => isDir(b) - isDir(a) || SORTS[settings.sort](a, b) || byName.compare(a.name, b.name));
  thumbs.disconnect();
  $('list').replaceChildren(...shown.map(node => {
    const dir = isDir(node);
    const kind = dir ? 'folder' : kindByName(node.name, node.file?.type);
    const thumb = h('span', { className: 'thumb' }, icon(dir ? 'folder' : KIND_ICON[kind]));
    if (kind === 'image' && node.file && node.file.size < 20 << 20) { thumb.file = node.file; thumbs.observe(thumb); }
    const info = dir ? (node.children ? `${node.children.length} ${node.children.length === 1 ? 'item' : 'items'}` : 'Folder')
      : node.unreadable ? 'Cannot be read'
      : `${fmtSize(node.file.size)} · ${fmtAge(node.file.lastModified)}`;
    const button = h('button', { type: 'button', className: 'item', title: node.name },
      thumb, h('span', {}, h('b', {}, node.name), h('small', {}, info)));
    button.classList.toggle('bad', Boolean(node.unreadable));
    button.classList.toggle('dim', node.name.startsWith('.'));
    button.node = node;
    // Moving between files keeps one history entry, so Back always returns to the list.
    button.onclick = () => visit(node, Boolean(current) && !dir);
    return h('li', {}, button);
  }));
  $('listNote').textContent = shown.length ? '' : query ? 'No name matches the filter.' : 'This folder is empty.';
  markCurrent();
}

function markCurrent() {
  for (const li of $('list').children) {
    const on = li.firstChild.node === current;
    if (on) li.firstChild.setAttribute('aria-current', 'true'); else li.firstChild.removeAttribute('aria-current');
  }
}

$('filter').oninput = drawList;
$('sort').value = settings.sort;
$('sort').onchange = () => { save('sort', $('sort').value); drawList(); };
$('list').onkeydown = event => {
  const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
  if (!step) return;
  const items = [...$('list').querySelectorAll('.item')];
  event.preventDefault();
  items[items.indexOf(document.activeElement) + step]?.focus();
};

/* ---------- Inspector ---------- */

const TABS = { preview: showPreview, details: showDetails, hex: showHex };
const HEAD = 1 << 20;
let tab = 'preview';
let job = 0;          // increases whenever the panel changes, so late results are dropped
let urls = [];
let fontFace = null;

function blobUrl(blob) {
  const url = URL.createObjectURL(blob);
  urls.push(url);
  return url;
}

for (const name of Object.keys(TABS)) {
  $(`tab-${name}`).onclick = () => { tab = name; renderPanel(); };
}
document.querySelector('.tabs').onkeydown = event => {
  const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
  if (!step) return;
  const names = Object.keys(TABS);
  tab = names[(names.indexOf(tab) + step + names.length) % names.length];
  renderPanel();
  $(`tab-${tab}`).focus();
};
$('backBtn').onclick = () => history.back();

async function renderInspector() {
  const node = current;
  $('inspBody').hidden = !node;
  $('pickNote').hidden = Boolean(node);
  document.title = node ? `${node.name} · FileView` : 'FileView';
  if (!node) { clearPanel(); return; }
  $('fileName').textContent = $('fileName').title = node.name;
  $('fileSub').textContent = '';
  const id = clearPanel();
  try {
    if (node.handle) node.file = await node.handle.getFile();
    const head = await readSlice(node.file, 0, HEAD);
    if (id !== job) return;
    const found = sniff(head);
    const text = found ? null : decodeText(head, node.file.size > HEAD);
    const named = kindByName(node.name, node.file.type);
    // Contents decide the type. SVG is text that is better seen as an image.
    const kind = found ? found.kind : text ? (extOf(node.name) === 'svg' ? 'image' : 'text') : named === 'text' || named === 'zip' ? 'binary' : named;
    Object.assign(node, { head, found, text, kind });
    $('fileSub').textContent = [fmtSize(node.file.size), typeLabel(node)].join(' · ');
    renderPanel();
  } catch (error) {
    if (id !== job) return;
    console.error(error);
    $('panel').append(h('p', { className: 'note' }, 'This file could not be read. It may have been moved, changed or protected. Open it again.'));
  }
}

const typeLabel = node => node.found?.label || (node.text ? (node.file.size ? 'Text' : 'Empty file') : node.file.type || 'Unknown binary data');

function clearPanel() {
  for (const url of urls) URL.revokeObjectURL(url);
  urls = [];
  if (fontFace) { document.fonts.delete(fontFace); fontFace = null; }
  $('panel').replaceChildren();
  $('panel').scrollTop = 0;
  return ++job;
}

function renderPanel() {
  const id = clearPanel();
  for (const name of Object.keys(TABS)) {
    $(`tab-${name}`).setAttribute('aria-selected', String(name === tab));
    $(`tab-${name}`).tabIndex = name === tab ? 0 : -1;
  }
  $('panel').setAttribute('aria-labelledby', `tab-${tab}`);
  if (!current?.head) return; // still being read; renderInspector comes back here
  Promise.resolve(TABS[tab](current, $('panel'), id)).catch(error => {
    if (id !== job) return;
    console.error(error);
    $('panel').replaceChildren(h('p', { className: 'note' }, `This could not be read: ${error.message}`));
  });
}

/* Preview */

function noPreview(panel, message) {
  panel.replaceChildren(h('p', { className: 'note' }, message),
    h('button', { type: 'button', className: 'btn solid', onclick: () => $('tab-hex').click() }, 'View bytes'));
}

async function showPreview(node, panel, id) {
  const { file, kind } = node;
  if (!file.size) { panel.append(h('p', { className: 'note' }, 'This file is empty.')); return; }
  const failed = () => { if (id === job) noPreview(panel, `This browser cannot show this ${kind} format.`); };

  if (kind === 'image') {
    const svg = extOf(node.name) === 'svg';
    const img = h('img', { alt: `Preview of ${node.name}`, onerror: failed });
    img.src = blobUrl(svg ? new Blob([file], { type: 'image/svg+xml' }) : file);
    panel.append(h('div', { className: 'media' }, img));
  } else if (kind === 'audio' || kind === 'video') {
    const player = h(kind, { controls: true, preload: 'metadata', onerror: failed });
    player.src = blobUrl(file);
    panel.append(h('div', { className: 'media' }, player));
  } else if (kind === 'pdf') {
    const url = blobUrl(new Blob([file], { type: 'application/pdf' }));
    if (navigator.pdfViewerEnabled) panel.append(h('iframe', { src: url, title: `Preview of ${node.name}` }));
    else panel.append(h('p', { className: 'note' }, 'This browser cannot show PDF files inside a page.'),
      h('a', { className: 'btn solid', href: url, target: '_blank' }, 'Open the PDF'));
  } else if (kind === 'font') {
    const face = new FontFace('filewv-preview', await file.arrayBuffer());
    try { await face.load(); } catch { failed(); return; }
    if (id !== job) return;
    document.fonts.add(fontFace = face);
    const view = h('div', { className: 'fontview' });
    for (const size of [48, 32, 24, 18, 14]) {
      const line = h('div', {}, size > 24 ? 'AaBbCcDdEe 0123456789' : 'The quick brown fox jumps over the lazy dog. 0123456789 #!@&');
      line.style.cssText = `font: ${size}px/1.3 filewv-preview`;
      view.append(h('small', {}, `${size} px`), line);
    }
    panel.append(view);
  } else if (kind === 'zip') {
    const entries = await readZip(file);
    if (id !== job) return;
    const LIMIT = 2000;
    panel.append(h('div', { className: 'bar' }, h('span', {}, `${entries.length.toLocaleString()} entries${entries.length > LIMIT ? `, first ${LIMIT} shown` : ''}`)),
      h('table', { className: 'entries' }, h('tbody', {}, ...entries.slice(0, LIMIT).map(e =>
        h('tr', {}, h('td', {}, e.name), h('td', {}, e.name.endsWith('/') ? 'folder' : fmtSize(e.size)))))));
  } else if (node.text) showText(node, panel);
  else noPreview(panel, `No preview for ${node.found ? node.found.label.replace(/^[A-Z](?=[a-z])/, c => c.toLowerCase()) : 'this type of file'}.`);
}

const C_LIKE = String.raw`\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)`;
const HASH = String.raw`(?<![\w$&"'])#[^\n]*`;
const COMMENTS = [
  ['js mjs cjs ts tsx jsx c h cc cpp hpp cs java kt go rs scss less php gradle glsl frag vert', C_LIKE],
  ['css', String.raw`\/\*[\s\S]*?(?:\*\/|$)`],
  ['py rb pl sh bash zsh fish ps1 toml yaml yml ini cfg conf env properties desktop service', HASH],
  ['sql lua', String.raw`--[^\n]*|\/\*[\s\S]*?(?:\*\/|$)`],
  ['xml html htm svg', String.raw`<!--[\s\S]*?(?:-->|$)`],
  ['json jsonl geojson webmanifest', '(?!)']
];
const KEYWORDS = String.raw`\b(?:abstract|as|async|await|bool|boolean|break|case|catch|char|class|const|continue|def|default|del|do|done|double|elif|else|end|enum|esac|except|export|extends|extern|false|False|fi|final|finally|float|fn|for|from|func|function|if|impl|implements|import|in|include|instanceof|int|interface|is|lambda|let|local|long|match|mod|mut|new|nil|None|not|null|or|and|package|pass|private|protected|public|pub|raise|return|self|short|signed|sizeof|static|struct|super|switch|then|this|throw|trait|true|True|try|type|typedef|typeof|undefined|union|unsigned|use|using|val|var|void|while|with|yield|SELECT|FROM|WHERE|INSERT|INTO|UPDATE|DELETE|CREATE|TABLE|JOIN|ON|ORDER|GROUP|BY|AND|OR|NOT|NULL|VALUES|SET)\b`;
const STRINGS = String.raw`"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|${'`'}(?:\\[\s\S]|[^${'`'}\\])*${'`'}`;
const escapeHtml = s => s.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);

function highlight(text, ext) {
  const comment = COMMENTS.find(([exts]) => exts.split(' ').includes(ext))?.[1];
  if (!comment) return escapeHtml(text);
  const markup = /^(xml|html?|svg)$/.test(ext);
  const words = markup ? String.raw`<\/?[\w:-]+|\/?>` : KEYWORDS;
  const strings = markup ? String.raw`(?<==)"[^"]*"|(?<==)'[^']*'` : STRINGS;
  const re = new RegExp(`(${comment})|(${strings})|(${words})|(${markup ? '(?!)' : String.raw`\b(?:0[xX][\da-fA-F]+|\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)\b`})`, 'g');
  let out = '', at = 0;
  for (const m of text.matchAll(re)) {
    const cls = m[1] !== undefined ? 'tc' : m[2] !== undefined ? 'ts' : m[3] !== undefined ? 'tk' : 'tn';
    // Tokens can span lines, and each line gets its own element.
    out += escapeHtml(text.slice(at, m.index)) + `<span class="${cls}">${escapeHtml(m[0]).replace(/\n/g, `</span>\n<span class="${cls}">`)}</span>`;
    at = m.index + m[0].length;
  }
  return out + escapeHtml(text.slice(at));
}

const TEXT_LIMIT = 1 << 19;
function showText(node, panel) {
  const text = node.text.text.replace(/\r\n?/g, '\n');
  const cut = text.length > TEXT_LIMIT || node.file.size > HEAD;
  const shown = text.slice(0, TEXT_LIMIT).replace(/\n$/, '');
  const lines = highlight(shown, extOf(node.name)).split('\n');
  const code = h('pre', { className: 'code' });
  code.classList.toggle('wrap', settings.wrap);
  code.style.setProperty('--gutter', String(lines.length).length);
  code.innerHTML = lines.map(l => `<span class="l">${l}</span>`).join('');
  const wrap = h('input', { type: 'checkbox', checked: settings.wrap });
  wrap.onchange = () => { save('wrap', wrap.checked); code.classList.toggle('wrap', wrap.checked); };
  panel.append(h('div', { className: 'bar' },
    h('span', {}, cut ? `First ${fmtSize(TEXT_LIMIT)} of ${fmtSize(node.file.size)}` : `${lines.length.toLocaleString()} ${lines.length === 1 ? 'line' : 'lines'}`),
    h('label', {}, wrap, 'Wrap lines')), code);
}

/* Details */

// A section holds rows, or a tree of nested values. Long lists start closed.
function section({ title, rows, tree, closed }) {
  const body = tree ? treeList(tree) : h('dl', {}, ...rows.map(([label, value, opt = {}]) => {
    const text = opt.href ? h('a', { href: opt.href, target: '_blank', rel: 'noreferrer', title: 'Open on OpenStreetMap' }, value) : value;
    return h('div', {}, h('dt', {}, label), h('dd', { className: opt.warn ? 'warn' : opt.mono ? 'mono' : '' }, text));
  }));
  if (!closed && !tree) return h('section', {}, h('h3', {}, title), body);
  return h('details', { className: 'more' }, h('summary', {}, title, rows ? h('small', {}, String(rows.length)) : ''), body);
}

const TREE_LIMIT = 500;
function treeList(value) {
  const entries = Object.entries(value);
  const list = h('ul', { className: 'tree' }, ...entries.slice(0, TREE_LIMIT).map(([key, v]) => {
    if (v === null || typeof v !== 'object') return h('li', {}, h('b', {}, key), h('span', {}, v === '' ? '(empty)' : String(v)));
    const n = Object.keys(v).length;
    const branch = h('details', {}, h('summary', {}, h('b', {}, key), h('small', {}, plural(n, Array.isArray(v) ? 'item' : 'field'))));
    branch.addEventListener('toggle', () => branch.append(treeList(v)), { once: true }); // built when first opened
    return h('li', {}, branch);
  }));
  if (entries.length > TREE_LIMIT) list.append(h('li', {}, `${(entries.length - TREE_LIMIT).toLocaleString()} more not shown`));
  return list;
}

// The size of a picture as this browser shows it.
function probeImage(node) {
  return new Promise(resolve => {
    const svg = extOf(node.name) === 'svg', img = new Image();
    const done = () => {
      const { naturalWidth: w, naturalHeight: t } = img;
      resolve(w ? [{ title: 'Image', rows: [['Dimensions', `${w} × ${t}${svg ? '' : ` (${(w * t / 1e6).toFixed(1)} MP)`}`]] }] : []);
    };
    img.onload = img.onerror = done;
    setTimeout(done, 5000);
    img.src = blobUrl(svg ? new Blob([node.file], { type: 'image/svg+xml' }) : node.file);
  });
}

async function readArchive(file) {
  const entries = await readZip(file), names = new Set(entries.map(e => e.name));
  const flavour = names.has('AndroidManifest.xml') ? 'Android app' : names.has('word/document.xml') ? 'Word document' : names.has('xl/workbook.xml') ? 'Excel workbook'
    : names.has('ppt/presentation.xml') ? 'PowerPoint presentation' : names.has('META-INF/container.xml') ? 'EPUB book' : names.has('META-INF/MANIFEST.MF') ? 'Java archive' : null;
  return [{ title: 'Archive', rows: [...(flavour ? [['Contains', flavour]] : []), ['Entries', entries.length.toLocaleString()],
    ['Unpacked size', fmtSize(entries.reduce((n, e) => n + e.size, 0))], ['Encrypted', entries.some(e => e.locked) ? 'Yes' : 'No']] }];
}

function readTextFacts({ file, text: { text, encoding } }) {
  const crlf = (text.match(/\r\n/g) || []).length, lf = (text.match(/\n/g) || []).length - crlf;
  const partial = file.size > HEAD ? ' in the first 1 MB' : '';
  return [{ title: 'Text', rows: [['Encoding', encoding],
    ['Lines', (crlf + lf + (/\n$/.test(text) ? 0 : 1)).toLocaleString() + partial],
    ['Words', (text.match(/\S+/g) || []).length.toLocaleString() + partial],
    ['Line endings', crlf && lf ? 'Mixed CRLF and LF' : crlf ? 'CRLF (Windows)' : lf ? 'LF (Unix)' : 'None']] }];
}

// JSON and XML as a tree that opens one level at a time.
async function readStructure(node) {
  const json = /^(json|geojson|webmanifest)$/.test(extOf(node.name)), xml = /^\s*<(\?xml|svg)/.test(node.text.text) || extOf(node.name) === 'xml';
  if ((!json && !xml) || node.file.size > 20 << 20) return [];
  const text = node.file.size > HEAD ? decodeText(await readSlice(node.file, 0, node.file.size), false).text : node.text.text;
  try {
    const value = json ? JSON.parse(text.replace(/^\ufeff/, '')) : xmlTree(text);
    return value && typeof value === 'object' ? [{ title: 'Structure', tree: value }] : [];
  } catch (error) {
    return [{ title: 'Structure', rows: [['Error', json ? `Not valid JSON: ${error.message}` : `${error.message}.`, { warn: true }]] }];
  }
}

// The readers that apply to a file, in the order their results are shown.
function readersFor(node) {
  const { file, head, kind, found, text } = node;
  if (!file.size) return [];
  if (kind === 'image' && found) return [() => probeImage(node), () => readImage(file, head), () => readMedia(file, false)];
  if (kind === 'audio' || kind === 'video') return [() => readMedia(file, true)];
  if (kind === 'font') return [() => readFont(file, head)];
  if (kind === 'pdf') return [() => readPdf(file, head)];
  if (kind === 'zip') return [() => readArchive(file)];
  if (found?.label === 'ELF executable') return [() => readElf(file, head)];
  if (text) return [...(kind === 'image' ? [() => probeImage(node)] : []), () => readTextFacts(node), () => readStructure(node)];
  return [];
}

const HASH_AUTO = 32 << 20, HASH_MAX = 512 << 20;

async function showDetails(node, panel, id) {
  const { file, found } = node;
  const ext = extOf(node.name);
  const mismatch = found && ext && !found.exts.split(' ').includes(ext);
  const rows = [
    ['Name', node.name],
    ...(pathOf(node) !== node.name ? [['Path', pathOf(node)]] : []),
    ['Size', file.size < 1024 ? fmtSize(file.size) : `${fmtSize(file.size)} (${file.size.toLocaleString()} bytes)`],
    ['Modified', new Date(file.lastModified).toLocaleString()],
    ['Contents', typeLabel(node)],
    ['MIME type', file.type || 'Not known to the browser'],
    ...(mismatch ? [['Check', `The name ends in .${ext}, but the contents are a ${found.label}.`, { warn: true }]] : [])
  ];
  const view = h('div', { className: 'details' }, section({ title: 'File', rows }));
  const busy = h('p', { className: 'busy' }, 'Reading metadata…');
  panel.append(view);
  view.append(busy);
  for (const read of readersFor(node)) {
    let sections;
    try { sections = await read(); }
    catch (error) {
      console.warn('Metadata:', error);
      sections = [{ title: 'Metadata', rows: [['Error', 'Part of the metadata is damaged or in an unknown layout.', { warn: true }]] }];
    }
    if (id !== job) return;
    busy.before(...sections.filter(s => s.tree || s.rows.length).map(section));
  }
  busy.remove();

  if (!crypto.subtle || file.size > HASH_MAX) return;
  const hash = async () => {
    const data = await file.arrayBuffer();
    const sums = await Promise.all(['SHA-256', 'SHA-1'].map(async name => {
      const sum = new Uint8Array(await crypto.subtle.digest(name, data));
      return [name, Array.from(sum, b => b.toString(16).padStart(2, '0')).join(''), { mono: true }];
    }));
    if (id === job) view.append(section({ title: 'Checksums', rows: sums }));
  };
  if (file.size <= HASH_AUTO) await hash();
  else {
    const button = h('button', { type: 'button', className: 'btn solid' }, 'Calculate checksums');
    button.style.marginTop = '16px';
    button.onclick = () => { button.disabled = true; button.textContent = 'Calculating…'; hash().then(() => button.remove(), () => { button.textContent = 'Could not read the file'; }); };
    view.append(button);
  }
}

/* Hex: one page at a time, so any file size works */

const HEX_PAGE = 16384;
async function showHex(node, panel, id) {
  const { size } = node.file;
  if (!size) { panel.append(h('p', { className: 'note' }, 'This file is empty.')); return; }
  const input = h('input', { type: 'text', autocomplete: 'off', spellcheck: false, ariaLabel: 'Go to offset', title: 'Go to offset, in hexadecimal' });
  const nav = (label, name) => h('button', { type: 'button', className: 'btn icon', ariaLabel: label, title: label }, icon(name));
  const prev = nav('Previous 16 KB', 'prev'), next = nav('Next 16 KB', 'next');
  const form = h('form', {}, 'Offset', input);
  const info = h('span', {});
  const dump = h('pre', { className: 'hexdump' });
  panel.append(h('div', { className: 'bar hexnav' }, form, prev, next, info), dump);
  const per = panel.clientWidth < 620 ? 8 : 16;
  const digits = Math.max(4, (size - 1).toString(16).length);
  dump.style.fontSize = `${Math.min(13, Math.floor((panel.clientWidth - 40) / ((digits + 4 + per * 4) * 0.61) * 10) / 10)}px`;
  let at = 0;

  const go = async offset => {
    at = offset - offset % per;
    const bytes = await readSlice(node.file, at, at + HEX_PAGE);
    if (id !== job) return;
    let html = '';
    for (let i = 0; i < bytes.length; i += per) {
      const row = bytes.subarray(i, i + per);
      const hex = Array.from(row, b => b.toString(16).toUpperCase().padStart(2, '0')).join(' ').padEnd(per * 3 - 1);
      const chars = escapeHtml(Array.from(row, b => b > 31 && b < 127 ? String.fromCharCode(b) : '.').join(''));
      html += `<span class="o">${(at + i).toString(16).toUpperCase().padStart(digits, '0')}</span>  ${hex}  <span class="a">${chars}</span>\n`;
    }
    dump.innerHTML = html;
    panel.scrollTop = 0;
    input.value = '0x' + at.toString(16).toUpperCase();
    prev.disabled = at === 0;
    next.disabled = at + HEX_PAGE >= size;
    info.textContent = `${fmtSize(size)} in total`;
  };
  prev.onclick = () => go(Math.max(0, at - HEX_PAGE));
  next.onclick = () => go(at + HEX_PAGE);
  form.onsubmit = event => {
    event.preventDefault();
    const text = input.value.trim().replace(/^0x/i, '');
    const offset = /^[\da-f]+$/i.test(text) ? parseInt(text, 16) : NaN;
    if (offset < size) go(offset);
    else toast(Number.isNaN(offset) ? 'Enter a hexadecimal offset such as 0x1F0.' : `The last offset is 0x${(size - 1).toString(16).toUpperCase()}.`);
  };
  await go(0);
}

/* ---------- Opening ---------- */

const pickFiles = () => $('filesInput').click();
async function pickFolder() {
  if (!window.showDirectoryPicker) { $('folderInput').click(); return; }
  try {
    const handle = await window.showDirectoryPicker();
    openRoot(makeNode(handle.name, { handle }));
  } catch (error) {
    if (error.name !== 'AbortError') toast('Could not open that folder.');
  }
}
$('openFiles').onclick = $('openFilesBig').onclick = pickFiles;
$('openFolder').onclick = $('openFolderBig').onclick = pickFolder;
$('filesInput').onchange = event => { openFileList([...event.target.files]); event.target.value = ''; };
$('folderInput').onchange = event => {
  const files = [...event.target.files];
  event.target.value = '';
  if (!files.length) { toast('That folder has no files.'); return; }
  const top = makeNode(files[0].webkitRelativePath.split('/')[0] || 'Folder', { children: [] });
  for (const file of files) addPath(top, file.webkitRelativePath.split('/').slice(1), file);
  openRoot(top);
};
addEventListener('keydown', event => {
  if ((event.ctrlKey || event.metaKey) && event.key === 'o' && !$('menu').open) { event.preventDefault(); pickFiles(); }
});

// Reads a dropped folder entry, including everything below it.
async function entryNode(entry, parent) {
  if (entry.isFile) return makeNode(entry.name, { parent, file: await new Promise((ok, no) => entry.file(ok, no)) });
  const node = makeNode(entry.name, { parent, children: [] });
  const reader = entry.createReader();
  for (;;) { // each call returns only part of the folder
    const batch = await new Promise((ok, no) => reader.readEntries(ok, no));
    if (!batch.length) return node;
    node.children.push(...await Promise.all(batch.map(e => entryNode(e, node))));
  }
}

let dragDepth = 0;
const hasFiles = event => event.dataTransfer?.types.includes('Files');
const endDrag = () => { dragDepth = 0; $('drop').hidden = true; };
addEventListener('dragenter', event => { if (hasFiles(event)) { dragDepth++; $('drop').hidden = false; } });
addEventListener('dragleave', event => { if (hasFiles(event) && --dragDepth <= 0) endDrag(); });
addEventListener('dragover', event => { if (hasFiles(event)) event.preventDefault(); });
addEventListener('drop', async event => {
  if (!hasFiles(event)) return;
  event.preventDefault();
  endDrag();
  $('menu').close();
  const files = [...event.dataTransfer.files];
  const entries = [...event.dataTransfer.items].map(i => i.webkitGetAsEntry?.()).filter(Boolean);
  if (!entries.some(e => e.isDirectory)) { openFileList(files); return; }
  try {
    if (entries.length === 1) { openRoot(await entryNode(entries[0], null)); return; }
    const top = makeNode('Files', { children: [] });
    top.children = await Promise.all(entries.map(e => entryNode(e, top)));
    openRoot(top);
  } catch (error) {
    console.error(error);
    toast('Could not read everything that was dropped.');
  }
});

async function openShared() {
  history.replaceState(null, '', location.pathname);
  const cache = await caches.open('filewv-shared');
  const files = await Promise.all((await cache.keys()).map(async key => {
    const response = await cache.match(key);
    const get = name => response.headers.get(name);
    return new File([await response.blob()], decodeURIComponent(get('x-name')), { type: get('content-type'), lastModified: Number(get('x-modified')) });
  }));
  await caches.delete('filewv-shared');
  if (files.length) openFileList(files); else toast('Nothing was shared.');
}

/* ---------- Menu: share, install, update ---------- */

const menu = $('menu');
$('menuBtn').onclick = () => menu.showModal();
$('menuClose').onclick = () => menu.close();
menu.addEventListener('click', event => {
  if (event.target !== menu) return;
  const r = menu.getBoundingClientRect();
  if (event.clientY < r.top || event.clientY > r.bottom || event.clientX < r.left || event.clientX > r.right) menu.close();
});

$('shareBtn').onclick = async () => {
  const url = new URL('./', location.href).href;
  if (navigator.share) {
    try { await navigator.share({ title: 'FileView', text: 'Preview and inspect files in the browser', url }); menu.close(); return; }
    catch (error) { if (error.name === 'AbortError') return; }
  }
  menu.close();
  try { await navigator.clipboard.writeText(url); toast('App link copied'); }
  catch { prompt('Copy the app link:', url); }
};

let installPrompt = null;
const standalone = matchMedia('(display-mode: standalone)');
const syncInstall = () => { $('installBtn').hidden = standalone.matches || navigator.standalone === true; };
standalone.addEventListener('change', syncInstall);
syncInstall();

addEventListener('beforeinstallprompt', event => { event.preventDefault(); installPrompt = event; });
addEventListener('appinstalled', () => {
  installPrompt = null;
  $('installBtn').hidden = true;
  toast('FileView installed');
});
$('installBtn').onclick = async () => {
  if (installPrompt) {
    const pending = installPrompt;
    installPrompt = null; // a prompt can be used only once
    menu.close();
    await pending.prompt();
    return;
  }
  // Safari and Firefox have no install prompt, and Chrome withholds it once the app is installed.
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  $('installHint').textContent = ios
    ? 'Tap Share, then Add to Home Screen.'
    : 'This browser offers no install prompt here. Look for Install or Add to Home screen in its own menu. If FileView is already installed, open it from your apps.';
};

const CACHE_PREFIX = 'filewv-static-';
const APP_FILES = ['./', 'style.css', 'tables.js', 'meta.js', 'main.js', 'vendor/mediainfo.min.js', 'vendor/MediaInfoModule.wasm', 'vendor/pdf-lib.min.js', 'site.webmanifest', 'icon.svg', 'icon-180.png', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png'];

// Download everything before touching the cache, so a failed update leaves the offline copy intact.
$('updateBtn').onclick = async () => {
  const button = $('updateBtn'), hint = $('updateHint');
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
};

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
      toast('A new version is ready.', { label: 'Reload', run: async () => { await activateWaiting(reg); location.reload(); } });
    };
    offer();
    reg.addEventListener('updatefound', () => {
      reg.installing?.addEventListener('statechange', () => setTimeout(offer));
    });
  }).catch(error => console.error('Service worker registration failed:', error));
}

/* ---------- Start ---------- */

applyTheme();
if (new URLSearchParams(location.search).has('shared')) openShared().catch(() => toast('Could not read the shared files.'));
window.launchQueue?.setConsumer(async params => {
  if (!params.files?.length) return;
  try { openFileList(await Promise.all(params.files.map(f => f.getFile()))); } catch { toast('Could not open that file.'); }
});
