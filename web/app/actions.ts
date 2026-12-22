'use server';

import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { endSession } from '@/lib/auth/session';
import { clientAddress, getStaff } from '@/lib/auth/staff';
import { ACCESS_COOKIE, REFRESH_COOKIE } from '@/lib/auth/tokens';
import { LANG_COOKIE } from '@/lib/i18n';

export async function setLanguage(form: FormData) {
  const lang = form.get('lang') === 'en' ? 'en' : 'mr';
  (await cookies()).set(LANG_COOKIE, lang, { maxAge: 60 * 60 * 24 * 365, sameSite: 'lax', path: '/' });
}

export async function signOut() {
  const jar = await cookies();
  await endSession(jar.get(REFRESH_COOKIE)?.value, (await getStaff())?.sessionId, await clientAddress());
  jar.delete(ACCESS_COOKIE);
  jar.delete(REFRESH_COOKIE);
  redirect('/sign-in');
}
