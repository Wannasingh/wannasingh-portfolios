"use client";

// PF-25: a post's gallery in the editor — up to five images, videos or YouTube links, in
// order. Each upload's natural size is measured so pages reserve the right box (no crop).

import { useRef, useState } from "react";
import { ArrowDown, ArrowUp, ImagePlus, Link2, X } from "lucide-react";
import { FormMessage, LineInput } from "@/components/ui/field";
import {
  ACCEPTED_IMAGES,
  ACCEPTED_VIDEOS,
  precheckMedia,
  useImageUpload,
} from "@/features/blog/admin/use-image-upload";
import { MediaStill } from "@/features/blog/post-media";
import type { MediaRequest, PostMedia } from "@/lib/api/types";
import { cn } from "@/lib/utils";

export const MAX_MEDIA = 5;

/** The video id from a YouTube watch / share / shorts / embed link, or a bare id. */
export function youtubeId(input: string): string | null {
  const raw = input.trim();
  if (/^[A-Za-z0-9_-]{11}$/.test(raw)) return raw;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  const host = url.hostname.replace(/^(www|m|music)\./, "");
  let id: string | null = null;
  if (host === "youtu.be") id = url.pathname.slice(1).split("/")[0];
  else if (host === "youtube.com" || host === "youtube-nocookie.com") {
    id =
      url.pathname === "/watch"
        ? url.searchParams.get("v")
        : (/^\/(shorts|embed|live|v)\/([^/?#]+)/.exec(url.pathname)?.[2] ?? null);
  }
  return id && /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
}

/** Natural pixel size of a picked file (image or video), or nulls if it can't be read. */
function measure(file: File): Promise<{ width: number | null; height: number | null }> {
  const src = URL.createObjectURL(file);
  const done = (width: number | null, height: number | null) => {
    URL.revokeObjectURL(src);
    return { width: width || null, height: height || null };
  };
  return new Promise((resolve) => {
    if (file.type.startsWith("video/")) {
      const video = document.createElement("video");
      video.preload = "metadata";
      video.onloadedmetadata = () => resolve(done(video.videoWidth, video.videoHeight));
      video.onerror = () => resolve(done(null, null));
      video.src = src;
    } else {
      const img = new Image();
      img.onload = () => resolve(done(img.naturalWidth, img.naturalHeight));
      img.onerror = () => resolve(done(null, null));
      img.src = src;
    }
  });
}

function asPostMedia(m: MediaRequest): PostMedia {
  return {
    kind: m.kind,
    url: m.kind === "youtube" ? (youtubeId(m.url) ?? m.url) : m.url,
    width: m.width ?? null,
    height: m.height ?? null,
    alt: m.alt ?? null,
  };
}

const tool =
  "flex h-7 w-7 items-center justify-center rounded-sm border border-border bg-background/90 text-muted-foreground hover:text-foreground disabled:opacity-40";

export function MediaListField({
  value,
  onChange,
  error,
}: Readonly<{
  value: MediaRequest[];
  onChange: (media: MediaRequest[]) => void;
  error?: string;
}>) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [youtube, setYoutube] = useState<string | null>(null);
  const [linkError, setLinkError] = useState<string | null>(null);
  const { upload, uploading, error: uploadError } = useImageUpload("blog", precheckMedia);
  const full = value.length >= MAX_MEDIA;

  async function take(files: File[]) {
    let next = value;
    for (const file of files.slice(0, MAX_MEDIA - next.length)) {
      const size = await measure(file);
      const url = await upload(file);
      if (!url) break;
      next = [...next, { kind: file.type.startsWith("video/") ? "video" : "image", url, ...size, alt: null }];
      onChange(next);
    }
  }

  function addYoutube() {
    const id = youtube ? youtubeId(youtube) : null;
    if (!id) {
      setLinkError("Paste a YouTube link (watch, youtu.be, shorts or embed).");
      return;
    }
    onChange([...value, { kind: "youtube", url: id, width: null, height: null, alt: null }]);
    setYoutube(null);
    setLinkError(null);
  }

  const move = (i: number, by: number) => {
    const next = [...value];
    const [item] = next.splice(i, 1);
    next.splice(i + by, 0, item);
    onChange(next);
  };

  return (
    <div>
      {value.length > 0 && (
        <ol className="mb-3 grid gap-3 sm:grid-cols-2">
          {value.map((item, i) => (
            <li key={`${item.kind}-${item.url}`} className="rounded-sm border border-border">
              <div className="relative aspect-video overflow-hidden bg-muted">
                <MediaStill item={asPostMedia(item)} />
                <span className="absolute left-2 top-2 rounded-sm bg-background/90 px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                  {i === 0 ? "cover · " : ""}
                  {item.kind}
                  {item.width && item.height ? ` · ${item.width}×${item.height}` : ""}
                </span>
                <div className="absolute right-2 top-2 flex gap-1">
                  <button type="button" className={tool} disabled={i === 0} onClick={() => move(i, -1)} aria-label="Move earlier">
                    <ArrowUp className="h-3.5 w-3.5" />
                  </button>
                  <button type="button" className={tool} disabled={i === value.length - 1} onClick={() => move(i, 1)} aria-label="Move later">
                    <ArrowDown className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    className={cn(tool, "hover:text-destructive")}
                    onClick={() => onChange(value.filter((_, j) => j !== i))}
                    aria-label="Remove"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
              <LineInput
                value={item.alt ?? ""}
                onChange={(e) =>
                  onChange(value.map((m, j) => (j === i ? { ...m, alt: e.target.value || null } : m)))
                }
                placeholder={item.kind === "youtube" ? "Title (for screen readers)" : "Describe it (alt text)"}
                aria-label={`Description of item ${i + 1}`}
                maxLength={300}
                className="px-2 text-[12px]"
              />
            </li>
          ))}
        </ol>
      )}

      {!full && (
        <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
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
              void take(Array.from(e.dataTransfer.files));
            }}
            onPaste={(e) => void take(Array.from(e.clipboardData.files))}
            className={cn(
              "flex min-h-24 w-full flex-col items-center justify-center gap-1.5 rounded-sm border border-dashed border-border px-4 py-5 font-mono text-[12px] text-muted-foreground transition-colors hover:border-foreground/40 hover:text-foreground",
              over && "border-foreground text-foreground",
            )}
          >
            <ImagePlus className="h-5 w-5" />
            {uploading ? "uploading…" : `drop, paste or choose images or videos (${value.length}/${MAX_MEDIA})`}
            <span className="text-[10px]">images up to 10 MB · MP4/WebM up to 100 MB · shown uncropped</span>
          </button>
          {youtube === null ? (
            <button
              type="button"
              onClick={() => setYoutube("")}
              className="flex items-center justify-center gap-1.5 rounded-sm border border-dashed border-border px-4 py-3 font-mono text-[12px] text-muted-foreground hover:border-foreground/40 hover:text-foreground"
            >
              <Link2 className="h-4 w-4" /> YouTube link
            </button>
          ) : (
            <div className="flex min-w-0 items-center gap-3 sm:w-72">
              <LineInput
                autoFocus
                value={youtube}
                onChange={(e) => setYoutube(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addYoutube();
                  } else if (e.key === "Escape") setYoutube(null);
                }}
                placeholder="https://youtu.be/…"
                aria-label="YouTube link"
              />
              <button type="button" onClick={addYoutube} className="hit-area shrink-0 font-mono text-[11px] text-foreground hover:underline">
                add
              </button>
            </div>
          )}
        </div>
      )}

      <input
        ref={input}
        type="file"
        multiple
        accept={`${ACCEPTED_IMAGES},${ACCEPTED_VIDEOS}`}
        className="hidden"
        onChange={(e) => {
          void take(Array.from(e.target.files ?? []));
          e.target.value = "";
        }}
      />
      <FormMessage className="mt-1">{uploadError ?? linkError ?? error}</FormMessage>
    </div>
  );
}
