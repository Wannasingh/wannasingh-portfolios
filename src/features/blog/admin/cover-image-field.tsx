"use client";

import { useRef, useState } from "react";
import { ImagePlus, X } from "lucide-react";
import { resolveImageUrl } from "@/app/lib/storage-utils";
import { FormMessage } from "@/components/ui/field";
import {
  ACCEPTED_IMAGES,
  imageFrom,
  useImageUpload,
} from "@/features/blog/admin/use-image-upload";
import { cn } from "@/lib/utils";

/** Cover image: drop, paste or choose a file; it is uploaded at once and the URL kept. */
export function CoverImageField({
  value,
  onChange,
  error,
}: Readonly<{
  value: string | null;
  onChange: (url: string | null) => void;
  error?: string;
}>) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const { upload, uploading, error: uploadError } = useImageUpload("blog");

  async function take(file: File | null | undefined) {
    if (!file) return;
    const url = await upload(file);
    if (url) onChange(url);
  }

  return (
    <div>
      {value ? (
        <div className="group relative overflow-hidden rounded-sm border border-border">
          {/* eslint-disable-next-line @next/next/no-img-element -- preview of an uploaded file */}
          <img
            src={resolveImageUrl(value)}
            alt="Cover preview"
            className="aspect-[16/9] w-full object-cover"
          />
          <div className="absolute right-2 top-2 flex gap-2">
            <button
              type="button"
              onClick={() => input.current?.click()}
              className="rounded-sm border border-border bg-background/90 px-2 py-1 font-mono text-[11px] text-muted-foreground hover:text-foreground"
            >
              replace
            </button>
            <button
              type="button"
              onClick={() => onChange(null)}
              aria-label="Remove cover image"
              className="rounded-sm border border-border bg-background/90 p-1 text-muted-foreground hover:text-destructive"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => input.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setOver(false);
            void take(imageFrom(e.dataTransfer));
          }}
          onPaste={(e) => void take(imageFrom(e.clipboardData))}
          className={cn(
            "flex aspect-[16/6] w-full flex-col items-center justify-center gap-2 rounded-sm border border-dashed border-border font-mono text-[12px] text-muted-foreground transition-colors hover:border-foreground/40 hover:text-foreground",
            over && "border-foreground text-foreground",
          )}
        >
          <ImagePlus className="h-5 w-5" />
          {uploading ? "uploading…" : "drop, paste or choose a cover image"}
          <span className="text-[10px]">
            JPEG · PNG · WebP · GIF · AVIF, up to 10 MB
          </span>
        </button>
      )}
      {uploading && value && (
        <p className="mt-1 font-mono text-[11px] text-muted-foreground">
          uploading…
        </p>
      )}
      <input
        ref={input}
        type="file"
        accept={ACCEPTED_IMAGES}
        className="hidden"
        onChange={(e) => {
          void take(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      <FormMessage className="mt-1">{uploadError ?? error}</FormMessage>
    </div>
  );
}
