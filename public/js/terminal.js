// A small hidden terminal. Press ` (or ~) when focus is not in a text field, or
// choose "Open terminal" in the command palette. It is a native <dialog>
// opened with showModal(), so the page behind it is inert and Tab stays inside.
// Esc or `exit` closes it and focus goes back to where it was.
//
// Everything it knows comes from /terminal.json (built with the site) and the
// page's own theme selector; nothing is live, and nothing is built from strings
// that become code or markup. The site's CSP allows only same-origin scripts
// and connections, and this file needs nothing more. Without script, nothing of
// it is rendered: the dialog is created on first use.
(function () {
  if (window.pfTerminal) return;

  var DATA_URL = '/terminal.json';
  var PROMPT = 'visitor@probablyfine:~$';
  var LATEST = 10;
  // The rack drawing is this many columns wide inside its frame, which keeps the
  // whole frame on a phone screen in the terminal's monospace face.
  var RACK_INNER = 34;
  var RACK_UNITS = 24;
  var RACK_TEXT = 60;
  var COMMANDS = ['cat', 'clear', 'exit', 'help', 'history', 'ls', 'open', 'rack', 'theme', 'uptime', 'whoami'];
  var HELP = [
    ['help', 'list the commands'],
    ['ls [posts]', 'list the sections, or the latest posts'],
    ['open <slug|number|section>', 'go to a post or section'],
    ['cat now', 'what is on the Now page'],
    ['uptime', 'the lab in three numbers'],
    ['rack', 'the rack, front view'],
    ['whoami', 'who is asking'],
    ['theme [name]', 'list or switch themes'],
    ['history', 'commands typed this visit'],
    ['clear', 'empty the screen'],
    ['exit', 'close the terminal (Esc works too)'],
  ];

  var dialog = null;
  var log = null;
  var input = null;
  var opener = null;
  var skipRestore = false;
  var data = null;
  var dataPromise = null;
  var past = [];
  var cursor = 0;
  var draft = '';

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  // ---- The data -----------------------------------------------------------

  function localPath(value) {
    return typeof value === 'string' && /^\/(?!\/)/.test(value);
  }

  function text(value) {
    return typeof value === 'string' ? value : '';
  }

  // Keep only what the commands can show; a link is only followed when it is a
  // path on this site.
  function clean(raw) {
    var out = { sections: [], posts: [], now: [], rack: [], rackNote: '', facts: {} };
    if (!raw || typeof raw !== 'object') return out;
    (Array.isArray(raw.sections) ? raw.sections : []).forEach(function (s) {
      if (s && typeof s.name === 'string' && localPath(s.path)) out.sections.push({ name: s.name, path: s.path });
    });
    (Array.isArray(raw.posts) ? raw.posts : []).forEach(function (p) {
      if (p && typeof p.slug === 'string' && /^[\w-]+$/.test(p.slug)) {
        out.posts.push({ slug: p.slug, title: text(p.title), date: text(p.date) });
      }
    });
    (Array.isArray(raw.now) ? raw.now : []).forEach(function (n) {
      if (n) out.now.push({ label: text(n.label), heading: text(n.heading) });
    });
    (Array.isArray(raw.rack) ? raw.rack : []).slice(0, RACK_UNITS).forEach(function (u) {
      if (u && u.kind === 'blank') out.rack.push({ kind: 'blank' });
      else if (u && u.kind === 'unit' && typeof u.name === 'string' && u.name) {
        out.rack.push({
          kind: 'unit',
          name: u.name.slice(0, RACK_TEXT),
          role: text(u.role).slice(0, RACK_TEXT),
          specs: (Array.isArray(u.specs) ? u.specs : [])
            .filter(function (spec) {
              return typeof spec === 'string' && spec;
            })
            .slice(0, 6)
            .map(function (spec) {
              return spec.slice(0, RACK_TEXT);
            }),
        });
      }
    });
    out.rackNote = text(raw.rackNote).slice(0, RACK_TEXT);
    ['nodes', 'apps', 'tib'].forEach(function (key) {
      var f = raw.facts && raw.facts[key];
      if (f && typeof f.value === 'number') out.facts[key] = { value: f.value, verified: text(f.verified) };
    });
    return out;
  }

  function load() {
    if (data) return Promise.resolve(data);
    if (dataPromise) return dataPromise;
    dataPromise = fetch(DATA_URL, { credentials: 'same-origin', headers: { Accept: 'application/json' } })
      .then(function (response) {
        if (!response.ok) throw new Error('terminal.json ' + response.status);
        return response.json();
      })
      .then(function (raw) {
        data = clean(raw);
        return data;
      })
      .catch(function () {
        dataPromise = null;
        return null;
      });
    return dataPromise;
  }

  // ---- Output -------------------------------------------------------------

  function line(content, className) {
    var row = el('div', 'terminal-line' + (className ? ' ' + className : ''));
    if (typeof content === 'string') row.textContent = content;
    else row.append.apply(row, content);
    log.append(row);
    log.scrollTop = log.scrollHeight;
    return row;
  }

  function fail(message) {
    line(message, 'terminal-error');
  }

  function link(label, path) {
    var a = el('a', 'terminal-link', label);
    a.href = path;
    return a;
  }

  function cell(value, className) {
    return el('span', className, value);
  }

  // ---- Navigation and theme -----------------------------------------------

  // The link is followed by its own click, so the site's router handles it like
  // any other internal link. The terminal closes first and does not hand focus
  // back: the page is leaving.
  function go(path) {
    skipRestore = true;
    dialog.close();
    var a = el('a');
    a.href = path;
    document.body.append(a);
    a.click();
    a.remove();
  }

  function themeSelect() {
    return document.querySelector('select[data-theme-select]');
  }

  function themeNames(select) {
    return Array.prototype.map.call(select.options, function (option) {
      return { value: option.value, name: option.textContent.trim() };
    });
  }

  function findPost(word) {
    var posts = data.posts;
    if (/^\d+$/.test(word)) return posts.slice(0, LATEST)[Number(word) - 1] || null;
    var exact = posts.filter(function (p) {
      return p.slug === word;
    });
    if (exact.length) return exact[0];
    var prefix = posts.filter(function (p) {
      return p.slug.indexOf(word) === 0;
    });
    return prefix.length === 1 ? prefix[0] : null;
  }

  // ---- The rack drawing ---------------------------------------------------

  // Break a string at spaces into lines of at most `width` characters; a word
  // longer than that is cut, so no line can push the frame out of shape.
  function wrap(value, width) {
    var lines = [];
    var current = '';
    value.split(' ').forEach(function (word) {
      while (word.length > width) {
        if (current) lines.push(current);
        lines.push(word.slice(0, width));
        current = '';
        word = word.slice(width);
      }
      if (current && current.length + 1 + word.length > width) {
        lines.push(current);
        current = word;
      } else {
        current = current ? current + ' ' + word : word;
      }
    });
    if (current) lines.push(current);
    return lines;
  }

  function framed(content) {
    return '│ ' + content + ' '.repeat(RACK_INNER - 2 - content.length) + ' │';
  }

  // The front view as lines of text: one box, a rule between units, a shaded
  // blanking panel where a unit is not. Each unit shows its role and specs.
  function rackLines(units) {
    var rule = '─'.repeat(RACK_INNER);
    var label = ' blanking panel ';
    var shade = '░'.repeat((RACK_INNER - label.length) / 2);
    var out = ['┌' + rule + '┐'];
    units.forEach(function (u, i) {
      if (i) out.push('├' + rule + '┤');
      if (u.kind === 'blank') {
        out.push('│' + shade + label + shade + '│');
        return;
      }
      wrap(u.role ? u.name + ' · ' + u.role : u.name, RACK_INNER - 2).forEach(function (row) {
        out.push(framed(row));
      });
      u.specs.forEach(function (spec) {
        wrap(spec, RACK_INNER - 4).forEach(function (row) {
          out.push(framed('  ' + row));
        });
      });
    });
    out.push('└' + rule + '┘');
    return out;
  }

  // The drawing is box characters, which a screen reader would read one by one;
  // it is announced as a picture with the units spelled out instead.
  function rackSummary(units) {
    return (
      'Front view of the rack, top to bottom: ' +
      units
        .map(function (u) {
          if (u.kind === 'blank') return 'blanking panel';
          return [u.name + (u.role ? ', ' + u.role : '')].concat(u.specs).join(', ');
        })
        .join('; ')
    );
  }

  // ---- Commands -----------------------------------------------------------

  var run = {
    help: function () {
      HELP.forEach(function (row) {
        line([cell(row[0], 'terminal-cmd'), cell(row[1], 'terminal-dim')], 'terminal-pair');
      });
    },
    ls: function (args) {
      if (args[0] === 'posts') {
        data.posts.slice(0, LATEST).forEach(function (post, i) {
          line(
            [cell(String(i + 1), 'terminal-dim'), cell(post.date, 'terminal-dim'), link(post.title, '/blog/' + post.slug)],
            'terminal-post',
          );
        });
      } else if (args.length) {
        fail('ls: ' + args[0] + ': no such section. Try ls or ls posts.');
      } else {
        line(
          data.sections
            .map(function (s) {
              return s.name;
            })
            .join('  '),
        );
      }
    },
    open: function (args) {
      if (!args[0]) return fail('open: give a post slug, a number from ls posts, or a section.');
      var word = args[0].toLowerCase();
      var section = data.sections.filter(function (s) {
        return s.name === word;
      })[0];
      var post = section ? null : findPost(word);
      if (section) go(section.path);
      else if (post) go('/blog/' + post.slug);
      else fail('open: ' + args[0] + ': not found. Try ls posts.');
    },
    cat: function (args) {
      if (args[0] !== 'now') return fail('cat: only "cat now" is available.');
      data.now.forEach(function (item) {
        line([cell(item.label, 'terminal-cmd'), cell(item.heading)], 'terminal-now');
      });
    },
    uptime: function () {
      var f = data.facts;
      if (!f.nodes || !f.apps || !f.tib) return fail('uptime: no figures available.');
      line('up, as last checked:');
      line(f.nodes.value + ' Talos nodes (' + f.nodes.verified + ')');
      line(f.apps.value + ' Argo apps (' + f.apps.verified + ')');
      line(f.tib.value + ' TiB of Ceph, raw (' + f.tib.verified + ')');
      line('Dates are when each figure was checked; nothing here is live.', 'terminal-dim');
    },
    rack: function () {
      if (!data.rack.length) return fail('rack: no rack data available.');
      var drawing = line(rackLines(data.rack).join('\n'), 'terminal-pre terminal-rack');
      drawing.setAttribute('role', 'img');
      drawing.setAttribute('aria-label', rackSummary(data.rack));
      if (data.rackNote) line(data.rackNote);
      var f = data.facts;
      var figures = [];
      if (f.nodes) figures.push(f.nodes.value + ' Talos nodes (' + f.nodes.verified + ')');
      if (f.apps) figures.push(f.apps.value + ' Argo apps (' + f.apps.verified + ')');
      if (f.tib) figures.push(f.tib.value + ' TiB of Ceph, raw (' + f.tib.verified + ')');
      if (figures.length) line(figures.join(' · '));
      line('A stylised front view, in no real order. Dates are when each figure was checked; nothing here is live.', 'terminal-dim');
    },
    whoami: function () {
      line('a visitor');
    },
    theme: function (args) {
      var select = themeSelect();
      if (!select) return fail('theme: this page has no theme selector.');
      var names = themeNames(select);
      if (!args[0]) {
        line(
          names
            .map(function (n) {
              return (n.value === select.value ? '* ' : '  ') + n.name;
            })
            .join('\n'),
          'terminal-pre',
        );
        return;
      }
      var want = args[0].toLowerCase();
      var match = names.filter(function (n) {
        return n.value === want || n.name.toLowerCase() === want;
      })[0];
      if (!match) return fail('theme: ' + args[0] + ': unknown. Try theme to list them.');
      select.value = match.value;
      select.dispatchEvent(new Event('change', { bubbles: true }));
      line('theme: ' + match.name);
    },
    history: function () {
      past.forEach(function (command, i) {
        line(String(i + 1).padStart(3) + '  ' + command);
      });
    },
    clear: function () {
      log.replaceChildren();
    },
    exit: function () {
      dialog.close();
    },
  };

  function execute(raw) {
    var command = raw.trim();
    if (!command) return;
    if (past[past.length - 1] !== command) past.push(command);
    line([cell(PROMPT, 'terminal-prompt-echo'), cell(command)], 'terminal-echo');
    var words = command.split(/\s+/);
    var name = words[0].toLowerCase();
    if (!Object.prototype.hasOwnProperty.call(run, name)) {
      return fail('command not found: ' + words[0] + ' — try help');
    }
    // help, clear, exit, history and whoami need no data; the rest wait for it.
    if (name === 'help' || name === 'clear' || name === 'exit' || name === 'history' || name === 'whoami' || name === 'theme') {
      return run[name](words.slice(1));
    }
    return load().then(function (loaded) {
      if (!loaded) return fail('the terminal data could not load. Try again in a moment.');
      run[name](words.slice(1));
    });
  }

  // ---- Completion ---------------------------------------------------------

  function commonPrefix(words) {
    var prefix = words[0];
    words.forEach(function (w) {
      while (w.indexOf(prefix) !== 0) prefix = prefix.slice(0, -1);
    });
    return prefix;
  }

  function complete() {
    var value = input.value;
    var parts = value.split(/\s+/);
    var last = parts[parts.length - 1];
    var pool;
    if (parts.length === 1) pool = COMMANDS;
    else if (parts[0] === 'ls') pool = ['posts'];
    else if (parts[0] === 'cat') pool = ['now'];
    else if (parts[0] === 'theme') {
      var select = themeSelect();
      pool = select ? themeNames(select).map(function (n) { return n.value; }) : [];
    } else if (parts[0] === 'open') {
      if (!data) {
        load();
        return;
      }
      pool = data.sections
        .map(function (s) {
          return s.name;
        })
        .concat(
          data.posts.map(function (p) {
            return p.slug;
          }),
        );
    } else return;
    var hits = pool.filter(function (word) {
      return word.indexOf(last.toLowerCase()) === 0;
    });
    if (!hits.length) return;
    var done = commonPrefix(hits);
    var head = parts.slice(0, -1).concat(hits.length === 1 ? done + ' ' : done).join(' ');
    if (hits.length === 1 || done.length > last.length) {
      input.value = head;
    } else {
      line(hits.slice(0, 20).join('  '), 'terminal-dim');
    }
  }

  // ---- The dialog ---------------------------------------------------------

  function recall(step) {
    var next = cursor + step;
    if (next < 0 || next > past.length) return;
    if (cursor === past.length) draft = input.value;
    cursor = next;
    input.value = cursor === past.length ? draft : past[cursor];
  }

  function onKey(event) {
    if (event.isComposing) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      var value = input.value;
      input.value = '';
      draft = '';
      execute(value);
      cursor = past.length;
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      recall(-1);
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      recall(1);
    } else if (event.key === 'Tab' && !event.shiftKey) {
      event.preventDefault();
      complete();
    }
  }

  function build() {
    if (dialog && dialog.isConnected) return;
    dialog = el('dialog', 'terminal');
    dialog.setAttribute('aria-label', 'Terminal');

    var panel = el('div', 'term terminal-panel');
    var bar = el('div', 'term-bar');
    var title = el('span');
    title.append(el('b', '', 'visitor@probablyfine'), document.createTextNode(': ~'));
    var close = el('button', 'terminal-close', 'Close');
    close.type = 'button';
    bar.append(title, close);

    var body = el('div', 'terminal-body');
    log = el('div', 'terminal-log');
    log.setAttribute('role', 'log');
    log.setAttribute('aria-live', 'polite');
    log.setAttribute('aria-label', 'Terminal output');
    // A scrolling box is a Tab stop in some browsers; the input already owns it.
    log.tabIndex = -1;

    var form = el('label', 'terminal-input-row');
    form.htmlFor = 'terminal-input';
    var prompt = el('span', 'terminal-prompt', PROMPT);
    input = el('input', 'terminal-input');
    input.id = 'terminal-input';
    input.type = 'text';
    input.autocomplete = 'off';
    input.autocapitalize = 'none';
    input.spellcheck = false;
    input.enterKeyHint = 'go';
    input.setAttribute('aria-label', 'Command');
    form.append(prompt, input);

    body.append(log, form);
    panel.append(bar, body);
    dialog.append(panel);
    document.body.append(dialog);

    var pressedOnBackdrop = false;
    dialog.addEventListener('pointerdown', function (event) {
      pressedOnBackdrop = event.target === dialog;
    });
    dialog.addEventListener('click', function (event) {
      if (event.target === dialog && pressedOnBackdrop) dialog.close();
      // A tap on the log or the bar keeps the keyboard where it belongs, unless
      // the visitor is selecting text or following a link.
      else if (event.target.closest && event.target.closest('.terminal-log') && !event.target.closest('a')) {
        if (!String(window.getSelection())) input.focus();
      }
    });
    close.addEventListener('click', function () {
      dialog.close();
    });
    dialog.addEventListener('close', onClosed);
    // Keep Tab cycling between the Close button and the input, the dialog's two
    // stops, and the links in the log between them in page order.
    dialog.addEventListener('keydown', function (event) {
      if (event.key !== 'Tab' || event.defaultPrevented) return;
      var stops = Array.prototype.slice.call(dialog.querySelectorAll('button, a[href], input'));
      var first = stops[0];
      var last = stops[stops.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    });
    input.addEventListener('keydown', onKey);
  }

  function onClosed(event) {
    // The close event is queued: if the terminal was opened again before it
    // arrived, it belongs to the earlier opening and focus is already placed.
    if (event.currentTarget !== dialog || dialog.open) return;
    var returnTo = opener;
    var leaving = skipRestore;
    opener = null;
    skipRestore = false;
    if (leaving) return;
    // Native dialog close may already have restored focus, and a visitor may
    // have moved it again before this queued event runs. Only fill a gap.
    var active = document.activeElement;
    if (active && active !== document.body && active !== document.documentElement && !dialog.contains(active)) return;
    var target = returnTo && returnTo.isConnected ? returnTo : document.getElementById('main-content');
    if (target && typeof target.focus === 'function') target.focus();
  }

  function open() {
    build();
    if (dialog.open) return;
    var from = document.activeElement;
    opener = from && from !== document.body && from !== document.documentElement ? from : null;
    skipRestore = false;
    dialog.showModal();
    if (!log.children.length) line('probablyfine.dev terminal. Type help for commands.', 'terminal-dim');
    input.focus();
    load();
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
    if (event.key !== '`' && event.key !== '~') return;
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (inTextField(document.activeElement) || document.querySelector('dialog[open]')) return;
    event.preventDefault();
    open();
  });

  // The router is about to replace the page, dialog included (the back button
  // can do this while the terminal is open): close it cleanly first.
  document.addEventListener('astro:before-swap', function () {
    if (dialog && dialog.open) {
      skipRestore = true;
      dialog.close();
    }
  });

  window.pfTerminal = { open: open };
})();
