import Link from "next/link";
import { ArrowRight, MoveRight } from "lucide-react";
import type { PostSummary } from "@/lib/api/types";
import { Badge } from "@/components/ui/badge";
import { DescriptionList } from "@/components/ui/description-list";
import { formatDate, padIndex, readingTime } from "@/lib/format";
import { postHref } from "@/features/blog/category-color";

/** Sidebar details for the selected stamp, or a hint when nothing is selected. */
export function PostDetails({
  post,
  stampNumber,
  sample,
}: Readonly<{ post: PostSummary | null; stampNumber: number; sample: boolean }>) {
  if (!post) {
    return (
      <p className="flex items-center gap-2 pt-4 font-mono text-[12px] text-muted-foreground">
        select a stamp to see the details <MoveRight className="h-3.5 w-3.5" />
      </p>
    );
  }

  return (
    <div className="pt-2">
      <p className="mb-3 flex items-center gap-2 text-[12px] text-muted-foreground">
        Selected <Badge variant="tag">{post.category?.name ?? "Notes"}</Badge>
      </p>
      <p className="mb-3 text-[15px] leading-snug text-sidebar-foreground">{post.title}</p>
      {post.description && <p className="mb-4 text-muted-foreground">{post.description}</p>}
      <DescriptionList
        variant="ruled"
        items={[
          ["Published", formatDate(post.published_at)],
          ["Author", post.author.name],
          ["Category", post.category?.name ?? "—"],
          ["Reading", readingTime(post.description)],
          ["Stamp no.", padIndex(stampNumber)],
        ]}
      />
      {sample ? (
        <p className="mt-5 font-mono text-[11px] text-muted-foreground">sample post — the reader opens once the API is up</p>
      ) : (
        <Link href={postHref(post)} className="mt-5 inline-flex items-center gap-1.5 text-sidebar-foreground hover:underline">
          Read the post <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      )}
    </div>
  );
}
