import { useEffect, useState, useSyncExternalStore } from 'react';
import type { Lang } from '../texts';

const read = (key: string): string | null => {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
};

/** Same order as on florian-hunter.de: address, last choice, browser. */
export const useLang = (): [Lang, (lang: Lang) => void] => {
  const [lang, setLang] = useState<Lang>(() => {
    const wish = [
      new URLSearchParams(window.location.search).get('lang'),
      read('lang'),
      navigator.language,
    ].find(Boolean);
    return wish?.startsWith('de') ? 'de' : 'en';
  });
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);
  return [
    lang,
    next => {
      setLang(next);
      try {
        window.localStorage.setItem('lang', next);
      } catch {
        // Not remembered, but still switched.
      }
    },
  ];
};

export const useMedia = (query: string): boolean =>
  useSyncExternalStore(
    notify => {
      const media = window.matchMedia?.(query);
      media?.addEventListener('change', notify);
      return () => media?.removeEventListener('change', notify);
    },
    () => window.matchMedia?.(query).matches ?? false
  );
