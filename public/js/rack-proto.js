// Behaviour for the /prototypes/rack page, in a static file because the site's
// CSP allows same-origin scripts and no inline ones.
//
// 1. The request-path figure learns which copy served the page. It asks
//    /served.json, the same answer public/js/served-from.js shows in the
//    footer, and sets data-served on the figure only when the reply is one of
//    the two known values. Anything else leaves both paths drawn equally.
// 2. The motion button pauses every animation on the page by setting
//    data-motion="paused" on <html>. The CSS in each component reads it. A
//    visitor who asked their system for reduced motion already gets none, so
//    the button is shown disabled and says so.
(function () {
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

  function wireMotionButton() {
    var button = document.querySelector('[data-motion-toggle]');
    if (!button) return;
    var root = document.documentElement;
    var reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    button.hidden = false;
    if (reduced) {
      button.disabled = true;
      button.textContent = 'Motion is off (system setting)';
      return;
    }
    button.addEventListener('click', function () {
      var paused = root.getAttribute('data-motion') === 'paused';
      if (paused) root.removeAttribute('data-motion');
      else root.setAttribute('data-motion', 'paused');
      button.setAttribute('aria-pressed', String(!paused));
      button.textContent = paused ? 'Pause motion' : 'Resume motion';
    });
  }

  markServed();
  wireMotionButton();
})();
