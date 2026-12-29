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
