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
  /** Published posts in the category (public list only). */
  post_count?: number;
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
  image: string | null;
  description: string | null;
  category: Category | null;
  author: AuthorRef;
  published_at: string;
  /** Candidate for the blog hero; the newest featured post wins. */
  featured: boolean;
  like_count: number;
  comment_count: number;
  /** Distinct readers × channels who shared it (read from the database). */
  share_count: number;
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
  /** Older published post. */
  previous: PostLink | null;
  /** Newer published post. */
  next: PostLink | null;
}

export interface AdminPost extends PostSummary {
  status: PostStatus;
  content: string;
  updated_at: string | null;
}

export interface UpsertPostRequest {
  title: string;
  image: string | null;
  category_id: number | null;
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

export interface FeaturedPost {
  post: PostSummary | null;
}

export interface LikeState {
  like_count: number;
  liked_by_me: boolean;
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

export type NotificationType = "comment" | "like";

export interface Notification {
  id: number;
  type: NotificationType;
  content: string | null;
  is_read: boolean;
  created_at: string;
  actor: AuthorRef;
  post: { id: number; title: string } | null;
}

export interface Conversation {
  user: AuthorRef;
  last_message: string;
  last_at: string;
  unread: number;
}

export interface Message {
  id: number;
  sender_id: string;
  receiver_id: string;
  message: string;
  is_read: boolean;
  created_at: string;
}

export interface Count {
  count: number;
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
