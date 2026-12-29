// PF-15: design-review data for `next dev` only, used when the Rust API is not reachable.
// Never used in production builds (see useBlogPosts). The UI labels these as samples.

import type { Category, PostSummary } from "@/lib/api/types";

export const SAMPLE_CATEGORIES: Category[] = [
  { id: 1, name: "Databases" },
  { id: 2, name: "Rust" },
  { id: 3, name: "Infra" },
  { id: 4, name: "Notes" },
];

const author = {
  id: "sample",
  name: "Wannasingh",
  username: "wannasingh",
  profile_pic: null,
};

const raw: Array<[string, string, number, string]> = [
  [
    "Galera on two continents",
    "What a three-node MariaDB cluster between Osaka and Singapore taught me about latency.",
    1,
    "2026-12-20",
  ],
  [
    "Reading EXPLAIN like a map",
    "Indexes, row estimates and why the optimiser sometimes ignores you.",
    1,
    "2026-12-12",
  ],
  [
    "Rewriting the backend in Rust",
    "Clean architecture with axum and sqlx, one layer at a time.",
    2,
    "2026-12-08",
  ],
  [
    "Secrets without .env files",
    "Moving every key into Infisical and deploying with short-lived exports.",
    3,
    "2026-11-28",
  ],
  [
    "Replica lag is a product decision",
    "When to read from a replica, and when a user must see their own write.",
    1,
    "2026-11-19",
  ],
  [
    "Jenkins on a tailnet",
    "Polling SCM, Osaka agents and deploys that never touch the public internet.",
    3,
    "2026-11-02",
  ],
  [
    "Ownership, for DBAs",
    "Borrowing rules explained with connection pools.",
    2,
    "2026-10-21",
  ],
  [
    "Small notes, kept",
    "Short notes worth keeping between the long ones.",
    4,
    "2026-10-03",
  ],
];

export const SAMPLE_POSTS: PostSummary[] = raw.map(
  ([title, description, categoryId, date], i) => ({
    id: 900 + i,
    slug: `sample-${900 + i}`,
    title,
    description,
    image: null,
    media: [],
    series: null,
    featured_rank: i < 3 ? i + 1 : null,
    repost_count: 0,
    view_count: 0,
    category: SAMPLE_CATEGORIES.find((c) => c.id === categoryId) ?? null,
    author,
    published_at: `${date}T09:00:00Z`,
    featured: i < 3,
    like_count: 0,
    comment_count: 0,
    share_count: 0,
  }),
);
