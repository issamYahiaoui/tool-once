'use client';
// Dark by default; this button switches to light by setting data-theme="light" on <html> and
// remembers the choice in this browser. THEME_SCRIPT applies it before the first paint.
import { useEffect, useState } from 'react';

const KEY = 'theme';

export const THEME_SCRIPT = `try{if(localStorage.getItem('${KEY}')==='light')document.documentElement.dataset.theme='light'}catch(e){}`;

export function ThemeButton() {
  const [light, setLight] = useState(false);
  useEffect(() => {
    setLight(document.documentElement.dataset.theme === 'light');
  }, []);
  const toggle = () => {
    const next = !light;
    if (next) document.documentElement.dataset.theme = 'light';
    else delete document.documentElement.dataset.theme;
    try {
      localStorage.setItem(KEY, next ? 'light' : 'dark');
    } catch {
      // Storage can be blocked; the theme still switches for this page.
    }
    setLight(next);
  };
  return (
    <button type="button" className="theme" aria-pressed={light} onClick={toggle}>
      {light ? 'Dark theme' : 'Light theme'}
    </button>
  );
}
