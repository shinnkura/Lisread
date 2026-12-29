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
  it('404 は notFound、一覧として読めない応答は badResponse', async () => {
    const missing = await lib(vi.fn(async () => ok({ ok: false, status: 404 }))).download('https://nas.example/', 'x.epub').catch((e) => e);
    expect(missing).toBeInstanceOf(NasError);
    expect(missing.kind).toBe('notFound');
    const html = await lib(vi.fn(async () => ok({ json: async () => { throw new SyntaxError('x'); } }))).list('https://nas.example/').catch((e) => e);
    expect(html.kind).toBe('badResponse');
    const down = await lib(vi.fn(async () => { throw new TypeError('Load failed'); })).list('https://nas.example/').catch((e) => e);
    expect(down.kind).toBe('unreachable');
  });
  it('表示名の順に並べる（先頭の空白や数字の桁で順序が崩れない）', async () => {
    const names = [' Zeta.epub', 'Book 10.epub', 'Book 2.epub', 'alpha.epub'];
    const f = vi.fn(async () => ok({ json: async () => names.map((name) => ({ name, type: 'file', mtime: '', size: 1 })) }));
    expect((await lib(f).list('https://nas.example/')).map((x) => x.name)).toEqual(['alpha.epub', 'Book 2.epub', 'Book 10.epub', ' Zeta.epub']);
  });
  it('応答が来ないときは時間切れで NasError', async () => {
    const never = vi.fn(() => new Promise<never>(() => {}));
    const slow = new NasLibrary(never as unknown as typeof fetch, { connectMs: 20, idleMs: 20 });
    await expect(slow.list('https://nas.example/')).rejects.toBeInstanceOf(NasError);
  });
  it('本体の受信が止まったら時間切れ、届いている間は続ける', async () => {
    const body = (chunks: number[], stallAfter: boolean) => {
      let i = 0;
      return { getReader: () => ({ read: () => (i < chunks.length
        ? new Promise((res) => setTimeout(() => res({ done: false, value: new Uint8Array([chunks[i++]]) }), 15))
        : stallAfter ? new Promise(() => {}) : Promise.resolve({ done: true, value: undefined })) }) };
    };
    const mk = (b: unknown) => new NasLibrary((async () => ok({ body: b })) as unknown as typeof fetch, { connectMs: 30, idleMs: 30 });
    // 15ms ごとに 4 回届く（合計は 30ms を超える）が、間が空かないので成功する
    expect(new Uint8Array(await mk(body([1, 2, 3, 4], false)).download('https://nas.example/', 'x.epub'))).toEqual(new Uint8Array([1, 2, 3, 4]));
    await expect(mk(body([1], true)).download('https://nas.example/', 'x.epub')).rejects.toBeInstanceOf(NasError);
  });
  it('signal で中断でき、fetch にも中断が伝わる', async () => {
    let passed: AbortSignal | undefined;
    const f = vi.fn((_u: string, init?: RequestInit) => { passed = init?.signal ?? undefined; return new Promise<never>(() => {}); });
    const ctl = new AbortController();
    const p = lib(f).download('https://nas.example/', 'x.epub', ctl.signal);
    ctl.abort();
    await expect(p).rejects.toBeInstanceOf(NasError);
    expect(passed?.aborted).toBe(true);
  });
  it('JSON の配列でない応答は NasError', async () => {
    await expect(lib(vi.fn(async () => ok({ json: async () => { throw new SyntaxError('x'); } }))).list('https://nas.example/')).rejects.toBeInstanceOf(NasError);
    await expect(lib(vi.fn(async () => ok({ json: async () => ({}) }))).list('https://nas.example/')).rejects.toBeInstanceOf(NasError);
  });
});
