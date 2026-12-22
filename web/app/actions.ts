'use server';

import { cookies } from 'next/headers';
import { LANG_COOKIE } from '@/lib/i18n';

export async function setLanguage(form: FormData) {
  const lang = form.get('lang') === 'en' ? 'en' : 'mr';
  (await cookies()).set(LANG_COOKIE, lang, { maxAge: 60 * 60 * 24 * 365, sameSite: 'lax', path: '/' });
}
