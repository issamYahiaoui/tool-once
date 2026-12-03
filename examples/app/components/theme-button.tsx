'use client';
// Dark by default; this icon button switches to light by setting data-theme="light" on <html> and
// remembers the choice in this browser. THEME_SCRIPT applies it before the first paint. The sun
// and moon icons come from the shared stylesheet; the button carries no text.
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
    document.documentElement.dataset.theme = next ? 'light' : 'dark';
    try {
      localStorage.setItem(KEY, next ? 'light' : 'dark');
    } catch {
      // Storage can be blocked; the theme still switches for this page.
    }
    setLight(next);
  };
  return (
    <button
      type="button"
      className="theme"
      aria-label="Light theme"
      title="Light theme"
      aria-pressed={light}
      onClick={toggle}
    />
  );
}
