import { NextRequest } from 'next/server';
import { executeDbQuery, QueryDescription } from '@/app/lib/db-executor';
import { adminFromCookies } from '@/app/lib/admin-session';
import { secureJsonResponse } from '@/app/lib/api-utils';

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as QueryDescription;
    if (!body || !body.table || !body.action) {
      return secureJsonResponse({ error: 'Invalid query request parameter' }, { status: 400 });
    }

    // Determine if query requires admin authorization
    const isRead = body.action === 'select';
    
    const ADMIN_ONLY_TABLES = ['admin_emails', 'system_settings'];
    const requiresAuth = !isRead || ADMIN_ONLY_TABLES.includes(body.table);

    // Logged-in admins read from the primary so they never see replication lag after an edit.
    // PF-15: writes and sensitive tables need an admin (site sign-in with the Admin role).
    const hasSession = req.cookies.has('wsh_session') || req.cookies.has('session');
    const admin = hasSession ? await adminFromCookies(req.cookies) : null;
    const isAuthenticated = admin !== null;

    if (requiresAuth && !isAuthenticated) {
      return secureJsonResponse(
        { error: hasSession ? 'Forbidden: admins only' : 'Unauthorized: please log in' },
        { status: hasSession ? 403 : 401 },
      );
    }

    const result = await executeDbQuery(body, { readFrom: isAuthenticated ? 'primary' : 'replica' });
    return secureJsonResponse(result);
  } catch (err: unknown) {
    console.error('db-gateway endpoint error:', err);
    return secureJsonResponse({ error: (err as Error).message || 'Internal server error' }, { status: 500 });
  }
}
