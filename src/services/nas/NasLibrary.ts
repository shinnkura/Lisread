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
