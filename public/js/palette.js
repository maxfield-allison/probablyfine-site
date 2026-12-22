// Command palette: jump to any page, post or project, or run a small action,
// from the keyboard. Shared verbatim by probablyfine.dev and maxfieldallison.com;
// everything that differs between the sites (the page list, the link to the
// other site, whether there is a search page) arrives in /palette.json, and the
// look comes from each site's own `.palette` rules.
//
// It is a native <dialog> opened with showModal(), so the page behind it is
// inert and Tab stays inside. The input is a combobox over a listbox, with the
// active row named by aria-activedescendant so focus never leaves the input.
//
// The site's CSP allows only same-origin scripts and connections: this file is
// static, the one request is /palette.json, and nothing is built from strings
// that become code or markup.
//
// Opens with Ctrl+K or Cmd+K anywhere, and with "/" when focus is not in a text
// field. Escape or a click outside closes it and returns focus to where it was.
(function () {
  if (window.__palette) return;
  window.__palette = true;

  var DATA_URL = '/palette.json';
  // The search page reads this once and removes it; the query never goes in a URL.
  var HANDOFF_KEY = 'palette-query';
  var MAX_RESULTS = 40;

  var dialog = null;
  var input = null;
  var list = null;
  var status = null;
  var empty = null;
  var opener = null;
  var skipRestore = false;
  var following = false;
  var dataPromise = null;
  var data = null;
  var loadFailed = false;
  var results = [];
  var active = -1;

  var isMac = /Mac|iPhone|iPad|iPod/.test(
    (navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || '',
  );

  // Lower case with accents removed, so "resume" finds "Résumé".
  function fold(text) {
    return String(text).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  }

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  // ---- The trigger button -------------------------------------------------

  // Each page renders its trigger hidden, so a visitor without script sees no
  // control that cannot work. Reveal it, and name the shortcut for this platform.
  function reveal() {
    var triggers = document.querySelectorAll('[data-palette-open]');
    for (var i = 0; i < triggers.length; i++) {
      triggers[i].hidden = false;
      var hint = triggers[i].querySelector('[data-palette-hint]');
      if (hint) hint.textContent = isMac ? 'Cmd K' : 'Ctrl K';
    }
  }

  function visibleTrigger() {
    var triggers = document.querySelectorAll('[data-palette-open]');
    for (var i = 0; i < triggers.length; i++) {
      if (!triggers[i].hidden && triggers[i].getClientRects().length) return triggers[i];
    }
    return null;
  }

  // ---- The page list ------------------------------------------------------

  function localPath(value) {
    return typeof value === 'string' && /^\/(?!\/)/.test(value);
  }

  // Keep only what the palette can show. The file is ours, but a link is only
  // ever followed when it is a path on this site or an https address.
  function clean(raw) {
    var out = { items: [], search: null, other: null };
    if (!raw || typeof raw !== 'object') return out;
    if (localPath(raw.search)) out.search = raw.search;
    if (raw.other && typeof raw.other.title === 'string' && /^https:\/\//.test(raw.other.url)) {
      out.other = { title: raw.other.title, url: raw.other.url };
    }
    var items = Array.isArray(raw.items) ? raw.items : [];
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      if (!it || typeof it.t !== 'string' || !localPath(it.u)) continue;
      var tags = Array.isArray(it.g)
        ? it.g.filter(function (g) {
            return typeof g === 'string';
          })
        : [];
      out.items.push({
        title: it.t,
        url: it.u,
        kind: typeof it.k === 'string' ? it.k : 'Page',
        tags: tags,
      });
    }
    return out;
  }

  function load() {
    if (dataPromise) return dataPromise;
    dataPromise = fetch(DATA_URL, { credentials: 'same-origin', headers: { Accept: 'application/json' } })
      .then(function (response) {
        if (!response.ok) throw new Error('palette.json ' + response.status);
        return response.json();
      })
      .then(function (raw) {
        data = clean(raw);
        loadFailed = false;
      })
      .catch(function () {
        // Let the next opening try again; the actions still work meanwhile.
        dataPromise = null;
        loadFailed = true;
      });
    return dataPromise;
  }

  // ---- What can be chosen -------------------------------------------------

  function index(entry) {
    entry.folded = fold(entry.title);
    entry.haystack = entry.folded + ' ' + fold(entry.tags.join(' '));
    return entry;
  }

  function themeSelect() {
    return document.querySelector('select[data-theme-select]');
  }

  // Actions come from the page in front of the visitor: the theme choices are
  // the options of the site's own selector, and the site's own script does the
  // switching and the remembering when that selector reports a change.
  function actions(query) {
    var out = [];
    if (data && data.search) {
      out.push({
        title: query ? 'Search the site for “' + query + '”' : 'Search the site',
        url: data.search,
        kind: 'Action',
        tags: ['find'],
        pinned: Boolean(query),
        before: function () {
          try {
            if (query) sessionStorage.setItem(HANDOFF_KEY, query);
          } catch (e) {
            // Storage blocked: the search page opens empty.
          }
        },
      });
    }
    if (data && data.other) {
      out.push({
        title: 'Go to ' + data.other.title,
        url: data.other.url,
        external: true,
        kind: 'Action',
        tags: ['other site', 'switch site'],
      });
    }
    // The terminal is a separate script some pages carry; the action exists
    // only where it does.
    if (window.pfTerminal && typeof window.pfTerminal.open === 'function') {
      out.push({
        title: 'Open terminal',
        kind: 'Action',
        tags: ['terminal', 'shell', 'console', 'command line'],
        run: function () {
          window.pfTerminal.open();
        },
      });
    }
    var select = themeSelect();
    if (select) {
      Array.prototype.forEach.call(select.options, function (option) {
        if (option.value === select.value) return;
        out.push({
          title: 'Switch theme to ' + option.textContent.trim(),
          kind: 'Action',
          tags: ['theme', 'appearance', 'colour', 'color'],
          run: function () {
            select.value = option.value;
            select.dispatchEvent(new Event('change', { bubbles: true }));
          },
        });
      });
    }
    return out;
  }

  function candidates(query) {
    var acts = actions(query);
    var pinned = acts.filter(function (a) {
      return a.pinned;
    });
    var plain = acts.filter(function (a) {
      return !a.pinned;
    });
    var pages = data ? data.items : [];
    return { actions: plain.map(index), pinned: pinned, pages: pages.map(index) };
  }

  // Case-insensitive substring over title and tags. Every word must be found;
  // rows rank by whether the title starts with the query, then by where the
  // first match sits (a title match before a tag-only match), then list order.
  function search(query) {
    var pool = candidates(query);
    var folded = fold(query).trim().replace(/\s+/g, ' ');
    if (!folded) {
      // With nothing typed, offer the actions and the site's own pages.
      var pages = pool.pages.filter(function (entry) {
        return entry.kind === 'Page';
      });
      return pool.actions.concat(pages).slice(0, MAX_RESULTS);
    }
    var words = folded.split(' ');
    var ranked = [];
    pool.actions.concat(pool.pages).forEach(function (entry, order) {
      for (var w = 0; w < words.length; w++) {
        if (entry.haystack.indexOf(words[w]) < 0) return;
      }
      var inTitle = entry.folded.indexOf(folded);
      if (inTitle < 0) inTitle = entry.folded.indexOf(words[0]);
      var position = inTitle >= 0 ? inTitle : 1000 + entry.haystack.indexOf(words[0]);
      ranked.push({ entry: entry, prefix: entry.folded.indexOf(folded) === 0 ? 0 : 1, position: position, order: order });
    });
    ranked.sort(function (a, b) {
      return a.prefix - b.prefix || a.position - b.position || a.order - b.order;
    });
    var found = ranked.slice(0, MAX_RESULTS).map(function (r) {
      return r.entry;
    });
    return found.concat(pool.pinned);
  }

  // ---- The dialog ---------------------------------------------------------

  function build() {
    if (dialog && dialog.isConnected) return;
    dialog = el('dialog', 'palette');
    dialog.setAttribute('aria-label', 'Command palette');

    var panel = el('div', 'palette-panel');
    var bar = el('div', 'palette-bar');
    var label = el('label', 'palette-label', 'Jump to a page or action');
    label.htmlFor = 'palette-input';
    var close = el('button', 'palette-close', 'Close');
    close.type = 'button';
    bar.append(label, close);

    input = el('input', 'palette-input');
    input.id = 'palette-input';
    input.type = 'text';
    input.autocomplete = 'off';
    input.spellcheck = false;
    input.autofocus = true;
    input.enterKeyHint = 'go';
    input.setAttribute('role', 'combobox');
    input.setAttribute('aria-autocomplete', 'list');
    input.setAttribute('aria-controls', 'palette-list');
    input.setAttribute('aria-expanded', 'false');
    input.placeholder = 'Type a page, post or action';

    list = el('div', 'palette-list');
    list.id = 'palette-list';
    // A scrolling box is a Tab stop in some browsers; the input already owns it.
    list.tabIndex = -1;
    list.setAttribute('role', 'listbox');
    list.setAttribute('aria-label', 'Results');

    empty = el('p', 'palette-empty');
    empty.hidden = true;

    var foot = el('div', 'palette-foot');
    status = el('p', 'palette-status');
    status.setAttribute('role', 'status');
    var keys = el('p', 'palette-keys', 'Up and Down to move, Enter to open, Esc to close');
    foot.append(status, keys);

    panel.append(bar, input, list, empty, foot);
    dialog.append(panel);
    document.body.append(dialog);

    var pressedOnBackdrop = false;
    dialog.addEventListener('pointerdown', function (event) {
      pressedOnBackdrop = event.target === dialog;
    });
    dialog.addEventListener('click', function (event) {
      if (event.target === dialog && pressedOnBackdrop) dialog.close();
    });
    close.addEventListener('click', function () {
      dialog.close();
    });
    dialog.addEventListener('close', onClosed);
    // The page behind is inert, but Tab would still leave the document for the
    // browser's own controls. Keep it cycling between Close and the input, the
    // dialog's only two Tab stops, in page order.
    dialog.addEventListener('keydown', function (event) {
      if (event.key !== 'Tab') return;
      var first = close;
      var last = input;
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    });
    input.addEventListener('input', function () {
      render(input.value, true);
    });
    input.addEventListener('keydown', onInputKey);
    list.addEventListener('mousemove', function (event) {
      var row = event.target.closest && event.target.closest('[role="option"]');
      if (row) setActive(Number(row.dataset.index), false);
    });
    list.addEventListener('click', function (event) {
      var row = event.target.closest && event.target.closest('[role="option"]');
      if (row && !following) choose(Number(row.dataset.index), event);
    });
  }

  function highlight(node, text, query) {
    var folded = fold(query).trim();
    var at = folded && fold(text).length === text.length ? fold(text).indexOf(folded) : -1;
    if (at < 0) {
      node.textContent = text;
      return;
    }
    node.append(
      document.createTextNode(text.slice(0, at)),
      el('mark', 'palette-hit', text.slice(at, at + folded.length)),
      document.createTextNode(text.slice(at + folded.length)),
    );
  }

  function render(query, resetActive) {
    results = search(query);
    list.replaceChildren();
    results.forEach(function (entry, i) {
      var row;
      if (entry.url) {
        row = el('a', 'palette-row');
        row.href = entry.url;
        if (entry.external) row.rel = 'noopener';
      } else {
        row = el('div', 'palette-row');
      }
      row.id = 'palette-option-' + i;
      row.dataset.index = String(i);
      row.tabIndex = -1;
      row.setAttribute('role', 'option');
      row.setAttribute('aria-selected', 'false');
      var title = el('span', 'palette-title');
      highlight(title, entry.title, entry.pinned ? '' : query);
      row.append(title, el('span', 'palette-kind', entry.kind));
      list.append(row);
    });
    list.hidden = results.length === 0;
    input.setAttribute('aria-expanded', results.length ? 'true' : 'false');

    var message = '';
    if (!results.length) {
      message = loadFailed
        ? 'The page list could not load. Try again in a moment.'
        : data
          ? 'Nothing matches “' + query.trim() + '”. Try a title, a tag or a topic.'
          : 'Loading the page list';
    }
    empty.textContent = message;
    empty.hidden = !message;
    status.textContent = results.length
      ? results.length + (results.length === 1 ? ' result' : ' results')
      : data
        ? 'No results'
        : '';
    setActive(resetActive || active >= results.length ? 0 : active, true);
  }

  function setActive(next, scroll) {
    var rows = list.children;
    if (!rows.length) {
      active = -1;
      input.removeAttribute('aria-activedescendant');
      return;
    }
    if (active >= 0 && rows[active]) rows[active].setAttribute('aria-selected', 'false');
    active = (next + rows.length) % rows.length;
    rows[active].setAttribute('aria-selected', 'true');
    input.setAttribute('aria-activedescendant', rows[active].id);
    if (scroll) rows[active].scrollIntoView({ block: 'nearest' });
  }

  function onInputKey(event) {
    if (event.isComposing) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (results.length) setActive(active + (event.key === 'ArrowDown' ? 1 : -1), true);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (active >= 0) choose(active, event);
    }
  }

  function choose(position, event) {
    var entry = results[position];
    if (!entry) return;
    var row = list.children[position];
    if (entry.before) entry.before();
    if (entry.run) {
      event.preventDefault();
      dialog.close();
      entry.run();
      return;
    }
    // A link is followed by its own click, so the site's router handles it like
    // any other internal link, and Ctrl/Cmd/Shift keep their usual meaning. The
    // palette closes first and does not hand focus back: the page is leaving.
    skipRestore = !(event.ctrlKey || event.metaKey || event.shiftKey);
    if (event.type === 'click') {
      dialog.close();
      return;
    }
    event.preventDefault();
    dialog.close();
    following = true;
    row.dispatchEvent(
      new MouseEvent('click', {
        bubbles: true,
        cancelable: true,
        ctrlKey: event.ctrlKey,
        metaKey: event.metaKey,
        shiftKey: event.shiftKey,
      }),
    );
    following = false;
  }

  // Focus goes back to what had it before the palette opened, or to the visible
  // trigger when the palette was opened from the page body.
  function onClosed(event) {
    // The close event is queued: if the palette was opened again before it
    // arrived, it belongs to the earlier opening and focus is already placed.
    if (event.currentTarget !== dialog || dialog.open) return;
    var returnTo = opener;
    var leaving = skipRestore;
    opener = null;
    skipRestore = false;
    if (leaving) return;
    // Native close may have restored focus and the visitor may already have
    // moved to another control by the time this queued event runs.
    var active = document.activeElement;
    if (active && active !== document.body && active !== document.documentElement && !dialog.contains(active)) return;
    if (returnTo && returnTo.isConnected && typeof returnTo.focus === 'function') {
      returnTo.focus();
    } else {
      var trigger = visibleTrigger();
      if (trigger) trigger.focus();
    }
  }

  function open() {
    build();
    if (dialog.open) return;
    var from = document.activeElement;
    opener = from && from !== document.body && from !== document.documentElement ? from : null;
    skipRestore = false;
    input.value = '';
    dialog.showModal();
    render('', true);
    input.focus();
    load().then(function () {
      if (dialog.open) render(input.value, false);
    });
  }

  function toggle() {
    build();
    if (dialog.open) dialog.close();
    else open();
  }

  // ---- Keyboard entry -----------------------------------------------------

  var NON_TEXT_INPUTS = /^(button|checkbox|radio|submit|reset|range|file|image|color)$/;

  function inTextField(node) {
    if (!(node instanceof HTMLElement)) return false;
    if (node.isContentEditable) return true;
    if (node.closest('[role="textbox"], [role="searchbox"], [role="combobox"]')) return true;
    if (node instanceof HTMLTextAreaElement || node instanceof HTMLSelectElement) return true;
    return node instanceof HTMLInputElement && !NON_TEXT_INPUTS.test(node.type);
  }

  document.addEventListener('keydown', function (event) {
    if (event.defaultPrevented || event.isComposing) return;
    var key = event.key;
    if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && key && key.toLowerCase() === 'k') {
      event.preventDefault();
      toggle();
    } else if (key === '/' && !event.ctrlKey && !event.metaKey && !event.altKey) {
      if (inTextField(document.activeElement) || (dialog && dialog.open)) return;
      event.preventDefault();
      open();
    }
  });

  document.addEventListener('click', function (event) {
    var trigger = event.target.closest && event.target.closest('[data-palette-open]');
    if (!trigger) return;
    event.preventDefault();
    open();
  });

  // Warm the page list when the trigger is about to be used.
  ['pointerenter', 'focusin'].forEach(function (name) {
    document.addEventListener(name, function (event) {
      if (event.target.closest && event.target.closest('[data-palette-open]')) load();
    });
  });

  // The router is about to replace the page, dialog included (the back button
  // can do this while the palette is open): close it cleanly first.
  document.addEventListener('astro:before-swap', function () {
    if (dialog && dialog.open) {
      skipRestore = true;
      dialog.close();
    }
  });

  reveal();
  document.addEventListener('astro:page-load', reveal);
  document.addEventListener('astro:after-swap', reveal);
})();
