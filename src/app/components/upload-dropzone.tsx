import { useRef } from "react";
import { FileArchive, Loader2, UploadCloud } from "lucide-react";
import type { SourceAsset } from "../lib/api";

export function UploadDropzone(props: {
  asset: SourceAsset | null;
  busy: boolean;
  onSelectFile: (file: File) => void;
  error?: string | null;
  title?: string;
  hint?: string;
  buttonLabel?: string;
  accept?: string;
}) {
  const inputRef = useRef<HTMLInputElement | null>(null);

  return (
    <div className="rounded-2xl border border-dashed border-border bg-card p-4">
      <input
        ref={inputRef}
        type="file"
        accept={props.accept ?? ".zip,application/zip,application/x-zip-compressed"}
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0];

          if (file) {
            props.onSelectFile(file);
          }

          event.currentTarget.value = "";
        }}
      />
      <div className="flex flex-col items-center text-center">
        <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/15 text-primary">
          {props.busy ? <Loader2 className="h-6 w-6 animate-spin" /> : <UploadCloud className="h-6 w-6" />}
        </div>
        <div className="mb-1 text-sm text-foreground">{props.title ?? "Upload collection ZIP"}</div>
        <p className="mb-4 max-w-xs text-xs text-muted-foreground">
          {props.hint ?? "One archive with `images/*.png|jpg|webp` and `metadata/*.json`, plus optional `manifest.json`."}
        </p>
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          disabled={props.busy}
          className="rounded-xl bg-primary px-4 py-2 text-xs text-primary-foreground disabled:opacity-50"
        >
          {props.busy ? "Uploading..." : props.buttonLabel ?? "Choose ZIP"}
        </button>
      </div>

      {props.asset && (
        <div className="mt-4 rounded-xl border border-border bg-secondary/60 p-3 text-xs">
          <div className="mb-1 flex items-center gap-2 text-foreground">
            <FileArchive className="h-3.5 w-3.5 text-primary" />
            <span className="truncate">{props.asset.originalName}</span>
          </div>
          <div className="text-muted-foreground">
            {Math.max(1, Math.round(props.asset.sizeBytes / 1024))} KB
            {" · "}
            {props.asset.status}
          </div>
        </div>
      )}

      {props.error && <p className="mt-3 twa-text-break text-[10px] text-destructive">{props.error}</p>}
    </div>
  );
}
