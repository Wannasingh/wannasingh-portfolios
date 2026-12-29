"use client";

// PF-25: the top of /blog — every featured post as a slide (shadcn Carousel over embla),
// in the order the admin set. Auto-advances every 7 s unless the reader interacts or
// prefers reduced motion.

import { useEffect, useState } from "react";
import {
  Carousel,
  CarouselContent,
  CarouselItem,
  CarouselNext,
  CarouselPrevious,
  type CarouselApi,
} from "@/components/ui/carousel";
import { PostHero } from "@/features/blog/post-hero";
import { SlideDots } from "@/features/blog/post-media";
import type { PostSummary } from "@/lib/api/types";

const ADVANCE_MS = 7000;

export function FeaturedCarousel({ posts }: Readonly<{ posts: PostSummary[] }>) {
  const [api, setApi] = useState<CarouselApi>();
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (!api) return;
    const update = () => setIndex(api.selectedScrollSnap());
    const stop = () => setPaused(true);
    update();
    api.on("select", update);
    api.on("pointerDown", stop);
    return () => {
      api.off("select", update);
      api.off("pointerDown", stop);
    };
  }, [api]);

  useEffect(() => {
    if (!api || paused || posts.length < 2) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timer = setInterval(() => api.scrollNext(), ADVANCE_MS);
    return () => clearInterval(timer);
  }, [api, paused, posts.length]);

  if (posts.length === 0) return null;
  if (posts.length === 1) return <PostHero post={posts[0]} priority />;

  return (
    <div
      onMouseEnter={() => setPaused(true)}
      onFocusCapture={() => setPaused(true)}
    >
      <Carousel setApi={setApi} opts={{ loop: true }} aria-label="Featured posts">
        <CarouselContent>
          {posts.map((post, i) => (
            <CarouselItem key={post.id} aria-label={`${i + 1} of ${posts.length}`}>
              <PostHero post={post} priority={i === 0} />
            </CarouselItem>
          ))}
        </CarouselContent>
        {/* Over the cover, inside the column, so nothing spills off a phone screen. */}
        <CarouselPrevious className="left-3 top-[28%] bg-background/80 backdrop-blur sm:top-[30%]" />
        <CarouselNext className="right-3 top-[28%] bg-background/80 backdrop-blur sm:top-[30%]" />
      </Carousel>
      <SlideDots count={posts.length} index={index} onSelect={(i) => api?.scrollTo(i)} className="mt-6" />
    </div>
  );
}
