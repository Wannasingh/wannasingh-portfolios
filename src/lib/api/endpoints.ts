// PF-19: one function per /api/v1 endpoint. Pages never build URLs themselves.

import { API_BASE, api } from "./client";
import type {
  AdminPost,
  AuthOptions,
  Category,
  ChangePasswordRequest,
  Comment,
  CommentRequest,
  Conversation,
  ConversationSummary,
  CurrentUser,
  LikeState,
  LoginRequest,
  MarkedRead,
  Message,
  Notification,
  FeaturedPosts,
  Feed,
  RepostItem,
  RepostState,
  Report,
  ReportAction,
  ReportRequest,
  ReportStatus,
  Reported,
  Series,
  SeriesRequest,
  UserProfile,
  ViewState,
  PostDetail,
  PostStatus,
  PostSummary,
  ShareChannel,
  ShareState,
  PublicProfile,
  RegisterRequest,
  UnreadCounts,
  UpdateProfileRequest,
  UploadFolder,
  UploadResult,
  UpsertPostRequest,
} from "./types";

export const authApi = {
  me: (signal?: AbortSignal) =>
    api<{ user: CurrentUser }>("/auth/me", { signal }),
  login: (body: LoginRequest) =>
    api<{ user: CurrentUser }>("/auth/login", { method: "POST", body }),
  register: (body: RegisterRequest) =>
    api<{ user: CurrentUser }>("/auth/register", { method: "POST", body }),
  logout: () => api<void>("/auth/logout", { method: "POST" }),
  changePassword: (body: ChangePasswordRequest) =>
    api<void>("/auth/password", { method: "PUT", body }),
  options: () => api<AuthOptions>("/auth/options"),
  /** A full-page navigation, not a fetch: the backend redirects to Google and back. */
  googleStartUrl: (next = "/account") =>
    `${API_BASE}/auth/google/start?next=${encodeURIComponent(next)}`,
};

export const profileApi = {
  update: (body: UpdateProfileRequest) =>
    api<{ user: CurrentUser }>("/me/profile", { method: "PUT", body }),
  uploadAvatar: (file: File) => {
    const form = new FormData();
    form.append("file", file);
    return api<{ user: CurrentUser }>("/me/avatar", {
      method: "POST",
      body: form,
    });
  },
  get: (userId: string) =>
    api<PublicProfile>(`/users/${encodeURIComponent(userId)}`),
  primaryAuthor: () => api<PublicProfile>("/authors/primary"),
};

export interface PostQuery {
  /** `next_cursor` from the previous page. */
  cursor?: string;
  limit?: number;
  category?: number;
  q?: string;
}

export const blogApi = {
  categories: () => api<Category[]>("/blog/categories"),
  posts: (query: PostQuery = {}, signal?: AbortSignal) =>
    api<Feed<PostSummary>>("/blog/posts", { query: { ...query }, signal }),
  featured: (signal?: AbortSignal) =>
    api<FeaturedPosts>("/blog/featured", { signal }),
  series: () => api<Series[]>("/blog/series"),
  /** Counts one read per reader per day; returns the stored total. */
  view: (slug: string) =>
    api<ViewState>(`/blog/posts/${encodeURIComponent(slug)}/view`, {
      method: "POST",
    }),
  repost: (slug: string) =>
    api<RepostState>(`/blog/posts/${encodeURIComponent(slug)}/repost`, {
      method: "POST",
    }),
  unrepost: (slug: string) =>
    api<RepostState>(`/blog/posts/${encodeURIComponent(slug)}/repost`, {
      method: "DELETE",
    }),
  reportPost: (slug: string, body: ReportRequest) =>
    api<Reported>(`/blog/posts/${encodeURIComponent(slug)}/report`, {
      method: "POST",
      body,
    }),
  reportComment: (commentId: number, body: ReportRequest) =>
    api<Reported>(`/blog/comments/${commentId}/report`, {
      method: "POST",
      body,
    }),
  post: (slug: string) =>
    api<PostDetail>(`/blog/posts/${encodeURIComponent(slug)}`),
  like: (slug: string) =>
    api<LikeState>(`/blog/posts/${encodeURIComponent(slug)}/like`, {
      method: "POST",
    }),
  unlike: (slug: string) =>
    api<LikeState>(`/blog/posts/${encodeURIComponent(slug)}/like`, {
      method: "DELETE",
    }),
  /** Counts a share (once per reader and channel) and returns the stored total. */
  share: (slug: string, channel: ShareChannel) =>
    api<ShareState>(`/blog/posts/${encodeURIComponent(slug)}/share`, {
      method: "POST",
      body: { channel },
    }),
  comments: (slug: string) =>
    api<Comment[]>(`/blog/posts/${encodeURIComponent(slug)}/comments`),
  addComment: (slug: string, body: CommentRequest) =>
    api<Comment>(`/blog/posts/${encodeURIComponent(slug)}/comments`, {
      method: "POST",
      body,
    }),
  editComment: (commentId: number, text: string) =>
    api<Comment>(`/blog/comments/${commentId}`, {
      method: "PUT",
      body: { text },
    }),
  deleteComment: (commentId: number) =>
    api<void>(`/blog/comments/${commentId}`, { method: "DELETE" }),
  likeComment: (commentId: number) =>
    api<LikeState>(`/blog/comments/${commentId}/like`, { method: "POST" }),
  unlikeComment: (commentId: number) =>
    api<LikeState>(`/blog/comments/${commentId}/like`, { method: "DELETE" }),
};

export const userApi = {
  profile: (username: string) =>
    api<UserProfile>(`/users/${encodeURIComponent(username)}`),
  reposts: (username: string, cursor?: string, signal?: AbortSignal) =>
    api<Feed<RepostItem>>(`/users/${encodeURIComponent(username)}/reposts`, {
      query: { cursor },
      signal,
    }),
};

export interface AdminPostQuery {
  status?: PostStatus;
  category?: number;
  q?: string;
}

export const adminBlogApi = {
  posts: (query: AdminPostQuery = {}) =>
    api<AdminPost[]>("/admin/blog/posts", { query: { ...query } }),
  post: (id: number) => api<AdminPost>(`/admin/blog/posts/${id}`),
  createPost: (body: UpsertPostRequest) =>
    api<AdminPost>("/admin/blog/posts", { method: "POST", body }),
  updatePost: (id: number, body: UpsertPostRequest) =>
    api<AdminPost>(`/admin/blog/posts/${id}`, { method: "PUT", body }),
  deletePost: (id: number) =>
    api<void>(`/admin/blog/posts/${id}`, { method: "DELETE" }),
  /** First id = first slide; posts left out leave the carousel. */
  setFeatured: (postIds: number[]) =>
    api<FeaturedPosts>("/admin/blog/featured", {
      method: "PUT",
      body: { post_ids: postIds },
    }),
  createCategory: (name: string, parentId: number | null = null) =>
    api<Category>("/admin/blog/categories", {
      method: "POST",
      body: { name, parent_id: parentId },
    }),
  updateCategory: (id: number, name: string, parentId: number | null = null) =>
    api<void>(`/admin/blog/categories/${id}`, {
      method: "PUT",
      body: { name, parent_id: parentId },
    }),
  createSeries: (body: SeriesRequest) =>
    api<{ id: number }>("/admin/blog/series", { method: "POST", body }),
  updateSeries: (id: number, body: SeriesRequest) =>
    api<void>(`/admin/blog/series/${id}`, { method: "PUT", body }),
  deleteSeries: (id: number) =>
    api<void>(`/admin/blog/series/${id}`, { method: "DELETE" }),
  reports: (status: ReportStatus | "all" = "open") =>
    api<Report[]>("/admin/blog/reports", { query: { status } }),
  openReports: () => api<{ open: number }>("/admin/blog/reports/count"),
  resolveReport: (id: number, action: ReportAction) =>
    api<{ closed: number }>(`/admin/blog/reports/${id}`, {
      method: "PUT",
      body: { action },
    }),
  deleteCategory: (id: number) =>
    api<void>(`/admin/blog/categories/${id}`, { method: "DELETE" }),
  upload: (file: File, folder: UploadFolder) => {
    const form = new FormData();
    form.append("file", file);
    form.append("folder", folder);
    return api<UploadResult>("/admin/uploads", { method: "POST", body: form });
  },
};

/** PF-14: notifications about activity on your posts and comments. */
export const notificationApi = {
  unread: (signal?: AbortSignal) => api<UnreadCounts>("/me/unread", { signal }),
  list: (cursor?: string, signal?: AbortSignal) =>
    api<Feed<Notification>>("/notifications", { query: { cursor }, signal }),
  /** Marks everything up to `upTo` (all when omitted) as read. */
  markRead: (upTo?: number) =>
    api<MarkedRead>("/notifications/read", {
      method: "POST",
      body: upTo === undefined ? {} : { up_to: upTo },
    }),
};

/** PF-14: direct messages between two signed-in people. */
export const messageApi = {
  conversations: (cursor?: string, signal?: AbortSignal) =>
    api<Feed<ConversationSummary>>("/messages/conversations", {
      query: { cursor },
      signal,
    }),
  /** Opens (or finds) the conversation with `username`. */
  start: (username: string) =>
    api<{ id: number }>("/messages/conversations", {
      method: "POST",
      body: { username },
    }),
  conversation: (id: number, signal?: AbortSignal) =>
    api<Conversation>(`/messages/conversations/${id}`, { signal }),
  messages: (id: number, cursor?: string, signal?: AbortSignal) =>
    api<Feed<Message>>(`/messages/conversations/${id}/messages`, {
      query: { cursor },
      signal,
    }),
  send: (id: number, text: string) =>
    api<{ id: number }>(`/messages/conversations/${id}/messages`, {
      method: "POST",
      body: { text },
    }),
  markRead: (id: number) =>
    api<void>(`/messages/conversations/${id}/read`, { method: "POST" }),
  setBlocked: (id: number, blocked: boolean) =>
    api<{ blocked: boolean }>(`/messages/conversations/${id}/block`, {
      method: "PUT",
      body: { blocked },
    }),
};
