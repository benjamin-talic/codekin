// Apply the saved theme before first paint, so light-theme users don't see a
// dark flash while the app loads. Mirrors applyTheme() in
// src/themes/registry.ts; registry.test.ts keeps this map in step with it.
(function () {
  var themes = {
    dark: ['dark', '#0c0d0e'],
    light: ['light', '#fbfcfe'],
    midnight: ['dark', '#1b1f27'],
    paper: ['light', '#f8faff'],
    contrast: ['dark', '#000000'],
    solarized: ['light', '#fdf6e3'],
    dracula: ['dark', '#211927'],
    gruvbox: ['dark', '#211b16'],
    matrix: ['dark', '#101713']
  };
  // The System theme (src/themes/system.ts): a palette the desktop app sets
  // before this runs. Paint its neutrals now; the app installs the full ramps.
  function systemPalette() {
    var p = window.__CODEKIN_SYSTEM_THEME__;
    var hex = /^#[0-9a-fA-F]{6}$/;
    if (!p || (p.scheme !== 'dark' && p.scheme !== 'light') || !p.neutral || p.neutral.length !== 12) return null;
    for (var i = 0; i < 12; i++) if (!hex.test(p.neutral[i])) return null;
    return p;
  }
  try {
    var saved = JSON.parse(localStorage.getItem('codekin-settings') || '{}');
    var choice = saved && saved.theme;
    var system = systemPalette();
    var root = document.documentElement;
    var meta = document.querySelector('meta[name="theme-color"]');
    if (system && (choice === 'system' || choice === undefined)) {
      root.dataset.theme = 'system';
      root.dataset.scheme = system.scheme;
      for (var n = 0; n < 12; n++) root.style.setProperty('--color-neutral-' + (n + 1), system.neutral[n]);
      if (meta) meta.setAttribute('content', system.neutral[11]);
      return;
    }
    var id = Object.prototype.hasOwnProperty.call(themes, choice) ? choice : 'dark';
    root.dataset.theme = id;
    root.dataset.scheme = themes[id][0];
    if (meta) meta.setAttribute('content', themes[id][1]);
  } catch (e) {
    // Unreadable storage: keep the Dark defaults from index.html.
  }
})();
