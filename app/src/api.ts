// Talks to the Apps Script web app in the BTY workbook.
// Requests are sent as text/plain so the browser sends them directly, without a CORS preflight.

import { CONFIG } from './config';
import type { BtyTables, ReportStatus } from './tracker';

export type Role = 'view' | 'edit';

export interface Session { pin: string; role: Role; name: string }

export interface Proof {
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

/** Who from Fulfillment has checked an order for verification. */
export interface Ack { by: string; at: string }
export type Acks = Record<string, Ack>;
export const ACK_PEOPLE = ['Sir Nice', 'Sir Lawrence'] as const;

export class PinError extends Error {}

const KEY = 'tpp-tracker-session';

export function loadSession(): Session | null {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || 'null') as Session | null;
    return s && s.pin ? s : null;
  } catch {
    return null;
  }
}

export function saveSession(s: Session | null) {
  try {
    if (s) localStorage.setItem(KEY, JSON.stringify(s));
    else localStorage.removeItem(KEY);
  } catch { /* storage unavailable: session lasts for this page only */ }
}

async function call<T>(body: Record<string, unknown>): Promise<T> {
  if (!CONFIG.scriptUrl) throw new Error('The Apps Script web app URL is not set yet (app/src/config.ts).');
  let res: Response;
  try {
    res = await fetch(CONFIG.scriptUrl, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body), redirect: 'follow' });
  } catch {
    throw new Error("Couldn't reach the tracker backend. Check your connection and try again.");
  }
  let data: { ok?: boolean; error?: string; code?: string } & Record<string, unknown>;
  try {
    data = await res.json();
  } catch {
    throw new Error(`The tracker backend answered with an error (${res.status}).`);
  }
  if (!data.ok) {
    if (data.code === 'PIN') throw new PinError(data.error || 'Wrong PIN.');
    throw new Error(data.error || 'The request failed.');
  }
  return data as T;
}

export async function fetchData(pin: string) {
  return call<{ role: Role; tracker: string[][]; proofs: Proof[]; bty?: BtyTables; report?: ReportStatus | null; acks?: Acks; loadedAt: string }>({ action: 'data', pin });
}

/** Cheap check: changes whenever either sheet changes. */
export async function fetchVersion(pin: string) {
  return call<{ version: string }>({ action: 'version', pin });
}

/** Fulfillment New Orders Tracker: today's orders, sync status, watchlist, acknowledgements and decisions. */
export async function fetchNewOrders(pin: string) {
  return call<{ newOrders: import('./fulfillment').NewOrdersPayload }>({ action: 'newOrders', pin });
}

/** Records HOLD / CANCELED / CONFIRM FOR SHIPOUT in the tracker only (nothing changes in Seller Center). '' clears it. */
export async function decide(s: Session, orderId: string, decision: string, reason: string) {
  return call<{ newOrders: import('./fulfillment').NewOrdersPayload }>({ action: 'decide', pin: s.pin, orderId, decision, reason, name: s.name });
}

/** Works with the viewer PIN and the editor PIN. by = '' clears the pick. */
export async function acknowledge(s: Session, orderId: string, by: string) {
  return call<{ ack: Ack & { order_id: string }; acks: Acks }>({ action: 'acknowledge', pin: s.pin, orderId, by, name: s.name });
}

export async function fetchProofs(pin: string) {
  return call<{ proofs: Proof[] }>({ action: 'proofs', pin });
}

function fileToBase64(file: File, onProgress: (pct: number) => void): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onprogress = (e) => { if (e.lengthComputable) onProgress(Math.round((e.loaded / e.total) * 100)); };
    r.onload = () => resolve(String(r.result).split(',')[1] || '');
    r.onerror = () => reject(new Error("Couldn't read that file."));
    r.readAsDataURL(file);
  });
}

export async function addProof(s: Session, orderId: string, input: { file?: File; link?: string; note: string }, onStage: (text: string) => void) {
  const base = { action: 'addProof', pin: s.pin, orderId, note: input.note, by: s.name };
  if (input.file) {
    onStage('Reading file… 0%');
    const base64 = await fileToBase64(input.file, (p) => onStage(`Reading file… ${p}%`));
    onStage('Uploading… this can take a minute for videos.');
    return call<{ proof: Proof }>({ ...base, base64, mimeType: input.file.type || 'application/octet-stream', fileName: input.file.name });
  }
  onStage('Saving…');
  return call<{ proof: Proof }>({ ...base, link: input.link });
}

export async function removeProof(s: Session, proofId: string) {
  return call<Record<string, never>>({ action: 'removeProof', pin: s.pin, proofId, by: s.name });
}

export const driveViewUrl = (id: string) => `https://drive.google.com/file/d/${encodeURIComponent(id)}/view`;
export const drivePreviewUrl = (id: string) => `https://drive.google.com/file/d/${encodeURIComponent(id)}/preview`;
