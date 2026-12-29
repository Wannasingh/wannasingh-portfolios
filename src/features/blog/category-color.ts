// Each blog category keeps one colour everywhere (stamps, tabs, tags).

/** Hue in degrees for a category id; uncategorised posts are orange. */
export function categoryHue(categoryId: number | null | undefined): number {
  if (categoryId === null || categoryId === undefined) return 18;
  return (categoryId * 67 + 18) % 360;
}

/** Ink colour for a category; saturation/lightness tuned to read on dark and light themes. */
export function categoryColor(categoryId: number | null | undefined): string {
  return `hsl(${categoryHue(categoryId)} 72% 52%)`;
}

export function postHref(post: { slug: string }): string {
  return `/blog/${post.slug}`;
}
