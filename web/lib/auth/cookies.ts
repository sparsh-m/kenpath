import { cookies } from 'next/headers';
import type { Tokens } from './session';
import { ACCESS_COOKIE, cookieOptions, REFRESH_COOKIE } from './tokens';

export async function setSessionCookies(tokens: Tokens) {
  const jar = await cookies();
  jar.set(ACCESS_COOKIE, tokens.access, cookieOptions(tokens.expires));
  if (tokens.refresh) jar.set(REFRESH_COOKIE, tokens.refresh, cookieOptions(tokens.expires));
}
