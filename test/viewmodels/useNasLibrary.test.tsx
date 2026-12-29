import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import { useNasLibrary, displayName, formatSize } from '../../src/viewmodels/useNasLibrary';
import { EpubParseError } from '../../src/services/epub/EpubParser';
import { NasError, type NasFile } from '../../src/services/nas/NasLibrary';
import type { Book, ParsedEpub } from '../../src/models/types';

const URL_ = 'https://nas.example:8443/books/';
const files: NasFile[] = [
  { name: 'Done.epub', size: 1048576, mtime: '' },
  { name: 'New.epub', size: 2621440, mtime: '' },
];
const parsed: ParsedEpub = { title: 'New', chapters: [{ index: 0, href: 'c', html: '' }], assets: [] };
const book = (id: string, sourceName?: string): Book =>
  ({ id, title: id, chapterCount: 1, lastChapterIndex: 0, lastScrollProgress: 0, addedAt: 1, ...(sourceName ? { sourceName } : {}) });

function deps() {
  const books = {
    listBooks: vi.fn(async () => [book('a', 'Done.epub'), book('b')]),
    getBook: vi.fn(), getChapter: vi.fn(), getAsset: vi.fn(), updateProgress: vi.fn(), deleteBook: vi.fn(),
    addBook: vi.fn(async (p: ParsedEpub) => book(p.title)),
  };
  const epub = { parse: vi.fn(async (_d: ArrayBuffer) => parsed) };
  const nas = {
    list: vi.fn(async (_u: string, _s?: AbortSignal) => files),
    download: vi.fn(async (_u: string, _n: string, _s?: AbortSignal) => new ArrayBuffer(1)),
  };
  return { books, epub, nas };
}

beforeEach(() => localStorage.clear());

describe('useNasLibrary', () => {
  it('URL が未設定なら NAS に取りに行かない', async () => {
    const d = deps();
    const { result } = renderHook(() => useNasLibrary(d));
    expect(result.current.url).toBeNull();
    expect(d.nas.list).not.toHaveBeenCalled();
  });

  it('保存済みの URL で一覧と取り込み済みを出す', async () => {
    localStorage.setItem('lisread.nasUrl', URL_);
    const d = deps();
    const { result } = renderHook(() => useNasLibrary(d));
    await waitFor(() => expect(result.current.files).toHaveLength(2));
    expect(d.nas.list).toHaveBeenCalledWith(URL_, expect.any(AbortSignal));
    expect([...result.current.importedNames]).toEqual(['Done.epub']);
    expect(result.current.loading).toBe(false);
    expect(result.current.loadFailed).toBe(false);
  });

  it('URL を保存すると一覧を取る。不正な URL は保存しない', async () => {
    const d = deps();
    const { result } = renderHook(() => useNasLibrary(d));
    let saved = true;
    act(() => { saved = result.current.saveUrl('192.168.0.2/books'); });
    expect(saved).toBe(false);
    expect(result.current.error).toBe('https:// で始まるフォルダの URL を入力してください');
    act(() => { saved = result.current.saveUrl('https://nas.example:8443/books'); });
    expect(saved).toBe(true);
    await waitFor(() => expect(result.current.files).toHaveLength(2));
    expect(result.current.url).toBe(URL_);
  });

  it('取り込むとファイル名つきで保存し、取り込み済みになる', async () => {
    localStorage.setItem('lisread.nasUrl', URL_);
    const d = deps();
    const { result } = renderHook(() => useNasLibrary(d));
    await waitFor(() => expect(result.current.files).toHaveLength(2));
    await act(() => result.current.importFile('New.epub'));
    expect(d.nas.download).toHaveBeenCalledWith(URL_, 'New.epub', expect.any(AbortSignal));
    expect(d.books.addBook).toHaveBeenCalledWith(parsed, undefined, { sourceName: 'New.epub' });
    expect(result.current.importedNames.has('New.epub')).toBe(true);
    expect(result.current.importingName).toBeNull();
    expect(result.current.error).toBeNull();
  });

  it('一覧が取れないときは接続エラーの文言と loadFailed', async () => {
    localStorage.setItem('lisread.nasUrl', URL_);
    const d = deps();
    d.nas.list = vi.fn(async () => { throw new NasError('x'); });
    const { result } = renderHook(() => useNasLibrary(d));
    await waitFor(() => expect(result.current.loadFailed).toBe(true));
    expect(result.current.error).toBe('NAS に接続できません。Tailscale がオンか確認してください');
    d.nas.list = vi.fn(async () => files);
    await act(() => result.current.reload());
    expect(result.current.loadFailed).toBe(false);
    expect(result.current.files).toHaveLength(2);
  });

  it('壊れた EPUB と容量不足は既存の文言になり、取り込み済みにならない', async () => {
    localStorage.setItem('lisread.nasUrl', URL_);
    const d = deps();
    d.epub.parse = vi.fn(async () => { throw new EpubParseError('OPF がありません'); });
    const { result } = renderHook(() => useNasLibrary(d));
    await waitFor(() => expect(result.current.files).toHaveLength(2));
    await act(() => result.current.importFile('New.epub'));
    expect(result.current.error).toBe('OPF がありません');
    expect(result.current.importedNames.has('New.epub')).toBe(false);

    d.epub.parse = vi.fn(async () => parsed);
    d.books.addBook = vi.fn(async () => { throw new DOMException('quota', 'QuotaExceededError'); });
    await act(() => result.current.importFile('New.epub'));
    expect(result.current.error).toBe('空き容量が足りません。不要な本を削除してください');
  });

  it('続けて 2 回呼ばれても 1 回しか取り込まない', async () => {
    localStorage.setItem('lisread.nasUrl', URL_);
    const d = deps();
    const { result } = renderHook(() => useNasLibrary(d));
    await waitFor(() => expect(result.current.files).toHaveLength(2));
    await act(async () => { await Promise.all([result.current.importFile('New.epub'), result.current.importFile('New.epub')]); });
    expect(d.nas.download).toHaveBeenCalledTimes(1);
    expect(d.books.addBook).toHaveBeenCalledTimes(1);
  });

  it('接続先を変えた後に届いた古い応答は捨てる', async () => {
    localStorage.setItem('lisread.nasUrl', URL_);
    const d = deps();
    let finishOld: (f: NasFile[]) => void = () => {};
    const other: NasFile[] = [{ name: 'Other.epub', size: 1, mtime: '' }];
    d.nas.list = vi.fn((u: string) => (u === URL_ ? new Promise<NasFile[]>((res) => { finishOld = res; }) : Promise.resolve(other)));
    const { result } = renderHook(() => useNasLibrary(d));
    act(() => { result.current.saveUrl('https://other.example:8443/books/'); });
    await waitFor(() => expect(result.current.files).toEqual(other));
    await act(async () => { finishOld(files); });
    expect(result.current.files).toEqual(other);
    expect(result.current.loading).toBe(false);
  });

  it('取り込み中に画面を離れたら通信を止め、本を足さない', async () => {
    localStorage.setItem('lisread.nasUrl', URL_);
    const d = deps();
    let finish: (b: ArrayBuffer) => void = () => {};
    let seen: AbortSignal | undefined;
    d.nas.download = vi.fn((_u: string, _n: string, s?: AbortSignal) => { seen = s; return new Promise<ArrayBuffer>((res) => { finish = res; }); });
    const { result, unmount } = renderHook(() => useNasLibrary(d));
    await waitFor(() => expect(result.current.files).toHaveLength(2));
    let pending: Promise<void> = Promise.resolve();
    act(() => { pending = result.current.importFile('New.epub'); });
    unmount();
    expect(seen?.aborted).toBe(true);
    finish(new ArrayBuffer(1));
    await pending;
    expect(d.books.addBook).not.toHaveBeenCalled();
  });

  it('保存の直前に同じ本が本棚にあれば足さず、取り込み済みにする', async () => {
    localStorage.setItem('lisread.nasUrl', URL_);
    const d = deps();
    const { result } = renderHook(() => useNasLibrary(d));
    await waitFor(() => expect(result.current.files).toHaveLength(2));
    d.books.listBooks = vi.fn(async () => [book('a', 'Done.epub'), book('c', 'New.epub')]);
    await act(() => result.current.importFile('New.epub'));
    expect(d.books.addBook).not.toHaveBeenCalled();
    expect(result.current.importedNames.has('New.epub')).toBe(true);
  });

  it('NAS からファイルが消えていたら、読み込み直しを促す', async () => {
    localStorage.setItem('lisread.nasUrl', URL_);
    const d = deps();
    d.nas.download = vi.fn(async () => { throw new NasError('x', 'notFound'); });
    const { result } = renderHook(() => useNasLibrary(d));
    await waitFor(() => expect(result.current.files).toHaveLength(2));
    await act(() => result.current.importFile('New.epub'));
    expect(result.current.error).toBe('NAS にファイルが見つかりません。一覧を読み込み直してください');
    expect(result.current.importingName).toBeNull();
  });

  it('表示用の名前とサイズ', () => {
    expect(displayName(' Andrew Chen - The Cold Start Problem.epub')).toBe('Andrew Chen - The Cold Start Problem');
    expect(displayName('b.EPUB')).toBe('b');
    expect(formatSize(2621440)).toBe('2.5 MB');
    expect(formatSize(1000)).toBe('0.1 MB');
  });
});
