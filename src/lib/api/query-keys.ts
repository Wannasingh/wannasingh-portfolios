// PF-30: every cached API read has one key, used by the server prefetch and the client hook,
// so the data a page arrives with is the data the hook reads (no second fetch).

export const queryKeys = {
  me: ["auth", "me"] as const,
  unread: ["me", "unread"] as const,
  blogFeed: (category: number | null, q: string) => ["blog", "feed", { category, q }] as const,
  blogFeatured: ["blog", "featured"] as const,
  blogCategories: ["blog", "categories"] as const,
  post: (slug: string) => ["blog", "post", slug] as const,
  comments: (slug: string) => ["blog", "comments", slug] as const,
  user: (username: string) => ["users", username] as const,
  reposts: (username: string) => ["users", username, "reposts"] as const,
  notifications: ["notifications"] as const,
  conversations: ["messages", "conversations"] as const,
  conversation: (id: number) => ["messages", "conversation", id] as const,
  thread: (id: number) => ["messages", "thread", id] as const,
  // PF-33: admin reads (never prefetched or shared with the public pages).
  adminPosts: (filter: { status?: string; category?: number; q?: string }) =>
    ["admin", "blog", "posts", filter] as const,
  adminCategories: ["admin", "blog", "categories"] as const,
  adminSeries: ["admin", "blog", "series"] as const,
  adminOpenReports: ["admin", "blog", "reports", "open"] as const,
  adminReports: (status: string) => ["admin", "blog", "reports", status] as const,
  adminEditor: (id: number | null) => ["admin", "blog", "editor", id] as const,
};

export const FEED_PAGE_SIZE = 8;
