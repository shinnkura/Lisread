import { EpubParseError } from '../services/epub/EpubParser';
import { NasError } from '../services/nas/NasLibrary';

/** 取り込みの失敗を、画面に出す文言にする（端末のファイルと NAS の両方で使う） */
export function importErrorMessage(e: unknown): string {
  if (e instanceof NasError) return 'NAS に接続できません。Tailscale がオンか確認してください';
  if (e instanceof EpubParseError) return e.message;
  if ((e as { name?: string })?.name === 'QuotaExceededError') return '空き容量が足りません。不要な本を削除してください';
  return `取り込みに失敗しました: ${(e as Error)?.message ?? e}`;
}
