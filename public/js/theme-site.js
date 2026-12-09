// The site's side of Arcology Time. /arcology-time/arcology-time.js picks the
// theme, follows the sun and remembers choices; this file connects it to this
// site's markup. Deferred static file: the CSP allows only same-origin scripts.
//
//   - Mounts the Theme select and the Pause motion button in the site switch
//     strip, and again on each page Astro's client router shows.
//   - Keeps the visible label on the select in step with the select's value,
//     including the module's "Auto: Dark at the fjord, 16:05" text.
//   - Restores the theme and motion attributes after the router swaps <html>.
//   - Keeps one motion setting: Pause motion, the footer's Still mode and the
//     Labs figures' Pause buttons all show and change the same state, which
//     the module stores under `arcology-motion`.
(function () {
  if (window.__arcologySiteBound) return;
  window.__arcologySiteBound = true;

  var AT = window.ArcologyTime;
  if (!AT) return; // The head script failed to load: the page keeps its fallback look.
  var root = document.documentElement;
  var labelWatch = null;

  function paused() {
    return root.getAttribute('data-motion') === 'paused';
  }

  function showLabel(select) {
    var label = select.closest('.theme-select');
    var text = label && label.querySelector('[data-theme-label]');
    var option = select.options[select.selectedIndex];
    if (!text || !option) return;
    text.textContent = option.textContent;
    label.title = option.textContent;
  }

  // The module rewrites the Auto option's text each minute and on every
  // change; the visible label follows the option rather than a timer.
  function watchLabel(select) {
    if (labelWatch) labelWatch.disconnect();
    labelWatch = new MutationObserver(function () { showLabel(select); });
    labelWatch.observe(select, { childList: true, subtree: true, characterData: true });
    select.addEventListener('change', function () { showLabel(select); });
    showLabel(select);
  }

  // The footer's Still mode checkbox owns the site's own animations
  // (site-response.js keeps that state); clicking it is how this file sets it,
  // so its own listeners run. Pages without the footer get the class directly.
  function syncStill() {
    var want = paused();
    var still = document.querySelector('[data-response-still]');
    if (still && !still.disabled) {
      if (still.checked !== want) still.click();
    } else {
      root.classList.toggle('response-still', want);
    }
    var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (want || reduced) root.classList.remove('motion-ready');
  }

  // Still mode changed from the footer or a Labs figure: carry it to the
  // Pause motion button, whose own handler stores the choice.
  function followStill() {
    var still = root.classList.contains('response-still');
    if (still === paused()) return;
    var button = document.querySelector('[data-arcology-motion]');
    if (button) button.click();
  }

  function mount() {
    var select = document.querySelector('select[data-theme-select]');
    if (select && !select.hasAttribute('data-at-mounted')) {
      select.setAttribute('data-at-mounted', '');
      AT.mountPicker(select);
      watchLabel(select);
    }
    var button = document.querySelector('[data-arcology-motion]');
    if (button && !button.hasAttribute('data-at-mounted')) {
      button.setAttribute('data-at-mounted', '');
      AT.mountMotionToggle(button);
      // Registered after the module's own handler, so the new state is set.
      button.addEventListener('click', syncStill);
    }
    syncStill();
  }

  function restoreAfterSwap() {
    var stored = false;
    try {
      stored = localStorage.getItem(AT.MOTION_KEY) === 'paused';
    } catch (storageBlocked) {
      // Blocked storage: motion runs, as the module itself assumes.
    }
    if (stored) root.setAttribute('data-motion', 'paused');
    AT.apply(root);
  }

  document.addEventListener('astro:after-swap', restoreAfterSwap);
  document.addEventListener('astro:page-load', mount);
  document.addEventListener('DOMContentLoaded', mount);
  document.addEventListener('response:still', followStill);
  // The comment widget draws its own palette; tell it when the site turns
  // between a light and a dark scheme.
  document.addEventListener('arcologytime:change', function (event) {
    var scheme = event.detail && event.detail.colorScheme === 'light' ? 'light' : 'dark';
    var widgets = document.querySelectorAll('comentario-comments');
    for (var i = 0; i < widgets.length; i++) widgets[i].setAttribute('theme', scheme);
  });
  if (document.readyState !== 'loading') mount();
})();
