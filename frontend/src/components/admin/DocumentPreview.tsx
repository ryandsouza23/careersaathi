import { FileImage, FileText } from 'lucide-react';
import { Dialog } from '@/components/ui/dialog';
import { Badge } from '@/components/ui/badge';
import { SourceBadge } from '@/components/shared/SourceBadge';
import { formatDate } from '@/utils/formatDate';
import type { StudentDocument } from '@/types/admin';

export const DOC_TYPE_LABEL: Record<StudentDocument['type'], string> = {
  report_card: 'Report card',
  marksheet: 'Board marksheet',
  id_proof: 'ID proof',
  certificate: 'Certificate',
  medical: 'Medical',
  other: 'Other',
};

export function DocIcon({ mime, className }: { mime: string; className?: string }) {
  return mime.startsWith('image/') ? <FileImage className={className} aria-hidden /> : <FileText className={className} aria-hidden />;
}

/**
 * Inline preview. With the real API, `url` is a short-lived signed link and PDFs open in an iframe;
 * in mock mode a stand-in page is drawn so the layout can be reviewed.
 */
export function DocumentPage({ doc, url }: { doc: Pick<StudentDocument, 'fileName' | 'mime' | 'studentName' | 'type' | 'year'>; url?: string }) {
  if (url && doc.mime === 'application/pdf') return <iframe title={doc.fileName} src={url} className="h-[65vh] w-full rounded-xl border border-line" />;
  if (url) return <img src={url} alt={doc.fileName} className="max-h-[65vh] w-full rounded-xl border border-line object-contain" />;
  return (
    <div className="mx-auto aspect-[1/1.3] w-full max-w-md rounded-xl border border-line bg-white p-6 shadow-card" aria-label={`Preview of ${doc.fileName}`} role="img">
      <div className="flex items-center justify-between border-b border-line pb-3">
        <div>
          <p className="text-xs tracking-wide text-ink-muted uppercase">Nexus International School</p>
          <p className="font-semibold">{DOC_TYPE_LABEL[doc.type]} {doc.year}</p>
        </div>
        <span className="grid size-10 place-items-center rounded-full bg-mint-100 text-teal-700"><DocIcon mime={doc.mime} className="size-5" /></span>
      </div>
      <p className="mt-3 text-sm">{doc.studentName ?? 'Student not matched yet'}</p>
      <div className="mt-4 space-y-2">
        {Array.from({ length: 9 }).map((_, i) => (
          <div key={i} className="flex gap-3">
            <span className="h-2.5 flex-1 rounded bg-navy-100" />
            <span className="h-2.5 w-10 rounded bg-navy-100/70" />
          </div>
        ))}
      </div>
      <p className="mt-6 text-center text-xs text-ink-muted">Preview stand-in (mock mode)</p>
    </div>
  );
}

export function DocumentPreviewDialog({ doc, onClose }: { doc: StudentDocument | null; onClose: () => void }) {
  return (
    <Dialog open={!!doc} onClose={onClose} title={doc?.fileName ?? ''} size="lg">
      {doc && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2 text-sm">
            <Badge tone="teal">{DOC_TYPE_LABEL[doc.type]}</Badge>
            <Badge>{doc.year}</Badge>
            <SourceBadge source={doc.source} />
            <span className="text-ink-muted">Uploaded {formatDate(doc.uploadedAt)} by {doc.uploadedBy} · {doc.sizeKb} KB</span>
          </div>
          <DocumentPage doc={doc} />
        </div>
      )}
    </Dialog>
  );
}
