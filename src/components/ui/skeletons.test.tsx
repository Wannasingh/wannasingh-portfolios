import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { LoadingState } from "@/components/ui/states";
import { SkeletonFields, SkeletonTable, SkeletonText } from "@/components/ui/skeletons";
import { Spinner } from "@/components/ui/spinner";
import { PostPageSkeleton } from "@/features/blog/post-page-skeleton";
import { CommentListSkeleton } from "@/features/blog/comment-list-skeleton";

describe("LoadingState (PF-27)", () => {
  it("announces one polite, busy status with the label", () => {
    render(
      <LoadingState label="Loading post">
        <SkeletonText lines={2} />
      </LoadingState>,
    );
    const status = screen.getByRole("status");
    expect(status).toHaveAttribute("aria-busy", "true");
    expect(status).toHaveAttribute("aria-live", "polite");
    expect(status).toHaveTextContent("Loading post");
  });

  it("hides the skeleton itself from assistive tech", () => {
    const { container } = render(
      <LoadingState label="Loading">
        <SkeletonText lines={3} />
      </LoadingState>,
    );
    const hidden = container.querySelector('[aria-hidden="true"]');
    expect(hidden).not.toBeNull();
    expect(hidden?.querySelectorAll(".animate-pulse")).toHaveLength(3);
  });

  it("lets a grid className lay out the skeleton directly (display: contents wrapper)", () => {
    const { container } = render(
      <LoadingState label="Loading" className="grid grid-cols-4">
        <div>a</div>
      </LoadingState>,
    );
    expect(screen.getByRole("status")).toHaveClass("grid", "grid-cols-4");
    expect(container.querySelector('[aria-hidden="true"]')).toHaveClass("contents");
  });
});

describe("skeleton shapes", () => {
  it("SkeletonText renders the requested lines with a shorter last line", () => {
    const { container } = render(<SkeletonText lines={4} />);
    const lines = container.querySelectorAll(".animate-pulse");
    expect(lines).toHaveLength(4);
    expect(lines[3]).toHaveClass("w-2/3");
  });

  it("SkeletonTable renders a header row plus body rows of cells", () => {
    const { container } = render(<SkeletonTable rows={5} cols={3} />);
    expect(container.querySelectorAll(".animate-pulse")).toHaveLength((5 + 1) * 3);
  });

  it("SkeletonFields renders label + control per field, a taller control for textareas, and the action", () => {
    const { container } = render(<SkeletonFields count={3} tall={[2]} />);
    const blocks = container.querySelectorAll(".animate-pulse");
    expect(blocks).toHaveLength(3 * 2 + 1);
    expect(container.querySelectorAll(".h-24")).toHaveLength(1);
  });

  it("feature skeletons render without data and use only the shadcn Skeleton", () => {
    const { container } = render(
      <>
        <PostPageSkeleton />
        <CommentListSkeleton count={2} />
      </>,
    );
    const blocks = container.querySelectorAll(".animate-pulse");
    expect(blocks.length).toBeGreaterThan(20);
    // Shape classes (rounded-full, rounded-sm) may replace rounded-md; the shadcn fill stays.
    blocks.forEach((b) => expect(b).toHaveClass("bg-primary/10"));
  });
});

describe("Spinner (shadcn) for in-flight actions", () => {
  it("is a labelled status", () => {
    render(<Spinner aria-label="Uploading photo" />);
    expect(screen.getByRole("status", { name: "Uploading photo" })).toBeInTheDocument();
  });
});
