'use strict';

const $ = id => document.getElementById(id);
const APP_PATH = '/obd2';
const SETTINGS_KEY = 'obd2-settings';
const COMMON_OPTIONAL_SERVICES = [
  0xffe0,
  '6e400001-b5a3-f393-e0a9-e50e24dcca9e',
  '0000ffe0-0000-1000-8000-00805f9b34fb',
];

const el = {
  app: $('app'), status: $('status'), statusText: $('statusText'),
  connectBtn: $('connectBtn'), connectLabel: $('connectBtn').querySelector('span'),
  menu: $('menu'), menuBtn: $('menuBtn'), menuClose: $('menuClose'),
  disconnectBtn: $('disconnectBtn'), retryBtn: $('retryBtn'), installBtn: $('installBtn'),
  intervalSelect: $('intervalSelect'), speedUnitSelect: $('speedUnitSelect'),
  deviceFilterSelect: $('deviceFilterSelect'), deviceFilterValue: $('deviceFilterValue'),
  deviceFilterValueRow: $('deviceFilterValueRow'), deviceFilterValueHelp: $('deviceFilterValueHelp'),
  rpmValue: $('rpmValue'), rpmBar: $('rpmBar'),
  speedValue: $('speedValue'), speedUnit: $('speedUnit'), speedBar: $('speedBar'),
  vinValue: $('vinValue'), protocolValue: $('protocolValue'), voltageValue: $('voltageValue'),
  dtcBtn: $('dtcBtn'), dtcTitle: $('dtcTitle'), dtcDetail: $('dtcDetail'),
  dtcSheet: $('dtcSheet'), dtcClose: $('dtcClose'), dtcBody: $('dtcBody'),
  toast: $('toast'),
};

let settings = loadSettings();
let installPrompt = null;
let device = null;
let server = null;
let txCharacteristic = null;
let rxCharacteristic = null;
let rxBuffer = '';
let pendingCommand = null;
let pollingTimer = null;
let connected = false;
let reconnecting = false;
let pollIndex = 0;

const PID_CONFIG = [
  { pid: '0C', name: 'rpm', fetch: '010C', parse: parseRPM },
  { pid: '0D', name: 'speed', fetch: '010D', parse: parseSpeed },
  { pid: '05', name: 'coolant', fetch: '0105', parse: parseSingleTemp },
  { pid: '04', name: 'load', fetch: '0104', parse: parseLoad },
  { pid: '0B', name: 'map', fetch: '010B', parse: parseMap },
  { pid: '0F', name: 'iat', fetch: '010F', parse: parseSingleTemp },
  { pid: '11', name: 'throttle', fetch: '0111', parse: parseThrottle },
  { pid: '2F', name: 'tank', fetch: '012F', parse: parseFuelTank },
  { pid: '46', name: 'ambient', fetch: '0146', parse: parseSingleTemp },
];

function loadSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}');
    return {
      interval: Number(saved.interval) || 1000,
      speedUnit: saved.speedUnit === 'mph' ? 'mph' : 'kmh',
      deviceFilter: ['all', 'compatible', 'name', 'address'].includes(saved.deviceFilter) ? saved.deviceFilter : 'all',
      deviceFilterValue: typeof saved.deviceFilterValue === 'string' ? saved.deviceFilterValue : '',
    };
  } catch {
    return { interval: 1000, speedUnit: 'kmh', deviceFilter: 'all', deviceFilterValue: '' };
  }
}

function saveSettings() {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
}

function toast(message, duration = 2600) {
  el.toast.textContent = message;
  el.toast.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.toast.classList.remove('on'), duration);
}
let toastTimer;

function setStatus(state, text) {
  el.status.dataset.state = state;
  el.statusText.textContent = text;
}

function setConnected(value) {
  connected = value;
  el.connectBtn.classList.toggle('connected', value);
  el.connectLabel.textContent = value ? 'Disconnect vehicle' : 'Connect vehicle';
  el.disconnectBtn.disabled = !value;
}

function valueElement(name) {
  const ids = {
    rpm: 'rpmValue', speed: 'speedValue', coolant: 'coolantValue',
    load: 'loadValue', map: 'mapValue', iat: 'iatValue',
    throttle: 'throttleValue', tank: 'tankValue', ambient: 'ambientValue',
  };
  return $(ids[name]);
}

function statusElement(name) {
  const ids = {
    coolant: 'coolantStatus', load: 'loadStatus', map: 'mapStatus',
    iat: 'iatStatus', throttle: 'throttleStatus', tank: 'tankStatus', ambient: 'ambientStatus',
  };
  return ids[name] ? $(ids[name]) : null;
}

function markLive(name) {
  if (name === 'rpm') el.rpmValue.closest('.hero-card').classList.add('live');
  if (name === 'speed') el.speedValue.closest('.hero-card').classList.add('live');
  const card = document.querySelector(`.metric[data-pid="${PID_CONFIG.find(p => p.name === name)?.pid || ''}"]`);
  if (card) card.classList.add('live');
  const status = statusElement(name);
  if (status) status.textContent = 'Live';
}

function deviceFilterValues() {
  return settings.deviceFilterValue
    .split(',')
    .map(value => value.trim())
    .filter(Boolean);
}

function normalizeBluetoothAddress(value) {
  return String(value || '').toLowerCase().replace(/[^a-f0-9]/g, '');
}

function matchesAddressOrName(device) {
  const values = deviceFilterValues();
  if (!values.length) return false;
  const name = (device.name || '').toLowerCase();
  const id = normalizeBluetoothAddress(device.id);
  return values.some(value => {
    const normalized = normalizeBluetoothAddress(value);
    return name.includes(value.toLowerCase()) ||
      (normalized.length >= 12 && id.includes(normalized));
  });
}

function bluetoothRequestOptions() {
  const options = { optionalServices: COMMON_OPTIONAL_SERVICES };
  const values = deviceFilterValues();

  if (settings.deviceFilter === 'compatible') {
    return {
      ...options,
      filters: [
        { services: [0xffe0] },
        { services: ['6e400001-b5a3-f393-e0a9-e50e24dcca9e'] },
        { services: ['0000ffe0-0000-1000-8000-00805f9b34fb'] },
      ],
    };
  }

  if (settings.deviceFilter === 'name' && values.length) {
    return {
      ...options,
      filters: values.slice(0, 10).map(value => ({ namePrefix: value })),
    };
  }

  return { ...options, acceptAllDevices: true };
}

async function connect() {
  if (!navigator.bluetooth) {
    toast('Web Bluetooth is unavailable. Use Chrome or Edge on HTTPS or localhost.');
    return;
  }
  if (connected) {
    await disconnect();
    return;
  }
  try {
    setStatus('connecting', 'Selecting adapter');
    el.connectBtn.disabled = true;
    if ((settings.deviceFilter === 'name' || settings.deviceFilter === 'address') && !deviceFilterValues().length) {
      toast('Enter at least one name prefix or address before connecting.');
      setStatus('disconnected', 'Disconnected');
      return;
    }
    device = await navigator.bluetooth.requestDevice(bluetoothRequestOptions());
    if (settings.deviceFilter === 'address' && !matchesAddressOrName(device)) {
      toast('Selected device does not match the configured filter.');
      setStatus('disconnected', 'Disconnected');
      device = null;
      return;
    }
    await openDevice();
  } catch (error) {
    if (error.name !== 'NotFoundError') {
      console.error(error);
      toast(error.message || 'Could not open the Bluetooth device.');
    }
    setStatus('disconnected', 'Disconnected');
  } finally {
    el.connectBtn.disabled = false;
  }
}

async function openDevice() {
  setStatus('connecting', 'Connecting');
  reconnecting = false;
  server = await device.gatt.connect();
  device.addEventListener('gattserverdisconnected', handleDisconnect, { once: true });

  txCharacteristic = null;
  rxCharacteristic = null;
  rxBuffer = '';
  const services = await server.getPrimaryServices();

  for (const service of services) {
    let characteristics;
    try {
      characteristics = await service.getCharacteristics();
    } catch {
      continue;
    }
    for (const characteristic of characteristics) {
      const props = characteristic.properties;
      if (!txCharacteristic && (props.writeWithoutResponse || props.write)) {
        txCharacteristic = characteristic;
      }
      if (!rxCharacteristic && (props.notify || props.indicate)) {
        rxCharacteristic = characteristic;
      }
      if (props.notify || props.indicate) {
        try {
          await characteristic.startNotifications();
          characteristic.addEventListener('characteristicvaluechanged', handleCharacteristicValue);
        } catch (error) {
          console.debug('Notification unavailable:', characteristic.uuid, error);
        }
      }
    }
  }

  if (!txCharacteristic) {
    throw new Error('No writable BLE characteristic found. Try a BLE serial or ELM327 adapter.');
  }
  if (!rxCharacteristic) {
    throw new Error('No notification characteristic found. This adapter may require another driver.');
  }

  setConnected(true);
  setStatus('connecting', 'Initializing');
  await initializeElm();
  setStatus('connected', device.name || 'Connected');
  await readVehicleIdentity();
  startPolling();
}

async function disconnect() {
  stopPolling();
  if (pendingCommand) pendingCommand.reject(new Error('Disconnected'));
  try {
    if (device?.gatt?.connected) await device.gatt.disconnect();
  } catch (error) {
    console.debug(error);
  }
  txCharacteristic = null;
  rxCharacteristic = null;
  setConnected(false);
  setStatus('disconnected', 'Disconnected');
  toast('Vehicle disconnected');
}

async function handleDisconnect() {
  stopPolling();
  setConnected(false);
  setStatus('disconnected', 'Disconnected');
  toast('Bluetooth connection lost');
}

function handleCharacteristicValue(event) {
  const characteristic = event.target;
  if (rxCharacteristic && characteristic.uuid !== rxCharacteristic.uuid) return;
  const text = new TextDecoder().decode(event.target.value);
  rxBuffer += text;
  if (pendingCommand) {
    pendingCommand.lastData = performance.now();
    if (rxBuffer.includes('>') || rxBuffer.includes('OK')) {
      clearTimeout(pendingCommand.promptTimer);
      const result = rxBuffer;
      rxBuffer = '';
      pendingCommand.resolve(result);
    }
  }
}

async function writeText(text) {
  if (!txCharacteristic) throw new Error('No BLE transmitter characteristic');
  const bytes = new TextEncoder().encode(text);
  for (let offset = 0; offset < bytes.length; offset += 20) {
    const chunk = bytes.slice(offset, offset + 20);
    if (txCharacteristic.properties.writeWithoutResponse) {
      await txCharacteristic.writeValueWithoutResponse(chunk);
    } else {
      await txCharacteristic.writeValue(chunk);
    }
  }
}

function sendCommand(command, timeout = 1800) {
  if (!connected || !txCharacteristic) return Promise.reject(new Error('Not connected'));
  if (pendingCommand) return Promise.reject(new Error('A command is already running'));

  rxBuffer = '';
  return new Promise(async (resolve, reject) => {
    const pending = {
      resolve: value => { if (pendingCommand === pending) pendingCommand = null; resolve(value); },
      reject: error => { if (pendingCommand === pending) pendingCommand = null; reject(error); },
      timeout,
      lastData: performance.now(),
    };
    pending.promptTimer = setTimeout(() => {
      const result = rxBuffer;
      rxBuffer = '';
      pending.resolve(result);
    }, timeout);
    pendingCommand = pending;

    try {
      await writeText(`${command}\r`);
    } catch (error) {
      clearTimeout(pending.promptTimer);
      pending.reject(error);
    }
  });
}

async function initializeElm() {
  await sendCommand('ATE0', 1400);
  await sendCommand('ATL0', 1400);
  await sendCommand('ATS0', 1400);
  await sendCommand('ATH0', 1400);
  await sendCommand('ATSP0', 2200);
  const dp = await sendCommand('ATDP', 1400);
  el.protocolValue.textContent = cleanLine(dp).replace(/^AUTO/i, 'Auto') || 'Auto';
  await sendCommand('ATI', 1400);
  await sendCommand('ATRV', 1400);
  const voltage = await sendCommand('ATRV', 1000);
  el.voltageValue.textContent = parseVoltage(voltage);
}

async function readVehicleIdentity() {
  try {
    const vin = await sendCommand('0902', 2200);
    const parsedVin = parseVIN(vin);
    if (parsedVin) el.vinValue.textContent = parsedVin;
  } catch (error) {
    console.debug('VIN unavailable:', error);
  }
}

function startPolling() {
  stopPolling();
  pollIndex = 0;
  pollOnce();
  pollingTimer = setInterval(pollOnce, settings.interval);
}

function stopPolling() {
  if (pollingTimer) clearInterval(pollingTimer);
  pollingTimer = null;
}

async function pollOnce() {
  if (!connected || pendingCommand) return;
  const config = PID_CONFIG[pollIndex % PID_CONFIG.length];
  pollIndex++;
  try {
    const response = await sendCommand(config.fetch, 900);
    if (!isNoData(response)) {
      const value = config.parse(response);
      if (value !== null && Number.isFinite(value)) {
        updateReading(config.name, value);
        markLive(config.name);
      }
    }
  } catch (error) {
    console.debug(`${config.fetch} failed:`, error);
  }

  if (pollIndex % (Math.max(6, PID_CONFIG.length + 2)) === 0) {
    try {
      const voltage = await sendCommand('ATRV', 900);
      el.voltageValue.textContent = parseVoltage(voltage);
    } catch (error) {
      console.debug(error);
    }
  }
}

function updateReading(name, value) {
  if (name === 'rpm') {
    el.rpmValue.textContent = Math.round(value).toLocaleString();
    el.rpmBar.style.width = `${Math.min(100, value / 80)}%`;
  } else if (name === 'speed') {
    const displayed = settings.speedUnit === 'mph' ? value * 0.621371 : value;
    el.speedValue.textContent = Math.round(displayed).toLocaleString();
    el.speedUnit.textContent = settings.speedUnit === 'mph' ? 'mph' : 'km/h';
    el.speedBar.style.width = `${Math.min(100, value / 2)}%`;
  } else if (name === 'coolant') {
    el.coolantValue.textContent = Math.round(value);
  } else if (name === 'load') {
    el.loadValue.textContent = Math.round(value);
  } else if (name === 'map') {
    el.mapValue.textContent = Math.round(value);
  } else if (name === 'iat') {
    el.iatValue.textContent = Math.round(value);
  } else if (name === 'throttle') {
    el.throttleValue.textContent = Math.round(value);
  } else if (name === 'tank') {
    el.tankValue.textContent = Math.round(value);
  } else if (name === 'ambient') {
    el.ambientValue.textContent = Math.round(value);
  }
}

function cleanText(text) {
  return String(text || '')
    .replace(/[>\r\n]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanLine(text) {
  const lines = String(text || '').split(/[\r\n]/).map(cleanText).filter(Boolean);
  return lines.find(line => !/^SEARCHING/i.test(line) && !/^AT/i.test(line) && line !== 'OK') || lines[0] || '';
}

function isNoData(text) {
  return /NO DATA|UNABLE TO CONNECT|CAN'T CONNECT|STOPPED/i.test(String(text));
}

function responseBytes(text) {
  const match = cleanText(text).match(/[0-9A-F]{2}(?:\s+[0-9A-F]{2})+/gi);
  if (!match) return [];
  for (const candidate of match) {
    const bytes = candidate.trim().split(/\s+/).map(v => parseInt(v, 16)).filter(v => Number.isFinite(v));
    if (bytes.length >= 2) return bytes;
  }
  return [];
}

function pidBytes(text, pid) {
  const bytes = responseBytes(text);
  const needle = parseInt(pid, 16);
  for (let i = 0; i < bytes.length - 1; i++) {
    if (bytes[i] === 0x41 && bytes[i + 1] === needle) {
      return bytes.slice(i + 2);
    }
  }
  return null;
}

function parseRPM(text) {
  const data = pidBytes(text, '0C');
  return data?.length >= 2 ? ((data[0] * 256) + data[1]) / 4 : null;
}
function parseSpeed(text) {
  const data = pidBytes(text, '0D');
  return data?.length >= 1 ? data[0] : null;
}
function parseSingleTemp(text) {
  const pid = /0105|010F|0146/.exec(text)?.[0]?.slice(2);
  const data = pid ? pidBytes(text, pid) : null;
  return data?.length >= 1 ? data[0] - 40 : null;
}
function parseLoad(text) {
  const data = pidBytes(text, '04');
  return data?.length >= 1 ? data[0] * 100 / 255 : null;
}
function parseMap(text) {
  const data = pidBytes(text, '0B');
  return data?.length >= 1 ? data[0] : null;
}
function parseThrottle(text) {
  const data = pidBytes(text, '11');
  return data?.length >= 1 ? data[0] * 100 / 255 : null;
}
function parseFuelTank(text) {
  const data = pidBytes(text, '2F');
  return data?.length >= 1 ? data[0] * 100 / 255 : null;
}
function parseVoltage(text) {
  const match = String(text).match(/(\d+(?:\.\d+)?)\s*V/i);
  if (match) return `${Number(match[1]).toFixed(1)} V`;
  const number = String(text).match(/(\d+(?:\.\d+)?)/);
  return number ? `${Number(number[1]).toFixed(1)} V` : '—';
}
function parseVIN(text) {
  const vinBytes = [];
  const parts = String(text).toUpperCase().split(/[\r\n]+/);
  for (const line of parts) {
    const tokens = line.trim().replace(/[^0-9A-F\s]/gi, '').trim().split(/\s+/);
    const start = tokens.findIndex((token, i) => token === '49' && tokens[i + 1] === '02');
    if (start < 0) continue;
    for (let i = start + 3; i < tokens.length; i++) {
      if (!/^[0-9A-F]{2}$/.test(tokens[i])) continue;
      const byte = parseInt(tokens[i], 16);
      if (byte >= 0x20 && byte <= 0x7e) vinBytes.push(String.fromCharCode(byte));
    }
  }
  const vin = vinBytes.join('').replace(/[^A-HJ-NPR-Z0-9]/g, '').slice(0, 17);
  return vin.length >= 11 ? vin : null;
}

function parseDTC(text) {
  const codes = [];
  const compact = String(text).toUpperCode?.() || String(text).replace(/\s+/g, ' ').toUpperCase();
  const lines = compact.split(/[\r\n]+/);
  for (const line of lines) {
    const tokens = line.match(/[0-9A-F]{2}/g) || [];
    const index = tokens.findIndex(token => token === '43' || token === '47');
    if (index < 0) continue;
    for (let i = index + 1; i + 1 < tokens.length; i += 2) {
      if (/^(00|14)$/.test(tokens[i]) && tokens[i + 1] === '00') continue;
      const code = decodeDTC(parseInt(tokens[i], 16), parseInt(tokens[i + 1], 16));
      if (code && code !== 'P0000') codes.push(code);
    }
  }
  return [...new Set(codes)];
}

function decodeDTC(a, b) {
  const type = ['P', 'C', 'B', 'U'][a >> 6];
  const digits = (((a & 0x3F) << 8) | b).toString(16).toUpperCase().padStart(4, '0');
  return type + digits;
}

async function readDTCs() {
  if (!connected) {
    el.dtcBody.innerHTML = '<p class="empty-state">Connect to a vehicle to read codes.</p>';
    el.dtcSheet.showModal();
    return;
  }
  el.dtcBody.innerHTML = '<p class="empty-state">Reading stored codes...</p>';
  el.dtcSheet.showModal();
  try {
    const storedText = await sendCommand('03', 1800);
    const pendingText = await sendCommand('07', 1800);
    const stored = parseDTC(storedText);
    const pending = parseDTC(pendingText);
    const all = [...new Set([...stored.map(code => `${code} · Stored`), ...pending.map(code => `${code} · Pending`)])];
    el.dtcDetail.textContent = all.length ? `${all.length} diagnostic code${all.length === 1 ? '' : 's'} found` : 'No trouble codes found';
    el.dtcBtn.classList.toggle('has-codes', all.length > 0);
    if (all.length) {
      el.dtcBody.innerHTML = `<ul class="dtc-list">${all.map(code => `<li>${code}</li>`).join('')}</ul>`;
      el.dtcTitle.textContent = `${all.length} trouble code${all.length === 1 ? '' : 's'}`;
    } else {
      el.dtcBody.innerHTML = '<p class="empty-state">No stored or pending trouble codes found.</p>';
      el.dtcTitle.textContent = 'Diagnostic trouble codes';
    }
  } catch (error) {
    el.dtcBody.innerHTML = `<p class="empty-state">${error.message || 'Could not read codes.'}</p>`;
  }
}

async function resetAdapter() {
  if (!connected) return;
  stopPolling();
  try {
    setStatus('connecting', 'Resetting');
    await sendCommand('ATZ', 2200);
    await initializeElm();
    setStatus('connected', device?.name || 'Connected');
    startPolling();
    toast('Adapter reset');
  } catch (error) {
    toast(error.message || 'Reset failed');
  }
}

el.connectBtn.addEventListener('click', connect);
el.disconnectBtn.addEventListener('click', disconnect);
el.retryBtn.addEventListener('click', resetAdapter);
el.menuBtn.addEventListener('click', () => el.menu.showModal());
el.menuClose.addEventListener('click', () => el.menu.close());
el.dtcBtn.addEventListener('click', readDTCs);
el.dtcClose.addEventListener('click', () => el.dtcSheet.close());

el.speedUnitSelect.value = settings.speedUnit;
el.intervalSelect.value = String(settings.interval);
el.speedUnit.textContent = settings.speedUnit === 'mph' ? 'mph' : 'km/h';
el.deviceFilterSelect.value = settings.deviceFilter;
el.deviceFilterValue.value = settings.deviceFilterValue;

function updateDeviceFilterUI() {
  const mode = el.deviceFilterSelect.value;
  el.deviceFilterValueRow.hidden = mode === 'all' || mode === 'compatible';
  if (mode === 'name') {
    el.deviceFilterValueHelp.textContent = 'Comma-separated name prefixes';
    el.deviceFilterValue.placeholder = 'OBD, ELM, Vgate';
  } else if (mode === 'address') {
    el.deviceFilterValueHelp.textContent = 'Names or MAC-style addresses (best-effort)';
    el.deviceFilterValue.placeholder = 'OBD, AA:BB:CC:DD:EE:FF';
  }
}

updateDeviceFilterUI();

el.deviceFilterSelect.addEventListener('change', () => {
  settings.deviceFilter = el.deviceFilterSelect.value;
  updateDeviceFilterUI();
  saveSettings();
});
el.deviceFilterValue.addEventListener('change', () => {
  settings.deviceFilterValue = el.deviceFilterValue.value;
  saveSettings();
});

el.speedUnitSelect.addEventListener('change', () => {
  settings.speedUnit = el.speedUnitSelect.value;
  saveSettings();
  if (el.speedValue.textContent !== '---') pollOnce();
});
el.intervalSelect.addEventListener('change', () => {
  settings.interval = Number(el.intervalSelect.value);
  saveSettings();
  if (connected) startPolling();
});

el.installBtn.addEventListener('click', async () => {
  if (!installPrompt) {
    toast('Use your browser menu to install OBD2.');
    return;
  }
  installPrompt.prompt();
  await installPrompt.userChoice;
  installPrompt = null;
});

window.addEventListener('beforeinstallprompt', event => {
  event.preventDefault();
  installPrompt = event;
});

window.addEventListener('beforeunload', () => {
  if (device?.gatt?.connected) device.gatt.disconnect();
});

const CACHE_PREFIX = 'obd2-static-';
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
