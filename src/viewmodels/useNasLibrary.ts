import { useCallback, useEffect, useRef, useState } from 'react';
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
  // 接続先を変えた後に届いた古い応答を捨てるための通し番号
  const loadSeq = useRef(0);
  // 再描画の前に 2 回押されても二重に取り込まないための印
  const importing = useRef(false);

  const load = useCallback(async (target: string) => {
    const seq = ++loadSeq.current;
    setLoading(true);
    setLoadFailed(false);
    try {
      const [list, books] = await Promise.all([deps.nas.list(target), deps.books.listBooks()]);
      if (seq !== loadSeq.current) return;
      setFiles(list);
      setImportedNames(new Set(books.flatMap((b) => (b.sourceName ? [b.sourceName] : []))));
    } catch (e) {
      if (seq !== loadSeq.current) return;
      setFiles([]);
      setLoadFailed(true);
      setError(importErrorMessage(e));
    } finally {
      if (seq === loadSeq.current) setLoading(false);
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
    if (!url || importing.current) return;
    importing.current = true;
    setImportingName(name);
    try {
      const data = await deps.nas.download(url, name);
      const parsed = await deps.epub.parse(data);
      await deps.books.addBook(parsed, undefined, { sourceName: name });
      setImportedNames((prev) => new Set(prev).add(name));
    } catch (e) {
      setError(importErrorMessage(e));
    } finally {
      importing.current = false;
      setImportingName(null);
    }
  }, [url, deps.nas, deps.epub, deps.books]);

  return { url, files, loading, loadFailed, importingName, importedNames, error, saveUrl, reload, importFile, clearError: () => setError(null) };
}
