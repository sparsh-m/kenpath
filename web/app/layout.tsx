import type { Metadata } from 'next';
import { Noto_Sans_Devanagari } from 'next/font/google';
import Link from 'next/link';
import { getCitizen } from '@/lib/auth/citizen';
import { getStaff } from '@/lib/auth/staff';
import { getI18n } from '@/lib/i18n';
import { setLanguage, signOut } from './actions';
import { LanguageToggle } from './language-toggle';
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
      <body className="flex min-h-screen flex-col bg-slate-50 font-sans text-slate-900 antialiased">
        <header className="border-b border-slate-200 bg-white">
          <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3">
            <div>
              <Link href="/" prefetch={false} className="text-lg font-bold tracking-tight text-slate-900">
                {t('appName')}
              </Link>
              <p className="text-xs text-slate-600 sm:text-sm">{t('tagline')}</p>
            </div>
            <LanguageToggle lang={lang} label={t('language')} />
          </div>
          {(staff || citizen) && (
            <nav className="border-t border-slate-100 bg-slate-50/70">
              <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-end gap-x-4 gap-y-1 px-4 py-1 text-xs text-slate-700 sm:text-sm">
                {staff ? (
                  <>
                    <span className="inline-flex min-h-9 items-center font-medium text-slate-700">
                      {staff.name} · {staff.staffId}
                    </span>
                    <Link href="/change-password" prefetch={false} className="inline-flex min-h-9 items-center hover:text-slate-900 hover:underline">
                      {t('changePassword')}
                    </Link>
                    <form action={signOut}>
                      <button className="inline-flex min-h-9 items-center hover:text-slate-900 hover:underline">{t('signOut')}</button>
                    </form>
                  </>
                ) : (
                  <>
                    <Link href="/report" prefetch={false} className="inline-flex min-h-9 items-center hover:text-slate-900 hover:underline">
                      {t('reportProblem')}
                    </Link>
                    <span className="inline-flex min-h-9 items-center font-medium text-slate-700">{citizen!.phone}</span>
                    <form action={signOut}>
                      <button className="inline-flex min-h-9 items-center hover:text-slate-900 hover:underline">{t('signOut')}</button>
                    </form>
                  </>
                )}
              </div>
            </nav>
          )}
        </header>
        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:py-8">{children}</main>
        <footer className="border-t border-slate-200/80 bg-white/80">
          <div className="mx-auto flex max-w-6xl flex-col gap-2 px-4 py-6 text-xs text-slate-600 sm:flex-row sm:items-center sm:justify-between">
            <p>{t('demoNotice')}</p>
            {!staff && (
              <Link
                href="/sign-in"
                prefetch={false}
                className="inline-flex min-h-8 w-fit items-center text-slate-600 underline-offset-4 transition hover:text-slate-900 hover:underline"
              >
                {t('staffSignIn')}
              </Link>
            )}
          </div>
        </footer>
      </body>
    </html>
  );
}
