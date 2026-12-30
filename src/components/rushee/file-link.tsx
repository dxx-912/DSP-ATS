import { FileText } from "lucide-react";
import { cx, focusRing } from "@/components/ui";
import { formatSize, type FileKind } from "@/lib/applications/config";

export type StoredFile = { id: string; kind: FileKind; file_name: string; size_bytes: number };

// A plain link on purpose: Next's Link could open the file before anyone taps, and opening
// a transcript is logged.
export function FileLink({ file, label, className }: { file: Pick<StoredFile, "id" | "file_name" | "size_bytes">; label?: string; className?: string }) {
  return (
    <a
      href={`/files/${file.id}`}
      target="_blank"
      rel="noreferrer"
      className={cx("flex min-h-11 items-center gap-2.5 rounded-xl bg-surface-2 px-3 text-sm font-medium", focusRing, className)}
    >
      <FileText className="size-4 shrink-0 text-accent" aria-hidden />
      <span className="min-w-0 flex-1 truncate">{label ?? file.file_name}</span>
      <span className="tabular shrink-0 text-xs font-normal text-muted">{formatSize(file.size_bytes)}</span>
    </a>
  );
}
