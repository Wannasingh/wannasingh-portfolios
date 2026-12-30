"use client";

// PF-15: one session for the whole site (blog readers and admins).
// The session is an HttpOnly cookie set by the Rust backend; the client only asks /auth/me.

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { authApi } from "@/lib/api/endpoints";
import { ApiError } from "@/lib/api/client";
import type {
  CurrentUser,
  LoginRequest,
  RegisterRequest,
  Role,
} from "@/lib/api/types";

type AuthStatus = "loading" | "authenticated" | "anonymous";

interface AuthContextValue {
  status: AuthStatus;
  user: CurrentUser | null;
  /** Set when /auth/me failed for a reason other than "not signed in". */
  backendError: ApiError | null;
  login: (body: LoginRequest) => Promise<CurrentUser>;
  register: (body: RegisterRequest) => Promise<CurrentUser>;
  /** End the session, then load `next` fresh (no page guard races the redirect). */
  logout: (next?: string) => Promise<void>;
  refresh: () => Promise<void>;
  setUser: (user: CurrentUser) => void;
  hasRole: (role: Role) => boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({
  children,
  initialUser,
}: Readonly<{
  children: React.ReactNode;
  /**
   * PF-30: the session as the server saw it (root layout): a user, null for signed out, or
   * undefined when the server could not tell (API down), which falls back to asking here.
   */
  initialUser?: CurrentUser | null;
}>) {
  const known = initialUser !== undefined;
  const [status, setStatus] = useState<AuthStatus>(
    !known ? "loading" : initialUser ? "authenticated" : "anonymous",
  );
  const [user, setUserState] = useState<CurrentUser | null>(initialUser ?? null);
  const [backendError, setBackendError] = useState<ApiError | null>(null);

  const refresh = useCallback(async () => {
    try {
      const { user: me } = await authApi.me();
      setUserState(me);
      setStatus("authenticated");
      setBackendError(null);
    } catch (err) {
      setUserState(null);
      setStatus("anonymous");
      setBackendError(
        err instanceof ApiError && err.status !== 401 ? err : null,
      );
    }
  }, []);

  useEffect(() => {
    if (!known) void refresh();
    // Only on mount: later changes go through login/logout/refresh.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const login = useCallback(async (body: LoginRequest) => {
    const { user: me } = await authApi.login(body);
    setUserState(me);
    setStatus("authenticated");
    setBackendError(null);
    return me;
  }, []);

  const register = useCallback(async (body: RegisterRequest) => {
    const { user: me } = await authApi.register(body);
    setUserState(me);
    setStatus("authenticated");
    setBackendError(null);
    return me;
  }, []);

  const logout = useCallback(async (next = "/") => {
    try {
      await authApi.logout();
    } finally {
      window.location.assign(next);
    }
  }, []);

  const setUser = useCallback((next: CurrentUser) => {
    setUserState(next);
    setStatus("authenticated");
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      status,
      user,
      backendError,
      login,
      register,
      logout,
      refresh,
      setUser,
      hasRole: (role) =>
        user?.role === role || (role === "user" && user?.role === "admin"),
    }),
    [status, user, backendError, login, register, logout, refresh, setUser],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside <AuthProvider>");
  return ctx;
}
