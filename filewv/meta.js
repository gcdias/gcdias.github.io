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

/* ---------- Readers: each returns [title, [[label, value, options]]] or null ---------- */

const TIFF_TAGS = {
  0x010f: 'Make', 0x0110: 'Model', 0x0112: 'Orientation', 0x0131: 'Software', 0x013b: 'Artist', 0x8298: 'Copyright', 0x010e: 'Description',
  0x829a: 'Exposure', 0x829d: 'Aperture', 0x8827: 'ISO', 0x9003: 'Taken', 0x920a: 'Focal length', 0xa405: 'Focal length (35 mm)', 0xa434: 'Lens'
};
const ORIENTATION = [, 'Normal', 'Mirrored', 'Rotated 180°', 'Mirrored, rotated 180°', 'Mirrored, rotated 90° left', 'Rotated 90° right', 'Mirrored, rotated 90° right', 'Rotated 90° left'];

function readTiff(bytes) {
  const v = viewOf(bytes);
  const le = v.getUint16(0) === 0x4949;
  if (v.getUint16(2, le) !== 42) return null;
  const SIZE = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8];
  const readIfd = at => {
    const tags = new Map();
    if (!at || at + 2 > bytes.length) return tags;
    const count = v.getUint16(at, le);
    for (let i = 0; i < count; i++) {
      const e = at + 2 + i * 12;
      if (e + 12 > bytes.length) break;
      const type = v.getUint16(e + 2, le), n = v.getUint32(e + 4, le);
      const size = (SIZE[type] || 0) * n;
      const p = size > 4 ? v.getUint32(e + 8, le) : e + 8;
      if (!size || size > 65536 || p + size > bytes.length) continue;
      if (type === 2) { tags.set(v.getUint16(e, le), utf8.decode(bytes.subarray(p, p + n)).replace(/\0.*$/s, '').trim()); continue; }
      const values = [];
      for (let k = 0; k < Math.min(n, 16); k++) {
        const q = p + k * SIZE[type];
        if (type === 3) values.push(v.getUint16(q, le));
        else if (type === 4) values.push(v.getUint32(q, le));
        else if (type === 5) values.push(v.getUint32(q, le) / v.getUint32(q + 4, le));
        else if (type === 9) values.push(v.getInt32(q, le));
        else if (type === 10) values.push(v.getInt32(q, le) / v.getInt32(q + 4, le));
        else values.push(bytes[q]);
      }
      tags.set(v.getUint16(e, le), values);
    }
    return tags;
  };
  const main = readIfd(v.getUint32(4, le));
  const all = new Map([...main, ...readIfd(main.get(0x8769)?.[0])]);
  const rows = [];
  for (const [id, label] of Object.entries(TIFF_TAGS)) {
    const value = all.get(Number(id));
    if (value === undefined || value === '') continue;
    const x = value[0];
    let text = typeof value === 'string' ? value : String(x);
    if (label === 'Orientation') text = ORIENTATION[x] || text;
    if (label === 'Exposure') text = x > 0 && x < 0.4 ? `1/${Math.round(1 / x)} s` : `${x} s`;
    if (label === 'Aperture') text = `f/${Number(x.toFixed(1))}`;
    if (label.startsWith('Focal')) text = `${Number(x.toFixed(1))} mm`;
    if (label === 'Taken') text = text.replace(/^(\d+):(\d+):/, '$1-$2-');
    rows.push([label, text]);
  }
  const gps = readIfd(main.get(0x8825)?.[0]);
  const deg = (id, ref, neg) => {
    const a = gps.get(id);
    return a?.length === 3 ? (a[0] + a[1] / 60 + a[2] / 3600) * (gps.get(ref) === neg ? -1 : 1) : NaN;
  };
  const lat = deg(2, 1, 'S'), lon = deg(4, 3, 'W');
  if (Number.isFinite(lat) && Number.isFinite(lon)) {
    const at = `${lat.toFixed(5)}, ${lon.toFixed(5)}`;
    rows.push(['Location', at, { href: `https://www.openstreetmap.org/?mlat=${lat.toFixed(5)}&mlon=${lon.toFixed(5)}#map=15/${lat.toFixed(5)}/${lon.toFixed(5)}` }]);
  }
  return rows.length ? ['Photo', rows] : null;
}

function readImage(bytes) {
  const v = viewOf(bytes);
  if (v.getUint16(0) === 0xffd8) {
    for (let p = 2; p + 4 < bytes.length && bytes[p] === 0xff;) {
      const len = v.getUint16(p + 2);
      if (bytes[p + 1] === 0xe1 && ascii(bytes, p + 4, 6) === 'Exif\0\0') return readTiff(bytes.subarray(p + 10, p + 2 + len));
      if (bytes[p + 1] === 0xda) break;
      p += 2 + len;
    }
    return null;
  }
  const start = ascii(bytes, 0, 4);
  if (start === 'II*\0' || start === 'MM\0*') return readTiff(bytes);
  if (start === '\x89PNG') {
    const color = { 0: 'greyscale', 2: 'RGB', 3: 'palette', 4: 'greyscale + alpha', 6: 'RGBA' }[bytes[25]];
    const rows = [['Colour', `${bytes[24]}-bit ${color || ''}`]];
    for (let p = 8; p + 8 < bytes.length;) {
      const len = v.getUint32(p), type = ascii(bytes, p + 4, 4), body = bytes.subarray(p + 8, p + 8 + len);
      if (type === 'eXIf') rows.push(...(readTiff(body)?.[1] || []));
      if (type === 'tEXt') {
        const cut = body.indexOf(0);
        rows.push([ascii(body, 0, cut), latin1.decode(body.subarray(cut + 1)).slice(0, 500)]);
      }
      p += 12 + len;
    }
    return ['Image data', rows];
  }
  if (start === 'RIFF') {
    for (let p = 12; p + 8 < bytes.length;) {
      const len = v.getUint32(p + 4, true);
      if (ascii(bytes, p, 4) === 'EXIF') {
        const body = bytes.subarray(p + 8, p + 8 + len);
        return readTiff(ascii(body, 0, 4) === 'Exif' ? body.subarray(6) : body);
      }
      p += 8 + len + (len & 1);
    }
  }
  return null;
}

const ID3 = {
  TIT2: 'Title', TPE1: 'Artist', TALB: 'Album', TDRC: 'Year', TYER: 'Year', TCON: 'Genre', TRCK: 'Track', TCOM: 'Composer',
  TT2: 'Title', TP1: 'Artist', TAL: 'Album', TYE: 'Year', TCO: 'Genre', TRK: 'Track', TCM: 'Composer'
};

function readId3(bytes) {
  const v = viewOf(bytes), major = bytes[3];
  const syncsafe = p => bytes[p] << 21 | bytes[p + 1] << 14 | bytes[p + 2] << 7 | bytes[p + 3];
  const end = Math.min(bytes.length, 10 + syncsafe(6));
  const old = major === 2, head = old ? 6 : 10;
  const rows = [];
  let p = 10;
  if (bytes[5] & 0x40 && !old) p += major === 4 ? syncsafe(10) : 4 + v.getUint32(10);
  while (p + head < end && bytes[p]) {
    const id = ascii(bytes, p, old ? 3 : 4);
    const len = old ? bytes[p + 3] << 16 | bytes[p + 4] << 8 | bytes[p + 5] : major === 4 ? syncsafe(p + 4) : v.getUint32(p + 4);
    if (ID3[id] && len > 1) {
      const body = bytes.subarray(p + head + 1, p + head + len);
      const enc = [ 'latin1', body[0] === 0xfe ? 'utf-16be' : 'utf-16le', 'utf-16be', 'utf-8' ][bytes[p + head]] || 'latin1';
      const text = new TextDecoder(enc).decode(body).replace(/\0+$/, '').replace(/\0/g, ', ');
      if (text) rows.push([ID3[id], text]);
    }
    p += head + len;
  }
  return rows;
}

function readVorbisComments(bytes) {
  const v = viewOf(bytes);
  const names = { TITLE: 'Title', ARTIST: 'Artist', ALBUM: 'Album', DATE: 'Date', GENRE: 'Genre', TRACKNUMBER: 'Track', COMPOSER: 'Composer', COMMENT: 'Comment' };
  const rows = [];
  let p = 4 + v.getUint32(0, true);
  const count = v.getUint32(p, true);
  p += 4;
  for (let i = 0; i < count && p + 4 <= bytes.length; i++) {
    const len = v.getUint32(p, true);
    const [key, ...value] = utf8.decode(bytes.subarray(p + 4, p + 4 + len)).split('=');
    if (names[key.toUpperCase()]) rows.push([names[key.toUpperCase()], value.join('=')]);
    p += 4 + len;
  }
  return rows;
}

async function readAudio(file, head) {
  const v = viewOf(head), start = ascii(head, 0, 4);
  const rows = [];
  const format = (rate, channels, bits) => rows.push(
    ['Sample rate', `${rate / 1000} kHz`], ['Channels', channels === 1 ? 'Mono' : channels === 2 ? 'Stereo' : String(channels)],
    ...(bits ? [['Bit depth', `${bits}-bit`]] : []));
  if (start.startsWith('ID3')) {
    const size = 10 + (head[6] << 21 | head[7] << 14 | head[8] << 7 | head[9]);
    rows.push(...readId3(size > head.length ? await readSlice(file, 0, Math.min(size, 16 << 20)) : head));
  } else if (start === 'fLaC') {
    for (let p = 4, last = false; !last && p + 4 < head.length;) {
      last = head[p] > 127;
      const type = head[p] & 127, len = v.getUint32(p) & 0xffffff;
      if (type === 0) {
        const x = v.getUint32(p + 14);
        format(x >>> 12, (x >>> 9 & 7) + 1, (x >>> 4 & 31) + 1);
      }
      if (type === 4) rows.push(...readVorbisComments(head.subarray(p + 4, p + 4 + len)));
      p += 4 + len;
    }
  } else if (start === 'RIFF') {
    for (let p = 12; p + 24 < head.length;) {
      if (ascii(head, p, 4) === 'fmt ') { format(v.getUint32(p + 12, true), v.getUint16(p + 10, true), v.getUint16(p + 22, true)); break; }
      p += 8 + v.getUint32(p + 4, true);
    }
  } else if (start === 'OggS') {
    const text = ascii(head, 0, 65536);
    const vorbis = text.indexOf('\x03vorbis'), opus = text.indexOf('OpusTags');
    rows.push(['Codec', opus >= 0 ? 'Opus' : vorbis >= 0 ? 'Vorbis' : 'Unknown']);
    if (opus >= 0) rows.push(...readVorbisComments(head.subarray(opus + 8)));
    else if (vorbis >= 0) rows.push(...readVorbisComments(head.subarray(vorbis + 7)));
  }
  return rows.length ? ['Audio data', rows] : null;
}

async function readFont(file, head) {
  if (!['\0\x01\0\0', 'OTTO'].includes(ascii(head, 0, 4))) return null;
  const v = viewOf(head), tables = {};
  for (let i = 0; i < v.getUint16(4); i++) {
    const p = 12 + i * 16;
    tables[ascii(head, p, 4)] = [v.getUint32(p + 8), v.getUint32(p + 12)];
  }
  const table = async name => tables[name] && readSlice(file, tables[name][0], tables[name][0] + tables[name][1]);
  const names = await table('name'), maxp = await table('maxp');
  const rows = [], found = {};
  if (names) {
    const n = viewOf(names), base = n.getUint16(4);
    for (let i = 0; i < n.getUint16(2); i++) {
      const p = 6 + i * 12, platform = n.getUint16(p), id = n.getUint16(p + 6);
      const raw = names.subarray(base + n.getUint16(p + 10), base + n.getUint16(p + 10) + n.getUint16(p + 8));
      const english = platform === 3 && n.getUint16(p + 4) === 0x409;
      if (english || !(id in found)) found[id] = (platform === 1 ? latin1 : new TextDecoder('utf-16be')).decode(raw);
    }
  }
  for (const [id, label] of [[1, 'Family'], [2, 'Style'], [5, 'Version'], [9, 'Designer'], [0, 'Copyright'], [13, 'Licence']]) {
    if (found[id]) rows.push([label, found[id]]);
  }
  if (maxp) rows.push(['Glyphs', viewOf(maxp).getUint16(4).toLocaleString()]);
  return ['Font', rows];
}

// Lists a ZIP file from its central directory, without unpacking anything.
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

function readElf(head) {
  const v = viewOf(head), le = head[5] === 1;
  const machine = { 3: 'x86', 8: 'MIPS', 40: 'ARM', 62: 'x86-64', 183: 'ARM64', 243: 'RISC-V' };
  const type = { 1: 'Object file', 2: 'Executable', 3: 'Shared object or PIE', 4: 'Core dump' };
  const m = v.getUint16(18, le);
  return ['Executable', [['Class', head[4] === 2 ? '64-bit' : '32-bit'], ['Byte order', le ? 'Little endian' : 'Big endian'],
    ['Machine', machine[m] || `0x${m.toString(16)}`], ['Type', type[v.getUint16(16, le)] || 'Other']]];
}
