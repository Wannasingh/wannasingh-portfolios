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
  Count,
  CurrentUser,
  LikeState,
  LoginRequest,
  Message,
  Notification,
  FeaturedPost,
  Feed,
  PostDetail,
  PostStatus,
  PostSummary,
  ShareChannel,
  ShareState,
  PublicProfile,
  RegisterRequest,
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
    api<FeaturedPost>("/blog/featured", { signal }),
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
  createCategory: (name: string) =>
    api<Category>("/admin/blog/categories", { method: "POST", body: { name } }),
  updateCategory: (id: number, name: string) =>
    api<Category>(`/admin/blog/categories/${id}`, {
      method: "PUT",
      body: { name },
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

export const notificationApi = {
  list: () => api<Notification[]>("/admin/notifications"),
  unreadCount: () => api<Count>("/admin/notifications/unread-count"),
  markRead: (id: number) =>
    api<void>(`/admin/notifications/${id}/read`, { method: "PUT" }),
  markAllRead: () =>
    api<void>("/admin/notifications/read-all", { method: "PUT" }),
};

export const messageApi = {
  conversations: () => api<Conversation[]>("/messages/conversations"),
  thread: (userId: string) =>
    api<Message[]>(`/messages/${encodeURIComponent(userId)}`),
  send: (receiverId: string, message: string) =>
    api<Message>("/messages", {
      method: "POST",
      body: { receiver_id: receiverId, message },
    }),
  unreadCount: () => api<Count>("/messages/unread-count"),
};
