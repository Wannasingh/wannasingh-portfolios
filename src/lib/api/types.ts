// PF-19: /api/v1 contract shared by the Next.js frontend and the Rust backend (PF-18).
// JSON is snake_case on the wire; timestamps are ISO-8601 UTC strings.

export type Role = "user" | "admin";

/** The signed-in account, returned by /auth/me, /auth/login and profile updates. */
export interface CurrentUser {
  id: string;
  username: string;
  email: string;
  name: string;
  role: Role;
  profile_pic: string | null;
  bio: string | null;
  /** False for accounts made with Google that never set a password. */
  has_password: boolean;
  /** Linked identity providers. */
  providers: AuthProvider[];
}

export type AuthProvider = "google";

/** Sign-in methods this environment offers. */
export interface AuthOptions {
  password: boolean;
  google: boolean;
}

/** What anyone may see about an account. */
export interface PublicProfile {
  id: string;
  username: string;
  name: string;
  profile_pic: string | null;
  bio: string | null;
  role: Role;
}

export type AuthorRef = Pick<
  PublicProfile,
  "id" | "name" | "username" | "profile_pic"
>;

export interface RegisterRequest {
  name: string;
  username: string;
  email: string;
  password: string;
}

export interface LoginRequest {
  email: string;
  password: string;
}

export interface ChangePasswordRequest {
  /** Leave empty when the account has no password yet. */
  current_password: string;
  new_password: string;
}

export interface UpdateProfileRequest {
  name: string;
  username: string;
  bio: string | null;
}

export interface Category {
  id: number;
  name: string;
  /** Categories list: the parent for a sub-category, null for a top-level one. */
  parent_id?: number | null;
  /** On a post: the parent category of a sub-category. */
  parent?: { id: number; name: string } | null;
  /** Published posts (a top-level category counts its sub-categories too). */
  post_count?: number;
}

/** Gallery item kinds; matches `MediaItemKind` in the Rust domain. */
export type MediaKind = "image" | "video" | "youtube";

/** One of a post's up-to-five gallery items, shown uncropped at its own aspect. */
export interface PostMedia {
  kind: MediaKind;
  /** `/media/...` path for uploads; the video id for YouTube. */
  url: string;
  width: number | null;
  height: number | null;
  alt: string | null;
}

export type PartLabel = "part" | "chapter" | "episode";

export interface SeriesRef {
  id: number;
  title: string;
  part_label: PartLabel;
  position: number | null;
}

export interface Series {
  id: number;
  title: string;
  part_label: PartLabel;
  description: string | null;
  /** Published parts. */
  post_count: number;
}

export interface SeriesPart {
  id: number;
  slug: string;
  title: string;
  position: number | null;
}

export interface SeriesRequest {
  title: string;
  part_label: PartLabel;
  description: string | null;
}

export type PostStatus = "draft" | "published";

/** Matches `ShareChannel` in the Rust domain and the CHECK in 008_post_shares.sql. */
export type ShareChannel =
  | "copy"
  | "native"
  | "x"
  | "linkedin"
  | "facebook"
  | "reddit"
  | "hackernews"
  | "email";

export interface ShareState {
  share_count: number;
}

export interface PostSummary {
  id: number;
  /** Public URL key: /blog/<slug>. */
  slug: string;
  title: string;
  /** First image of `media` (cards and link previews). */
  image: string | null;
  media: PostMedia[];
  description: string | null;
  category: Category | null;
  series: SeriesRef | null;
  author: AuthorRef;
  published_at: string;
  /** In the /blog carousel. */
  featured: boolean;
  /** Slide position in the carousel, 1 first; null when not featured. */
  featured_rank: number | null;
  like_count: number;
  comment_count: number;
  /** Distinct readers × channels who shared it (read from the database). */
  share_count: number;
  repost_count: number;
  /** Readers counted once a day each. */
  view_count: number;
}

export interface PostLink {
  id: number;
  slug: string;
  title: string;
}

export interface PostDetail extends PostSummary {
  content: string;
  status: PostStatus;
  updated_at: string | null;
  liked_by_me: boolean;
  reposted_by_me: boolean;
  /** Older published post. */
  previous: PostLink | null;
  /** Newer published post. */
  next: PostLink | null;
  /** Every published part of the post's series, in order (empty outside a series). */
  series_parts: SeriesPart[];
}

export interface AdminPost extends PostSummary {
  status: PostStatus;
  content: string;
  updated_at: string | null;
}

export interface MediaRequest {
  kind: MediaKind;
  url: string;
  width?: number | null;
  height?: number | null;
  alt?: string | null;
}

export interface UpsertPostRequest {
  title: string;
  /** Up to five, in display order. */
  media: MediaRequest[];
  category_id: number | null;
  series_id: number | null;
  series_position: number | null;
  description: string | null;
  content: string;
  status: PostStatus;
  featured: boolean;
}

/** One page of a keyset-paged feed. Pass `next_cursor` back as `cursor`; null on the last page. */
export interface Feed<T> {
  items: T[];
  next_cursor: string | null;
}

/** The /blog carousel in order (one newest post when nothing is featured). */
export interface FeaturedPosts {
  items: PostSummary[];
}

export interface LikeState {
  like_count: number;
  liked_by_me: boolean;
}

export interface RepostState {
  repost_count: number;
  reposted_by_me: boolean;
}

export interface ViewState {
  view_count: number;
}

export interface UserProfile extends PublicProfile {
  joined_at: string;
  repost_count: number;
}

export interface RepostItem {
  reposted_at: string;
  post: PostSummary;
}

/** Matches `ReportReason` in the Rust domain. */
export type ReportReason =
  | "spam"
  | "harassment"
  | "hate"
  | "violence"
  | "sexual"
  | "misinformation"
  | "copyright"
  | "other";

export interface ReportRequest {
  reason: ReportReason;
  /** Required for "other". */
  note?: string | null;
}

export interface Reported {
  /** False when you had already reported it. */
  created: boolean;
}

export type ReportStatus = "open" | "dismissed" | "actioned";
export type ReportAction = "dismiss" | "remove_comment" | "unpublish_post";

export interface Report {
  id: number;
  post: { id: number; slug: string; title: string; published: boolean };
  comment: {
    id: number;
    text: string | null;
    deleted: boolean;
    author: string | null;
  } | null;
  reporter: string;
  reason: ReportReason;
  note: string | null;
  status: ReportStatus;
  action: string | null;
  created_at: string;
  resolved_at: string | null;
  /** Open reports on the same post or comment. */
  open_for_target: number;
}

/**
 * A comment in a post's flat, oldest-first list. Replies are one level deep
 * (`parent_id` is a top-level comment). Deleted comments that still have replies
 * stay as placeholders with no text or author.
 */
export interface Comment {
  id: number;
  parent_id: number | null;
  text: string | null;
  author: AuthorRef | null;
  created_at: string;
  edited: boolean;
  deleted: boolean;
  like_count: number;
  liked_by_me: boolean;
  can_edit: boolean;
  can_delete: boolean;
}

export interface CommentRequest {
  text: string;
  parent_id?: number | null;
}

/** PF-14. Matches `NotificationKind` in the Rust domain. */
export type NotificationKind =
  | "comment"
  | "reply"
  | "like_post"
  | "like_comment"
  | "repost"
  | "report";

/** Someone in a notification or a conversation. */
export interface PersonRef {
  username: string;
  name: string;
  profile_pic: string | null;
}

export interface Notification {
  id: number;
  kind: NotificationKind;
  created_at: string;
  read: boolean;
  /** null when the account that acted is gone. */
  actor: PersonRef | null;
  post: { slug: string; title: string } | null;
  comment_id: number | null;
  comment_excerpt: string | null;
}

/** Both command-bar badges. `messages` counts conversations with unread messages. */
export interface UnreadCounts {
  notifications: number;
  messages: number;
}

export interface MarkedRead {
  changed: number;
  unread: number;
}

/** One row of the inbox. */
export interface ConversationSummary {
  id: number;
  other: PersonRef;
  last_message_at: string;
  last_message: string;
  last_from_me: boolean;
  unread: number;
}

export interface Conversation {
  id: number;
  other: PersonRef;
  /** Your messages up to this id have been read by the other person. */
  other_last_read_id: number;
  blocked_by_me: boolean;
  blocked_me: boolean;
}

export interface Message {
  id: number;
  /** Plain text: render as text, never as HTML or Markdown. */
  text: string;
  created_at: string;
  /** The sender's username. */
  sender: string;
}

export type UploadFolder = "blog" | "projects" | "avatars";

export interface UploadResult {
  /** Site path to store, e.g. `/media/blog/2026/12/<id>.webp`. */
  url: string;
  key: string;
  content_type: string;
  size: number;
}

/** Error body for every non-2xx response. */
export interface ApiErrorBody {
  error: { code: string; message: string; fields?: Record<string, string> };
}

/** PF-30: the session the server read with the first page load (see app/layout.tsx). */
export interface InitialSession {
  /** null: signed out; undefined: the server could not tell (the browser asks). */
  user?: CurrentUser | null;
  unread?: UnreadCounts;
}
