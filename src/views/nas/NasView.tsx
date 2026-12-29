import { useState } from 'react';
import { useNasLibrary, displayName, formatSize, type NasDeps } from '../../viewmodels/useNasLibrary';
import { services } from '../../app/services';
import { navigate } from '../../app/router';
import { Toast } from '../common/Toast';
import '../library/library.css';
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
        <form className="nas-form" noValidate onSubmit={(e) => { e.preventDefault(); if (nas.saveUrl(draft)) setEditing(false); }}>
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
          {/* 読み込み中は前の接続先の一覧を出さない（古い名前で取りに行かないように） */}
          <ul className="nas-list">
            {!nas.loading && nas.files.map((f) => {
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
