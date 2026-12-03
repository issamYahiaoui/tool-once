// Dark by default. Loaded in <head> so a saved light theme applies before the first paint.
// The theme button itself is wired by ink.js, which saves the choice under the same key.
(() => {
  try {
    if (localStorage.getItem('theme') === 'light') document.documentElement.dataset.theme = 'light';
  } catch {
    // Storage can be blocked; the page stays dark.
  }
})();
