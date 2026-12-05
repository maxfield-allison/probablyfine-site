// Theme choice: Dark (default), OLED (true black), Light (paper) or Twilight
// (amber phosphor). Loaded as a
// blocking script in <head> so a saved choice applies before first paint;
// the site's CSP allows only same-origin scripts, so this cannot be inline.
// The choice is a display setting kept in this browser only; nothing is sent.
(function () {
  var KEY = 'pf-theme';
  // One list: each theme's value and the name the selector shows.
  var NAMES = { dark: 'Dark', oled: 'OLED', light: 'Light', twilight: 'Twilight' };
  var THEMES = Object.keys(NAMES);
  function saved() {
    try {
      var t = localStorage.getItem(KEY);
      // The Twilight theme was first called "whimsical". Carry a saved choice over.
      if (t === 'whimsical') {
        t = 'twilight';
        localStorage.setItem(KEY, t);
      }
      return THEMES.indexOf(t) >= 0 ? t : 'dark';
    } catch (e) {
      // Storage blocked (privacy mode or policy): fall back to the default.
      return 'dark';
    }
  }
  function show(t) {
    var root = document.documentElement;
    root.setAttribute('data-theme', t);
    // The selector beside the site switch stays hidden until this class is
    // set, so a page without script shows no control that cannot work.
    root.classList.add('theme-ready');
    var selects = document.querySelectorAll('[data-theme-select]');
    for (var i = 0; i < selects.length; i++) selects[i].value = t;
    var labels = document.querySelectorAll('[data-theme-label]');
    for (var j = 0; j < labels.length; j++) labels[j].textContent = NAMES[t];
  }
  function apply() {
    show(saved());
  }
  // Entrance animations hide content until it is seen. The flag that enables
  // them is set here, before first paint, and only when motion is welcome, so
  // a page without this script (or with reduced motion) is simply visible.
  function motionReady() {
    var ok = !(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    document.documentElement.classList.toggle('motion-ready', ok);
  }
  apply();
  motionReady();
  document.addEventListener('astro:after-swap', motionReady);
  document.addEventListener('DOMContentLoaded', apply);
  // Astro's client router replaces <html> attributes on navigation.
  document.addEventListener('astro:after-swap', apply);
  document.addEventListener('change', function (event) {
    var select = event.target;
    if (!select || !select.matches || !select.matches('[data-theme-select]')) return;
    var t = THEMES.indexOf(select.value) >= 0 ? select.value : 'dark';
    try {
      localStorage.setItem(KEY, t);
    } catch (e) {
      // Storage blocked: the choice still applies to this page view.
    }
    show(t);
  });
})();
