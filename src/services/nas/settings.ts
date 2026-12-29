// NAS の URL は端末ごとに localStorage に持つ（公開リポジトリのコードには書かない）。

const KEY = 'lisread.nasUrl';

/** 保存できる形に整える。https:// のフォルダの URL でなければ null */
export function normalizeNasUrl(value: string): string | null {
  const v = value.trim();
  // ? や # が付くと、後ろにファイル名をつなげられない
  if (/[\s?#]/.test(v)) return null;
  let u: URL;
  try { u = new URL(v); } catch { return null; }
  if (u.protocol !== 'https:' || !u.hostname || u.username || u.password) return null;
  return u.origin + (u.pathname.endsWith('/') ? u.pathname : `${u.pathname}/`);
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
