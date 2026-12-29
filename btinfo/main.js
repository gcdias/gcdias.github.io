'use strict';

const $ = id => document.getElementById(id);
const SETTINGS_KEY = 'btinfo-settings';
const BASE_UUID = '-0000-1000-8000-00805f9b34fb';
const STALE_MS = 15000;
const CONNECT_TIMEOUT = 20000;
// Services that are read on connect; anything else could trigger a pairing prompt, so it waits for a tap.
const AUTO_READ = [0x1800, 0x180a, 0x180f];

const bt = navigator.bluetooth;
// Desktop Linux exposes requestLEScan, but its prompt never lists a device, so use the chooser there.
const isLinux = (navigator.userAgentData?.platform || navigator.platform) === 'Linux'
  || (!navigator.userAgentData && /X11; Linux/.test(navigator.userAgent));
const canScan = !isLinux && typeof bt?.requestLEScan === 'function';
const canWatch = typeof window.BluetoothDevice?.prototype.watchAdvertisements === 'function';

const entries = new Map(); // device.id -> entry
let settings = loadSettings();
let scan = null;
let selected = null;
let installPrompt = null;
let toastTimer;
let renderTimer = null;
let pointerDown = false;

/* ---------- helpers ---------- */

function loadSettings() {
  const defaults = { sort: 'signal', show: 'all', showText: '', services: '' };
  try {
    // "named" was a checkbox before "show" replaced it
    const { named, ...saved } = JSON.parse(localStorage.getItem(SETTINGS_KEY)) || {};
    return { ...defaults, ...(named && { show: 'named' }), ...saved };
  } catch { return defaults; }
}

function saveSettings() {
  try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch { /* private mode */ }
}

function toast(message, duration = 3500) {
  const box = $('toast');
  box.textContent = message;
  // Modal dialogs are in the top layer, so the toast has to live inside the open one.
  (document.querySelector('dialog[open]') || document.body).append(box);
  box.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => box.classList.remove('on'), duration);
}

// Device names and values are untrusted, so all text goes through textContent.
function h(tag, className, ...children) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.append(...children.filter(child => child != null));
  return node;
}

const hex = (value, width = 2) => value.toString(16).toUpperCase().padStart(width, '0');
const bytesOf = view => new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
const hexBytes = view => [...bytesOf(view)].map(byte => hex(byte)).join(' ');
const toMac = bytes => [...bytes].map(byte => hex(byte)).join(':');

function shortId(uuid) {
  return uuid.startsWith('0000') && uuid.endsWith(BASE_UUID) ? parseInt(uuid.slice(4, 8), 16) : null;
}
function shortUuid(uuid) {
  const id = shortId(uuid);
  return id === null ? uuid : `0x${hex(id, 4)}`;
}
const serviceName = uuid => SERVICES[shortId(uuid)] || LONG_SERVICES[uuid] || null;

function parseServiceList(text) {
  const valid = [];
  const invalid = [];
  for (const item of text.toLowerCase().split(/[\s,]+/).filter(Boolean)) {
    if (/^(0x)?[0-9a-f]{4}$/.test(item)) valid.push(parseInt(item.replace('0x', ''), 16));
    else if (/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(item)) valid.push(item);
    else invalid.push(item);
  }
  return { valid, invalid };
}

function optionalServices() {
  return [...new Set([
    ...Object.keys(SERVICES).map(Number),
    ...Object.keys(LONG_SERVICES),
    ...parseServiceList(settings.services).valid,
  ])];
}

/* ---------- MAC recovery ---------- */
// Web Bluetooth never exposes the address. Some devices publish it themselves.

function macFromServiceData(uuid, view) {
  const bytes = bytesOf(view);
  const id = shortId(uuid);
  // MiBeacon: frame control bit 4 means that the address follows the 5-byte header
  if (id === 0xfe95 && bytes.length >= 11 && bytes[0] & 0x10) return toMac(bytes.slice(5, 11).reverse());
  // ATC / pvvx thermometer firmware
  if (id === 0x181a && bytes.length >= 13) {
    const forward = toMac(bytes.slice(0, 6));
    const reversed = toMac(bytes.slice(0, 6).reverse());
    return [forward, reversed].find(mac => mac.startsWith('A4:C1:38')) || null;
  }
  return null;
}

function macFromSystemId(view) {
  const bytes = bytesOf(view);
  if (bytes.length !== 8) return null;
  const [c, d] = [bytes[3], bytes[4]];
  const outer = [...bytes.slice(0, 3), ...bytes.slice(5)];
  if (outer.every(byte => byte === 0) || outer.every(byte => byte === 0xff)) return null;
  if (c === 0xff && d === 0xfe) return toMac(outer);
  if ((c === 0xfe && d === 0xff) || (c === 0 && d === 0)) return toMac(outer.reverse());
  return null;
}

/* ---------- device model ---------- */

function entryFor(device) {
  let entry = entries.get(device.id);
  if (!entry) {
    entry = {
      id: device.id, device, name: '', granted: false, rssi: null, smooth: null, txPower: null,
      appearance: null, uuids: new Set(), manufacturer: new Map(), serviceData: new Map(),
      mac: null, macSource: '', seen: null, count: 0, gatt: null, state: 'idle', error: '', row: null,
    };
    entries.set(device.id, entry);
  }
  if (device.name) entry.name = device.name;
  return entry;
}

function onAdvertisement(event) {
  const entry = entryFor(event.device);
  if (event.name) entry.name = event.name;
  if (Number.isFinite(event.rssi) && event.rssi !== 127) { // 127 means "not available"
    entry.rssi = event.rssi;
    entry.smooth = entry.smooth === null ? event.rssi : entry.smooth * 0.7 + event.rssi * 0.3;
  }
  if (event.txPower != null) entry.txPower = event.txPower;
  if (event.appearance != null) entry.appearance = event.appearance;
  for (const uuid of event.uuids || []) entry.uuids.add(uuid);
  event.manufacturerData?.forEach((view, id) => entry.manufacturer.set(id, view));
  event.serviceData?.forEach((view, uuid) => {
    entry.serviceData.set(uuid, view);
    const mac = macFromServiceData(uuid, view);
    if (mac) Object.assign(entry, { mac, macSource: 'broadcast by the device' });
  });
  entry.seen = Date.now();
  entry.count++;
  scheduleRender();
}

function vendorOf(entry) {
  const id = entry.manufacturer.keys().next().value;
  return id === undefined ? null : COMPANIES[id] || `Company 0x${hex(id, 4)}`;
}

function protocolsOf(entry) {
  const names = new Set();
  const uuids = [...entry.uuids, ...entry.serviceData.keys(), ...(entry.gatt || []).map(service => service.uuid)];
  for (const uuid of uuids) names.add(serviceName(uuid) || (shortId(uuid) === null ? 'Custom service' : shortUuid(uuid)));
  const apple = entry.manufacturer.get(0x004c);
  if (apple?.byteLength && APPLE_TYPES[apple.getUint8(0)]) names.add(APPLE_TYPES[apple.getUint8(0)]);
  const microsoft = entry.manufacturer.get(0x0006);
  if (microsoft?.byteLength && microsoft.getUint8(0) === 3) names.add('Swift Pair');
  return [...names];
}

function signalLevel(rssi) {
  if (rssi === null) return { bars: 0, label: 'Unknown' };
  if (rssi >= -55) return { bars: 4, label: 'Excellent' };
  if (rssi >= -67) return { bars: 3, label: 'Good' };
  if (rssi >= -80) return { bars: 2, label: 'Fair' };
  return { bars: 1, label: 'Weak' };
}

function ago(time) {
  if (!time) return 'Not seen advertising';
  const seconds = Math.round((Date.now() - time) / 1000);
  if (seconds < 2) return 'Now';
  return seconds < 60 ? `${seconds} s ago` : `${Math.floor(seconds / 60)} min ago`;
}

/* ---------- list ---------- */

function scheduleRender() {
  renderTimer ??= setTimeout(() => { renderTimer = null; render(); }, 400);
}

function createRow(entry) {
  const row = h('button', 'device');
  row.type = 'button';
  const bars = h('span', 'bars', h('i'), h('i'), h('i'), h('i'));
  row.parts = {
    bars, rssi: h('small'), name: h('strong'), sub: h('small', 'sub'), tags: h('span', 'tags'), tagKey: null,
  };
  row.append(h('span', 'signal', bars, row.parts.rssi), h('span', 'info', row.parts.name, row.parts.sub, row.parts.tags));
  row.addEventListener('click', () => openDetails(entry));
  return row;
}

function updateRow(entry) {
  const { parts } = entry.row ??= createRow(entry);
  parts.bars.dataset.level = signalLevel(entry.rssi).bars;
  parts.rssi.textContent = entry.rssi === null ? '— dBm' : `${entry.rssi} dBm`;
  parts.name.textContent = entry.name || 'Unnamed device';
  parts.name.classList.toggle('unnamed', !entry.name);
  parts.sub.textContent = [entry.mac || 'MAC hidden', vendorOf(entry), entry.seen && ago(entry.seen)].filter(Boolean).join(' · ');
  entry.row.classList.toggle('stale', !!entry.seen && Date.now() - entry.seen > STALE_MS);
  const names = protocolsOf(entry);
  const key = names.join('|');
  if (key !== parts.tagKey) {
    parts.tagKey = key;
    const shown = names.slice(0, 4).map(name => h('span', 'tag', name));
    if (names.length > 4) shown.push(h('span', 'tag', `+${names.length - 4}`));
    parts.tags.replaceChildren(...shown);
  }
}

const SORTS = {
  // 5 dB steps keep rows from swapping places on every packet
  signal: (a, b) => Math.round((b.smooth ?? -200) / 5) - Math.round((a.smooth ?? -200) / 5),
  name: (a, b) => !a.name - !b.name || a.name.localeCompare(b.name),
  found: () => 0,
};

const matchesText = (entry, query) => !query
  || [entry.name, entry.mac, vendorOf(entry), ...protocolsOf(entry)].join(' ').toLowerCase().includes(query);

const SHOW = {
  all: () => true,
  named: entry => !!entry.name,
  unknown: entry => !entry.name,
  text: entry => matchesText(entry, settings.showText.trim().toLowerCase()),
};

function render() {
  const query = $('search').value.trim().toLowerCase();
  const shown = SHOW[settings.show] || SHOW.all;
  const visible = [...entries.values()].filter(entry => shown(entry) && matchesText(entry, query))
    .sort(SORTS[settings.sort] || SORTS.signal);

  visible.forEach(updateRow);
  const list = $('list');
  const rows = visible.map(entry => entry.row);
  // Moving a row between pointerdown and pointerup would swallow the tap
  if (!pointerDown && (rows.length !== list.children.length || rows.some((row, i) => list.children[i] !== row))) {
    const focused = document.activeElement;
    list.replaceChildren(...rows);
    if (rows.includes(focused)) focused.focus({ preventScroll: true });
  }
  $('empty').hidden = visible.length > 0;
  $('emptyText').textContent = entries.size ? 'No device matches the filter.'
    : scan?.active ? 'Listening for devices…'
      : canScan ? 'Start a scan to list nearby devices.' : 'Choose a nearby device to inspect it.';
  $('count').textContent = visible.length === entries.size ? `${entries.size}` : `${visible.length}/${entries.size}`;
  if (selected && $('details').open) renderSummary();
}

/* ---------- scanning ---------- */

function updateScanUI() {
  const active = !!scan?.active;
  $('status').dataset.state = active ? 'scanning' : 'idle';
  $('statusText').textContent = active ? 'Scanning' : 'Idle';
  $('scanLabel').textContent = !canScan ? 'Choose a device' : active ? 'Stop scan' : 'Scan nearby';
  $('scanBtn').classList.toggle('active', active);
  $('scanBtn').disabled = !bt;
  $('pickBtn').hidden = !canScan;
  render();
}

function explain(error) {
  if (error.name === 'NotFoundError') return 'No device was chosen.';
  if (error.name === 'NotAllowedError') return 'Bluetooth permission was denied.';
  if (/cancell?ed the permission prompt/i.test(error.message)) return 'Scan canceled. Choose Allow in the prompt to list devices.';
  return error.message || 'Bluetooth request failed.';
}

async function toggleScan() {
  if (!canScan) return pickDevice();
  if (scan?.active) {
    scan.stop();
    scan = null;
    return updateScanUI();
  }
  $('scanBtn').disabled = true;
  try {
    scan = await bt.requestLEScan({ acceptAllAdvertisements: true, keepRepeatedDevices: true });
  } catch (error) {
    toast(explain(error));
  }
  updateScanUI();
}

async function watch(entry) {
  if (!canWatch || entry.device.watchingAdvertisements) return;
  entry.device.addEventListener('advertisementreceived', onDeviceAdvertisement);
  try { await entry.device.watchAdvertisements(); } catch (error) { console.warn('watchAdvertisements', error); }
}

function onDeviceAdvertisement(event) {
  event.stopPropagation(); // it bubbles to navigator.bluetooth, which would count it twice
  onAdvertisement(event);
}

// Must be called directly from a user gesture
async function pickDevice(name) {
  try {
    const services = optionalServices();
    const device = await bt.requestDevice(name
      ? { filters: [{ name }], optionalServices: services }
      : { acceptAllDevices: true, optionalServices: services });
    const entry = entryFor(device);
    entry.device = device; // the chooser's object is the one that may connect
    entry.granted = true;
    watch(entry);
    render();
    return entry;
  } catch (error) {
    toast(explain(error));
    return null;
  }
}

/* ---------- details ---------- */

function openDetails(entry) {
  selected = entry;
  renderSummary();
  renderGatt();
  $('details').showModal();
}

function field(label, value, note) {
  return h('div', 'field', h('dt', '', label), h('dd', '', value, note ? h('small', '', note) : null));
}

function renderSummary() {
  const entry = selected;
  $('detailsTitle').textContent = entry.name || 'Unnamed device';
  const level = signalLevel(entry.rssi);
  const rows = [
    field('Signal', entry.rssi === null ? '—' : `${entry.rssi} dBm · ${level.label}`,
      entry.rssi === null ? 'Needs advertisement scanning, see Help' : null),
    field('MAC', entry.mac || 'Hidden by the browser', entry.mac ? entry.macSource : 'Shown only if the device publishes it'),
    field('Browser ID', entry.id),
  ];
  if (entry.appearance !== null) rows.push(field('Type', APPEARANCES[entry.appearance >> 6] || `Appearance 0x${hex(entry.appearance, 4)}`));
  if (entry.txPower !== null) rows.push(field('Tx power', `${entry.txPower} dBm`));
  rows.push(field('Last seen', ago(entry.seen), entry.count ? `${entry.count} packets` : null));
  entry.manufacturer.forEach((view, id) =>
    rows.push(field(COMPANIES[id] || `Company 0x${hex(id, 4)}`, hexBytes(view) || '(empty)', 'Manufacturer data')));
  entry.serviceData.forEach((view, uuid) =>
    rows.push(field(serviceName(uuid) || shortUuid(uuid), hexBytes(view) || '(empty)', 'Service data')));
  $('summary').replaceChildren(...rows);

  const names = protocolsOf(entry);
  $('protocols').replaceChildren(...(names.length ? names.map(name => h('span', 'tag', name))
    : [h('small', 'muted', 'None advertised. Connect to list its services.')]));
}

function renderGatt() {
  const entry = selected;
  const button = $('inspectBtn');
  button.disabled = entry.state === 'connecting';
  $('inspectLabel').textContent = { connecting: 'Connecting…', connected: 'Disconnect' }[entry.state] || 'Connect and read services';
  const box = $('gatt');
  if (entry.error) return box.replaceChildren(h('p', 'empty-state', entry.error));
  if (!entry.gatt) return box.replaceChildren();
  if (!entry.gatt.length) {
    return box.replaceChildren(h('p', 'empty-state', 'No accessible services. Add custom UUIDs in Settings, then choose the device again.'));
  }
  box.replaceChildren(...entry.gatt.map(service => h('section', 'service',
    h('header', '', h('strong', '', serviceName(service.uuid) || 'Custom service'), h('code', '', shortUuid(service.uuid))),
    ...service.characteristics.map(item => characteristicRow(entry, item)))));
}

function characteristicRow(entry, item) {
  const row = h('div', 'char',
    h('div', 'char-head', h('span', '', CHARACTERISTICS[shortId(item.uuid)] || 'Custom characteristic'), h('code', '', shortUuid(item.uuid))),
    h('div', 'char-props', ...item.props.map(prop => h('span', 'prop', prop))));
  if (item.value) row.append(h('output', '', item.value));
  if (item.props.includes('read') && entry.state === 'connected') {
    const read = h('button', 'read-btn', item.value ? 'Read again' : 'Read');
    read.type = 'button';
    read.addEventListener('click', async () => {
      read.disabled = true;
      await readCharacteristic(entry, item);
      if (selected === entry) { renderGatt(); renderSummary(); }
    });
    row.querySelector('.char-props').append(read);
  }
  return row;
}

const PROPS = {
  broadcast: 'broadcast', read: 'read', writeWithoutResponse: 'write no response', write: 'write',
  notify: 'notify', indicate: 'indicate', authenticatedSignedWrites: 'signed write',
};

function decode(uuid, view) {
  const id = shortId(uuid);
  const size = view.byteLength;
  if (!size) return '(empty)';
  if (id === 0x2a19) return `${view.getUint8(0)} %`;
  if (id === 0x2a07) return `${view.getInt8(0)} dBm`;
  if (id === 0x2a01 && size >= 2) {
    const value = view.getUint16(0, true);
    return APPEARANCES[value >> 6] || `0x${hex(value, 4)}`;
  }
  if (id === 0x2a6e && size >= 2) return `${(view.getInt16(0, true) / 100).toFixed(2)} °C`;
  if (id === 0x2a6f && size >= 2) return `${(view.getUint16(0, true) / 100).toFixed(2)} %`;
  if (id === 0x2a50 && size >= 7) {
    return `Vendor 0x${hex(view.getUint16(1, true), 4)}, product 0x${hex(view.getUint16(3, true), 4)}, version 0x${hex(view.getUint16(5, true), 4)}`;
  }
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(view).replace(/\0+$/, '');
    if (text && !/[\p{Cc}\p{Cf}]/u.test(text)) return id >= 0x2a00 && id <= 0x2a29 ? text : `“${text}”  ${hexBytes(view)}`;
  } catch { /* binary value */ }
  return hexBytes(view);
}

async function readCharacteristic(entry, item) {
  try {
    const view = await item.characteristic.readValue();
    item.value = decode(item.uuid, view);
    if (shortId(item.uuid) === 0x2a23) {
      const mac = macFromSystemId(view);
      if (mac && !entry.mac) Object.assign(entry, { mac, macSource: 'derived from System ID, may be approximate' });
    }
  } catch (error) {
    item.value = `Could not read: ${error.message}`;
  }
}

function withTimeout(promise, ms, message) {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(message)), ms); }),
  ]).finally(() => clearTimeout(timer));
}

function onDisconnected(event) {
  const entry = entries.get(event.target.id);
  if (!entry || entry.state !== 'connected') return;
  entry.state = 'idle';
  if (selected === entry && $('details').open) { renderGatt(); toast('Device disconnected'); }
}

async function toggleInspect() {
  let entry = selected;
  if (entry.state === 'connected') {
    entry.state = 'idle';
    entry.device.gatt.disconnect();
    return renderGatt();
  }
  if (!entry.granted) {
    // A scan result alone gives no right to connect; the browser wants an explicit choice.
    entry = await pickDevice(entry.name);
    if (!entry || !$('details').open) return;
    selected = entry;
  }
  const { device } = entry;
  const update = () => { if (selected === entry && $('details').open) { renderSummary(); renderGatt(); } };
  Object.assign(entry, { state: 'connecting', error: '', gatt: null });
  update();
  try {
    if (!device.gatt) throw new Error('This device does not offer a GATT server.');
    device.addEventListener('gattserverdisconnected', onDisconnected);
    const server = await withTimeout(device.gatt.connect(), CONNECT_TIMEOUT, 'Connection timed out. Move closer and try again.');
    const services = await server.getPrimaryServices().catch(error => {
      if (error.name === 'NotFoundError') return [];
      throw error;
    });
    const gatt = [];
    for (const service of services) {
      const found = await service.getCharacteristics().catch(error => {
        if (!server.connected) throw error;
        return []; // empty or blocked service
      });
      gatt.push({
        uuid: service.uuid,
        characteristics: found.map(characteristic => ({
          characteristic, uuid: characteristic.uuid, value: '',
          props: Object.keys(PROPS).filter(key => characteristic.properties[key]).map(key => PROPS[key]),
        })),
      });
    }
    if (!server.connected) throw new Error('The device disconnected.');
    entry.gatt = gatt;
    entry.state = 'connected';
    update();
    for (const service of gatt.filter(item => AUTO_READ.includes(shortId(item.uuid)))) {
      for (const item of service.characteristics) {
        if (entry.state !== 'connected') break;
        if (item.props.includes('read')) await readCharacteristic(entry, item);
      }
    }
  } catch (error) {
    entry.state = 'idle';
    entry.error = explain(error);
    device.gatt?.disconnect();
  }
  // The sheet may have been closed while connecting
  if (selected !== entry && entry.state === 'connected') {
    entry.state = 'idle';
    device.gatt.disconnect();
  }
  update();
  render();
}

/* ---------- wiring ---------- */

$('scanBtn').addEventListener('click', toggleScan);
$('pickBtn').addEventListener('click', () => pickDevice());
$('inspectBtn').addEventListener('click', toggleInspect);
$('search').addEventListener('input', render);
$('list').addEventListener('pointerdown', () => { pointerDown = true; });
for (const type of ['pointerup', 'pointercancel']) {
  window.addEventListener(type, () => setTimeout(() => { pointerDown = false; }));
}

$('details').addEventListener('close', () => {
  const entry = selected;
  selected = null;
  if (entry?.state === 'connected') {
    entry.state = 'idle';
    entry.device.gatt.disconnect();
  }
});
for (const dialog of document.querySelectorAll('dialog')) {
  dialog.querySelector('.close').addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
}

$('menuBtn').addEventListener('click', () => $('menu').showModal());
$('sort').value = settings.sort;
$('sort').addEventListener('change', () => { settings.sort = $('sort').value; saveSettings(); render(); });
$('show').value = settings.show;
$('showText').value = settings.showText;
$('showText').hidden = settings.show !== 'text';
$('show').addEventListener('change', () => {
  settings.show = $('show').value;
  $('showText').hidden = settings.show !== 'text';
  saveSettings();
  render();
});
$('showText').addEventListener('input', () => { settings.showText = $('showText').value; saveSettings(); render(); });
$('services').value = settings.services;
$('services').addEventListener('change', () => {
  settings.services = $('services').value;
  saveSettings();
  const { invalid } = parseServiceList(settings.services);
  if (invalid.length) toast(`Ignored invalid UUID: ${invalid.join(', ')}`);
});
$('clearBtn').addEventListener('click', () => {
  entries.clear();
  render();
  $('menu').close();
});

$('installBtn').addEventListener('click', async () => {
  if (!installPrompt) return toast('Use your browser menu to install BTInfo.');
  installPrompt.prompt();
  await installPrompt.userChoice;
  installPrompt = null;
});
window.addEventListener('beforeinstallprompt', event => { event.preventDefault(); installPrompt = event; });

// Refreshes "last seen", and notices when the browser ends the scan (it does so for hidden pages)
let wasScanning = false;
setInterval(() => {
  const active = !!scan?.active;
  if (active !== wasScanning) { wasScanning = active; updateScanUI(); } else if (entries.size && !document.hidden) render();
}, 1000);

$('noticeText').textContent = !bt
  ? 'This browser has no Web Bluetooth. Use Chrome or Edge on Android or a computer.'
  : isLinux ? 'Browsers on Linux do not support live scanning, so devices are added one at a time.'
    : 'Live scanning is off in this browser, so devices are added one at a time.';
$('notice').hidden = canScan;
$('noticeBtn').addEventListener('click', () => $('menu').showModal());

if (canScan) bt.addEventListener('advertisementreceived', onAdvertisement);
bt?.getAvailability?.().then(available => { if (!available) toast('Bluetooth is off or not available.'); });
// Devices chosen in earlier visits, where the browser remembers them
bt?.getDevices?.().then(devices => {
  for (const device of devices) {
    const entry = entryFor(device);
    entry.granted = true;
    watch(entry);
  }
  render();
}).catch(console.warn);
updateScanUI();

const CACHE_PREFIX = 'btinfo-static-';
const APP_FILES = ['./', 'style.css', 'data.js', 'main.js', 'site.webmanifest', 'icon.svg', 'icon-180.png', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png'];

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
$('updateBtn').addEventListener('click', reloadFromSource);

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
  navigator.serviceWorker.register('./serviceWorker.js', { scope: './' }).catch(console.error);
}
