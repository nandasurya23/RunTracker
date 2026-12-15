'use client';

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';

export type AppLang = 'id' | 'en';

interface I18nContextValue {
  lang: AppLang;
  setLang: (next: AppLang) => void;
  toggleLang: () => void;
  tr: (en: string, id: string) => string;
}

const STORAGE_KEY = 'paceline_ui_lang';

const I18nContext = createContext<I18nContextValue>({
  lang: 'id',
  setLang: () => {},
  toggleLang: () => {},
  tr: (_en, id) => id,
});

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<AppLang>('id');

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (saved === 'id' || saved === 'en') {
        setLangState(saved);
        return;
      }
    } catch {
      // ignore storage errors
    }
    const navLang = (navigator.language || '').toLowerCase();
    setLangState(navLang.startsWith('id') || navLang.startsWith('ms') ? 'id' : 'en');
  }, []);

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = lang;
    }
  }, [lang]);

  const setLang = useCallback((next: AppLang) => {
    setLangState(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // ignore storage errors
    }
  }, []);

  const toggleLang = useCallback(() => {
    setLangState((prev) => {
      const next: AppLang = prev === 'id' ? 'en' : 'id';
      try {
        window.localStorage.setItem(STORAGE_KEY, next);
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }, []);

  const tr = useCallback(
    (en: string, id: string) => (lang === 'id' ? id : en),
    [lang]
  );

  return (
    <I18nContext.Provider value={{ lang, setLang, toggleLang, tr }}>
      {children}
    </I18nContext.Provider>
  );
}

export function useI18n(): I18nContextValue {
  return useContext(I18nContext);
}
