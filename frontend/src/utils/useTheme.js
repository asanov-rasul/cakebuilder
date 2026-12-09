import { useCallback, useEffect, useState } from 'react';

const KEY = 'cb-theme';

function initialTheme() {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved === 'light' || saved === 'dark') return saved;
  } catch { /* private mode */ }
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

// Light/dark theme for the storefront. Follows the system until the visitor
// picks one; the choice is remembered. The attribute is removed on unmount,
// so the dashboard and landing page stay light.
export default function useTheme() {
  const [theme, setTheme] = useState(initialTheme);
  const [chosen, setChosen] = useState(() => {
    try { return !!localStorage.getItem(KEY); } catch { return false; }
  });

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#1e1512' : '#fbf5ec');
  }, [theme]);

  useEffect(() => () => {
    document.documentElement.removeAttribute('data-theme');
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', '#fbf5ec');
  }, []);

  useEffect(() => {
    if (chosen || !window.matchMedia) return undefined;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (e) => setTheme(e.matches ? 'dark' : 'light');
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, [chosen]);

  const toggle = useCallback(() => {
    setTheme((t) => {
      const next = t === 'dark' ? 'light' : 'dark';
      try { localStorage.setItem(KEY, next); } catch { /* ignore */ }
      return next;
    });
    setChosen(true);
  }, []);

  return { theme, toggle };
}
