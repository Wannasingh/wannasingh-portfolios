import { NextRequest } from 'next/server';
import { executeDbQuery, QueryDescription } from '@/app/lib/db-executor';
import { verifyJWT } from '@/app/lib/auth-utils';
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
    const sessionCookie = req.cookies.get('session');
    const isAuthenticated = !!sessionCookie && !!verifyJWT(sessionCookie.value);

    if (requiresAuth) {
      // Check auth cookie for write or sensitive operations
      if (!sessionCookie) {
        return secureJsonResponse({ error: 'Unauthorized: No session cookie' }, { status: 401 });
      }

      if (!isAuthenticated) {
        return secureJsonResponse({ error: 'Unauthorized: Invalid token' }, { status: 401 });
      }
    }

    const result = await executeDbQuery(body, { readFrom: isAuthenticated ? 'primary' : 'replica' });
    return secureJsonResponse(result);
  } catch (err: unknown) {
    console.error('db-gateway endpoint error:', err);
    return secureJsonResponse({ error: (err as Error).message || 'Internal server error' }, { status: 500 });
  }
}
