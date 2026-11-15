import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const {
    readDimensions,
    extractFromPackage,
} = require('../../../electron/wallpaperEngineBridge.cjs') as {
    readDimensions: (buffer: Buffer, offset: number) => { kind: string; width: number; height: number } | null;
    extractFromPackage: (pkgPath: string) => Promise<{ bytes: Buffer; mimeType: string; width: number; height: number } | null>;
};

// 合成一个「能被我们的扫描器认出」的 PNG：只需要 magic + IHDR 里的宽高 + 一个 IEND 结束标记，
// 不要求真的可解码 —— 这里锁的是容器的定位与挑选逻辑，解码由封面库那侧的 nativeImage 负责。
const fakePng = (width: number, height: number, padding = 0) => {
    const magic = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const header = Buffer.alloc(25);
    header.writeUInt32BE(13, 0);
    header.write('IHDR', 4, 'ascii');
    header.writeUInt32BE(width, 8);
    header.writeUInt32BE(height, 12);
    const body = Buffer.alloc(padding, 0x5a);
    const end = Buffer.concat([Buffer.from('IEND', 'ascii'), Buffer.from([0, 0, 0, 0])]);
    return Buffer.concat([magic, header, body, end]);
};

const jpegWithSof0 = (width: number, height: number) => {
    // SOI + 一个 APP0 段（长度含自身两字节），再 SOF0。段头都是 FF + marker。
    const head = Buffer.from([0xff, 0xd8, 0xff, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00]);
    const sof = Buffer.alloc(9);
    sof.writeUInt8(0xff, 0);
    sof.writeUInt8(0xc0, 1);
    sof.writeUInt16BE(17, 2);
    sof.writeUInt8(8, 4);
    sof.writeUInt16BE(height, 5);
    sof.writeUInt16BE(width, 7);
    return Buffer.concat([head, sof, Buffer.alloc(16, 0x22), Buffer.from([0xff, 0xd9])]);
};

const withPackage = async (contents: Buffer, run: (file: string) => Promise<void>) => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'folia-we-bridge-'));
    const file = path.join(directory, 'scene.pkg');
    fs.writeFileSync(file, contents);
    try {
        await run(file);
    } finally {
        fs.rmSync(directory, { recursive: true, force: true });
    }
};

describe('Wallpaper Engine bridge', () => {
    it('reads PNG and JPEG frame dimensions from an offset', () => {
        const buffer = Buffer.concat([Buffer.from('junk'), fakePng(2048, 1024)]);
        expect(readDimensions(buffer, 4)).toEqual({ kind: 'png', width: 2048, height: 1024 });
        const jpeg = jpegWithSof0(1600, 900);
        expect(readDimensions(jpeg, 0)).toEqual({ kind: 'jpeg', width: 1600, height: 900 });
    });

    it('prefers the equirectangular sky panorama over a larger non-2:1 texture', async () => {
        const contents = Buffer.concat([
            Buffer.alloc(37, 0x11),
            fakePng(1600, 900, 4096),
            fakePng(2048, 1024, 8192),
        ]);
        await withPackage(contents, async (file) => {
            const texture = await extractFromPackage(file);
            expect(texture).not.toBeNull();
            expect(texture!.width).toBe(2048);
            expect(texture!.height).toBe(1024);
            expect(texture!.mimeType).toBe('image/png');
            expect(texture!.bytes.subarray(0, 8)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
        });
    });

    it('skips textures below the cover floor instead of returning them', async () => {
        const contents = Buffer.concat([Buffer.alloc(11), fakePng(256, 128, 256)]);
        await withPackage(contents, async (file) => {
            expect(await extractFromPackage(file)).toBeNull();
        });
    });

    it('returns null for a package with no image at all', async () => {
        await withPackage(Buffer.alloc(4096, 0x7f), async (file) => {
            expect(await extractFromPackage(file)).toBeNull();
        });
    });
});
