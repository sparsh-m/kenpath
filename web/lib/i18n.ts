import { cookies } from 'next/headers';
import en from '@/messages/en.json';
import mr from '@/messages/mr.json';
import mrData from '@/messages/mr-data.json';

export type Lang = 'mr' | 'en';
export const LANG_COOKIE = 'lang';

// Typing Marathi as `typeof en` makes a missing key a build error.
const messages: Record<Lang, typeof en> = { en, mr };

type Table = keyof typeof mrData.names;

export function createI18n(lang: Lang) {
  return {
    lang,
    /** Screen text. `{name}` placeholders are filled from `values`, numbers in 0-9. */
    t(key: keyof typeof en, values: Record<string, string | number> = {}) {
      const template = messages[lang][key] ?? messages.en[key] ?? String(key);
      return template.replace(/\{(\w+)\}/g, (m, k) => String(values[k] ?? m));
    },
    /** A fixed name from the database. The database holds English. */
    name(table: Table, code: string, english: string) {
      return lang === 'en' ? english : ((mrData.names[table] as Record<string, string>)[code] ?? english);
    },
    /** Checklist items are matched by their English text, so an edited one shows in English. */
    checklistItem(english: string) {
      return lang === 'en' ? english : ((mrData.checklist as Record<string, string>)[english] ?? english);
    },
  };
}

export async function getI18n() {
  const lang: Lang = (await cookies()).get(LANG_COOKIE)?.value === 'en' ? 'en' : 'mr';
  return createI18n(lang);
}
