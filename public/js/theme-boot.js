// Runs in <head>, blocking, immediately before /arcology-time/arcology-time.js,
// so that script finds a translated choice when it picks the theme before first
// paint. Static file: the CSP allows only same-origin scripts.
//
// 1. The theme choice moved from `pf-theme` to the shared key `arcology-theme`.
//    Dark, OLED, Light and Twilight keep their meaning. The old value is kept
//    under `arcology-theme-legacy` for one release, so a revert can read it
//    back, and the old key is removed. Any other old value (the long-retired
//    "whimsical", which meant today's Twilight) is not carried over: the
//    visitor lands on Auto and the old value stays in the legacy key.
// 2. Two classes the stylesheet waits for: `theme-ready` shows the theme
//    controls (a page without script shows none it cannot use), and
//    `motion-ready` enables entrance animations only when motion is welcome,
//    so a page without script, with reduced motion or with Pause motion on is
//    complete as it loads.
(function () {
  var OLD_KEY = 'pf-theme';
  var KEY = 'arcology-theme';
  var LEGACY_KEY = 'arcology-theme-legacy';
  var MOTION_KEY = 'arcology-motion';
  var CARRIED = { dark: true, oled: true, light: true, twilight: true };

  function migrate() {
    try {
      var old = localStorage.getItem(OLD_KEY);
      if (old === null) return;
      // A choice already made under the new key is newer than the old one.
      if (CARRIED[old] === true && localStorage.getItem(KEY) === null) localStorage.setItem(KEY, old);
      localStorage.setItem(LEGACY_KEY, old);
      localStorage.removeItem(OLD_KEY);
    } catch (storageBlocked) {
      // Storage blocked: nothing to translate, and the page runs on Auto.
    }
  }

  function motionPaused() {
    try {
      return localStorage.getItem(MOTION_KEY) === 'paused';
    } catch (storageBlocked) {
      return false;
    }
  }

  function markReady() {
    var root = document.documentElement;
    var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    root.classList.add('theme-ready');
    root.classList.toggle('motion-ready', !reduced && !motionPaused());
  }

  migrate();
  markReady();
  // Astro's client router replaces the <html> attributes on navigation.
  document.addEventListener('astro:after-swap', markReady);
})();
