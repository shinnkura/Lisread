# NAS の本棚から取り込む Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** NAS に置いた EPUB を Lisread の中で一覧し、タップで端末（IndexedDB）に取り込めるようにする。

**Architecture:** NAS では nginx コンテナが epub フォルダを読み取り専用で配信し（一覧は JSON）、既存の Tailscale Serve（8443 番、tailnet 限定の HTTPS）に `/books` の経路を足す。アプリは `fetch` で一覧とファイルを取り、既存の EPUB 解析と保存処理に流す。NAS の URL は `localStorage` に持ち、コードには書かない。

**Tech Stack:** React 19 / TypeScript / Vite / Dexie / vitest + Testing Library、NAS 側は nginx 1.27 (Docker) と Tailscale Serve。

**設計書:** `docs/superpowers/specs/2026-12-29-nas-library-design.md`

**決まりごと:**
- ブランチは `nas-library`。コミットメッセージは日本語で、ツール名や AI 生成を示す文言を入れない。
- このリポジトリは公開。NAS の tailnet ホスト名をファイルに書かない（`<NAS のホスト名>` と書く）。
- テストは `npx vitest run <ファイル>`、型は `npm run typecheck`。

## ファイル構成

| ファイル | 種別 | 役割 |
|---|---|---|
| `src/app/router.ts` | 変更 | `#/nas` ルート |
| `src/models/types.ts` | 変更 | `Book.sourceName` |
| `src/services/storage/BookRepository.ts` | 変更 | `addBook` の第 3 引数 |
| `src/services/nas/NasLibrary.ts` | 新規 | 一覧取得とダウンロード |
| `src/services/nas/settings.ts` | 新規 | NAS の URL の保存 |
| `src/viewmodels/importError.ts` | 新規 | 取り込みエラーの文言（共通） |
| `src/viewmodels/useLibrary.ts` | 変更 | 共通の文言関数を使う |
| `src/viewmodels/useNasLibrary.ts` | 新規 | NAS 画面の状態 |
| `src/views/nas/NasView.tsx`, `nas.css` | 新規 | NAS 画面 |
| `src/app/App.tsx`, `services.ts`, `theme.css`, `src/views/library/LibraryView.tsx` | 変更 | 組み込み |
| `deploy/nas/docker-compose.yml`, `nginx.conf`, `docs/nas.md` | 新規 | NAS 側の設定と手順 |

---

### Task 1: `#/nas` ルート

**Files:**
- Modify: `src/app/router.ts`
- Test: `test/app/router.test.ts`

- [ ] **Step 1: 失敗するテストを書く**

`test/app/router.test.ts` の `it` の最後（`toHash({ name: 'ttsLab' })` の行の後）に足す。

```ts
    expect(parseHash('#/nas')).toEqual({ name: 'nas' });
    expect(toHash({ name: 'nas' })).toBe('#/nas');
```

- [ ] **Step 2: 失敗を確認する**

Run: `npx vitest run test/app/router.test.ts`
Expected: FAIL（`parseHash('#/nas')` が `{ name: 'library' }` を返す。型エラーも出る）

- [ ] **Step 3: 実装する**

`src/app/router.ts` の `Route`、`parseHash`、`toHash` を次のようにする。

```ts
export type Route = { name: 'library' } | { name: 'reader'; bookId: string } | { name: 'ttsLab' } | { name: 'nas' };

export function parseHash(hash: string): Route {
  if (hash === '#/tts-lab') return { name: 'ttsLab' };
  if (hash === '#/nas') return { name: 'nas' };
  const m = /^#\/book\/([^/]+)$/.exec(hash);
  return m ? { name: 'reader', bookId: decodeURIComponent(m[1]) } : { name: 'library' };
}
export function toHash(route: Route): string {
  if (route.name === 'ttsLab') return '#/tts-lab';
  if (route.name === 'nas') return '#/nas';
  return route.name === 'reader' ? `#/book/${encodeURIComponent(route.bookId)}` : '#/';
}
```

- [ ] **Step 4: 通ることを確認する**

Run: `npx vitest run test/app/router.test.ts`
Expected: PASS

- [ ] **Step 5: コミット**

```bash
git add src/app/router.ts test/app/router.test.ts
git commit -m "NAS 画面のルート #/nas を追加する"
```

---

### Task 2: 本に NAS 上のファイル名を持たせる

**Files:**
- Modify: `src/models/types.ts`, `src/services/storage/BookRepository.ts`
- Test: `test/storage/BookRepository.test.ts`

- [ ] **Step 1: 失敗するテストを書く**

`test/storage/BookRepository.test.ts` の `describe('BookRepository', ...)` の中に足す。

```ts
  it('NAS 上のファイル名を sourceName として保存する', async () => {
    const b = await repo.addBook(parsed, undefined, { sourceName: 'Emma.epub' });
    expect((await repo.getBook(b.id))?.sourceName).toBe('Emma.epub');
    const plain = await repo.addBook(parsed);
    expect('sourceName' in ((await repo.getBook(plain.id)) ?? {})).toBe(false);
  });
```

- [ ] **Step 2: 失敗を確認する**

Run: `npx vitest run test/storage/BookRepository.test.ts`
Expected: FAIL（`sourceName` が `undefined`）

- [ ] **Step 3: 実装する**

`src/models/types.ts` の `Book` に 1 行足す（`lastOpenedAt?` の後）。

```ts
  /** NAS から取り込んだ本の、NAS 上のファイル名。二重取り込みの判定に使う */
  sourceName?: string;
```

`src/services/storage/BookRepository.ts` のポートと `addBook` を変える。

```ts
export interface BookRepositoryPort {
  listBooks(): Promise<Book[]>;
  getBook(id: string): Promise<Book | undefined>;
  addBook(parsed: ParsedEpub, id?: string, opts?: { sourceName?: string }): Promise<Book>;
  deleteBook(id: string): Promise<void>;
  getChapter(bookId: string, index: number): Promise<Chapter | undefined>;
  getAsset(bookId: string, path: string): Promise<Asset | undefined>;
  updateProgress(bookId: string, chapterIndex: number, progress: number): Promise<void>;
}
```

```ts
  async addBook(parsed: ParsedEpub, id: string = newId(), opts: { sourceName?: string } = {}): Promise<Book> {
    const book: Book = {
      id, title: parsed.title, author: parsed.author, cover: parsed.cover,
      chapterCount: parsed.chapters.length, lastChapterIndex: 0, lastScrollProgress: 0, addedAt: Date.now(),
      ...(opts.sourceName ? { sourceName: opts.sourceName } : {}),
    };
```

（`await this.db.transaction(...)` 以降は変えない。`sourceName` は索引にしないので `db.ts` は変えない。）

- [ ] **Step 4: 通ることを確認する**

Run: `npx vitest run test/storage/BookRepository.test.ts && npm run typecheck`
Expected: PASS、型エラーなし

- [ ] **Step 5: コミット**

```bash
git add src/models/types.ts src/services/storage/BookRepository.ts test/storage/BookRepository.test.ts
git commit -m "本に NAS 上のファイル名を保存できるようにする"
```

---

### Task 3: NAS から一覧とファイルを取るサービス

**Files:**
- Create: `src/services/nas/NasLibrary.ts`
- Test: `test/nas/NasLibrary.test.ts`

- [ ] **Step 1: 失敗するテストを書く**

`test/nas/NasLibrary.test.ts`:

```ts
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
    const f = vi.fn(async () => ok({}));
    const files = await lib(f).list('https://nas.example:8443/books');
    expect(f.mock.calls[0][0]).toBe('https://nas.example:8443/books/');
    expect(files).toEqual([
      { name: 'a & b #1.epub', size: 10, mtime: 'Tue, 02 Dec 2026 00:00:00 GMT' },
      { name: 'b.EPUB', size: 20, mtime: 'Mon, 01 Dec 2026 00:00:00 GMT' },
    ]);
  });
  it('ファイル名を URL エンコードして取得する', async () => {
    const f = vi.fn(async () => ok({}));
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
```

- [ ] **Step 2: 失敗を確認する**

Run: `npx vitest run test/nas/NasLibrary.test.ts`
Expected: FAIL（モジュールがない）

- [ ] **Step 3: 実装する**

`src/services/nas/NasLibrary.ts`:

```ts
// NAS（nginx の autoindex_format json）から EPUB の一覧とファイル本体を取る。
// 相手は Tailscale Serve 経由の HTTPS。届かないときはすべて NasError にまとめる。

export interface NasFile { name: string; size: number; mtime: string }

export class NasError extends Error {}

export interface NasLibraryPort {
  list(baseUrl: string): Promise<NasFile[]>;
  download(baseUrl: string, name: string): Promise<ArrayBuffer>;
}

interface IndexEntry { name?: unknown; type?: unknown; mtime?: unknown; size?: unknown }

const withSlash = (url: string) => (url.endsWith('/') ? url : `${url}/`);

export class NasLibrary implements NasLibraryPort {
  constructor(private fetchFn: typeof fetch = (...args) => fetch(...args)) {}

  async list(baseUrl: string): Promise<NasFile[]> {
    const res = await this.get(withSlash(baseUrl));
    let entries: unknown;
    try { entries = await res.json(); } catch { throw new NasError('一覧を読めません'); }
    if (!Array.isArray(entries)) throw new NasError('一覧の形式が違います');
    return (entries as IndexEntry[])
      .filter((e) => e?.type === 'file' && typeof e.name === 'string' && /\.epub$/i.test(e.name))
      .map((e) => ({ name: e.name as string, size: Number(e.size) || 0, mtime: String(e.mtime ?? '') }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  async download(baseUrl: string, name: string): Promise<ArrayBuffer> {
    const res = await this.get(withSlash(baseUrl) + encodeURIComponent(name));
    try { return await res.arrayBuffer(); } catch { throw new NasError('ダウンロードが途中で切れました'); }
  }

  private async get(url: string): Promise<Response> {
    let res: Response;
    try { res = await this.fetchFn(url, { cache: 'no-store' }); } catch { throw new NasError('NAS に届きません'); }
    if (!res.ok) throw new NasError(`NAS が ${res.status} を返しました`);
    return res;
  }
}
```

- [ ] **Step 4: 通ることを確認する**

Run: `npx vitest run test/nas/NasLibrary.test.ts`
Expected: PASS（5 件）

- [ ] **Step 5: コミット**

```bash
git add src/services/nas/NasLibrary.ts test/nas/NasLibrary.test.ts
git commit -m "NAS から EPUB の一覧とファイルを取るサービスを追加する"
```

---

### Task 4: NAS の URL の保存

**Files:**
- Create: `src/services/nas/settings.ts`
- Test: `test/nas/settings.test.ts`

- [ ] **Step 1: 失敗するテストを書く**

`test/nas/settings.test.ts`:

```ts
import { describe, it, expect, beforeEach } from 'vitest';
import { loadNasUrl, saveNasUrl, normalizeNasUrl } from '../../src/services/nas/settings';

beforeEach(() => localStorage.clear());

describe('NAS の URL 設定', () => {
  it('前後の空白を除き、末尾に / を補う', () => {
    expect(normalizeNasUrl('  https://nas.example:8443/books ')).toBe('https://nas.example:8443/books/');
    expect(normalizeNasUrl('https://nas.example:8443/books/')).toBe('https://nas.example:8443/books/');
  });
  it('https:// 以外は受け付けない', () => {
    expect(normalizeNasUrl('http://192.168.0.2/books/')).toBeNull();
    expect(normalizeNasUrl('nas.example/books')).toBeNull();
    expect(normalizeNasUrl('https://')).toBeNull();
    expect(normalizeNasUrl('')).toBeNull();
  });
  it('保存した値を読み出せる。不正な値は保存しない', () => {
    expect(loadNasUrl()).toBeNull();
    expect(saveNasUrl('https://nas.example:8443/books')).toBe('https://nas.example:8443/books/');
    expect(loadNasUrl()).toBe('https://nas.example:8443/books/');
    expect(saveNasUrl('ftp://x')).toBeNull();
    expect(loadNasUrl()).toBe('https://nas.example:8443/books/');
  });
});
```

- [ ] **Step 2: 失敗を確認する**

Run: `npx vitest run test/nas/settings.test.ts`
Expected: FAIL（モジュールがない）

- [ ] **Step 3: 実装する**

`src/services/nas/settings.ts`:

```ts
// NAS の URL は端末ごとに localStorage に持つ（公開リポジトリのコードには書かない）。

const KEY = 'lisread.nasUrl';

/** 保存できる形に整える。https:// で始まらない値は null */
export function normalizeNasUrl(value: string): string | null {
  const v = value.trim();
  if (!/^https:\/\/[^\s/]+/.test(v) || /\s/.test(v)) return null;
  return v.endsWith('/') ? v : `${v}/`;
}

export function loadNasUrl(): string | null {
  try { return localStorage.getItem(KEY); } catch { return null; }
}

/** 整えた値を保存して返す。不正な値なら何も保存せず null */
export function saveNasUrl(value: string): string | null {
  const url = normalizeNasUrl(value);
  if (!url) return null;
  try { localStorage.setItem(KEY, url); } catch { /* 保存できなくてもこの画面では使える */ }
  return url;
}
```

- [ ] **Step 4: 通ることを確認する**

Run: `npx vitest run test/nas/settings.test.ts`
Expected: PASS（3 件）

- [ ] **Step 5: コミット**

```bash
git add src/services/nas/settings.ts test/nas/settings.test.ts
git commit -m "NAS の URL を端末に保存する設定を追加する"
```

---

### Task 5: 取り込みエラーの文言を共通にする

**Files:**
- Create: `src/viewmodels/importError.ts`
- Modify: `src/viewmodels/useLibrary.ts`
- Test: `test/viewmodels/importError.test.ts`（既存の `test/viewmodels/useLibrary.test.tsx` も通ること）

- [ ] **Step 1: 失敗するテストを書く**

`test/viewmodels/importError.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import { importErrorMessage } from '../../src/viewmodels/importError';
import { EpubParseError } from '../../src/services/epub/EpubParser';
import { NasError } from '../../src/services/nas/NasLibrary';

describe('importErrorMessage', () => {
  it('原因ごとの文言を返す', () => {
    expect(importErrorMessage(new NasError('x'))).toBe('NAS に接続できません。Tailscale がオンか確認してください');
    expect(importErrorMessage(new EpubParseError('OPF がありません'))).toBe('OPF がありません');
    expect(importErrorMessage(new DOMException('quota', 'QuotaExceededError'))).toBe('空き容量が足りません。不要な本を削除してください');
    expect(importErrorMessage(new Error('boom'))).toBe('取り込みに失敗しました: boom');
  });
});
```

- [ ] **Step 2: 失敗を確認する**

Run: `npx vitest run test/viewmodels/importError.test.ts`
Expected: FAIL（モジュールがない）

- [ ] **Step 3: 実装する**

`src/viewmodels/importError.ts`:

```ts
import { EpubParseError } from '../services/epub/EpubParser';
import { NasError } from '../services/nas/NasLibrary';

/** 取り込みの失敗を、画面に出す文言にする（端末のファイルと NAS の両方で使う） */
export function importErrorMessage(e: unknown): string {
  if (e instanceof NasError) return 'NAS に接続できません。Tailscale がオンか確認してください';
  if (e instanceof EpubParseError) return e.message;
  if ((e as { name?: string })?.name === 'QuotaExceededError') return '空き容量が足りません。不要な本を削除してください';
  return `取り込みに失敗しました: ${(e as Error)?.message ?? e}`;
}
```

`src/viewmodels/useLibrary.ts` を変える。import を差し替える。

```ts
import type { EpubParserPort } from '../services/epub/EpubParser';
import { importErrorMessage } from './importError';
```

（`import { EpubParseError, type EpubParserPort } from '../services/epub/EpubParser';` の行は消す。）

`importFile` の `catch` を 1 行にする。

```ts
    } catch (e) {
      setError(importErrorMessage(e));
    } finally {
```

- [ ] **Step 4: 通ることを確認する**

Run: `npx vitest run test/viewmodels && npm run typecheck`
Expected: PASS（既存の `useLibrary` の 3 つのエラー文言のテストも通る）、型エラーなし

- [ ] **Step 5: コミット**

```bash
git add src/viewmodels/importError.ts src/viewmodels/useLibrary.ts test/viewmodels/importError.test.ts
git commit -m "取り込みエラーの文言を共通の関数にまとめる"
```

---

### Task 6: NAS 画面の状態（useNasLibrary）

**Files:**
- Create: `src/viewmodels/useNasLibrary.ts`
- Test: `test/viewmodels/useNasLibrary.test.tsx`

- [ ] **Step 1: 失敗するテストを書く**

`test/viewmodels/useNasLibrary.test.tsx`:

```tsx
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
  const nas = { list: vi.fn(async (_u: string) => files), download: vi.fn(async (_u: string, _n: string) => new ArrayBuffer(1)) };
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
    expect(d.nas.list).toHaveBeenCalledWith(URL_);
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
    expect(result.current.error).toBe('https:// で始まる URL を入力してください');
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
    expect(d.nas.download).toHaveBeenCalledWith(URL_, 'New.epub');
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

  it('表示用の名前とサイズ', () => {
    expect(displayName(' Andrew Chen - The Cold Start Problem.epub')).toBe('Andrew Chen - The Cold Start Problem');
    expect(displayName('b.EPUB')).toBe('b');
    expect(formatSize(2621440)).toBe('2.5 MB');
    expect(formatSize(1000)).toBe('0.1 MB');
  });
});
```

- [ ] **Step 2: 失敗を確認する**

Run: `npx vitest run test/viewmodels/useNasLibrary.test.tsx`
Expected: FAIL（モジュールがない）

- [ ] **Step 3: 実装する**

`src/viewmodels/useNasLibrary.ts`:

```ts
import { useCallback, useEffect, useState } from 'react';
import type { BookRepositoryPort } from '../services/storage/BookRepository';
import type { EpubParserPort } from '../services/epub/EpubParser';
import type { NasFile, NasLibraryPort } from '../services/nas/NasLibrary';
import { loadNasUrl, saveNasUrl } from '../services/nas/settings';
import { importErrorMessage } from './importError';

export interface NasDeps { books: BookRepositoryPort; epub: EpubParserPort; nas: NasLibraryPort }

/** 一覧に出す名前。拡張子と前後の空白を除く */
export function displayName(fileName: string): string {
  return fileName.replace(/\.epub$/i, '').trim();
}

export function formatSize(bytes: number): string {
  return `${Math.max(0.1, bytes / 1048576).toFixed(1)} MB`;
}

export function useNasLibrary(deps: NasDeps) {
  const [url, setUrl] = useState<string | null>(() => loadNasUrl());
  const [files, setFiles] = useState<NasFile[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [importingName, setImportingName] = useState<string | null>(null);
  const [importedNames, setImportedNames] = useState<Set<string>>(() => new Set());
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (target: string) => {
    setLoading(true);
    setLoadFailed(false);
    try {
      const [list, books] = await Promise.all([deps.nas.list(target), deps.books.listBooks()]);
      setFiles(list);
      setImportedNames(new Set(books.flatMap((b) => (b.sourceName ? [b.sourceName] : []))));
    } catch (e) {
      setFiles([]);
      setLoadFailed(true);
      setError(importErrorMessage(e));
    } finally {
      setLoading(false);
    }
  }, [deps.nas, deps.books]);

  useEffect(() => { if (url) void load(url); }, [url, load]);

  const reload = useCallback(async () => { if (url) await load(url); }, [url, load]);

  /** 保存できたら true。同じ URL を保存し直したときも一覧を取り直す */
  const saveUrl = useCallback((value: string): boolean => {
    const saved = saveNasUrl(value);
    if (!saved) { setError('https:// で始まる URL を入力してください'); return false; }
    if (saved === url) void load(saved); else setUrl(saved);
    return true;
  }, [url, load]);

  const importFile = useCallback(async (name: string) => {
    if (!url || importingName) return;
    setImportingName(name);
    try {
      const data = await deps.nas.download(url, name);
      const parsed = await deps.epub.parse(data);
      await deps.books.addBook(parsed, undefined, { sourceName: name });
      setImportedNames((prev) => new Set(prev).add(name));
    } catch (e) {
      setError(importErrorMessage(e));
    } finally {
      setImportingName(null);
    }
  }, [url, importingName, deps.nas, deps.epub, deps.books]);

  return { url, files, loading, loadFailed, importingName, importedNames, error, saveUrl, reload, importFile, clearError: () => setError(null) };
}
```

- [ ] **Step 4: 通ることを確認する**

Run: `npx vitest run test/viewmodels/useNasLibrary.test.tsx && npm run typecheck`
Expected: PASS（7 件）、型エラーなし

- [ ] **Step 5: コミット**

```bash
git add src/viewmodels/useNasLibrary.ts test/viewmodels/useNasLibrary.test.tsx
git commit -m "NAS の一覧と取り込みの状態を持つ useNasLibrary を追加する"
```

---

### Task 7: NAS 画面と本棚への組み込み

**Files:**
- Create: `src/views/nas/NasView.tsx`, `src/views/nas/nas.css`
- Modify: `src/app/services.ts`, `src/app/App.tsx`, `src/app/theme.css`, `src/views/library/LibraryView.tsx`
- Test: `test/views/NasView.test.tsx`

- [ ] **Step 1: 失敗するテストを書く**

`test/views/NasView.test.tsx`:

```tsx
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { NasView } from '../../src/views/nas/NasView';
import type { Book, ParsedEpub } from '../../src/models/types';

const URL_ = 'https://nas.example:8443/books/';
const parsed: ParsedEpub = { title: 'New', chapters: [{ index: 0, href: 'c', html: '' }], assets: [] };
const done: Book = { id: 'a', title: 'a', chapterCount: 1, lastChapterIndex: 0, lastScrollProgress: 0, addedAt: 1, sourceName: 'Done.epub' };

function deps() {
  return {
    books: {
      listBooks: vi.fn(async () => [done]),
      getBook: vi.fn(), getChapter: vi.fn(), getAsset: vi.fn(), updateProgress: vi.fn(), deleteBook: vi.fn(),
      addBook: vi.fn(async () => done),
    },
    epub: { parse: vi.fn(async () => parsed) },
    nas: {
      list: vi.fn(async () => [
        { name: 'Done.epub', size: 1048576, mtime: '' },
        { name: ' New Book.epub', size: 2621440, mtime: '' },
      ]),
      download: vi.fn(async () => new ArrayBuffer(1)),
    },
  };
}

beforeEach(() => localStorage.clear());
afterEach(cleanup);

describe('NasView', () => {
  it('URL が未設定なら入力欄を出し、保存すると一覧になる', async () => {
    const d = deps();
    render(<NasView deps={d} />);
    const input = screen.getByLabelText('NAS の URL');
    fireEvent.change(input, { target: { value: 'https://nas.example:8443/books' } });
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    await screen.findByText('New Book');
    expect(d.nas.list).toHaveBeenCalledWith(URL_);
    expect(screen.queryByLabelText('NAS の URL')).toBeNull();
  });

  it('取り込み済みの行は押せず、ほかの行は押すと取り込む', async () => {
    localStorage.setItem('lisread.nasUrl', URL_);
    const d = deps();
    render(<NasView deps={d} />);
    const doneRow = (await screen.findByText('Done')).closest('button')!;
    expect(doneRow.disabled).toBe(true);
    expect(doneRow.textContent).toContain('取り込み済み');
    const newRow = screen.getByText('New Book').closest('button')!;
    expect(newRow.textContent).toContain('2.5 MB');
    fireEvent.click(newRow);
    await waitFor(() => expect(newRow.textContent).toContain('取り込み済み'));
    expect(d.nas.download).toHaveBeenCalledWith(URL_, ' New Book.epub');
  });

  it('つながらないときは案内と再読み込みを出す', async () => {
    localStorage.setItem('lisread.nasUrl', URL_);
    const d = deps();
    const { NasError } = await import('../../src/services/nas/NasLibrary');
    d.nas.list = vi.fn(async () => { throw new NasError('x'); });
    render(<NasView deps={d} />);
    await screen.findByRole('button', { name: '再読み込み' });
    expect(screen.getByRole('alert').textContent).toContain('Tailscale');
  });
});
```

- [ ] **Step 2: 失敗を確認する**

Run: `npx vitest run test/views/NasView.test.tsx`
Expected: FAIL（モジュールがない）

- [ ] **Step 3: 実装する**

`src/app/services.ts` に import と 1 行を足す。

```ts
import { NasLibrary } from '../services/nas/NasLibrary';
```

```ts
  speech: new HybridSpeechService(new WebSpeechService(), new KokoroSpeechService()),
  nas: new NasLibrary(),
};
```

`src/views/nas/NasView.tsx`:

```tsx
import { useState } from 'react';
import { useNasLibrary, displayName, formatSize, type NasDeps } from '../../viewmodels/useNasLibrary';
import { services } from '../../app/services';
import { navigate } from '../../app/router';
import { Toast } from '../common/Toast';
import './nas.css';

export function NasView({ deps = services }: { deps?: NasDeps }) {
  const nas = useNasLibrary(deps);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(nas.url ?? '');
  const showForm = !nas.url || editing;

  return (
    <div className="screen">
      <header className="topbar nas-topbar">
        <button className="btn" onClick={() => navigate({ name: 'library' })}>‹ 本棚</button>
        <h1>NAS の本</h1>
      </header>

      {showForm ? (
        <form className="nas-form" onSubmit={(e) => { e.preventDefault(); if (nas.saveUrl(draft)) setEditing(false); }}>
          <label htmlFor="nas-url">NAS の URL</label>
          <input id="nas-url" type="url" inputMode="url" autoCapitalize="off" autoCorrect="off" spellCheck={false}
            placeholder="https://＜NAS のホスト名＞:8443/books/" value={draft} onChange={(e) => setDraft(e.target.value)} />
          <p className="nas-hint">Tailscale をオンにした状態で使います。</p>
          <div className="nas-form-actions">
            {editing && <button className="btn" type="button" onClick={() => { setDraft(nas.url ?? ''); setEditing(false); }}>やめる</button>}
            <button className="btn btn-primary" type="submit">保存</button>
          </div>
        </form>
      ) : (
        <>
          {nas.loading && <p className="empty">読み込み中…</p>}
          {!nas.loading && nas.loadFailed && (
            <p className="empty">NAS に接続できませんでした。<br /><button className="btn" onClick={() => void nas.reload()}>再読み込み</button></p>
          )}
          {!nas.loading && !nas.loadFailed && nas.files.length === 0 && <p className="empty">EPUB が見つかりません</p>}
          <ul className="nas-list">
            {nas.files.map((f) => {
              const done = nas.importedNames.has(f.name);
              const busy = nas.importingName === f.name;
              return (
                <li key={f.name}>
                  <button className="nas-row" disabled={done || nas.importingName !== null} onClick={() => void nas.importFile(f.name)}>
                    <span className="nas-name">{displayName(f.name)}</span>
                    <span className="nas-meta">{busy ? '取り込み中…' : done ? '取り込み済み' : formatSize(f.size)}</span>
                  </button>
                </li>
              );
            })}
          </ul>
          <p className="empty"><button className="lab-link" onClick={() => { setDraft(nas.url ?? ''); setEditing(true); }}>接続先を変更</button></p>
        </>
      )}
      <Toast message={nas.error} onClose={nas.clearError} />
    </div>
  );
}
```

`src/views/nas/nas.css`:

```css
.nas-topbar { justify-content: flex-start; gap: var(--space-3); }
.nas-form { display: flex; flex-direction: column; gap: var(--space-3); padding: var(--space-4); }
.nas-form label { font-weight: 600; }
.nas-form input { font: inherit; color: inherit; background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius); min-height: var(--touch); padding: 0 var(--space-3); }
.nas-hint { margin: 0; color: var(--muted); font-size: 13px; }
.nas-form-actions { display: flex; justify-content: flex-end; gap: var(--space-2); }
.nas-list { list-style: none; margin: 0; padding: 0 var(--space-4); }
.nas-list li { border-bottom: 1px solid var(--border); }
.nas-row { width: 100%; min-height: var(--touch); display: flex; align-items: center; justify-content: space-between; gap: var(--space-3); padding: var(--space-3) 0; text-align: left; }
.nas-row:disabled { cursor: default; }
.nas-name { line-height: 1.35; overflow-wrap: anywhere; }
.nas-row:disabled .nas-name { color: var(--muted); }
.nas-meta { flex: none; color: var(--muted); font-size: 13px; font-variant-numeric: tabular-nums; }
```

（`.lab-link` と `.empty` は `src/views/library/library.css` にあるので、`NasView.tsx` の import に `import '../library/library.css';` を `./nas.css` の前に足す。）

`src/app/App.tsx`:

```tsx
import './theme.css';
import { useRoute } from './router';
import { LibraryView } from '../views/library/LibraryView';
import { ReaderView } from '../views/reader/ReaderView';
import { TtsLabView } from '../views/lab/TtsLabView';
import { NasView } from '../views/nas/NasView';

export default function App() {
  const route = useRoute();
  if (route.name === 'ttsLab') return <TtsLabView />;
  if (route.name === 'nas') return <NasView />;
  if (route.name === 'reader') return <ReaderView key={route.bookId} bookId={route.bookId} />;
  return <LibraryView />;
}
```

`src/app/theme.css` の `.topbar h1` の行の後に足す。

```css
.topbar-actions { display: flex; gap: var(--space-2); }
```

`src/views/library/LibraryView.tsx` のヘッダーの「取り込み」ボタンを、NAS ボタンと並べて包む（`<input ...>` はそのまま）。

```tsx
        <h1>本棚</h1>
        <div className="topbar-actions">
          <button className="btn" onClick={() => navigate({ name: 'nas' })}>NAS</button>
          <button className="btn" onClick={() => input.current?.click()} disabled={lib.importing}>{lib.importing ? '取り込み中…' : '取り込み'}</button>
        </div>
```

- [ ] **Step 4: 通ることを確認する**

Run: `npm test && npm run typecheck`
Expected: すべて PASS（既存の `test/app.test.tsx` も含む）、型エラーなし

- [ ] **Step 5: コミット**

```bash
git add src/views/nas src/app/services.ts src/app/App.tsx src/app/theme.css src/views/library/LibraryView.tsx test/views/NasView.test.tsx
git commit -m "本棚から開ける NAS 画面を追加し、一覧からタップで取り込めるようにする"
```

---

### Task 8: NAS 側の設定ファイルと手順書

**Files:**
- Create: `deploy/nas/docker-compose.yml`, `deploy/nas/nginx.conf`, `docs/nas.md`
- Modify: `README.md`

- [ ] **Step 1: 設定ファイルを書く**

`deploy/nas/docker-compose.yml`:

```yaml
# NAS の /volume1/docker/lisread-books/ に置く。Lisread に EPUB を配信する（読み取り専用）。
services:
  books:
    image: nginx:1.27-alpine
    restart: unless-stopped
    ports:
      - "127.0.0.1:8789:80"
    volumes:
      - /volume1/@home/shinnkura/books/epub:/srv/books:ro
      - ./nginx.conf:/etc/nginx/conf.d/default.conf:ro
```

`deploy/nas/nginx.conf`:

```nginx
# Lisread からの取得だけを許す。許可していない Origin には CORS ヘッダーを返さない
# （add_header は値が空だとヘッダーを出さない）。
map $http_origin $cors_origin {
  default "";
  "https://shinnkura.github.io" $http_origin;
  "http://localhost:5173" $http_origin;
}

server {
  listen 80;
  server_name _;
  root /srv/books;
  charset utf-8;

  add_header Access-Control-Allow-Origin $cors_origin always;
  add_header Vary Origin always;
  add_header Cache-Control no-store always;

  if ($request_method !~ ^(GET|HEAD)$) { return 405; }

  # 一覧（直下だけ）。[{ "name", "type", "mtime", "size" }, ...]
  location = / {
    autoindex on;
    autoindex_format json;
  }

  # ファイル本体。フォルダの一覧は出さない
  location / {
    try_files $uri =404;
  }
}
```

- [ ] **Step 2: 手順書を書く**

`docs/nas.md`:

````markdown
# NAS の本を Lisread に配信する

NAS の EPUB フォルダを、Tailscale の中だけで HTTPS 配信する。Lisread の「NAS」画面がここから一覧とファイルを取る。

## 仕組み

```
Lisread（ブラウザ） ──HTTPS──> Tailscale Serve :8443 /books ──> nginx 127.0.0.1:8789 ──> epub フォルダ（読み取り専用）
```

- tailnet に入っている端末からしか届かない。
- nginx は `https://shinnkura.github.io` と `http://localhost:5173` からの取得だけを CORS で許可する。

## 設置

1. `deploy/nas/` の 2 ファイルを NAS の `/volume1/docker/lisread-books/` に置く。
2. 起動する。

   ```bash
   cd /volume1/docker/lisread-books && docker compose up -d
   curl -s http://127.0.0.1:8789/ | head -c 300   # JSON の一覧が出る
   ```

3. Tailscale Serve に経路を足す（Tailscale がコンテナで動いている場合）。

   ```bash
   docker exec tailscale tailscale serve --bg --https=8443 --set-path /books http://127.0.0.1:8789
   docker exec tailscale tailscale serve status
   ```

4. Lisread の本棚 →「NAS」で `https://＜NAS のホスト名＞:8443/books/` を入力して保存する。ホスト名は `tailscale serve status` に出る。

## 本を足す

epub フォルダに `.epub` を置くだけ。Lisread の NAS 画面を開き直すと出る。フォルダ直下の `.epub` だけが対象。

## うまくいかないとき

- 「NAS に接続できません」: 端末の Tailscale がオンか確かめる。ブラウザで上の URL を直接開いて JSON が出るか見る。
- PC の Chrome で、ローカルネットワークへのアクセス許可を聞かれたら許可する。
- 配信元の URL（GitHub Pages のアドレスや開発用ポート）を変えたら、`nginx.conf` の `map` を直して `docker compose restart` する。

## やめる

```bash
docker exec tailscale tailscale serve --https=8443 --set-path /books off
cd /volume1/docker/lisread-books && docker compose down
```
````

`README.md` の「ドキュメント」の一覧に 1 行足す（`docs/deploy.md` の行の後）。

```markdown
- [docs/nas.md](docs/nas.md) — NAS の EPUB を Tailscale 経由で配信して取り込む手順
```

- [ ] **Step 3: nginx の設定の文法を確かめる**

Run: `docker run --rm -v "$PWD/deploy/nas/nginx.conf:/etc/nginx/conf.d/default.conf:ro" nginx:1.27-alpine nginx -t`
Expected: `syntax is ok` / `test is successful`（手元に Docker がなければ、Task 9 の NAS 上で同じ確認をする）

- [ ] **Step 4: コミット**

```bash
git add deploy/nas docs/nas.md README.md
git commit -m "NAS で EPUB を配信する設定と手順書を追加する"
```

---

### Task 9: NAS に設置して実物で確かめる

NAS は `ssh nas` で入れる。**既存の Serve の経路 `/x` と、ほかのコンテナには触らない。**

- [ ] **Step 1: 設置前の状態を控える**

```bash
ssh nas 'docker exec tailscale tailscale serve status; ss -ltn | grep -c ":8789 " || true'
```

Expected: `/x proxy http://127.0.0.1:8787` が出る。8789 は使われていない（0）。

- [ ] **Step 2: ファイルを置いて起動する**

```bash
ssh nas 'mkdir -p /volume1/docker/lisread-books'
scp deploy/nas/docker-compose.yml deploy/nas/nginx.conf nas:/volume1/docker/lisread-books/
ssh nas 'cd /volume1/docker/lisread-books && docker compose up -d && sleep 2 && docker compose ps && docker compose exec books nginx -t'
```

Expected: `books` が `Up`、`syntax is ok`。

- [ ] **Step 3: NAS の中から nginx を確かめる**

```bash
ssh nas 'curl -s http://127.0.0.1:8789/ | head -c 400; echo
curl -s -o /dev/null -w "allowed=%{http_code} " -H "Origin: http://localhost:5173" -D - http://127.0.0.1:8789/ | grep -i "access-control\|allowed"
curl -s -D - -o /dev/null -H "Origin: https://evil.example" http://127.0.0.1:8789/ | grep -ci "access-control-allow-origin" || true
curl -s -o /dev/null -w "%{http_code}\n" -X POST http://127.0.0.1:8789/'
```

Expected: JSON の配列（`.epub` の名前が見える）。許可した Origin には `Access-Control-Allow-Origin: http://localhost:5173`。`evil.example` には 0 件。POST は 405。
一覧が 403 になる場合は、コンテナの nginx がフォルダを読めていない。`docker compose exec books ls /srv/books` で確かめ、読めなければ compose に `user: "1002:10"` を足して起動し直す（リポジトリ側の `deploy/nas/docker-compose.yml` も同じに直す）。

- [ ] **Step 4: Tailscale Serve に経路を足す**

```bash
ssh nas 'docker exec tailscale tailscale serve --bg --https=8443 --set-path /books http://127.0.0.1:8789 && docker exec tailscale tailscale serve status'
```

Expected: `/x` と `/books` の両方が出る。

- [ ] **Step 5: Mac から HTTPS で確かめる**

`<host>` は Step 4 の出力に出たホスト名に置き換える。

```bash
curl -s "https://<host>:8443/books/" | head -c 300; echo
curl -s -o /dev/null -w "%{http_code}\n" "https://<host>:8443/x/"
```

Expected: JSON の一覧。`/x/` は設置前と同じ応答（壊していない）。
一覧が 404 になる場合は、Serve が `/books` を取り除かずに渡している。そのときは Serve の転送先を `http://127.0.0.1:8789/` に変えて試し、それでもだめなら `nginx.conf` の `root` の代わりに `location /books/ { alias /srv/books/; }` の形に直す（直したら Task 8 のファイルも同じにしてコミットする）。

- [ ] **Step 6: アプリから確かめる**

```bash
npm run dev
```

ブラウザで `http://localhost:5173/#/nas` を開く。

1. `https://<host>:8443/books/` を入力して保存 → EPUB の一覧が出る（`.mobi` は出ない）。
2. 小さい本を 1 冊タップ → 「取り込み中…」→「取り込み済み」。
3. 「‹ 本棚」で戻る → その本が本棚にあり、開いて読める。
4. NAS 画面を開き直す → その本は「取り込み済み」のまま押せない。
5. ブラウザのコンソールに CORS のエラーがない。

確認で入れた本は、本棚で長押しして消してよい。

- [ ] **Step 7: 全体のテストとビルド**

Run: `npm test && npm run build`
Expected: すべて PASS、ビルド成功。

- [ ] **Step 8: 確認の途中で設定を直していたらコミット**

```bash
git status --short
git add deploy/nas docs/nas.md && git commit -m "NAS の配信設定を実機に合わせて直す"   # 変更があるときだけ
```

---

## 残ること（この計画の外）

- 本番（`https://shinnkura.github.io/Lisread/`）と iPhone での確認は、`main` に入れてデプロイした後に行う。
