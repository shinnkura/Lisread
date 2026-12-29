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
  it('? や # の付いた URL、認証情報つきの URL は受け付けない', () => {
    expect(normalizeNasUrl('https://nas.example:8443/books/#')).toBeNull();
    expect(normalizeNasUrl('https://nas.example:8443/books?x=1')).toBeNull();
    expect(normalizeNasUrl('https://user:pw@nas.example/books/')).toBeNull();
    expect(normalizeNasUrl('https://nas.example/my books/')).toBeNull();
  });
  it('保存した値を読み出せる。不正な値は保存しない', () => {
    expect(loadNasUrl()).toBeNull();
    expect(saveNasUrl('https://nas.example:8443/books')).toBe('https://nas.example:8443/books/');
    expect(loadNasUrl()).toBe('https://nas.example:8443/books/');
    expect(saveNasUrl('ftp://x')).toBeNull();
    expect(loadNasUrl()).toBe('https://nas.example:8443/books/');
  });
});
