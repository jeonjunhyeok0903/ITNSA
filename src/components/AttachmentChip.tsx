import Icon from "./Icon";
import type { AttachmentKind } from "@/lib/types";

const LABEL: Record<AttachmentKind, string> = { pdf: "PDF", docx: "Word", text: "텍스트", image: "이미지" };

export function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes}B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)}KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)}MB`;
}

/** Figma의 "Attachment Chip" 컴포넌트 */
export default function AttachmentChip({
  name,
  kind,
  meta,
  href,
  status,
  onRemove,
}: {
  name: string;
  kind?: AttachmentKind;
  meta?: string;
  href?: string;
  status?: "uploading" | "error";
  onRemove?: () => void;
}) {
  const body = (
    <>
      <span
        className={`grid h-7 w-7 shrink-0 place-items-center rounded-md ${status === "error" ? "bg-bad-soft text-bad" : "bg-accent-soft text-accent"}`}
      >
        {status === "uploading" ? (
          <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-accent border-t-transparent" />
        ) : (
          <Icon name={kind === "image" ? "image" : "file"} size={16} />
        )}
      </span>
      <span className="flex min-w-0 flex-col text-left">
        <span className="max-w-[180px] truncate text-[13px] font-medium leading-[18px] text-ink">{name}</span>
        <span className={`text-xs leading-4 ${status === "error" ? "text-bad" : "text-muted"}`}>
          {status === "uploading" ? "읽는 중…" : meta ?? (kind ? LABEL[kind] : "")}
        </span>
      </span>
    </>
  );
  return (
    <span className="inline-flex max-w-full items-center gap-2 rounded-lg bg-surface-2 py-1.5 pl-2.5 pr-2">
      {href ? (
        <a href={href} target="_blank" rel="noreferrer" className="flex min-w-0 items-center gap-2" title={name}>
          {body}
        </a>
      ) : (
        <span className="flex min-w-0 items-center gap-2" title={name}>
          {body}
        </span>
      )}
      {onRemove && (
        <button type="button" onClick={onRemove} className="rounded p-0.5 text-muted hover:text-ink" aria-label={`${name} 첨부 취소`}>
          <Icon name="x" size={14} />
        </button>
      )}
    </span>
  );
}

export function chipMeta(kind: AttachmentKind, size: number, pages?: number) {
  return [LABEL[kind], pages ? `${pages}쪽` : formatSize(size)].join(" · ");
}
