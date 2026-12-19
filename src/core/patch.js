'use strict';
// Дельта-оновлення portable-збірки: маніфест файлів (sha256) + patch-zip
// лише зі зміненими файлами. Формат патчу: звичайний zip (store/deflate на
// файл, не solid), у корені __patch.json:
//   { format, fromVersion, toVersion, platform,
//     files: { <relPath>: { sha256, size, mode } }, deleted: [<relPath>] }
// Файли в zip лежать за тими самими відносними шляхами, що в застосунку.
// Симлінки в патч потрапляють вмістом цілі (файл), а не лінком, — працює на всіх ОС.
// Electron-хук asar перехоплює шляхи *.asar через звичайний fs: читання/
// копіювання app.asar падає з «Invalid package <path>». Тому файлові операції
// в апдейтері — через original-fs; у чистому Node (тести, білд) його нема — fallback.
let fs;
try { fs = require('original-fs'); } catch (_) { fs = require('node:fs'); }
const path = require('node:path');
const crypto = require('node:crypto');
const zlib = require('node:zlib');

const PATCH_META_NAME = '__patch.json';
const MANIFEST_FORMAT = 'logika-offline-manifest';
const PATCH_FORMAT = 'logika-offline-patch';
// Великі файли (exe, libpython…) у маніфесті мають хеші 1-МБ чанків: патч
// містить лише змінені чанки (<rel>.part-<index>), решта копіюється зі
// старої копії файлу на місці. Поріг — щоб не ускладнювати дрібні файли.
const CHUNK_SIZE = 1024 * 1024;
const LARGE_FILE_THRESHOLD = 8 * 1024 * 1024;

// --- CRC32 (для zip-writer) ---
const CRC_TABLE = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function sha256Buffer(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}
function hashFile(file) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha256');
    const s = fs.createReadStream(file);
    s.on('data', (d) => h.update(d));
    s.on('end', () => resolve(h.digest('hex')));
    s.on('error', reject);
  });
}

function isSafeRel(rel) {
  if (typeof rel !== 'string' || !rel || rel.startsWith('/') || rel.startsWith('\\') || /^[a-zA-Z]:/.test(rel)) return false;
  return rel.split(/[\\/]/).every((seg) => seg !== '' && seg !== '.' && seg !== '..');
}
function toOSPath(base, rel) {
  return path.join(base, ...String(rel).split('/'));
}

// Список файлів дерева (posix-шляхи, без директорій; симлінки — окремими записами).
function walkFiles(rootDir) {
  const out = [];
  const stack = [''];
  while (stack.length) {
    const rel = stack.pop();
    const abs = rel ? path.join(rootDir, ...rel.split('/')) : rootDir;
    const entries = fs.readdirSync(abs, { withFileTypes: true });
    for (const e of entries) {
      const childRel = rel ? rel + '/' + e.name : e.name;
      // Dirent у symlink-to-dir каже isDirectory()=false; перевіряємо lstat нижче в маніфесті.
      if (e.isDirectory()) stack.push(childRel);
      else out.push(childRel);
    }
  }
  return out.sort();
}

function hashBufferChunks(buf, chunkSize) {
  const out = [];
  for (let off = 0; off < buf.length; off += chunkSize) {
    out.push(sha256Buffer(buf.subarray(off, Math.min(buf.length, off + chunkSize))));
  }
  return out;
}

// Маніфест одного дерева: { format, version, platform, files: { rel: {sha256,size,mode,link?,chunks?,chunkSize?} } }
async function createManifest(rootDir, { version = '', platform = '', chunkSize = CHUNK_SIZE, largeThreshold = LARGE_FILE_THRESHOLD } = {}) {
  const files = {};
  for (const rel of walkFiles(rootDir)) {
    const abs = toOSPath(rootDir, rel);
    const lst = fs.lstatSync(abs);
    const mode = lst.mode & 0o777;
    if (lst.isSymbolicLink()) {
      const target = fs.readlinkSync(abs);
      let sha256, size, chunks;
      try {
        const st = fs.statSync(abs);
        if (!st.isFile()) continue;
        size = st.size;
        if (size > largeThreshold) {
          const data = fs.readFileSync(abs);
          sha256 = sha256Buffer(data);
          chunks = hashBufferChunks(data, chunkSize);
        } else {
          sha256 = await hashFile(abs);
        }
      } catch (_) {
        sha256 = sha256Buffer(Buffer.from(target));
        size = Buffer.byteLength(target);
      }
      files[rel] = chunks ? { sha256, size, mode, link: target, chunks, chunkSize } : { sha256, size, mode, link: target };
    } else if (lst.isFile()) {
      if (lst.size > largeThreshold) {
        const data = fs.readFileSync(abs);
        files[rel] = { sha256: sha256Buffer(data), size: lst.size, mode, chunks: hashBufferChunks(data, chunkSize), chunkSize };
      } else {
        files[rel] = { sha256: await hashFile(abs), size: lst.size, mode };
      }
    }
  }
  return { format: MANIFEST_FORMAT, version: String(version), platform: String(platform), files };
}

function sameEntry(a, b) {
  return !!a && !!b && a.sha256 === b.sha256 && a.size === b.size && (a.link || '') === (b.link || '');
}
// Різниця двох маніфестів: upserted — додати/оновити, deleted — видалити.
function diffManifests(prevFiles, nextFiles) {
  const upserted = [];
  const deleted = [];
  for (const rel of Object.keys(nextFiles).sort()) {
    if (!sameEntry(prevFiles[rel], nextFiles[rel])) upserted.push(rel);
  }
  for (const rel of Object.keys(prevFiles).sort()) {
    if (!(rel in nextFiles)) deleted.push(rel);
  }
  return { upserted, deleted };
}

// --- Мінімальний zip-writer (deflate, фіксована дата 1980-01-01 — відтворювано) ---
function writeZip(entries, destPath) {
  const localChunks = [];
  const centralChunks = [];
  let offset = 0;
  const DOS_TIME = 0;
  const DOS_DATE = 0x21; // 1980-01-01
  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, 'utf8');
    const data = entry.data != null ? entry.data : fs.readFileSync(entry.filePath);
    const compressed = zlib.deflateRawSync(data, { level: 9 });
    const crc = crc32(data);
    const extAttrs = ((entry.mode != null ? entry.mode : 0o644) << 16) >>> 0;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // UTF-8 імена
    local.writeUInt16LE(8, 8); // deflate
    local.writeUInt16LE(DOS_TIME, 10);
    local.writeUInt16LE(DOS_DATE, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    localChunks.push(local, nameBuf, compressed);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt16LE(DOS_TIME, 12);
    central.writeUInt16LE(DOS_DATE, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(compressed.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(extAttrs, 38);
    central.writeUInt32LE(offset, 42);
    centralChunks.push(central, nameBuf);
    offset += local.length + nameBuf.length + compressed.length;
  }
  const centralStart = offset;
  const centralSize = centralChunks.reduce((n, c) => n + c.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralSize, 12);
  end.writeUInt32LE(centralStart, 16);
  fs.mkdirSync(path.dirname(destPath), { recursive: true });
  fs.writeFileSync(destPath, Buffer.concat([...localChunks, ...centralChunks, end]));
  return destPath;
}

// Побудувати patch-zip з дерева newDir за різницею з prevManifest.
async function buildPatchZip({ prevManifest, newDir, fromVersion, toVersion, platform, outPath, chunkSize = CHUNK_SIZE, largeThreshold = LARGE_FILE_THRESHOLD }) {
  const newManifest = await createManifest(newDir, { version: toVersion, platform, chunkSize, largeThreshold });
  const { upserted, deleted } = diffManifests(prevManifest.files || {}, newManifest.files);
  const metaFiles = {};
  const entries = [];
  for (const rel of upserted) {
    const e = newManifest.files[rel];
    const prevE = (prevManifest.files || {})[rel];
    const canChunk = !!(e.chunks && prevE && prevE.chunks && e.chunkSize && prevE.chunkSize === e.chunkSize && prevE.chunks.length === e.chunks.length);
    if (canChunk) {
      const changedIdx = [];
      e.chunks.forEach((ch, i) => { if (ch !== prevE.chunks[i]) changedIdx.push(i); });
      if (changedIdx.length > 0 && changedIdx.length * 2 <= e.chunks.length) {
        metaFiles[rel] = {
          sha256: e.sha256, size: e.size, mode: e.mode, chunked: true, chunkSize: e.chunkSize,
          chunks: changedIdx.map((i) => ({ index: i, sha256: e.chunks[i], size: Math.min(e.chunkSize, e.size - i * e.chunkSize) })),
        };
        const data = fs.readFileSync(toOSPath(newDir, rel));
        for (const i of changedIdx) {
          entries.push({ name: rel + '.part-' + i, data: data.subarray(i * e.chunkSize, Math.min(data.length, (i + 1) * e.chunkSize)), mode: e.mode });
        }
        continue;
      }
    }
    metaFiles[rel] = { sha256: e.sha256, size: e.size, mode: e.mode };
    entries.push({ name: rel, filePath: toOSPath(newDir, rel), mode: e.mode });
  }
  const meta = {
    format: PATCH_FORMAT,
    fromVersion: String(fromVersion),
    toVersion: String(toVersion),
    platform: String(platform),
    files: metaFiles,
    deleted,
  };
  entries.push({ name: PATCH_META_NAME, data: Buffer.from(JSON.stringify(meta), 'utf8'), mode: 0o644 });
  writeZip(entries, outPath);
  return { outPath, meta, newManifest, upserted, deleted, patchSize: fs.statSync(outPath).size };
}

function validatePatchMeta(meta, { fromVersion, toVersion, platform } = {}) {
  if (!meta || meta.format !== PATCH_FORMAT) throw new Error('Невірний формат патчу оновлення');
  if (fromVersion != null && String(meta.fromVersion) !== String(fromVersion)) throw new Error('Патч не від цієї версії (очікувався від ' + fromVersion + ', патч від ' + meta.fromVersion + ')');
  if (toVersion != null && String(meta.toVersion) !== String(toVersion)) throw new Error('Патч не до цієї версії');
  if (platform != null && meta.platform && String(meta.platform) !== String(platform)) throw new Error('Патч не для цієї платформи');
  for (const rel of [...Object.keys(meta.files || {}), ...(meta.deleted || [])]) {
    if (!isSafeRel(rel)) throw new Error('Небезпечний шлях у патчі: ' + rel);
  }
  for (const [rel, f] of Object.entries(meta.files || {})) {
    if (f && f.chunked) {
      if (!Number.isInteger(f.chunkSize) || f.chunkSize <= 0 || !Array.isArray(f.chunks)) throw new Error('Битий чанковий запис у патчі: ' + rel);
      for (const ch of f.chunks) {
        if (!Number.isInteger(ch.index) || ch.index < 0 || typeof ch.sha256 !== 'string' || !Number.isInteger(ch.size)) throw new Error('Битий чанк у патчі: ' + rel);
      }
    }
  }
  return meta;
}

// Перевірити розпакований патч: кожен файл є, розмір і sha256 збігаються з метою.
async function verifyPatchFiles(patchDir, meta) {
  for (const [rel, expected] of Object.entries(meta.files || {})) {
    if (expected && expected.chunked) {
      for (const ch of expected.chunks) {
        const partAbs = toOSPath(patchDir, rel + '.part-' + ch.index);
        let pst;
        try { pst = fs.statSync(partAbs); } catch (_) { throw new Error('У патчі бракує чанка ' + rel + ' #' + ch.index); }
        if (pst.size !== ch.size) throw new Error('Розмір чанка не збігається: ' + rel + ' #' + ch.index);
        if ((await hashFile(partAbs)) !== ch.sha256) throw new Error('Контрольна сума чанка не збігається: ' + rel + ' #' + ch.index);
      }
      continue;
    }
    const abs = toOSPath(patchDir, rel);
    let st;
    try { st = fs.statSync(abs); } catch (_) { throw new Error('У патчі бракує файлу ' + rel); }
    if (!st.isFile()) throw new Error('У патчі не файл: ' + rel);
    if (st.size !== expected.size) throw new Error('Розмір не збігається у патчі: ' + rel);
    const actual = await hashFile(abs);
    if (actual !== expected.sha256) throw new Error('Контрольна сума не збігається у патчі: ' + rel);
  }
  return true;
}

// Видалення з повтором: на Windows файл іноді зайнятий антивірусом/індексом
// (EBUSY) — короткі спроби зазвичай це вирішують.
function rmRetry(p, attempts = 5) {
  let lastErr = null;
  for (let i = 0; i < attempts; i++) {
    try { fs.rmSync(p, { force: true, recursive: true }); return; }
    catch (e) { lastErr = e; const until = Date.now() + 300; while (Date.now() < until) { } }
  }
  throw lastErr;
}

// Накласти перевірений патч на mergedDir (копію поточного застосунку):
// видалити deleted, скопіювати upserted із patchDir.
function applyPatchOverlay(patchDir, mergedDir, meta, onProgress) {
  validatePatchMeta(meta);
  for (const rel of meta.deleted || []) {
    rmRetry(toOSPath(mergedDir, rel));
  }
  const rels = Object.keys(meta.files || {}).sort();
  rels.forEach((rel, i) => {
    const dst = toOSPath(mergedDir, rel);
    const metaEntry = meta.files[rel];
    if (metaEntry && metaEntry.chunked) {
      const cs = metaEntry.chunkSize;
      const parts = new Map(metaEntry.chunks.map((ch) => [ch.index, fs.readFileSync(toOSPath(patchDir, rel + '.part-' + ch.index))]));
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      const tmpDst = dst + '.chunk-tmp';
      const oldFd = fs.existsSync(dst) ? fs.openSync(dst, 'r') : null;
      const outFd = fs.openSync(tmpDst, 'w');
      try {
        const chunkCount = Math.ceil(metaEntry.size / cs);
        for (let ci = 0; ci < chunkCount; ci++) {
          const start = ci * cs;
          const len = Math.min(cs, metaEntry.size - start);
          let buf = parts.get(ci);
          if (!buf) {
            if (oldFd == null) throw new Error('Немає старого файлу для реконструкції чанків: ' + rel);
            buf = Buffer.alloc(len);
            const read = fs.readSync(oldFd, buf, 0, len, start);
            if (read !== len) throw new Error('Старий файл коротший за очікуваний: ' + rel);
          }
          fs.writeSync(outFd, buf);
        }
      } finally {
        try { fs.closeSync(outFd); } catch (_) {}
        if (oldFd != null) { try { fs.closeSync(oldFd); } catch (_) {} }
      }
      rmRetry(dst);
      fs.renameSync(tmpDst, dst);
      if (metaEntry.mode != null) { try { fs.chmodSync(dst, metaEntry.mode); } catch (_) {} }
      const actualHash = sha256Buffer(fs.readFileSync(dst));
      if (actualHash !== metaEntry.sha256) throw new Error('Контрольна сума зібраного файлу не збігається: ' + rel);
      if (onProgress) onProgress(i + 1, rels.length);
      return;
    }
    const src = toOSPath(patchDir, rel);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    rmRetry(dst);
    fs.copyFileSync(src, dst);
    const mode = meta.files[rel] && meta.files[rel].mode;
    if (mode != null) { try { fs.chmodSync(dst, mode); } catch (_) {} }
    if (onProgress) onProgress(i + 1, rels.length);
  });
  return { deleted: (meta.deleted || []).length, upserted: rels.length };
}

module.exports = {
  PATCH_META_NAME, MANIFEST_FORMAT, PATCH_FORMAT, CHUNK_SIZE, LARGE_FILE_THRESHOLD,
  crc32, sha256Buffer, hashFile, isSafeRel, toOSPath,
  walkFiles, createManifest, diffManifests, writeZip, buildPatchZip,
  validatePatchMeta, verifyPatchFiles, applyPatchOverlay,
};
