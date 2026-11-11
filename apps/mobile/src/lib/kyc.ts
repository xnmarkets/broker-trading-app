import { useConvexAuth, useQuery } from 'convex/react';
import type { Id } from '@protrade/backend/convex/_generated/dataModel';
import { KYC_FILE_TYPES, KYC_MAX_FILE_BYTES } from '@protrade/shared';
import { useBoot } from './bootstrap';
import { api, convex } from './convex';
import { useApp } from './store';

/**
 * This account's identity verification. `blocked`: deposits and new trades are refused until KYC is
 * approved (the server enforces it too). Undefined while loading.
 */
export function useKyc() {
  const accountId = useApp((s) => s.accountId);
  const phase = useBoot((s) => s.phase);
  const { isAuthenticated } = useConvexAuth();
  const st = useQuery(api.kyc.status, isAuthenticated && accountId && phase === 'ready' ? { accountId } : 'skip');
  if (!st) return undefined;
  return { ...st, blocked: st.required && st.status !== 'approved' };
}

/** A picked file: a camera / gallery photo or a document. */
export interface PickedFile {
  uri: string;
  name: string;
  mimeType: string;
  size: number | null;
}

const EXT_TYPE: Record<string, string> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', pdf: 'application/pdf' };

/** The file's type from the picker, or from its extension when the picker didn't say. */
export function fileType(name: string, given?: string | null): string | null {
  const t = given?.toLowerCase() === 'image/jpg' ? 'image/jpeg' : given?.toLowerCase();
  if (t && (KYC_FILE_TYPES as readonly string[]).includes(t)) return t;
  return EXT_TYPE[name.split('.').pop()?.toLowerCase() ?? ''] ?? null;
}

/** Problem with a file before uploading, or null. */
export function checkFile(f: PickedFile): string | null {
  if (!(KYC_FILE_TYPES as readonly string[]).includes(f.mimeType)) return 'Choose a JPG, PNG or PDF file.';
  if (f.size !== null && f.size > KYC_MAX_FILE_BYTES) return 'That file is over 10 MB. Choose a smaller one.';
  return null;
}

/** Uploads one document to Convex file storage and returns its storage id. */
export async function uploadKycFile(accountId: string, f: PickedFile): Promise<Id<'_storage'>> {
  const bad = checkFile(f);
  if (bad) throw new Error(bad);
  const res = await convex.mutation(api.kyc.generateUploadUrl, { accountId });
  if (!res.ok) throw new Error(res.message);
  const blob = await (await fetch(f.uri)).blob();
  if (blob.size > KYC_MAX_FILE_BYTES) throw new Error('That file is over 10 MB. Choose a smaller one.');
  const up = await fetch(res.url, { method: 'POST', headers: { 'Content-Type': f.mimeType }, body: blob });
  if (!up.ok) throw new Error('Upload failed. Check your connection and try again.');
  const { storageId } = (await up.json()) as { storageId: Id<'_storage'> };
  return storageId;
}
