// Dark by default. The theme button switches to light by setting data-theme="light" on <html>,
// and the choice is remembered in this browser only. Loaded in <head> so the page never flashes.
(() => {
  const KEY = 'theme';
  const root = document.documentElement;
  const read = () => {
    try {
      return localStorage.getItem(KEY);
    } catch {
      return null;
    }
  };
  const apply = (theme) => {
    if (theme === 'light') root.dataset.theme = 'light';
    else delete root.dataset.theme;
  };
  apply(read());
  const label = (button) => {
    const light = root.dataset.theme === 'light';
    button.textContent = light ? 'Dark theme' : 'Light theme';
    button.setAttribute('aria-pressed', String(light));
  };
  document.addEventListener('DOMContentLoaded', () => {
    for (const button of document.querySelectorAll('[data-theme-toggle]')) {
      label(button);
      button.addEventListener('click', () => {
        const next = root.dataset.theme === 'light' ? 'dark' : 'light';
        apply(next);
        try {
          localStorage.setItem(KEY, next);
        } catch {
          // Storage can be blocked; the theme still switches for this page.
        }
        label(button);
      });
    }
  });
})();
