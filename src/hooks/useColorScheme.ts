import { useCallback, useEffect, useState } from 'react';

export type ColorSchemePreference = 'light' | 'dark' | 'system';
export type ColorScheme = 'light' | 'dark';

const STORAGE_KEY = 'aac-color-scheme';
const ORDER: ColorSchemePreference[] = ['system', 'light', 'dark'];

const readPreference = (): ColorSchemePreference => {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (stored === 'light' || stored === 'dark' || stored === 'system') {
      return stored;
    }
  } catch {
    // Storage can be unavailable (private mode, blocked cookies).
  }
  return 'system';
};

const systemScheme = (): ColorScheme =>
  window.matchMedia?.('(prefers-color-scheme: dark)').matches
    ? 'dark'
    : 'light';

/**
 * Light, dark or follow the operating system. The resolved scheme is written
 * to `<html data-theme>`, which the CSS tokens key off.
 */
export const useColorScheme = () => {
  const [preference, setPreference] =
    useState<ColorSchemePreference>(readPreference);
  const [system, setSystem] = useState<ColorScheme>(systemScheme);

  useEffect(() => {
    const query = window.matchMedia?.('(prefers-color-scheme: dark)');
    if (!query) return;
    const onChange = () => setSystem(query.matches ? 'dark' : 'light');
    query.addEventListener?.('change', onChange);
    return () => query.removeEventListener?.('change', onChange);
  }, []);

  const scheme: ColorScheme = preference === 'system' ? system : preference;

  useEffect(() => {
    document.documentElement.dataset.theme = scheme;
  }, [scheme]);

  const cycle = useCallback(() => {
    setPreference(current => {
      const next = ORDER[(ORDER.indexOf(current) + 1) % ORDER.length];
      try {
        window.localStorage.setItem(STORAGE_KEY, next);
      } catch {
        // Ignore: the choice still applies for this visit.
      }
      return next;
    });
  }, []);

  return { preference, scheme, cycle };
};
