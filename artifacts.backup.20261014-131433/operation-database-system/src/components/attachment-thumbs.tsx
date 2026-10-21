// components/attachment-thumbs.tsx — thumbnails for images that arrived with a ticket's original mail.
import { useQuery } from "@tanstack/react-query";
import { Download, Paperclip } from "lucide-react";
import { apiFetch } from "@/lib/api-fetch";

type Attachment = { id: number; name: string; type: string; size: number; dataUrl: string | null };

const kb = (n: number) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

export function AttachmentThumbs({ ticketId }: { ticketId: number }) {
  const q = useQuery({
    queryKey: ["ticket-attachments", ticketId],
    queryFn: () => apiFetch<Attachment[]>(`/support/tickets/${ticketId}/attachments`),
    staleTime: 60_000,
  });
  const items = q.data ?? [];
  if (!items.length) return null;
  return (
    <ul className="att-grid" aria-label="Attachments">
      {items.map((a) => (
        <li key={a.id} className="att-item">
          {a.dataUrl ? (
            <a href={a.dataUrl} download={a.name} title={`${a.name} · ${kb(a.size)}`}>
              <img src={a.dataUrl} alt={a.name} loading="lazy" />
            </a>
          ) : (
            <span className="att-file" title={a.name}>
              <Paperclip size={16} aria-hidden="true" />
            </span>
          )}
          <small>
            {a.name}
            <em>{kb(a.size)}</em>
          </small>
          {a.dataUrl && (
            <a className="att-dl" href={a.dataUrl} download={a.name} aria-label={`Download ${a.name}`}>
              <Download size={12} />
            </a>
          )}
        </li>
      ))}
    </ul>
  );
}
