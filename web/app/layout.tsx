import type { Metadata } from 'next';
import { Noto_Sans_Devanagari } from 'next/font/google';
import Link from 'next/link';
import { getCitizen } from '@/lib/auth/citizen';
import { getStaff } from '@/lib/auth/staff';
import { getI18n } from '@/lib/i18n';
import { setLanguage, signOut } from './actions';
import './globals.css';

// Downloaded when the app is built and then served by the app itself.
const font = Noto_Sans_Devanagari({ subsets: ['devanagari', 'latin'], variable: '--font-devanagari' });

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getI18n();
  return { title: t('appName'), description: t('tagline') };
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const { lang, t } = await getI18n();
  const staff = await getStaff();
  const citizen = staff ? null : await getCitizen();

  return (
    <html lang={lang} className={font.variable}>
      <body className="min-h-screen bg-slate-50 font-sans text-slate-900 antialiased">
        <header className="border-b border-slate-200 bg-white">
          <div className="mx-auto flex max-w-3xl items-center justify-between gap-4 px-4 py-3">
            <div>
              <p className="text-lg font-bold">{t('appName')}</p>
              <p className="text-sm text-slate-600">{t('tagline')}</p>
            </div>
            <form action={setLanguage} aria-label={t('language')} className="flex shrink-0 gap-1">
              {([['mr', 'मराठी'], ['en', 'EN']] as const).map(([code, label]) => (
                <button
                  key={code}
                  name="lang"
                  value={code}
                  lang={code}
                  aria-pressed={lang === code}
                  className="min-h-11 min-w-14 rounded-md border border-slate-300 px-3 aria-pressed:border-slate-900 aria-pressed:bg-slate-900 aria-pressed:text-white"
                >
                  {label}
                </button>
              ))}
            </form>
          </div>
          <nav className="mx-auto flex max-w-3xl flex-wrap items-center justify-end gap-x-4 px-4 pb-2 text-sm">
            {staff ? (
              <>
                <span>
                  {staff.name} · {staff.staffId}
                </span>
                <Link href="/change-password" prefetch={false} className="underline">
                  {t('changePassword')}
                </Link>
                <form action={signOut}>
                  <button className="min-h-8 underline">{t('signOut')}</button>
                </form>
              </>
            ) : (
              <>
                <Link href="/report" prefetch={false} className="min-h-8 underline">
                  {t('reportProblem')}
                </Link>
                {citizen ? (
                  <>
                    <span>{citizen.phone}</span>
                    <form action={signOut}>
                      <button className="min-h-8 underline">{t('signOut')}</button>
                    </form>
                  </>
                ) : (
                  <Link href="/sign-in" prefetch={false} className="min-h-8 underline">
                    {t('staffSignIn')}
                  </Link>
                )}
              </>
            )}
          </nav>
        </header>
        <main className="mx-auto max-w-3xl px-4 py-6">{children}</main>
        <footer className="mx-auto max-w-3xl px-4 pb-6 text-sm text-slate-600">{t('demoNotice')}</footer>
      </body>
    </html>
  );
}
