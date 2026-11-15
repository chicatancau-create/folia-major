const fsp = require('fs').promises;
const fs = require('fs');
const path = require('path');
const http = require('http');
const crypto = require('crypto');

// electron/wallpaperEngineBridge.cjs
// Turns the wallpaper currently applied by Wallpaper Engine into a local cover asset, so a library
// card can paint the user's own desktop sky instead of a placeholder.
//
// Why the WebAPI: Windows only keeps `TranscodedWallpaper`, and with Wallpaper Engine running that
// file is a stale snapshot of some *other* wallpaper (measured on this machine: a purple halo JPEG
// while the desktop showed a Milky Way). The WebAPI is the only channel that answers "which scene is
// applied right now", and it needs the user to tick "allow remote requests" in Wallpaper Engine —
// while that is off nothing listens on 34897 and every call here resolves to null.
//
// Workshop scenes ship as a packed `scene.pkg` with their textures embedded, so the sky is pulled out
// of the container rather than read as a loose file. Plain image/video wallpapers are used directly.

const WE_API_HOST = '127.0.0.1';
const WE_API_PORT = 34897;
const WE_API_TIMEOUT_MS = 2500;

// A cover is painted at most ~1k px wide; anything bigger is wasted bytes in the asset store.
const MAX_TEXTURE_BYTES = 8 * 1024 * 1024;
const MIN_TEXTURE_AREA = 512 * 256;
const MAX_TEXTURE_AREA = 4096 * 2048;
// How far past a magic byte to look for the container's end marker.
const TERMINATOR_SCAN_BYTES = 40 * 1024 * 1024;
const SCAN_CHUNK_BYTES = 4 * 1024 * 1024;
// Long enough that a JPEG SOF* sitting behind other segments is still visible in one window.
const SCAN_OVERLAP_BYTES = 4096;
const POLL_INTERVAL_MS = 60_000;

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const JPEG_MAGIC = Buffer.from([0xff, 0xd8, 0xff]);
const PNG_IEND = Buffer.from('IEND', 'ascii');

const requestScheme = (index) => new Promise((resolve) => {
  const request = http.get(
    { host: WE_API_HOST, port: WE_API_PORT, path: `/v1/wallpaper?index=${index}`, timeout: WE_API_TIMEOUT_MS },
    (response) => {
      let body = '';
      response.setEncoding('utf8');
      response.on('data', (chunk) => { body += chunk; });
      response.on('end', () => {
        if (response.statusCode !== 200) { resolve(null); return; }
        try {
          const parsed = JSON.parse(body);
          resolve(parsed && typeof parsed === 'object' ? parsed : null);
        } catch {
          resolve(null);
        }
      });
    },
  );
  // Node's http ignores *_proxy env vars, which is exactly what we want here: a request to a local
  // app must not be routed through the system proxy.
  request.on('error', () => resolve(null));
  request.on('timeout', () => { request.destroy(); resolve(null); });
});

const toPositiveInt = (value) => {
  const number = Number(value);
  return Number.isSafeInteger(number) && number > 0 ? number : null;
};

/** Read the dimensions out of a PNG IHDR or a JPEG SOF* header sitting at `offset`. */
const readDimensions = (buffer, offset) => {
  if (buffer.compare(PNG_MAGIC, 0, PNG_MAGIC.length, offset, offset + PNG_MAGIC.length) === 0) {
    if (buffer.length < offset + 24 || buffer.subarray(offset + 12, offset + 16).toString('ascii') !== 'IHDR') return null;
    return { kind: 'png', width: buffer.readUInt32BE(offset + 16), height: buffer.readUInt32BE(offset + 20) };
  }
  if (buffer.compare(JPEG_MAGIC, 0, JPEG_MAGIC.length, offset, offset + JPEG_MAGIC.length) === 0) {
    let cursor = offset + JPEG_MAGIC.length;
    while (cursor + 9 < buffer.length) {
      if (buffer[cursor] !== 0xff) { cursor += 1; continue; }
      const marker = buffer[cursor + 1];
      // SOF0..SOF3 and SOF5..SOF7 carry the frame dimensions; everything else is a skip segment.
      if ((marker >= 0xc0 && marker <= 0xc3) || (marker >= 0xc5 && marker <= 0xc7)) {
        return { kind: 'jpeg', width: buffer.readUInt16BE(cursor + 7), height: buffer.readUInt16BE(cursor + 5) };
      }
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { cursor += 2; continue; }
      cursor += 2 + buffer.readUInt16BE(cursor + 2);
    }
    return null;
  }
  return null;
};

const mimeTypeFor = (kind) => (kind === 'png' ? 'image/png' : 'image/jpeg');

/**
 * Slice one embedded image out of a container: find its end marker, reject anything oversized.
 * Returns null when the candidate is truncated or too big, so the caller falls through to the next.
 */
const sliceEmbeddedImage = async (file, offset, dimensions) => {
  const cap = Math.min(TERMINATOR_SCAN_BYTES, MAX_TEXTURE_BYTES + SCAN_CHUNK_BYTES);
  const head = Buffer.alloc(cap);
  const { bytesRead } = await file.read(head, 0, cap, offset);
  const window = head.subarray(0, bytesRead);
  const endMarker = dimensions.kind === 'png' ? PNG_IEND : Buffer.from([0xff, 0xd9]);
  const end = window.indexOf(endMarker, PNG_MAGIC.length);
  if (end < 0) return null;
  const size = dimensions.kind === 'png' ? end + endMarker.length + 4 : end + endMarker.length;
  if (size <= 0 || size > MAX_TEXTURE_BYTES) return null;
  const bytes = Buffer.alloc(size);
  const { bytesRead: read } = await file.read(bytes, 0, size, offset);
  if (read !== size) return null;
  return { bytes, mimeType: mimeTypeFor(dimensions.kind), width: dimensions.width, height: dimensions.height };
};

const scoreTexture = (candidate) => {
  const area = candidate.width * candidate.height;
  const aspect = candidate.width / candidate.height;
  // Equirectangular sky panoramas are 2:1; that is the texture we actually want to paint a card from.
  const equirect = aspect > 1.8 && aspect < 2.2;
  return (equirect ? 1_000_000_000_000 : 0) + Math.min(area, MAX_TEXTURE_AREA) * 1000 - Math.max(0, area - MAX_TEXTURE_AREA);
};

/** Stream a `scene.pkg` and return the best embedded sky texture inside it. */
const extractFromPackage = async (pkgPath) => {
  const file = await fsp.open(pkgPath, 'r');
  try {
    const candidates = [];
    let position = 0;
    for (;;) {
      const window = Buffer.alloc(SCAN_CHUNK_BYTES + SCAN_OVERLAP_BYTES);
      const { bytesRead } = await file.read(window, 0, window.length, position);
      if (bytesRead === 0) break;
      for (const magic of [PNG_MAGIC, JPEG_MAGIC]) {
        let from = 0;
        for (;;) {
          const local = window.indexOf(magic, from);
          if (local < 0) break;
          const dimensions = readDimensions(window, local);
          if (dimensions) {
            const area = dimensions.width * dimensions.height;
            if (area >= MIN_TEXTURE_AREA && area <= MAX_TEXTURE_AREA) {
              candidates.push({ offset: position + local, ...dimensions, area });
            }
          }
          from = local + magic.length;
        }
      }
      if (bytesRead < window.length) break;
      // Re-read the tail as the head of the next window so a header split across the boundary is
      // still contiguous inside one buffer.
      position += bytesRead - SCAN_OVERLAP_BYTES;
    }
    candidates.sort((a, b) => scoreTexture(b) - scoreTexture(a));
    for (const candidate of candidates) {
      const sliced = await sliceEmbeddedImage(file, candidate.offset, candidate);
      if (sliced) return sliced;
    }
    return null;
  } finally {
    await file.close().catch(() => undefined);
  }
};

const IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.bmp', '.avif', '.gif']);

/** Resolve what a WebAPI scheme actually points at: a packed scene, or a loose image file. */
const resolveMedia = async (scheme) => {
  const rawPath = typeof scheme?.path === 'string' ? scheme.path : null;
  if (!rawPath) return null;
  const resolved = path.resolve(rawPath);
  if (path.extname(resolved).toLowerCase() === '.json') {
    const directory = path.dirname(resolved);
    const pkgPath = path.join(directory, 'scene.pkg');
    if (fs.existsSync(pkgPath)) return { kind: 'package', pkgPath };
    // Unpublished scene projects keep their textures loose next to project.json.
    try {
      const entries = await fsp.readdir(directory, { withFileTypes: true });
      const image = entries.find(entry => entry.isFile() && IMAGE_EXTENSIONS.has(path.extname(entry.name).toLowerCase()));
      return image ? { kind: 'file', filePath: path.join(directory, image.name) } : null;
    } catch {
      return null;
    }
  }
  if (IMAGE_EXTENSIONS.has(path.extname(resolved).toLowerCase()) && fs.existsSync(resolved)) {
    return { kind: 'file', filePath: resolved };
  }
  return null;
};

const readWholeImage = async (filePath) => {
  const stat = await fsp.stat(filePath);
  if (!stat.isFile() || stat.size <= 0 || stat.size > MAX_TEXTURE_BYTES) return null;
  const bytes = await fsp.readFile(filePath);
  const dimensions = readDimensions(bytes, 0);
  if (!dimensions) return null;
  return { bytes, mimeType: mimeTypeFor(dimensions.kind), width: dimensions.width, height: dimensions.height };
};

const assetIdFor = (bytes) => `sha256:${crypto.createHash('sha256').update(bytes).digest('hex')}`;

/**
 * Poll Wallpaper Engine, keep the applied sky texture in the local cover store, and hand the renderer
 * a `folia-cover://`-addressable id. Everything degrades to null: no Wallpaper Engine, remote requests
 * off, a scene with no extractable texture, or a wallpaper type we cannot read.
 */
const createWallpaperEngineBridge = ({ assetStore, onAssetChanged, log = () => undefined }) => {
  let currentAssetId = null;
  let lastSourceKey = null;
  let refreshing = null;
  let timer = null;

  const refresh = () => {
    if (refreshing) return refreshing;
    refreshing = (async () => {
      try {
        const scheme = await requestScheme(0);
        if (!scheme) return currentAssetId;
        const media = await resolveMedia(scheme);
        if (!media) return currentAssetId;
        const sourceKey = media.kind === 'package' ? media.pkgPath : media.filePath;
        let stat = null;
        try {
          stat = await fsp.stat(sourceKey);
        } catch {
          return currentAssetId;
        }
        // Same bytes on disk as last time: skip the scan and the hash entirely.
        const stamp = `${sourceKey}:${stat.mtimeMs}:${stat.size}`;
        if (stamp === lastSourceKey && currentAssetId) return currentAssetId;
        const texture = media.kind === 'package'
          ? await extractFromPackage(media.pkgPath)
          : await readWholeImage(media.filePath);
        if (!texture) return currentAssetId;
        lastSourceKey = stamp;
        const assetId = assetIdFor(texture.bytes);
        if (assetId === currentAssetId) return currentAssetId;
        await assetStore.write(assetId, texture.bytes, texture.mimeType);
        currentAssetId = assetId;
        log(`desktop wallpaper cover ready ${texture.width}x${texture.height} ${texture.mimeType}`);
        onAssetChanged?.(assetId);
        return currentAssetId;
      } catch (error) {
        log(`desktop wallpaper cover refresh failed: ${error?.message ?? error}`);
        return currentAssetId;
      } finally {
        refreshing = null;
      }
    })();
    return refreshing;
  };

  return {
    /** Asset id for the current desktop wallpaper, or null when there is nothing to show yet. */
    getAssetId: async () => {
      if (!currentAssetId) await refresh();
      return currentAssetId;
    },
    refresh,
    start: () => {
      if (timer) return;
      void refresh();
      timer = setInterval(() => { void refresh(); }, POLL_INTERVAL_MS);
      timer.unref?.();
    },
    stop: () => {
      if (timer) clearInterval(timer);
      timer = null;
    },
  };
};

module.exports = {
  createWallpaperEngineBridge,
  extractFromPackage,
  readDimensions,
  resolveMedia,
};
