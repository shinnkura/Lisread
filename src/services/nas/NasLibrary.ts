// NAS（nginx の autoindex_format json）から EPUB の一覧とファイル本体を取る。
// 相手は Tailscale Serve 経由の HTTPS。失敗はすべて NasError にまとめ、原因は kind で分ける。

export interface NasFile { name: string; size: number; mtime: string }

/** unreachable: 届かない・応答がない / notFound: ファイルがない / badResponse: 一覧として読めない */
export type NasErrorKind = 'unreachable' | 'notFound' | 'badResponse';

export class NasError extends Error {
  constructor(message: string, readonly kind: NasErrorKind = 'unreachable') { super(message); }
}

export interface NasLibraryPort {
  list(baseUrl: string, signal?: AbortSignal): Promise<NasFile[]>;
  download(baseUrl: string, name: string, signal?: AbortSignal): Promise<ArrayBuffer>;
}

export interface NasTimeouts {
  /** 応答の先頭が届くまで待つ時間 */
  connectMs: number;
  /** 本体の受信中、何も届かない状態を許す時間 */
  idleMs: number;
}

interface IndexEntry { name?: unknown; type?: unknown; mtime?: unknown; size?: unknown }

const withSlash = (url: string) => (url.endsWith('/') ? url : `${url}/`);

/** 一覧に出す名前。拡張子と前後の空白を除く */
export function displayName(fileName: string): string {
  return fileName.replace(/\.epub$/i, '').trim();
}

export class NasLibrary implements NasLibraryPort {
  constructor(
    private fetchFn: typeof fetch = (...args) => fetch(...args),
    private timeouts: NasTimeouts = { connectMs: 20_000, idleMs: 30_000 },
  ) {}

  list(baseUrl: string, signal?: AbortSignal): Promise<NasFile[]> {
    return this.request(withSlash(baseUrl), signal, async (res) => {
      let entries: unknown;
      try { entries = await res.json(); } catch { throw new NasError('一覧を読めません', 'badResponse'); }
      if (!Array.isArray(entries)) throw new NasError('一覧の形式が違います', 'badResponse');
      return (entries as IndexEntry[])
        .filter((e) => e?.type === 'file' && typeof e.name === 'string' && /\.epub$/i.test(e.name))
        .map((e) => ({ name: e.name as string, size: Number(e.size) || 0, mtime: String(e.mtime ?? '') }))
        .sort((a, b) => displayName(a.name).localeCompare(displayName(b.name), undefined, { numeric: true }));
    });
  }

  download(baseUrl: string, name: string, signal?: AbortSignal): Promise<ArrayBuffer> {
    return this.request(withSlash(baseUrl) + encodeURIComponent(name), signal, async (res, touch) => {
      try {
        const reader = res.body?.getReader?.();
        if (!reader) return await res.arrayBuffer();
        const chunks: Uint8Array[] = [];
        let total = 0;
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          chunks.push(value);
          total += value.byteLength;
          touch();
        }
        const out = new Uint8Array(total);
        let at = 0;
        for (const c of chunks) { out.set(c, at); at += c.byteLength; }
        return out.buffer;
      } catch {
        throw new NasError('ダウンロードが途中で切れました');
      }
    });
  }

  /** 取得して read に渡す。時間切れか signal の中断で NasError にして打ち切る */
  private async request<T>(url: string, outer: AbortSignal | undefined, read: (res: Response, touch: () => void) => Promise<T>): Promise<T> {
    const ctl = new AbortController();
    const stop = () => ctl.abort();
    if (outer?.aborted) stop(); else outer?.addEventListener('abort', stop);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const arm = (ms: number) => { clearTimeout(timer); timer = setTimeout(stop, ms); };
    // fetch が中断に応じない場合でも、こちらで必ず打ち切る
    const aborted = new Promise<never>((_, reject) => {
      const fail = () => reject(new NasError('NAS の応答がありません'));
      if (ctl.signal.aborted) fail(); else ctl.signal.addEventListener('abort', fail);
    });
    const work = async () => {
      arm(this.timeouts.connectMs);
      let res: Response;
      try { res = await this.fetchFn(url, { cache: 'no-store', signal: ctl.signal }); } catch { throw new NasError('NAS に届きません'); }
      if (res.status === 404) throw new NasError('NAS にファイルがありません', 'notFound');
      if (!res.ok) throw new NasError(`NAS が ${res.status} を返しました`);
      arm(this.timeouts.idleMs);
      return read(res, () => arm(this.timeouts.idleMs));
    };
    try {
      return await Promise.race([work(), aborted]);
    } finally {
      clearTimeout(timer);
      outer?.removeEventListener('abort', stop);
    }
  }
}
