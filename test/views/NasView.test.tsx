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
    expect(d.nas.list).toHaveBeenCalledWith(URL_, expect.any(AbortSignal));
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
    expect(d.nas.download).toHaveBeenCalledWith(URL_, ' New Book.epub', expect.any(AbortSignal));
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
