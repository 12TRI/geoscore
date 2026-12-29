// ── Theme Switcher (2026 Dark-First Default + Light Mode) & Cmd+K Focus ──
(function () {
  'use strict';
  const KEY = 'geoscore_theme';
  const root = document.documentElement;

  function applyTheme(theme) {
    const isLight = theme === 'light';
    root.classList.toggle('theme-light', isLight);
    root.classList.toggle('theme-dark', !isLight);
    const btn = document.getElementById('theme-toggle');
    if (btn) {
      btn.setAttribute('aria-label', isLight ? 'Switch to dark theme' : 'Switch to light theme');
      btn.setAttribute('title', isLight ? 'Switch to dark theme' : 'Switch to light theme');
      btn.innerHTML = isLight
        ? '<svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2"><path stroke-linecap="round" stroke-linejoin="round" d="M20.354 15.354A9 9 0 018.646 3.646 9.003 9.003 0 0012 21a9.003 9.003 0 008.354-5.646z"/></svg>'
        : '<svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2"><path stroke-linecap="round" stroke-linejoin="round" d="M12 3v1m0 16v1m9-9h-1M4 12H3m15.364 6.364l-.707-.707M6.343 6.343l-.707-.707m12.728 0l-.707.707M6.343 17.657l-.707.707M16 12a4 4 0 11-8 0 4 4 0 018 0z"/></svg>';
    }
  }

  let saved = 'dark';
  try {
    saved = localStorage.getItem(KEY) || 'dark';
  } catch { /* ignore storage errors */ }
  applyTheme(saved);

  document.addEventListener('DOMContentLoaded', function () {
    applyTheme(root.classList.contains('theme-light') ? 'light' : 'dark');
    const btn = document.getElementById('theme-toggle');
    if (btn) {
      btn.addEventListener('click', function () {
        const next = root.classList.contains('theme-light') ? 'dark' : 'light';
        try { localStorage.setItem(KEY, next); } catch { /* ignore */ }
        applyTheme(next);
      });
    }

    // Cmd+K / Ctrl+K quick focus on the domain audit input
    document.addEventListener('keydown', function (e) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        const input = document.getElementById('search-input') || document.getElementById('domain-input');
        if (input) {
          e.preventDefault();
          input.focus();
          input.select();
          input.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      }
    });
  });
})();
