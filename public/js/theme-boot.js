// Runs in <head>, blocking, immediately before /arcology-time/arcology-time.js,
// so that script finds a translated choice when it picks the theme before first
// paint. Static file: the CSP allows only same-origin scripts.
//
// 1. The theme choice moved from `pf-theme` to the shared key `arcology-theme`.
//    Dark, OLED, Light and Twilight keep their meaning, and the long-retired
//    "whimsical", which the old code showed as Twilight, becomes Twilight. Any
//    other old value is not carried over and the visitor lands on Auto. The
//    old key is removed; its value is kept under `arcology-theme-legacy` for
//    one release as a record only. Nothing reads it: a plain revert of this
//    change brings back code that reads only `pf-theme`, so saved choices
//    reset to Dark until the visitor picks again.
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
  // Old value -> new value. Old "whimsical" was shown as Twilight.
  var CARRIED = { dark: 'dark', oled: 'oled', light: 'light', twilight: 'twilight', whimsical: 'twilight' };

  function migrate() {
    try {
      var old = localStorage.getItem(OLD_KEY);
      if (old === null) return;
      // A choice already made under the new key is newer than the old one.
      var carried = Object.prototype.hasOwnProperty.call(CARRIED, old) ? CARRIED[old] : null;
      if (carried && localStorage.getItem(KEY) === null) localStorage.setItem(KEY, carried);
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
