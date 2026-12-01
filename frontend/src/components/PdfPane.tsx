import { useEffect, useState } from 'react';
import { api } from '../lib/api';

/**
 * FR-7.1 — the original PDF, held next to the reading of it.
 *
 * The document sits behind an authorised endpoint (NFR-3.5), so it is fetched as a
 * blob and shown through an object URL rather than linked directly. Page navigation,
 * zoom and text search come from the browser's own PDF viewer; a milestone-2 pdf.js
 * pane would add per-field source highlighting (FR-7.4), which needs coordinates the
 * extractor does not return yet.
 */
export function PdfPane({
  recordId, filename, kind = 'source',
}: { recordId: string; filename: string; kind?: 'source' | 'salesOrder' }) {
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const isSo = kind === 'salesOrder';

  useEffect(() => {
    let revoked: string | null = null;
    let cancelled = false;
    setUrl(null);
    setError(null);

    (isSo ? api.salesOrderUrl(recordId) : api.documentUrl(recordId))
      .then((objectUrl) => {
        if (cancelled) {
          URL.revokeObjectURL(objectUrl);
          return;
        }
        revoked = objectUrl;
        setUrl(objectUrl);
      })
      .catch((err: unknown) =>
        setError(
          err instanceof Error && err.message
            ? err.message
            : `The ${isSo ? 'Sales Order' : 'source'} PDF could not be loaded. Try reloading the page.`,
        ),
      );

    return () => {
      cancelled = true;
      if (revoked) URL.revokeObjectURL(revoked);
    };
  }, [recordId, isSo]);

  return (
    <div className="doc">
      <div className="doc-bar">
        <span className="cap">{isSo ? 'Sales order' : 'Source'}</span>
        <span className="mono faint" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={filename}>
          {filename}
        </span>
        <div className="spacer" />
        {url && <a href={url} target="_blank" rel="noreferrer">Open</a>}
      </div>
      {/* A phone's browser shows an embedded PDF as one blank or first-page box, so on a phone the
          document opens in the browser's own viewer instead (CSS hides the frame there). */}
      {url && !error && (
        <a className="doc-phone" href={url} target="_blank" rel="noreferrer">
          Open the {isSo ? 'Sales Order' : 'PO'} PDF
        </a>
      )}
      {error ? (
        <div className="empty">{error}</div>
      ) : url ? (
        <iframe src={`${url}#view=FitH`} title={isSo ? 'Sales Order PDF' : 'Original purchase order PDF'} />
      ) : (
        <div className="empty">Loading document…</div>
      )}
    </div>
  );
}
