import { randomBytes } from 'node:crypto';
import { jwtVerify, SignJWT } from 'jose';

export const ACCESS_COOKIE = 'access';
export const REFRESH_COOKIE = 'refresh';
export const ACCESS_SECONDS = 15 * 60;
export const SESSION_SECONDS = 4 * 60 * 60;

const ISSUER = 'wardpravah';
const AUDIENCE = 'wardpravah'; // staff and citizens; the database says which

// Kept on globalThis so that the proxy and the pages sign and check with the same key.
const keys = globalThis as unknown as { jwtKey?: Uint8Array; jwtWarned?: boolean };

function key() {
  if (!keys.jwtKey) {
    const secret = process.env.JWT_SECRET?.trim();
    const strict = process.env.COOKIE_SECURE === 'true' || process.env.PRODUCTION_STRICT === 'true';
    if (strict && (!secret || secret.length < 32)) {
      throw new Error('JWT_SECRET (at least 32 characters) is required when COOKIE_SECURE=true or PRODUCTION_STRICT=true');
    }
    if (secret && secret.length < 32) throw new Error('JWT_SECRET must be at least 32 characters');
    if (!secret && !keys.jwtWarned) {
      keys.jwtWarned = true;
      console.warn('SECURITY WARNING: JWT_SECRET is not set; using an ephemeral random signing key for this process.');
    }
    keys.jwtKey = secret ? new TextEncoder().encode(secret) : randomBytes(32);
  }
  return keys.jwtKey;
}

export function signAccessToken(userId: string, sessionId: string, sessionEnds: Date) {
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT({ sid: sessionId })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setSubject(userId)
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setIssuedAt(now)
    .setExpirationTime(Math.min(now + ACCESS_SECONDS, Math.floor(sessionEnds.getTime() / 1000)))
    .sign(key());
}

export async function verifyAccessToken(token: string | undefined) {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, key(), {
      algorithms: ['HS256'],
      issuer: ISSUER,
      audience: AUDIENCE,
      requiredClaims: ['sub', 'sid', 'exp'],
    });
    return { userId: payload.sub!, sessionId: payload.sid as string };
  } catch {
    return null;
  }
}

export function cookieOptions(expires: Date) {
  return {
    httpOnly: true,
    secure: process.env.COOKIE_SECURE !== 'false',
    sameSite: 'lax' as const,
    path: '/',
    expires,
  };
}
