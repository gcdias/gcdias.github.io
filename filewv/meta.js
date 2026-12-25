'use strict';
/* File type detection and metadata readers. Nothing here touches the page. */

const latin1 = new TextDecoder('latin1');
const utf8 = new TextDecoder();
// One character per byte. TextDecoder('latin1') is really windows-1252, which changes 0x80 to 0x9f.
function ascii(bytes, at, len) {
  let out = '';
  for (let p = at; p < at + len; p += 8192) out += String.fromCharCode(...bytes.subarray(p, Math.min(p + 8192, at + len)));
  return out;
}
const readSlice = async (file, from, to) => new Uint8Array(await file.slice(from, to).arrayBuffer());
const viewOf = bytes => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

/* ---------- Type ---------- */

const KINDS = {
  image: 'jpg jpeg png gif webp avif bmp ico svg heic heif tif tiff jxl',
  audio: 'mp3 flac wav ogg oga opus m4a aac aif aiff mid midi',
  video: 'mp4 m4v webm mkv mov avi ogv 3gp',
  font: 'ttf otf woff woff2',
  pdf: 'pdf',
  zip: 'zip jar apk docx xlsx pptx odt ods odp epub xpi crx aab whl',
  text: 'txt md markdown log csv tsv json jsonl geojson webmanifest xml html htm css scss less js mjs cjs ts tsx jsx c h cc cpp hpp cs java kt go rs py rb php pl lua sh bash zsh fish bat ps1 sql ini cfg conf toml yaml yml env diff patch tex srt vtt gradle properties glsl frag vert m3u m3u8 desktop service'
};
const KIND_BY_EXT = new Map(Object.entries(KINDS).flatMap(([kind, list]) => list.split(' ').map(ext => [ext, kind])));

const extOf = name => (/\.([^.]+)$/.exec(name.replace(/^\.+/, ''))?.[1] || '').toLowerCase();

function kindByName(name, mime = '') {
  const byExt = KIND_BY_EXT.get(extOf(name));
  if (byExt) return byExt;
  const top = mime.split('/')[0];
  return ['image', 'audio', 'video', 'font', 'text'].includes(top) ? top : 'binary';
}

// [bytes at start, label, kind, extensions that normally hold it]
const SIGNATURES = [
  ['\x89PNG\r\n\x1a\n', 'PNG image', 'image', 'png'],
  ['\xff\xd8\xff', 'JPEG image', 'image', 'jpg jpeg jfif'],
  ['GIF8', 'GIF image', 'image', 'gif'],
  ['II*\0', 'TIFF image', 'image', 'tif tiff dng nef arw cr2'],
  ['MM\0*', 'TIFF image', 'image', 'tif tiff nef'],
  ['\0\0\x01\0', 'Icon', 'image', 'ico'],
  ['%PDF-', 'PDF document', 'pdf', 'pdf ai'],
  ['ID3', 'MP3 audio', 'audio', 'mp3'],
  ['\xff\xfb', 'MP3 audio', 'audio', 'mp3'],
  ['\xff\xf3', 'MP3 audio', 'audio', 'mp3'],
  ['fLaC', 'FLAC audio', 'audio', 'flac'],
  ['OggS', 'Ogg media', 'audio', 'ogg oga ogv opus'],
  ['MThd', 'MIDI', 'binary', 'mid midi'],
  ['\x1a\x45\xdf\xa3', 'Matroska or WebM video', 'video', 'mkv webm mka'],
  ['PK\x03\x04', 'ZIP archive', 'zip', KINDS.zip],
  ['PK\x05\x06', 'Empty ZIP archive', 'zip', KINDS.zip],
  ['\x1f\x8b', 'Gzip data', 'binary', 'gz tgz svgz'],
  ['\xfd7zXZ\0', 'XZ data', 'binary', 'xz txz'],
  ['\x28\xb5\x2f\xfd', 'Zstandard data', 'binary', 'zst'],
  ['BZh', 'Bzip2 data', 'binary', 'bz2 tbz2'],
  ['7z\xbc\xaf\x27\x1c', '7-Zip archive', 'binary', '7z'],
  ['Rar!\x1a\x07', 'RAR archive', 'binary', 'rar'],
  ['\0\x01\0\0', 'TrueType font', 'font', 'ttf'],
  ['OTTO', 'OpenType font', 'font', 'otf'],
  ['wOFF', 'WOFF font', 'font', 'woff'],
  ['wOF2', 'WOFF2 font', 'font', 'woff2'],
  ['\x7fELF', 'ELF executable', 'binary', 'so o elf ko'],
  ['SQLite format 3\0', 'SQLite database', 'binary', 'db sqlite sqlite3'],
  ['\0asm', 'WebAssembly module', 'binary', 'wasm'],
  ['dex\n', 'Android DEX code', 'binary', 'dex']
];

function sniff(head) {
  const start = ascii(head, 0, 16);
  if (start.startsWith('RIFF')) {
    const form = ascii(head, 8, 4);
    if (form === 'WEBP') return { label: 'WebP image', kind: 'image', exts: 'webp' };
    if (form === 'WAVE') return { label: 'WAV audio', kind: 'audio', exts: 'wav' };
    if (form === 'AVI ') return { label: 'AVI video', kind: 'video', exts: 'avi' };
  }
  if (ascii(head, 4, 4) === 'ftyp') {
    const brand = ascii(head, 8, 4);
    if (/^avi[fs]/.test(brand)) return { label: 'AVIF image', kind: 'image', exts: 'avif' };
    if (/^(hei|hev|mif)/.test(brand)) return { label: 'HEIF image', kind: 'image', exts: 'heic heif' };
    if (/^M4[AB]/.test(brand)) return { label: 'MPEG-4 audio', kind: 'audio', exts: 'm4a m4b' };
    return { label: brand.startsWith('qt') ? 'QuickTime video' : 'MPEG-4 video', kind: 'video', exts: 'mp4 m4v mov 3gp m4a' };
  }
  const hit = SIGNATURES.find(([magic]) => start.startsWith(magic));
  return hit ? { label: hit[1], kind: hit[2], exts: hit[3] } : null;
}

// Returns the text of a buffer, or null when it looks like binary data.
function decodeText(bytes, partial) {
  if (!bytes.length) return { text: '', encoding: 'empty' };
  const bom = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : null;
  if (bom) return { text: new TextDecoder(bom).decode(bytes, { stream: partial }), encoding: `${bom.toUpperCase()} with BOM` };
  let control = 0, high = false;
  for (const b of bytes.subarray(0, 65536)) {
    if (b === 0) return null;
    if (b < 9 || (b > 13 && b < 32 && b !== 27)) control++;
    if (b > 127) high = true;
  }
  if (control > Math.min(bytes.length, 65536) * 0.02) return null;
  const mark = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes, { stream: partial });
    return { text, encoding: mark ? 'UTF-8 with BOM' : high ? 'UTF-8' : 'ASCII' };
  } catch {
    return { text: new TextDecoder('windows-1252').decode(bytes), encoding: 'Windows-1252 (guess)' };
  }
}

/* ---------- Readers ----------
   Each reader returns sections: { title, rows: [[label, value, options]], closed } or { title, tree }.
   Tag names and meanings come from tables.js. */

const hexNum = n => '0x' + n.toString(16).toUpperCase();
const plural = (n, word) => `${n.toLocaleString()} ${word}${n === 1 ? '' : 's'}`;
const WHOLE_FILE = 64 << 20; // formats with data anywhere in the file are read whole up to this size

async function inflate(bytes, limit = 16 << 20) {
  const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate')).getReader();
  const parts = [];
  let size = 0;
  for (let r; !(r = await reader.read()).done;) {
    parts.push(r.value);
    if ((size += r.value.length) > limit) { reader.cancel(); throw new Error('Compressed data is too large'); }
  }
  return new Uint8Array(await new Blob(parts).arrayBuffer());
}

/* Structured text */

function xmlTree(text) {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.querySelector('parsererror')) throw new Error('The XML is not well formed');
  const convert = el => {
    const out = {};
    for (const a of el.attributes) out[`@${a.name}`] = a.value;
    for (const child of el.children) {
      const value = convert(child), name = child.nodeName;
      if (!Object.hasOwn(out, name)) out[name] = value;
      else if (Array.isArray(out[name])) out[name].push(value);
      else out[name] = [out[name], value];
    }
    const own = [...el.childNodes].filter(n => n.nodeType === 3 || n.nodeType === 4).map(n => n.nodeValue).join('').trim();
    if (!Object.keys(out).length) return own;
    if (own) out['#text'] = own;
    return out;
  };
  return { [doc.documentElement.nodeName]: convert(doc.documentElement) };
}

/* EXIF */

const EXIF_KEY_FACTS = {
  0x010f: 'Make', 0x0110: 'Model', 0x0112: 'Orientation', 0x0131: 'Software', 0x013b: 'Artist', 0x8298: 'Copyright', 0x010e: 'Description',
  0x829a: 'Exposure', 0x829d: 'Aperture', 0x8827: 'ISO', 0x9003: 'Taken', 0x920a: 'Focal length', 0xa405: 'Focal length (35 mm)', 0xa434: 'Lens',
  0x8822: 'Program', 0x9207: 'Metering', 0x9209: 'Flash', 0xa403: 'White balance', 0x9286: 'Comment'
};
const TIFF_SIZE = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8, 4];

function readTiff(bytes) {
  const v = viewOf(bytes);
  if (bytes.length < 8) return [];
  const le = v.getUint16(0) === 0x4949;
  if (v.getUint16(2, le) !== 42) return [];

  const number = (type, p) => type === 3 ? v.getUint16(p, le) : type === 8 ? v.getInt16(p, le) : type === 4 || type === 13 ? v.getUint32(p, le)
    : type === 9 ? v.getInt32(p, le) : type === 5 ? v.getUint32(p, le) / v.getUint32(p + 4, le) : type === 10 ? v.getInt32(p, le) / v.getInt32(p + 4, le)
    : type === 11 ? v.getFloat32(p, le) : type === 12 ? v.getFloat64(p, le) : type === 6 ? v.getInt8(p) : bytes[p];

  const readIfd = at => {
    const tags = new Map();
    if (!at || at + 2 > bytes.length) return { tags, next: 0 };
    const count = v.getUint16(at, le), end = at + 2 + count * 12;
    for (let e = at + 2; e < end && e + 12 <= bytes.length; e += 12) {
      const type = v.getUint16(e + 2, le), n = v.getUint32(e + 4, le), size = (TIFF_SIZE[type] || 0) * n;
      const p = size > 4 ? v.getUint32(e + 8, le) : e + 8;
      const raw = size && p + size <= bytes.length ? bytes.subarray(p, p + size) : null;
      const nums = raw && type !== 2 ? Array.from({ length: Math.min(n, 16) }, (_, k) => number(type, p + k * TIFF_SIZE[type])) : [];
      tags.set(v.getUint16(e, le), { type, n, raw, nums });
    }
    return { tags, next: end + 4 <= bytes.length ? v.getUint32(end, le) : 0 };
  };

  const show = (id, tag, table) => {
    const { type, n, raw, nums } = tag, labels = table[id]?.[1];
    if (!raw) return `${plural(n, 'value')}, not stored where the tag says`;
    const text = () => utf8.decode(raw).replace(/\0[\s\S]*$/, '').trim();
    if (id >= 0x9c9b && id <= 0x9c9f && table === EXIF_IFD0) return new TextDecoder('utf-16le').decode(raw).replace(/\0+$/, '');
    if (type === 2) return labels?.[text()] || text();
    if (type === 7 || type === 1) { // some programs store "undefined" data as bytes
      if (id === 0x9000 || id === 0xa000 || (table === EXIF_INTEROP && id === 2)) return text().replace(/^0?(\d)(\d)(\d)$/, '$1.$2$3');
      if (id === 0x9101) return Array.from(raw, b => ['', 'Y', 'Cb', 'Cr', 'R', 'G', 'B'][b] || '').join('');
      if (id === 0x9286 || (table === EXIF_GPS && (id === 27 || id === 28))) {
        const body = raw.subarray(8);
        return (ascii(raw, 0, 7) === 'UNICODE' ? new TextDecoder(le ? 'utf-16le' : 'utf-16be') : utf8).decode(body).replace(/\0/g, '').trim();
      }
      if (n > 1 && type === 7) return n > 32 ? `${plural(n, 'byte')} of data` : Array.from(raw, b => b.toString(16).padStart(2, '0')).join(' ');
    }
    if (n === 1 && labels?.[nums[0]]) return labels[nums[0]];
    if (n > 16) return plural(n, type === 1 ? 'byte' : 'value');
    if (table === EXIF_GPS && [2, 4, 20, 22].includes(id) && n === 3) return `${nums[0]}° ${nums[1]}′ ${Number(nums[2].toFixed(3))}″`;
    return nums.map(x => Number.isFinite(x) ? String(Number(x.toFixed(6))) : '—').join(table === EXIF_GPS && id === 0 ? '.' : ', ');
  };

  const main = readIfd(v.getUint32(4, le));
  const sub = (from, id) => readIfd(from.tags.get(id)?.nums[0]);
  const exif = sub(main, 0x8769), gps = sub(main, 0x8825), interop = sub(exif, 0xa005), thumb = readIfd(main.next);

  const rows = [];
  for (const [id, label] of Object.entries(EXIF_KEY_FACTS)) {
    const from = exif.tags.has(Number(id)) ? exif : main, tag = from.tags.get(Number(id));
    if (!tag?.raw) continue;
    const x = tag.nums[0];
    let text = show(Number(id), tag, from === exif ? EXIF_EXIF : EXIF_IFD0);
    if (!text) continue;
    if (label === 'Exposure') text = x > 0 && x < 0.4 ? `1/${Math.round(1 / x)} s` : `${x} s`;
    if (label === 'Aperture') text = `f/${Number(x.toFixed(1))}`;
    if (label.startsWith('Focal')) text = `${Number(x.toFixed(1))} mm`;
    if (label === 'Taken') text = text.replace(/^(\d+):(\d+):/, '$1-$2-');
    rows.push([label, text]);
  }
  const ref = id => { const raw = gps.tags.get(id)?.raw; return raw ? String.fromCharCode(raw[0]) : ''; };
  const deg = (id, neg) => {
    const a = gps.tags.get(id)?.nums;
    return a?.length === 3 ? (a[0] + a[1] / 60 + a[2] / 3600) * (ref(id - 1) === neg ? -1 : 1) : NaN;
  };
  const lat = deg(2, 'S'), lon = deg(4, 'W');
  if (Number.isFinite(lat) && Number.isFinite(lon)) {
    const a = lat.toFixed(5), b = lon.toFixed(5);
    rows.push(['Location', `${a}, ${b}`, { href: `https://www.openstreetmap.org/?mlat=${a}&mlon=${b}#map=15/${a}/${b}` }]);
  }
  const altitude = gps.tags.get(6)?.nums[0];
  if (Number.isFinite(altitude)) rows.push(['Altitude', `${gps.tags.get(5)?.nums[0] === 1 ? '-' : ''}${Number(altitude.toFixed(1))} m`]);

  const group = (title, ifd, table) => ({
    title, closed: true,
    rows: [...ifd.tags].filter(([id]) => ![0x8769, 0x8825, 0xa005].includes(id)).map(([id, tag]) => [table[id]?.[0] || `Tag ${hexNum(id)}`, show(id, tag, table)])
  });
  return [{ title: 'Photo', rows }, group('EXIF: image tags', main, EXIF_IFD0), group('EXIF: camera tags', exif, EXIF_EXIF),
    group('EXIF: GPS tags', gps, EXIF_GPS), group('EXIF: interoperability tags', interop, EXIF_INTEROP), group('EXIF: thumbnail tags', thumb, EXIF_IFD0)]
    .filter(s => s.rows.length);
}

/* Colour profile */

function readIcc(bytes) {
  const v = viewOf(bytes), code = p => ascii(bytes, p, 4).trim();
  if (bytes.length < 132 || code(36) !== 'acsp') return [];
  const rows = [];
  for (let i = 0; i < v.getUint32(128); i++) {
    const p = 132 + i * 12;
    if (p + 12 > bytes.length) break;
    if (code(p) !== 'desc' && code(p) !== 'cprt') continue;
    const body = bytes.subarray(v.getUint32(p + 4), v.getUint32(p + 4) + v.getUint32(p + 8)), b = viewOf(body);
    const kind = ascii(body, 0, 4);
    const text = kind === 'mluc' ? new TextDecoder('utf-16be').decode(body.subarray(b.getUint32(24), b.getUint32(24) + b.getUint32(20)))
      : utf8.decode(body.subarray(kind === 'desc' ? 12 : 8));
    rows.push([code(p) === 'desc' ? 'Name' : 'Copyright', text.replace(/\0[\s\S]*$/, '')]);
  }
  const date = [24, 26, 28].map(p => String(v.getUint16(p)).padStart(2, '0')).join('-');
  rows.push(['Version', `${bytes[8]}.${bytes[9] >> 4}`], ['Made for', ICC.device[code(12)] || code(12)], ['Colour space', code(16)],
    ['Connection space', code(20)], ['Intent', ['Perceptual', 'Relative colorimetric', 'Saturation', 'Absolute colorimetric'][v.getUint32(64)] || 'Unknown']);
  if (v.getUint16(24)) rows.push(['Created', date]);
  if (code(40)) rows.push(['Platform', ICC.platform[ascii(bytes, 40, 4)] || code(40)]);
  return [{ title: 'Colour profile', rows }];
}

/* Images */

function readJpeg(bytes) {
  const v = viewOf(bytes), out = [], after = [], rows = [], marks = [];
  for (let p = 2; p + 4 <= bytes.length && bytes[p] === 0xff;) {
    if (bytes[p + 1] === 0xff) { p++; continue; } // padding
    const id = v.getUint16(p), len = v.getUint16(p + 2), body = bytes.subarray(p + 4, p + 2 + len), b = viewOf(body);
    const [tag, text] = JPEG_MARKS[id] || [hexNum(id), 'unknown'];
    marks.push([tag, `${text}, ${plural(len, 'byte')} at ${hexNum(p)}`]);
    const is = name => ascii(body, 0, name.length) === name;
    if (id >= 0xffc0 && id <= 0xffcf && ![0xffc4, 0xffc8, 0xffcc].includes(id) && body.length >= 6) {
      const n = body[5];
      rows.push(['Encoding', text.replace(/^start of frame \d+ /, '').replace(/[):]+$/, '')], ['Colour', `${body[0]}-bit, ${{ 1: 'greyscale', 3: 'YCbCr or RGB', 4: 'CMYK' }[n] || plural(n, 'channel')}`]);
      if (n === 3 && body.length >= 15) rows.push(['Chroma subsampling', { '17,17': '4:4:4', '33,17': '4:2:2', '34,17': '4:2:0', '65,17': '4:1:1', '18,17': '4:4:0' }[`${body[7]},${body[10]}`] || 'Other']);
    } else if (id === 0xffe0 && is('JFIF\0')) {
      const unit = { 1: 'dpi', 2: 'dots/cm' }[body[7]];
      if (unit) rows.push(['Density', `${b.getUint16(8)} × ${b.getUint16(10)} ${unit}`]);
    } else if (id === 0xffe1 && is('Exif\0\0')) out.push(...readTiff(body.subarray(6)));
    else if (id === 0xffe1 && is('http://ns.adobe.com/xap/1.0/\0')) after.push({ title: 'XMP', tree: xmlTree(utf8.decode(body.subarray(29))) });
    else if (id === 0xffe2 && is('ICC_PROFILE\0') && body[12] === 1) after.push(...readIcc(body.subarray(14)));
    else if (id === 0xfffe) rows.push(['Comment', utf8.decode(body).replace(/\0+$/, '')]);
    if (id === 0xffda) break; // picture data follows
    p += 2 + len;
  }
  return [{ title: 'JPEG', rows }, ...out, ...after, { title: 'JPEG segments', rows: marks, closed: true }];
}

async function readPng(bytes) {
  const v = viewOf(bytes), rows = [], chunks = [], after = [];
  for (let p = 8; p + 8 <= bytes.length;) {
    const len = v.getUint32(p), type = ascii(bytes, p + 4, 4), body = bytes.subarray(p + 8, p + 8 + len), b = viewOf(body);
    if (type !== 'IDAT' || chunks.at(-1)?.[0] !== 'IDAT') chunks.push([type, `${plural(len, 'byte')} at ${hexNum(p)}`]);
    const cut = body.indexOf(0), key = () => ascii(body, 0, cut);
    if (type === 'IHDR') {
      rows.push(['Colour', `${body[8]}-bit ${{ 0: 'greyscale', 2: 'RGB', 3: 'palette', 4: 'greyscale + alpha', 6: 'RGBA' }[body[9]] || ''}`], ['Interlaced', body[12] ? 'Yes (Adam7)' : 'No']);
    } else if (type === 'pHYs') rows.push(['Density', body[8] === 1 ? `${Math.round(b.getUint32(0) * 0.0254)} × ${Math.round(b.getUint32(4) * 0.0254)} dpi` : `${b.getUint32(0)}:${b.getUint32(4)} pixel aspect`]);
    else if (type === 'gAMA') rows.push(['Gamma', String(b.getUint32(0) / 100000)]);
    else if (type === 'acTL') rows.push(['Animation', plural(b.getUint32(0), 'frame')]);
    else if (type === 'tIME') rows.push(['Changed', `${b.getUint16(0)}-${[2, 3].map(i => String(body[i]).padStart(2, '0')).join('-')} ${[4, 5, 6].map(i => String(body[i]).padStart(2, '0')).join(':')}`]);
    else if (type === 'eXIf') after.push(...readTiff(body));
    else if (type === 'iCCP') after.push(...readIcc(await inflate(body.subarray(cut + 2))));
    else if (type === 'tEXt') rows.push([key(), latin1.decode(body.subarray(cut + 1))]);
    else if (type === 'zTXt') rows.push([key(), latin1.decode(await inflate(body.subarray(cut + 2)))]);
    else if (type === 'iTXt') {
      const lang = body.indexOf(0, cut + 3), word = body.indexOf(0, lang + 1);
      const text = utf8.decode(body[cut + 1] ? await inflate(body.subarray(word + 1)) : body.subarray(word + 1));
      if (key() === 'XML:com.adobe.xmp') after.push({ title: 'XMP', tree: xmlTree(text) });
      else rows.push([key(), text]);
    }
    p += 12 + len;
  }
  return [{ title: 'PNG', rows: rows.map(([k, x]) => [k, x.length > 2000 ? x.slice(0, 2000) + '…' : x]) }, ...after, { title: 'PNG chunks', rows: chunks, closed: true }];
}

function readWebp(bytes) {
  const v = viewOf(bytes), out = [], chunks = [];
  for (let p = 12; p + 8 <= bytes.length;) {
    const len = v.getUint32(p + 4, true), type = ascii(bytes, p, 4), body = bytes.subarray(p + 8, p + 8 + len);
    chunks.push([type.trim(), `${plural(len, 'byte')} at ${hexNum(p)}`]);
    if (type === 'EXIF') out.push(...readTiff(ascii(body, 0, 4) === 'Exif' ? body.subarray(6) : body));
    if (type === 'XMP ') out.push({ title: 'XMP', tree: xmlTree(utf8.decode(body)) });
    if (type === 'ICCP') out.push(...readIcc(body));
    p += 8 + len + (len & 1);
  }
  return [...out, { title: 'WebP chunks', rows: chunks, closed: true }];
}

// HEIF and AVIF: the "meta" box lists items, and one of them can hold EXIF.
async function readHeif(file, bytes) {
  const v = viewOf(bytes), out = [], rows = [];
  const boxes = (from, to) => {
    const list = [];
    for (let p = from; p + 8 <= Math.min(to, bytes.length);) {
      const size = v.getUint32(p) || to - p;
      if (size < 8) break;
      list.push({ type: ascii(bytes, p + 4, 4), at: p + 8, end: p + size });
      p += size;
    }
    return list;
  };
  const top = boxes(0, file.size), ftyp = top.find(b => b.type === 'ftyp'), meta = top.find(b => b.type === 'meta');
  rows.push(['Brand', ascii(bytes, ftyp.at, 4)], ['Compatible with', ascii(bytes, ftyp.at + 8, ftyp.end - ftyp.at - 8).match(/.{4}/gs)?.join(', ') || 'None']);
  if (!meta) return [{ title: 'HEIF', rows }];
  const inner = boxes(meta.at + 4, meta.end), find = type => inner.find(b => b.type === type);
  const props = find('iprp') ? boxes(find('iprp').at, find('iprp').end).filter(b => b.type === 'ipco').flatMap(b => boxes(b.at, b.end)) : [];
  const sizes = props.filter(b => b.type === 'ispe').map(b => [v.getUint32(b.at + 4), v.getUint32(b.at + 8)]).sort((a, b) => b[0] * b[1] - a[0] * a[1]);
  if (sizes.length) rows.push(['Stored size', `${sizes[0][0]} × ${sizes[0][1]}`]);
  for (const b of props) if (b.type === 'colr' && ascii(bytes, b.at, 4) === 'prof') { out.push(...readIcc(bytes.subarray(b.at + 4, b.end))); break; }

  const types = new Map(), iinf = find('iinf'), iloc = find('iloc');
  if (iinf) for (const b of boxes(iinf.at + (bytes[iinf.at] ? 8 : 6), iinf.end)) {
    const wide = bytes[b.at] >= 3;
    types.set(wide ? v.getUint32(b.at + 4) : v.getUint16(b.at + 4), ascii(bytes, b.at + (wide ? 10 : 8), 4));
  }
  rows.push(['Items', plural(types.size, 'item')]);
  if (iloc) {
    const version = bytes[iloc.at];
    let p = iloc.at + 4;
    const take = n => { let x = 0; for (; n; n--) x = x * 256 + bytes[p++]; return x; };
    const a = take(1), b = take(1), offSize = a >> 4, lenSize = a & 15, baseSize = b >> 4, indexSize = version ? b & 15 : 0;
    for (let i = take(version < 2 ? 2 : 4); i > 0 && p < iloc.end; i--) {
      const id = take(version < 2 ? 2 : 4), method = version ? take(2) & 15 : 0;
      take(2);
      const start = take(baseSize), extents = [];
      for (let n = take(2); n > 0 && p < iloc.end; n--) { take(indexSize); extents.push([start + take(offSize), take(lenSize)]); }
      if (types.get(id) !== 'Exif' || method !== 0 || !extents.length) continue;
      const item = await readSlice(file, extents[0][0], extents[0][0] + extents[0][1]);
      if (item.length > 4) out.unshift(...readTiff(item.subarray(4 + viewOf(item).getUint32(0))));
    }
  }
  return [{ title: 'HEIF', rows }, ...out];
}

async function readImage(file, head) {
  const start = ascii(head, 0, 4);
  if (start.startsWith('\xff\xd8')) return readJpeg(head);
  if (start === '\x89PNG') return readPng(head);
  if (start === 'RIFF') return readWebp(file.size <= WHOLE_FILE ? await readSlice(file, 0, file.size) : head);
  if (start === 'II*\0' || start === 'MM\0*') return readTiff(file.size <= WHOLE_FILE ? await readSlice(file, 0, file.size) : head);
  if (ascii(head, 4, 4) === 'ftyp') return readHeif(file, head);
  return [];
}

/* Audio, video and image streams: MediaInfo, loaded on first use */

const MEDIA_FACTS = [
  ['Title', 'Title'], ['Performer', 'Artist'], ['Album', 'Album'], ['Album_Performer', 'Album artist'], ['Track_Position', 'Track'], ['Genre', 'Genre'], ['Recorded_Date', 'Date'],
  ['Composer', 'Composer'], ['Copyright', 'Copyright'], ['Comment', 'Comment'],
  ['Format', 'Format'], ['Format_Profile', 'Profile'], ['CodecID', 'Codec ID'], ['Duration', 'Duration', x => fmtDuration(x)],
  ['OverallBitRate', 'Bitrate', x => `${Math.round(x / 1000).toLocaleString()} kbit/s`], ['BitRate', 'Bitrate', x => `${Math.round(x / 1000).toLocaleString()} kbit/s`],
  ['Width', 'Dimensions', (x, t) => `${x} × ${t.Height}`], ['Rotation', 'Rotation', x => Number(x) ? `${Number(x)}°` : ''], ['FrameRate', 'Frame rate', x => `${x} fps`], ['HDR_Format', 'HDR'],
  ['ColorSpace', 'Colour space'], ['ChromaSubsampling', 'Chroma subsampling'], ['BitDepth', 'Bit depth', x => `${x}-bit`], ['colour_primaries', 'Primaries'],
  ['Channels', 'Channels', x => ({ 1: 'Mono', 2: 'Stereo' })[x] || String(x)], ['ChannelLayout', 'Channel layout'], ['SamplingRate', 'Sample rate', x => `${x / 1000} kHz`],
  ['Compression_Mode', 'Compression'], ['Language', 'Language'], ['Encoded_Date', 'Encoded on'], ['Encoded_Application', 'Encoder'], ['Encoded_Library', 'Library']
];

// WAV tags have no declared encoding: MediaInfo reads them as Latin-1, while most programs write UTF-8.
function repairText(text) {
  if (!/[\x80-\xff]/.test(text) || /[^\0-\xff]/.test(text)) return text;
  try { return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(text, c => c.charCodeAt(0))); } catch { return text; }
}

let mediaInfo = null, mediaQueue = Promise.resolve();
function readMedia(file, factsToo) {
  const run = async () => {
    mediaInfo ??= import('./vendor/mediainfo.min.js').then(m => m.mediaInfoFactory({ format: 'object', locateFile: name => new URL(`vendor/${name}`, document.baseURI).href }));
    let tool;
    try { tool = await mediaInfo; } catch (error) { mediaInfo = null; throw error; }
    const result = await tool.analyzeData(file.size, (size, offset) => readSlice(file, offset, offset + size));
    const tracks = result.media?.track || [];
    for (const t of tracks) for (const [k, x] of Object.entries(t)) if (typeof x === 'string') t[k] = repairText(x);
    // WAV artist and album tags are reported under their film meanings.
    const isWav = tracks[0]?.Format === 'Wave';
    const withMusicTags = t => isWav ? { ...t, Performer: t.Performer ?? t.Director, Album: t.Album ?? t.OriginalSourceForm_Name } : t;
    const name = t => t['@type'] + (t['@typeorder'] ? ` ${t['@typeorder']}` : '');
    const facts = !factsToo ? [] : tracks.filter(t => ['General', 'Video', 'Audio', 'Text'].includes(t['@type'])).map(withMusicTags).map(t => ({
      title: { General: 'File contents', Text: 'Subtitles' }[t['@type']] || name(t),
      rows: MEDIA_FACTS.filter(([key]) => t[key] !== undefined && t[key] !== '').map(([key, label, format]) => [label, format ? format(t[key], t) : String(t[key])]).filter(r => r[1])
    }));
    const all = Object.fromEntries(tracks.map(t => [name(t), Object.fromEntries(Object.entries(t).filter(([k]) => !k.startsWith('@')))]));
    return [...facts, ...(tracks.length ? [{ title: 'All MediaInfo fields', tree: all }] : [])];
  };
  // One analysis at a time: the library cannot overlap them.
  return mediaQueue = mediaQueue.then(run, run);
}

/* PDF: pdf-lib, loaded on first use */

async function readPdf(file, head) {
  const rows = [['PDF version', /%PDF-(\d\.\d)/.exec(ascii(head, 0, 1024))?.[1] || 'Unknown']];
  const section = [{ title: 'Document', rows }];
  if (file.size > WHOLE_FILE) { rows.push(['Properties', `Only read for files up to ${fmtSize(WHOLE_FILE)}`]); return section; }
  const { PDFDocument } = await import('./vendor/pdf-lib.min.js');
  let doc, count;
  try {
    doc = await PDFDocument.load(await file.arrayBuffer(), { updateMetadata: false, ignoreEncryption: true });
    count = doc.getPageCount();
  }
  catch (error) { console.warn(error); rows.push(['Error', 'The document structure is damaged.', { warn: true }]); return section; }
  rows.push(['Pages', count.toLocaleString()]);
  if (count) {
    const { width, height } = doc.getPage(0).getSize(), mm = x => Math.round(x / 72 * 25.4);
    rows.push(['Page size', `${mm(width)} × ${mm(height)} mm`]);
  }
  rows.push(['Encrypted', doc.isEncrypted ? 'Yes, so its properties cannot be read' : 'No']);
  if (doc.isEncrypted) return section;
  const date = d => d?.toLocaleString();
  for (const [label, get] of [['Title', () => doc.getTitle()], ['Author', () => doc.getAuthor()], ['Subject', () => doc.getSubject()], ['Keywords', () => doc.getKeywords()],
    ['Creator', () => doc.getCreator()], ['Producer', () => doc.getProducer()], ['Created', () => date(doc.getCreationDate())], ['Changed', () => date(doc.getModificationDate())]]) {
    try { const value = get(); if (value) rows.push([label, value]); } catch { /* one bad property should not hide the rest */ }
  }
  return section;
}

/* Fonts */

async function readFont(file, head) {
  const v = viewOf(head), kind = ascii(head, 0, 4), woff = kind === 'wOFF';
  if (!woff && !['\0\x01\0\0', 'OTTO'].includes(kind)) return [];
  const dir = new Map();
  for (let i = 0, n = v.getUint16(woff ? 12 : 4); i < n; i++) {
    const p = woff ? 44 + i * 20 : 12 + i * 16;
    dir.set(ascii(head, p, 4), woff ? { at: v.getUint32(p + 4), packed: v.getUint32(p + 8), size: v.getUint32(p + 12) } : { at: v.getUint32(p + 8), packed: v.getUint32(p + 12), size: v.getUint32(p + 12) });
  }
  const table = async (name, min) => {
    const t = dir.get(name);
    if (!t) return null;
    let bytes = await readSlice(file, t.at, t.at + t.packed);
    if (t.packed < t.size) bytes = await inflate(bytes);
    return bytes.length >= min ? viewOf(bytes) : null;
  };
  const bytesOf = view => new Uint8Array(view.buffer, view.byteOffset, view.byteLength);

  const strings = {}, english = new Set(), name = await table('name', 6);
  if (name) {
    const base = name.getUint16(4), raw = bytesOf(name);
    for (let i = 0; i < name.getUint16(2) && 18 + i * 12 <= raw.length; i++) {
      const p = 6 + i * 12, platform = name.getUint16(p), id = name.getUint16(p + 6), at = base + name.getUint16(p + 10);
      const isEnglish = platform === 3 && name.getUint16(p + 4) === 0x409;
      if (english.has(id) || (id in strings && !isEnglish)) continue;
      if (isEnglish) english.add(id);
      strings[id] = (platform === 1 ? latin1 : new TextDecoder('utf-16be')).decode(raw.subarray(at, at + name.getUint16(p + 8)));
    }
  }
  const rows = [], metrics = [];
  for (const [id, label] of [[16, 'Family'], [17, 'Style'], [5, 'Version'], [9, 'Designer'], [8, 'Maker']]) {
    const value = strings[id] || strings[id - 15]; // 16 and 17 replace 1 and 2 when present
    if (value && (id > 15 || strings[id])) rows.push([label, value]);
  }
  const [headT, os2, post, hhea, maxp, fvar, cmap] = await Promise.all([table('head', 54), table('OS/2', 78), table('post', 16), table('hhea', 36), table('maxp', 6), table('fvar', 16), table('cmap', 4)]);
  if (maxp) rows.push(['Glyphs', maxp.getUint16(4).toLocaleString()]);
  if (cmap) {
    let best = 0;
    for (let i = 0; i < cmap.getUint16(2); i++) {
      const p = cmap.getUint32(8 + i * 8), format = cmap.getUint16(p);
      let count = 0;
      if (format === 12) for (let g = 0; g < cmap.getUint32(p + 12); g++) count += cmap.getUint32(p + 20 + g * 12) - cmap.getUint32(p + 16 + g * 12) + 1;
      if (format === 4) {
        const segs = cmap.getUint16(p + 6);
        for (let s = 0; s < segs - 2; s += 2) count += cmap.getUint16(p + 14 + s) - cmap.getUint16(p + 16 + segs + s) + 1;
      }
      best = Math.max(best, count);
    }
    if (best) rows.push(['Characters', best.toLocaleString()]);
  }
  if (os2) {
    const weight = os2.getUint16(4), embed = os2.getUint16(8) & 15;
    rows.push(['Weight', `${weight}${{ 100: ' Thin', 200: ' Extra light', 300: ' Light', 400: ' Regular', 500: ' Medium', 600: ' Semibold', 700: ' Bold', 800: ' Extra bold', 900: ' Black' }[weight] || ''}`],
      ['Width', ['', 'Ultra condensed', 'Extra condensed', 'Condensed', 'Semi condensed', 'Normal', 'Semi expanded', 'Expanded', 'Extra expanded', 'Ultra expanded'][os2.getUint16(6)] || 'Unknown'],
      ['Embedding', embed & 8 ? 'Editable' : embed & 4 ? 'Preview and print' : embed & 2 ? 'Restricted' : 'Installable']);
    metrics.push(['Vendor', ascii(bytesOf(os2), 58, 4).trim()], ['Typographic ascender', String(os2.getInt16(68))], ['Typographic descender', String(os2.getInt16(70))], ['Typographic line gap', String(os2.getInt16(72))]);
  }
  if (post) rows.push(['Monospaced', post.getUint32(12) ? 'Yes' : 'No'], ['Italic angle', `${post.getInt32(4) / 65536}°`]);
  if (headT) {
    const date = p => new Date((Number(headT.getBigInt64(p)) - 2082844800) * 1000), units = headT.getUint16(18);
    for (const [label, p] of [['Created', 20], ['Changed', 28]]) if (date(p) > 0) rows.push([label, date(p).toLocaleDateString()]);
    metrics.unshift(['Units per em', String(units)], ['Glyph bounds', `${headT.getInt16(36)}, ${headT.getInt16(38)} to ${headT.getInt16(40)}, ${headT.getInt16(42)}`]);
  }
  if (hhea) metrics.push(['Ascender', String(hhea.getInt16(4))], ['Descender', String(hhea.getInt16(6))], ['Line gap', String(hhea.getInt16(8))]);
  const axes = [];
  if (fvar) for (let i = 0, p = fvar.getUint16(4); i < fvar.getUint16(8); i++, p += fvar.getUint16(10)) {
    const fixed = q => Number((fvar.getInt32(p + q) / 65536).toFixed(3));
    axes.push([strings[fvar.getUint16(p + 18)] || ascii(bytesOf(fvar), p, 4), `${fixed(4)} to ${fixed(12)}, default ${fixed(8)}`]);
  }
  return [{ title: 'Font', rows }, { title: 'Variable axes', rows: axes },
    { title: 'All names', rows: Object.entries(strings).map(([id, text]) => [FONT_NAMES[id] || `Name ${id}`, text]), closed: true },
    { title: 'Metrics', rows: metrics, closed: true },
    { title: 'Tables', rows: [...dir].map(([tag, t]) => [tag, `${FONT_TABLES[tag] || 'Other table'}, ${fmtSize(t.size)}`]), closed: true }];
}

/* ZIP: lists the central directory, without unpacking anything */

async function readZip(file) {
  const tailAt = Math.max(0, file.size - 65557);
  const tail = await readSlice(file, tailAt, file.size);
  const t = viewOf(tail);
  let p = tail.length - 22;
  while (p >= 0 && t.getUint32(p, true) !== 0x06054b50) p--;
  if (p < 0) throw new Error('No ZIP directory found');
  const size = t.getUint32(p + 12, true), at = t.getUint32(p + 16, true);
  if (at === 0xffffffff) throw new Error('ZIP64 is not supported');
  const dir = await readSlice(file, at, at + size);
  const d = viewOf(dir), entries = [];
  for (let q = 0; q + 46 <= dir.length && d.getUint32(q, true) === 0x02014b50;) {
    const n = d.getUint16(q + 28, true);
    entries.push({ name: utf8.decode(dir.subarray(q + 46, q + 46 + n)), size: d.getUint32(q + 24, true), packed: d.getUint32(q + 20, true), locked: Boolean(d.getUint16(q + 8, true) & 1) });
    q += 46 + n + d.getUint16(q + 30, true) + d.getUint16(q + 32, true);
  }
  return entries;
}

/* ELF */

async function readElf(file, head) {
  const wide = head[4] === 2, le = head[5] === 1, h = viewOf(head);
  const word = (v, p) => wide ? Number(v.getBigUint64(p, le)) : v.getUint32(p, le);
  const at = wide ? { entry: 24, ph: 32, sh: 40, rest: 52 } : { entry: 24, ph: 28, sh: 32, rest: 40 };
  const [phSize, phCount, shSize, shCount, shNames] = [2, 4, 6, 8, 10].map(i => h.getUint16(at.rest + i, le));
  const type = h.getUint16(16, le), machine = h.getUint16(18, le);
  const rows = [['Class', wide ? '64-bit' : '32-bit'], ['Byte order', le ? 'Little endian' : 'Big endian'], ['Machine', ELF.machine[machine] || hexNum(machine)],
    ['Type', ELF.type[type] || hexNum(type)], ['System', ELF.osabi[head[7]] || String(head[7])], ['Entry point', hexNum(word(h, at.entry)), { mono: true }]];
  const list = async (from, count, size, read) => {
    const bytes = await readSlice(file, from, from + count * size), v = viewOf(bytes);
    return Array.from({ length: size ? Math.floor(bytes.length / size) : 0 }, (_, i) => read(v, i * size));
  };
  const segments = await list(word(h, at.ph), phCount, phSize, (v, p) => ({
    type: v.getUint32(p, le), flags: v.getUint32(p + (wide ? 4 : 24), le), at: word(v, p + (wide ? 8 : 4)), size: word(v, p + (wide ? 32 : 16)) }));
  const sections = await list(word(h, at.sh), shCount, shSize, (v, p) => ({
    name: v.getUint32(p, le), type: v.getUint32(p + 4, le), flags: word(v, p + 8), at: word(v, p + (wide ? 24 : 16)), size: word(v, p + (wide ? 32 : 20)), link: v.getUint32(p + (wide ? 40 : 24), le) }));
  const textAt = (bytes, p) => utf8.decode(bytes.subarray(p, Math.max(p, bytes.indexOf(0, p))));
  const load = s => readSlice(file, s.at, s.at + Math.min(s.size, WHOLE_FILE));

  const interp = segments.find(s => s.type === 3);
  if (interp) rows.push(['Interpreter', textAt(await load(interp), 0)]);
  const dynamic = sections.find(s => s.type === 6);
  if (dynamic && sections[dynamic.link]) {
    const names = await load(sections[dynamic.link]), v = viewOf(await load(dynamic)), step = wide ? 16 : 8, found = { 1: [], 14: [] };
    for (let p = 0; p + step <= v.byteLength; p += step) found[word(v, p)]?.push(textAt(names, word(v, p + step / 2)));
    if (found[14].length) rows.push(['Library name', found[14][0]]);
    if (found[1].length) rows.push(['Needs', found[1].join(', ')]);
  }
  if (sections.length) rows.push(['Debug symbols', sections.some(s => s.type === 2) ? 'Has a symbol table' : 'Stripped']);
  const names = sections[shNames] ? await load(sections[shNames]) : new Uint8Array();
  const flags = n => Object.entries(ELF.sectionFlags).filter(([bit]) => bit < 0x800 && n & bit).map(([, text]) => text.toLowerCase());
  return [{ title: 'Executable', rows },
    { title: 'Segments', closed: true, rows: segments.map(s => [ELF.segment[s.type] || hexNum(s.type), `${[[4, 'read'], [2, 'write'], [1, 'execute']].filter(([b]) => s.flags & b).map(x => x[1]).join(', ') || 'no access'}, ${fmtSize(s.size)} at ${hexNum(s.at)}`]) },
    { title: 'Sections', closed: true, rows: sections.slice(1).map(s => [textAt(names, s.name) || '(no name)', [ELF.section[s.type] || `Type ${hexNum(s.type)}`, `${fmtSize(s.size)} at ${hexNum(s.at)}`, ...flags(s.flags)].join(', ')]) }];
}
