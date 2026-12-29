import { describe, it, expect, vi } from 'vitest';
import { NasLibrary, NasError } from '../../src/services/nas/NasLibrary';

const listing = [
  { name: 'sub', type: 'directory', mtime: 'Mon, 01 Dec 2026 00:00:00 GMT' },
  { name: 'b.EPUB', type: 'file', mtime: 'Mon, 01 Dec 2026 00:00:00 GMT', size: 20 },
  { name: 'Lean.mobi', type: 'file', mtime: 'Mon, 01 Dec 2026 00:00:00 GMT', size: 30 },
  { name: 'a & b #1.epub', type: 'file', mtime: 'Tue, 02 Dec 2026 00:00:00 GMT', size: 10 },
];
const ok = (over: object) => ({ ok: true, status: 200, json: async () => listing, arrayBuffer: async () => new ArrayBuffer(3), ...over });
const lib = (fetchFn: unknown) => new NasLibrary(fetchFn as typeof fetch);

describe('NasLibrary', () => {
  it('EPUB のファイルだけを名前順で返す', async () => {
    const f = vi.fn(async (_url: string, _init?: RequestInit) => ok({}));
    const files = await lib(f).list('https://nas.example:8443/books');
    expect(f.mock.calls[0][0]).toBe('https://nas.example:8443/books/');
    expect(files).toEqual([
      { name: 'a & b #1.epub', size: 10, mtime: 'Tue, 02 Dec 2026 00:00:00 GMT' },
      { name: 'b.EPUB', size: 20, mtime: 'Mon, 01 Dec 2026 00:00:00 GMT' },
    ]);
  });
  it('ファイル名を URL エンコードして取得する', async () => {
    const f = vi.fn(async (_url: string, _init?: RequestInit) => ok({}));
    const data = await lib(f).download('https://nas.example:8443/books/', 'a & b #1.epub');
    expect(f.mock.calls[0][0]).toBe('https://nas.example:8443/books/a%20%26%20b%20%231.epub');
    expect(data.byteLength).toBe(3);
  });
  it('通信できないときは NasError', async () => {
    const f = vi.fn(async () => { throw new TypeError('Load failed'); });
    await expect(lib(f).list('https://nas.example/')).rejects.toBeInstanceOf(NasError);
  });
  it('200 以外は NasError', async () => {
    const f = vi.fn(async () => ok({ ok: false, status: 404 }));
    await expect(lib(f).download('https://nas.example/', 'x.epub')).rejects.toBeInstanceOf(NasError);
  });
  it('JSON の配列でない応答は NasError', async () => {
    await expect(lib(vi.fn(async () => ok({ json: async () => { throw new SyntaxError('x'); } }))).list('https://nas.example/')).rejects.toBeInstanceOf(NasError);
    await expect(lib(vi.fn(async () => ok({ json: async () => ({}) }))).list('https://nas.example/')).rejects.toBeInstanceOf(NasError);
  });
});
