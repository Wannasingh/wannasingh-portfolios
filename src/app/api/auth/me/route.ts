import { secureJsonResponse } from '@/app/lib/api-utils';
import { NextRequest } from 'next/server';
import { adminFromCookies } from '@/app/lib/admin-session';

// Legacy admin pages ask "who is signed in?" here; only admins get an answer.
export async function GET(req: NextRequest) {
  const admin = await adminFromCookies(req.cookies);
  return secureJsonResponse({ user: admin ? { email: admin.email } : null });
}
