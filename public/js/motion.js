// Site motion: a command that types itself and output that prints as it
// scrolls into view, and an occasional flicker on a live status light. The page is complete without it:
//   - no script, or reduced motion: nothing is hidden and nothing moves;
//   - "Pause all motion" in the footer stops it (the .response-still class).
// Static file because the site's CSP allows only same-origin scripts.
(function () {
  if (window.__motionBound) return;
  window.__motionBound = true;

  var reduced = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
  var root = document.documentElement;
  var observer = null;
  var flickerTimer = 0;

  function still() {
    return reduced.matches || root.classList.contains('response-still');
  }

  // Print: a block marked data-print types its data-type command, then shows
  // its data-line children one after another, the first time it enters the
  // viewport. The stylesheet does the animating from the values set here.
  function watchPrints() {
    if (observer) observer.disconnect();
    var targets = document.querySelectorAll('[data-print]');
    if (!('IntersectionObserver' in window)) {
      for (var i = 0; i < targets.length; i++) targets[i].classList.add('is-seen');
      return;
    }
    observer = new IntersectionObserver(function (entries) {
      for (var j = 0; j < entries.length; j++) {
        if (!entries[j].isIntersecting) continue;
        entries[j].target.classList.add('is-seen');
        observer.unobserve(entries[j].target);
      }
    }, { rootMargin: '0px 0px -6% 0px', threshold: 0.05 });
    for (var k = 0; k < targets.length; k++) {
      // A typed command comes first: --n is its length. The CSS turns that
      // into typing time, so the output lines wait for it.
      var typed = targets[k].querySelector('[data-type]');
      if (typed) targets[k].style.setProperty('--n', String(typed.textContent.length));
      var lines = targets[k].querySelectorAll('[data-line]');
      for (var n = 0; n < lines.length; n++) lines[n].style.setProperty('--i', String(n));
      observer.observe(targets[k]);
    }
  }

  // Flicker: every few seconds one visible live light blinks once, like an
  // activity LED. Never on a schedule a reader can predict.
  function flicker() {
    window.clearTimeout(flickerTimer);
    flickerTimer = window.setTimeout(function () {
      if (!still() && !document.hidden) {
        var lights = document.querySelectorAll('.led-live');
        var visible = [];
        for (var i = 0; i < lights.length; i++) {
          var box = lights[i].getBoundingClientRect();
          if (box.width && box.bottom > 0 && box.top < window.innerHeight) visible.push(lights[i]);
        }
        if (visible.length) {
          var light = visible[Math.floor(Math.random() * visible.length)];
          light.classList.add('is-blinking');
          window.setTimeout(function () { light.classList.remove('is-blinking'); }, 700);
        }
      }
      flicker();
    }, 2400 + Math.random() * 4600);
  }

  function init() {
    watchPrints();
    flicker();
  }
  document.addEventListener('astro:page-load', init);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
  else init();
})();
