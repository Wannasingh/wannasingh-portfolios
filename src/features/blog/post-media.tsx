"use client";

// PF-25: a post's gallery (up to five images, videos or YouTube links). Nothing is cropped:
// every item keeps its own aspect ratio, and a differently shaped frame letterboxes it.

import { useEffect, useState } from "react";
import { Play } from "lucide-react";
import { resolveImageUrl } from "@/app/lib/storage-utils";
import {
  Carousel,
  CarouselContent,
  CarouselItem,
  CarouselNext,
  CarouselPrevious,
  type CarouselApi,
} from "@/components/ui/carousel";
import type { PostMedia } from "@/lib/api/types";
import { cn } from "@/lib/utils";

export function youtubeThumbnail(id: string): string {
  return `https://i.ytimg.com/vi/${encodeURIComponent(id)}/hqdefault.jpg`;
}

export function youtubeEmbed(id: string): string {
  return `https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}?rel=0`;
}

/** Width / height when known; YouTube is 16:9. */
export function mediaAspect(item: PostMedia): number | null {
  if (item.kind === "youtube") return 16 / 9;
  if (item.width && item.height) return item.width / item.height;
  return null;
}

/** The first item as a still: image, YouTube thumbnail or a video's first frame. */
export function MediaStill({
  item,
  priority = false,
  className,
}: Readonly<{ item: PostMedia; priority?: boolean; className?: string }>) {
  if (item.kind === "video") {
    return (
      <div className={cn("relative h-full w-full bg-black", className)}>
        <video
          src={resolveImageUrl(item.url)}
          preload="metadata"
          muted
          playsInline
          aria-hidden
          tabIndex={-1}
          className="h-full w-full object-contain"
        />
        <PlayBadge />
      </div>
    );
  }
  const src = item.kind === "youtube" ? youtubeThumbnail(item.url) : resolveImageUrl(item.url);
  return (
    <div className={cn("relative h-full w-full", className)}>
      {/* A blurred copy fills the letterbox so odd shapes still look intentional. */}
      {/* eslint-disable-next-line @next/next/no-img-element -- /media and YouTube thumbnails */}
      <img src={src} alt="" aria-hidden className="absolute inset-0 h-full w-full scale-110 object-cover opacity-30 blur-2xl" />
      {/* eslint-disable-next-line @next/next/no-img-element -- /media and YouTube thumbnails */}
      <img
        src={src}
        alt={item.alt ?? ""}
        loading={priority ? "eager" : "lazy"}
        decoding="async"
        className="relative h-full w-full object-contain"
      />
      {item.kind === "youtube" && <PlayBadge />}
    </div>
  );
}

function PlayBadge() {
  return (
    <span aria-hidden className="absolute inset-0 flex items-center justify-center">
      <span className="flex h-10 w-10 items-center justify-center rounded-full bg-background/80 text-foreground backdrop-blur">
        <Play className="h-4 w-4 translate-x-px" />
      </span>
    </span>
  );
}

/** One gallery item, playable, at its own aspect ratio (capped so tall images fit the screen). */
export function MediaFrame({
  item,
  priority = false,
}: Readonly<{ item: PostMedia; priority?: boolean }>) {
  const aspect = mediaAspect(item);
  if (item.kind === "youtube") {
    return (
      <div className="aspect-video w-full overflow-hidden rounded-sm border border-border bg-black">
        <iframe
          src={youtubeEmbed(item.url)}
          title={item.alt ?? "YouTube video"}
          loading={priority ? "eager" : "lazy"}
          allow="accelerometer; encrypted-media; gyroscope; picture-in-picture; fullscreen"
          allowFullScreen
          referrerPolicy="strict-origin-when-cross-origin"
          className="h-full w-full"
        />
      </div>
    );
  }
  return (
    <figure className="flex w-full justify-center overflow-hidden rounded-sm border border-border bg-muted">
      {item.kind === "video" ? (
        <video
          src={resolveImageUrl(item.url)}
          controls
          preload="metadata"
          playsInline
          aria-label={item.alt ?? "Video"}
          className="max-h-[75vh] w-full bg-black object-contain"
          style={aspect ? { aspectRatio: aspect } : undefined}
        />
      ) : (
        // eslint-disable-next-line @next/next/no-img-element -- uploads come from /media
        <img
          src={resolveImageUrl(item.url)}
          alt={item.alt ?? ""}
          width={item.width ?? undefined}
          height={item.height ?? undefined}
          loading={priority ? "eager" : "lazy"}
          decoding="async"
          className="h-auto max-h-[75vh] w-auto max-w-full object-contain"
        />
      )}
    </figure>
  );
}

/** One item shows as is; several become a swipeable carousel with a counter. */
export function MediaGallery({ media }: Readonly<{ media: PostMedia[] }>) {
  const [api, setApi] = useState<CarouselApi>();
  const [index, setIndex] = useState(0);

  useEffect(() => {
    if (!api) return;
    const update = () => setIndex(api.selectedScrollSnap());
    update();
    api.on("select", update);
    return () => {
      api.off("select", update);
    };
  }, [api]);

  if (media.length === 0) return null;
  if (media.length === 1) return <MediaFrame item={media[0]} priority />;

  return (
    <div>
      <Carousel setApi={setApi} opts={{ align: "center" }} aria-label="Post media">
        <CarouselContent className="items-center">
          {media.map((item, i) => (
            <CarouselItem key={`${item.kind}-${item.url}`} aria-label={`${i + 1} of ${media.length}`}>
              <MediaFrame item={item} priority={i === 0} />
            </CarouselItem>
          ))}
        </CarouselContent>
        <CarouselPrevious className="left-2 bg-background/80 backdrop-blur" />
        <CarouselNext className="right-2 bg-background/80 backdrop-blur" />
      </Carousel>
      <SlideDots count={media.length} index={index} onSelect={(i) => api?.scrollTo(i)} />
    </div>
  );
}

/** Dots under a carousel; each is a ≥24px tap target. */
export function SlideDots({
  count,
  index,
  onSelect,
  className,
}: Readonly<{ count: number; index: number; onSelect: (i: number) => void; className?: string }>) {
  return (
    <div className={cn("mt-3 flex items-center justify-center gap-1", className)}>
      {Array.from({ length: count }, (_, i) => (
        <button
          key={i}
          type="button"
          aria-label={`Show slide ${i + 1}`}
          aria-current={i === index}
          onClick={() => onSelect(i)}
          className="flex h-6 w-6 items-center justify-center"
        >
          <span
            className={cn(
              "h-1.5 rounded-full transition-all",
              i === index ? "w-4 bg-foreground" : "w-1.5 bg-muted-foreground/40",
            )}
          />
        </button>
      ))}
      <span className="ml-2 font-mono text-[11px] tabular-nums text-muted-foreground">
        {index + 1}/{count}
      </span>
    </div>
  );
}
