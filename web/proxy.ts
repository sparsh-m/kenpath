import { NextResponse, type NextRequest } from 'next/server';
import { renewSession } from '@/lib/auth/session';
import { ACCESS_COOKIE, cookieOptions, REFRESH_COOKIE, verifyAccessToken } from '@/lib/auth/tokens';

/** Renews an expired access token before the page or action runs. Access is checked there, not here. */
export async function proxy(request: NextRequest) {
  const refresh = request.cookies.get(REFRESH_COOKIE)?.value;
  if (!refresh || (await verifyAccessToken(request.cookies.get(ACCESS_COOKIE)?.value))) return NextResponse.next();

  const tokens = await renewSession(refresh);
  if (!tokens) {
    request.cookies.delete(ACCESS_COOKIE);
    request.cookies.delete(REFRESH_COOKIE);
    const response = NextResponse.next({ request });
    response.cookies.delete(ACCESS_COOKIE);
    response.cookies.delete(REFRESH_COOKIE);
    return response;
  }

  request.cookies.set(ACCESS_COOKIE, tokens.access);
  if (tokens.refresh) request.cookies.set(REFRESH_COOKIE, tokens.refresh);
  const response = NextResponse.next({ request });
  response.cookies.set(ACCESS_COOKIE, tokens.access, cookieOptions(tokens.expires));
  if (tokens.refresh) response.cookies.set(REFRESH_COOKIE, tokens.refresh, cookieOptions(tokens.expires));
  return response;
}

export const config = { matcher: ['/((?!_next/|favicon.ico).*)'] };
