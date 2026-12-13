'use client';

import { useState } from 'react';
import { reviewShopDocumentAction } from '@/app/admin/actions';
import type { ShopDocument } from '@/types';
import { X, ExternalLink, CheckCircle2, XCircle, Loader2, FileText } from 'lucide-react';

interface ShopDocumentViewerModalProps {
  document: ShopDocument;
  signedUrl: string;
  isPdf: boolean;
  fileName: string;
  onClose: () => void;
  onStatusUpdated: (docId: string, status: 'approved' | 'rejected') => void;
}

export default function ShopDocumentViewerModal({
  document,
  signedUrl,
  isPdf,
  fileName,
  onClose,
  onStatusUpdated,
}: ShopDocumentViewerModalProps) {
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const handleDecision = async (decision: 'approved' | 'rejected') => {
    if (decision === 'rejected' && reason.trim().length < 3) {
      setErrorMsg('Isi alasan permintaan unggah ulang minimal 3 karakter.');
      return;
    }
    setSubmitting(true);
    setErrorMsg('');
    const res = await reviewShopDocumentAction(document.id, decision, reason);
    setSubmitting(false);
    if (res.error) {
      setErrorMsg(res.error);
      return;
    }
    onStatusUpdated(document.id, decision);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-3xl bg-surface border border-border rounded-2xl overflow-hidden shadow-2xl flex flex-col max-h-[90vh]">
        <div className="p-4 border-b border-border flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <FileText className="w-4 h-4 text-primary flex-shrink-0" />
            <div className="min-w-0">
              <span className="text-xs font-bold uppercase text-ink block">
                Dokumen {document.type} — {document.status}
              </span>
              <span className="text-[11px] font-mono text-ink-muted truncate block">{fileName}</span>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <a
              href={signedUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-border bg-surface-muted text-xs font-bold text-ink hover:border-primary"
            >
              <span>Tab Baru</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-ink-muted hover:text-ink cursor-pointer"
              aria-label="Tutup"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-auto bg-bg p-4 flex items-center justify-center min-h-[320px]">
          {isPdf ? (
            <iframe
              src={signedUrl}
              title={fileName}
              className="w-full h-[60vh] rounded-xl border border-border bg-white"
            />
          ) : (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={signedUrl}
              alt={`Dokumen ${document.type}`}
              className="max-w-full max-h-[60vh] rounded-xl border border-border object-contain bg-surface"
            />
          )}
        </div>

        <div className="p-4 border-t border-border flex flex-col gap-3 bg-surface">
          {errorMsg && <p className="text-xs font-semibold text-accent">{errorMsg}</p>}

          {rejecting ? (
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                placeholder="Alasan penolakan / minta unggah ulang (misal: Foto buram)"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className="flex-1 h-9 px-3 rounded-xl border border-border bg-bg text-xs text-ink"
              />
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => handleDecision('rejected')}
                  className="px-3.5 h-9 rounded-xl bg-accent text-white text-xs font-bold hover:bg-accent/90 disabled:opacity-50 cursor-pointer flex items-center gap-1.5"
                >
                  {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>Minta Unggah Ulang</span>
                </button>
                <button
                  type="button"
                  onClick={() => setRejecting(false)}
                  className="px-3 h-9 rounded-xl border border-border text-xs text-ink-muted cursor-pointer"
                >
                  Batal
                </button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                disabled={submitting}
                onClick={() => setRejecting(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-accent/40 text-accent text-xs font-bold hover:bg-accent/10 cursor-pointer"
              >
                <XCircle className="w-3.5 h-3.5" />
                <span>Tolak / Unggah Ulang</span>
              </button>
              <button
                type="button"
                disabled={submitting || document.status === 'approved'}
                onClick={() => handleDecision('approved')}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-primary text-white text-xs font-bold hover:bg-primary/90 disabled:opacity-50 cursor-pointer"
              >
                {submitting ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <CheckCircle2 className="w-3.5 h-3.5" />
                )}
                <span>{document.status === 'approved' ? 'Sudah Disetujui' : 'Setujui Dokumen'}</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
