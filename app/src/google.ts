// Google sign-in (Google Identity Services token flow) and the Sheets / Drive calls.
// Everything runs in the viewer's browser with the viewer's own Google access.
// Nothing is stored on GitHub or any other server.

import { CONFIG, SCOPES } from './config';

/* eslint-disable @typescript-eslint/no-explicit-any */
declare global {
  interface Window { google?: any }
}

export interface Session { token: string; expiresAt: number; email: string; name: string }

const KEY = 'tpp-tracker-session';
let tokenClient: any = null;

export function loadSession(): Session | null {
  try {
    const s = JSON.parse(sessionStorage.getItem(KEY) || 'null') as Session | null;
    return s && s.expiresAt > Date.now() + 60_000 ? s : null;
  } catch {
    return null;
  }
}

function saveSession(s: Session | null) {
  try {
    if (s) sessionStorage.setItem(KEY, JSON.stringify(s));
    else sessionStorage.removeItem(KEY);
  } catch { /* storage unavailable: session lasts for this page only */ }
}

function waitForGis(timeoutMs = 10_000): Promise<void> {
  return new Promise((resolve, reject) => {
    const t0 = Date.now();
    const tick = () => {
      if (window.google?.accounts?.oauth2) resolve();
      else if (Date.now() - t0 > timeoutMs) reject(new Error('Google sign-in could not load. Check your connection and reload.'));
      else setTimeout(tick, 100);
    };
    tick();
  });
}

export async function signIn(prompt: '' | 'consent' | 'select_account' = ''): Promise<Session> {
  if (!CONFIG.googleClientId) throw new Error('The Google client ID is not set yet (see app/src/config.ts).');
  await waitForGis();
  const resp: any = await new Promise((resolve, reject) => {
    tokenClient = window.google.accounts.oauth2.initTokenClient({
      client_id: CONFIG.googleClientId,
      scope: SCOPES,
      callback: (r: any) => (r.error ? reject(new Error(r.error_description || r.error)) : resolve(r)),
      error_callback: (e: any) => reject(new Error(e?.message || e?.type || 'Sign-in was closed.')),
    });
    tokenClient.requestAccessToken({ prompt });
  });
  const info: { email?: string; name?: string } = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
    headers: { Authorization: `Bearer ${resp.access_token}` },
  }).then((r) => (r.ok ? r.json() : {}));
  const s: Session = {
    token: resp.access_token,
    expiresAt: Date.now() + Number(resp.expires_in || 3600) * 1000,
    email: info.email || '',
    name: info.name || info.email || '',
  };
  saveSession(s);
  return s;
}

export function signOut(s: Session | null) {
  if (s && window.google?.accounts?.oauth2) window.google.accounts.oauth2.revoke(s.token, () => undefined);
  saveSession(null);
}

export class AuthError extends Error {}

async function api<T>(s: Session, url: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: { Authorization: `Bearer ${s.token}`, ...(init.body && !(init.body instanceof Blob) ? { 'Content-Type': 'application/json' } : {}), ...(init.headers || {}) },
  });
  if (res.status === 401) throw new AuthError('Your Google sign-in expired. Sign in again.');
  if (!res.ok) {
    let msg = `${res.status} ${res.statusText}`;
    try { const j = await res.json(); msg = j?.error?.message || msg; } catch { /* keep status text */ }
    if (res.status === 403) msg = `No access: ${msg}. Ask the sheet owner to share it with your Google account.`;
    const err = new Error(msg) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }
  return (res.status === 204 ? undefined : await res.json()) as T;
}

const SHEETS = 'https://sheets.googleapis.com/v4/spreadsheets';
const enc = encodeURIComponent;

export async function getValues(s: Session, spreadsheetId: string, range: string): Promise<unknown[][]> {
  const r = await api<{ values?: unknown[][] }>(s, `${SHEETS}/${spreadsheetId}/values/${enc(range)}?valueRenderOption=FORMATTED_VALUE`);
  return r.values || [];
}

/* ---------- Proof log (one row per proof, in the Proofs tab) ---------- */

export const PROOF_HEADERS = ['Proof ID', 'Order ID', 'Type', 'File Name', 'Drive File ID', 'Link', 'Note', 'Uploaded By', 'Uploaded At', 'Status'];

export interface Proof {
  row: number; // 1-based sheet row
  proof_id: string;
  order_id: string;
  type: 'video' | 'photo' | 'file' | 'link';
  name: string;
  drive_id: string;
  link: string;
  note: string;
  uploaded_by: string;
  uploaded_at: string;
  status: string;
}

export async function readProofs(s: Session): Promise<{ proofs: Proof[]; tabMissing: boolean }> {
  const { spreadsheetId, tab } = CONFIG.proofs;
  try {
    const values = await getValues(s, spreadsheetId, `${tab}!A1:J`);
    const proofs: Proof[] = [];
    values.slice(1).forEach((r, i) => {
      const c = (k: number) => String(r[k] ?? '').trim();
      if (!c(1) || /^removed$/i.test(c(9))) return;
      proofs.push({
        row: i + 2, proof_id: c(0), order_id: c(1), type: (c(2).toLowerCase() || 'file') as Proof['type'],
        name: c(3), drive_id: c(4), link: c(5), note: c(6), uploaded_by: c(7), uploaded_at: c(8), status: c(9),
      });
    });
    return { proofs, tabMissing: false };
  } catch (e) {
    if ((e as { status?: number }).status === 400 && /Unable to parse range/i.test((e as Error).message)) return { proofs: [], tabMissing: true };
    throw e;
  }
}

async function ensureProofTab(s: Session) {
  const { spreadsheetId, tab } = CONFIG.proofs;
  const meta = await api<{ sheets: { properties: { title: string } }[] }>(s, `${SHEETS}/${spreadsheetId}?fields=sheets.properties.title`);
  if (meta.sheets.some((x) => x.properties.title === tab)) return;
  await api(s, `${SHEETS}/${spreadsheetId}:batchUpdate`, {
    method: 'POST',
    body: JSON.stringify({ requests: [{ addSheet: { properties: { title: tab, gridProperties: { frozenRowCount: 1 } } } }] }),
  });
  await api(s, `${SHEETS}/${spreadsheetId}/values/${enc(`${tab}!A1:J1`)}?valueInputOption=RAW`, {
    method: 'PUT',
    body: JSON.stringify({ values: [PROOF_HEADERS] }),
  });
}

export async function appendProof(s: Session, p: Omit<Proof, 'row' | 'status'>) {
  await ensureProofTab(s);
  const { spreadsheetId, tab } = CONFIG.proofs;
  await api(s, `${SHEETS}/${spreadsheetId}/values/${enc(`${tab}!A1:J1`)}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`, {
    method: 'POST',
    body: JSON.stringify({ values: [[p.proof_id, p.order_id, p.type, p.name, p.drive_id, p.link, p.note, p.uploaded_by, p.uploaded_at, 'Active']] }),
  });
}

/** Marks a proof row as Removed (rows are never deleted, so the log keeps its history) and trashes its Drive file. */
export async function removeProof(s: Session, p: Proof, by: string) {
  const { spreadsheetId, tab } = CONFIG.proofs;
  // Re-check the row still holds this proof before changing it.
  const row = await getValues(s, spreadsheetId, `${tab}!A${p.row}:B${p.row}`);
  if (String(row?.[0]?.[0] ?? '') !== p.proof_id) throw new Error('The proof list changed. Refresh and try again.');
  await api(s, `${SHEETS}/${spreadsheetId}/values/${enc(`${tab}!J${p.row}`)}?valueInputOption=RAW`, {
    method: 'PUT',
    body: JSON.stringify({ values: [[`Removed by ${by} on ${new Date().toISOString()}`]] }),
  });
  if (p.drive_id) {
    try {
      await api(s, `https://www.googleapis.com/drive/v3/files/${enc(p.drive_id)}?supportsAllDrives=true`, {
        method: 'PATCH',
        body: JSON.stringify({ trashed: true }),
      });
    } catch { /* the log row is already marked; a file uploaded by someone else may not be removable */ }
  }
}

/** Resumable upload to the proof folder, with progress. Returns the Drive file id. */
export async function uploadToDrive(s: Session, file: File, name: string, onProgress: (pct: number) => void): Promise<string> {
  const start = async (parents?: string[]) => {
    const res = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&supportsAllDrives=true&fields=id', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${s.token}`,
        'Content-Type': 'application/json; charset=UTF-8',
        'X-Upload-Content-Type': file.type || 'application/octet-stream',
        'X-Upload-Content-Length': String(file.size),
      },
      body: JSON.stringify({ name, mimeType: file.type || undefined, ...(parents ? { parents } : {}) }),
    });
    if (res.status === 401) throw new AuthError('Your Google sign-in expired. Sign in again.');
    return res;
  };
  let res = await start(CONFIG.proofFolderId ? [CONFIG.proofFolderId] : undefined);
  if (!res.ok && CONFIG.proofFolderId && (res.status === 403 || res.status === 404)) {
    throw new Error("You can't add files to the proof folder yet. Ask the tracker owner to share it with you as Editor.");
  }
  if (!res.ok) throw new Error(`Upload could not start (${res.status}).`);
  const location = res.headers.get('Location');
  if (!location) throw new Error('Upload could not start (no upload address returned).');

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', location);
    xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream');
    xhr.upload.onprogress = (ev) => { if (ev.lengthComputable) onProgress(Math.round((ev.loaded / ev.total) * 100)); };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try { resolve(JSON.parse(xhr.responseText).id); } catch { reject(new Error('Upload finished but Drive returned no file id.')); }
      } else reject(new Error(`Upload failed (${xhr.status}).`));
    };
    xhr.onerror = () => reject(new Error('Upload failed: network error.'));
    xhr.send(file);
  });
}

export const driveViewUrl = (id: string) => `https://drive.google.com/file/d/${enc(id)}/view`;
export const drivePreviewUrl = (id: string) => `https://drive.google.com/file/d/${enc(id)}/preview`;
