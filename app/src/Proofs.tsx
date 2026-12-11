import { useEffect, useRef, useState } from 'react';
import { CONFIG } from './config';
import { addProof, driveViewUrl, drivePreviewUrl, removeProof, type Proof, type Session } from './api';

const icon = (t: Proof['type']) => (t === 'video' ? '▶' : t === 'photo' ? '🖼' : t === 'link' ? '🔗' : '📄');
const label = (t: Proof['type']) => (t === 'video' ? 'Video' : t === 'photo' ? 'Photo' : t === 'link' ? 'Link' : 'File');

export function ProofCell({ orderId, proofs, canEdit, onView, onAdd, canceled }: { orderId: string; proofs: Proof[]; canEdit: boolean; onView: () => void; onAdd: () => void; canceled?: boolean }) {
  const canAdd = canEdit && !canceled;
  return (
    <div className="proofcell">
      {proofs.length > 0 && (
        <button type="button" className="mini has" onClick={onView} aria-label={`View proof for order ${orderId}`}>
          ▶ View ({proofs.length})
        </button>
      )}
      {canAdd && <button type="button" className="mini" onClick={onAdd} aria-label={`Add proof for order ${orderId}`}>+ Add</button>}
      {!proofs.length && !canAdd && <span className="note" title={canceled ? 'Order canceled: no new proof can be added' : undefined}>—</span>}
    </div>
  );
}

function Modal({ title, onClose, children }: { title: React.ReactNode; onClose: () => void; children: React.ReactNode }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', k);
    return () => document.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="modal" role="dialog" aria-modal="true" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal-box">
        <div className="modal-head">
          <h2>{title}</h2>
          <button type="button" className="btn" onClick={onClose}>Close</button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function ProofViewer({ orderId, proofs, session, onClose, onChanged }: {
  orderId: string; proofs: Proof[]; session: Session; onClose: () => void; onChanged: () => void;
}) {
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const canEdit = session.role === 'edit';

  const remove = async (p: Proof) => {
    if (confirm !== p.proof_id) { setConfirm(p.proof_id); return; }
    setBusy(p.proof_id); setErr('');
    try { await removeProof(session, p.proof_id); setConfirm(''); onChanged(); }
    catch (e) { setErr(`Not removed: ${(e as Error).message}`); setConfirm(''); }
    finally { setBusy(''); }
  };

  return (
    <Modal title={<>Proof for order {orderId}</>} onClose={onClose}>
      {err && <p className="err">{err}</p>}
      {proofs.length === 0 && <p className="note">No proof saved for this order yet.</p>}
      {proofs.map((p, i) => (
        <div className="proof-item" key={p.proof_id || i}>
          {p.drive_id && (
            <iframe className="proof-frame" src={drivePreviewUrl(p.drive_id)} title={`${label(p.type)} ${i + 1} for order ${orderId}`} allow="autoplay; fullscreen" allowFullScreen loading="lazy" />
          )}
          <div className="proof-meta">
            <strong>{icon(p.type)} {label(p.type)} {i + 1}</strong>
            {p.type !== 'link' && p.name && <span>{p.name}</span>}
            <span>Added {p.uploaded_at || '—'} by {p.uploaded_by || 'an editor'}</span>
            {p.drive_id && <a href={driveViewUrl(p.drive_id)} target="_blank" rel="noopener noreferrer">Open in Drive</a>}
            {p.type === 'link' && /^https:\/\//i.test(p.link) && <a href={p.link} target="_blank" rel="noopener noreferrer">Open link</a>}
            {canEdit && (
              <button type="button" className="mini" disabled={busy === p.proof_id} onClick={() => remove(p)}>
                {busy === p.proof_id ? 'Removing…' : confirm === p.proof_id ? 'Press again to remove' : 'Remove'}
              </button>
            )}
          </div>
          {p.note && <div>Note: {p.note}</div>}
        </div>
      ))}
      <p className="note">Videos play from Google Drive. If one won't play, sign in to Google with an account that has access to the <a href={CONFIG.proofFolderUrl} target="_blank" rel="noopener noreferrer">proof folder</a>.</p>
    </Modal>
  );
}

export function ProofUpload({ orderId, session, onClose, onSaved }: { orderId: string; session: Session; onClose: () => void; onSaved: () => void }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [link, setLink] = useState('');
  const [note, setNote] = useState('');
  const [status, setStatus] = useState<{ text: string; kind: '' | 'ok' | 'bad' }>({ text: '', kind: '' });
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const file = fileRef.current?.files?.[0] || undefined;
    const url = link.trim();
    if (!file && !url) return setStatus({ text: 'Choose a photo or video, or paste a link.', kind: 'bad' });
    if (file && file.size > CONFIG.maxUploadMb * 1024 * 1024) return setStatus({ text: `That file is over ${CONFIG.maxUploadMb} MB. Upload it to Google Drive and paste its link instead.`, kind: 'bad' });
    if (!file && !/^https:\/\//i.test(url)) return setStatus({ text: 'The link must start with https://', kind: 'bad' });
    setBusy(true);
    try {
      await addProof(session, orderId, { file, link: url, note }, (text) => setStatus({ text, kind: '' }));
      setStatus({ text: 'Saved.', kind: 'ok' });
      onSaved();
    } catch (err) {
      setStatus({ text: `Not saved: ${(err as Error).message}`, kind: 'bad' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={<>Add proof for order {orderId}</>} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <label className="field">Photo or video from your device (up to {CONFIG.maxUploadMb} MB)
          <input ref={fileRef} type="file" accept="image/*,video/*,application/pdf" />
        </label>
        <label className="field">Or paste a link instead (for example a Google Drive video over {CONFIG.maxUploadMb} MB)
          <input type="url" value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://drive.google.com/..." />
        </label>
        <label className="field">Note (optional)
          <input type="text" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Call recording – customer denied the order" />
        </label>
        <div className="toolbar">
          <button type="submit" className="btn" disabled={busy}>{busy ? 'Saving…' : 'Save proof'}</button>
          <span className={`note ${status.kind === 'ok' ? 'ok' : status.kind === 'bad' ? 'bad' : ''}`}>{status.text}</span>
        </div>
        <p className="note">Saved as <b>{session.name}</b>. The file goes to the proof folder on Google Drive and a row is added to the <a href={CONFIG.proofs.sheetUrl} target="_blank" rel="noopener noreferrer">{CONFIG.proofs.tab} tab</a> of the BTY workbook.</p>
      </form>
    </Modal>
  );
}
