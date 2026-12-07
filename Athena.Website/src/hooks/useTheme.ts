import { useEffect } from 'react';

export type ThemeMode = 'dark';

const STORAGE_KEY = 'athena-website-theme';

export function useTheme() {
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', 'dark');
    try {
      window.localStorage.setItem(STORAGE_KEY, 'dark');
    } catch {
      // Ignore storage access errors in private browsing environments.
    }
  }, []);

  return { theme: 'dark' as ThemeMode };
}
