// Behaviour for the rack figures on the Labs page, in a static file because the
// site's CSP allows same-origin scripts and no inline ones.
//
// 1. The request-path figure learns which copy served the page. It asks
//    /served.json, the same answer public/js/served-from.js shows in the
//    footer, and sets data-served on the figure only when the reply is one of
//    the two known values. Anything else leaves both paths drawn equally.
// 2. The "Pause motion" buttons drive the site's own Still mode, the footer
//    checkbox that puts the class response-still on <html>, so a choice made in
//    either place holds in both and the site's one saved setting applies. A
//    visitor who asked their system for reduced motion already gets none, so
//    the buttons are shown disabled and say so.
(function () {
  if (window.__rackFiguresBound) return;
  window.__rackFiguresBound = true;

  var KNOWN = { homelab: 'the homelab origin', pages: 'the backup copy on Cloudflare Pages' };

  function markServed() {
    var fig = document.querySelector('[data-path-figure]');
    if (!fig) return;
    fetch('/served.json', { cache: 'no-store', credentials: 'omit' })
      .then(function (res) { return res.ok ? res.json() : null; })
      .then(function (body) {
        var from = body && typeof body.from === 'string' ? body.from : null;
        if (!from || !Object.prototype.hasOwnProperty.call(KNOWN, from)) return;
        fig.setAttribute('data-served', from);
        var line = fig.querySelector('[data-path-status]');
        if (line) line.textContent = 'This page was served from ' + KNOWN[from] + '.';
      })
      .catch(function () { /* No answer: leave both paths drawn equally. */ });
  }

  function syncButtons() {
    var still = document.documentElement.classList.contains('response-still');
    var buttons = document.querySelectorAll('[data-motion-toggle]');
    for (var i = 0; i < buttons.length; i++) {
      if (buttons[i].disabled) continue;
      buttons[i].setAttribute('aria-pressed', String(still));
      buttons[i].textContent = still ? 'Resume motion' : 'Pause motion';
    }
  }

  function wireMotionButtons() {
    var buttons = document.querySelectorAll('[data-motion-toggle]');
    if (!buttons.length) return;
    var reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    for (var i = 0; i < buttons.length; i++) {
      var button = buttons[i];
      button.hidden = false;
      if (reduced) {
        button.disabled = true;
        button.textContent = 'Motion is off (system setting)';
        continue;
      }
      button.addEventListener('click', function () {
        // The footer checkbox owns the setting: clicking it saves the choice,
        // toggles the class and tells the rest of the page.
        var still = document.querySelector('[data-response-still]');
        if (still && !still.disabled) still.click();
        else document.documentElement.classList.toggle('response-still');
        syncButtons();
      });
    }
    syncButtons();
  }

  // Each page the router shows is a fresh page, so the wiring runs again.
  document.addEventListener('astro:page-load', function () {
    markServed();
    wireMotionButtons();
  });
  document.addEventListener('response:still', syncButtons);
})();
