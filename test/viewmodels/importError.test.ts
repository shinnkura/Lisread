import { describe, it, expect } from 'vitest';
import { importErrorMessage } from '../../src/viewmodels/importError';
import { EpubParseError } from '../../src/services/epub/EpubParser';
import { NasError } from '../../src/services/nas/NasLibrary';

describe('importErrorMessage', () => {
  it('原因ごとの文言を返す', () => {
    expect(importErrorMessage(new NasError('x'))).toBe('NAS に接続できません。Tailscale がオンか確認してください');
    expect(importErrorMessage(new NasError('x', 'notFound'))).toBe('NAS にファイルが見つかりません。一覧を読み込み直してください');
    expect(importErrorMessage(new NasError('x', 'badResponse'))).toBe('NAS の一覧を読めません。URL を確認してください');
    expect(importErrorMessage(new EpubParseError('OPF がありません'))).toBe('OPF がありません');
    expect(importErrorMessage(new DOMException('quota', 'QuotaExceededError'))).toBe('空き容量が足りません。不要な本を削除してください');
    expect(importErrorMessage(new Error('boom'))).toBe('取り込みに失敗しました: boom');
  });
});
