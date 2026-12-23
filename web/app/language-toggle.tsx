'use client';

import { useState, useTransition } from 'react';
import { setLanguage } from './actions';

export function LanguageToggle({ lang, label }: { lang: 'mr' | 'en'; label: string }) {
  const [optimisticLang, setOptimisticLang] = useState<'mr' | 'en'>(lang);
  const [isPending, startTransition] = useTransition();
  const isEnglish = optimisticLang === 'en';
  const nextLang: 'mr' | 'en' = isEnglish ? 'mr' : 'en';

  const handleToggle = () => {
    setOptimisticLang(nextLang);
    const fd = new FormData();
    fd.set('lang', nextLang);
    startTransition(() => {
      void setLanguage(fd);
    });
  };

  return (
    <form
      action={setLanguage}
      aria-label={label}
      className="flex shrink-0 items-center gap-2"
    >
      <span
        lang="mr"
        className={`text-xs transition-colors sm:text-sm ${
          !isEnglish ? 'font-semibold text-slate-900' : 'font-medium text-slate-500'
        }`}
      >
        मराठी
      </span>
      <button
        type="submit"
        name="lang"
        value={nextLang}
        role="switch"
        aria-checked={isEnglish}
        aria-label={`${label}: ${isEnglish ? 'EN' : 'मराठी'}`}
        disabled={isPending}
        onClick={(e) => {
          e.preventDefault();
          handleToggle();
        }}
        className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full p-0.5 transition-colors duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2 disabled:opacity-70 ${
          isEnglish ? 'bg-slate-900' : 'bg-slate-300'
        }`}
      >
        <span
          className={`pointer-events-none inline-block h-6 w-6 rounded-full bg-white shadow-sm ring-1 ring-black/5 transition-transform duration-200 ease-out ${
            isEnglish ? 'translate-x-5' : 'translate-x-0'
          }`}
        />
      </button>
      <span
        lang="en"
        className={`text-xs transition-colors sm:text-sm ${
          isEnglish ? 'font-semibold text-slate-900' : 'font-medium text-slate-500'
        }`}
      >
        EN
      </span>
    </form>
  );
}
