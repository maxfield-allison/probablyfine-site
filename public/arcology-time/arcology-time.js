/*
 * Arcology Time 0.3.1, implements contract revision d4 (approved 2026-12-07). The occasion list is Max's 15 picks
 * (OCCASIONS.md beside the contract, section 9); 0.3.0 replaced the 0.2.0 proposal, so its ids changed.
 *
 * One classic script for a blocking <script src> in <head> under `script-src 'self'`.
 * No eval, no inline script, no dependencies. In a browser it applies the theme to
 * <html> before first paint; under Node it only exports the API (no DOM is touched).
 *
 * API (globalThis.ArcologyTime, and module.exports where it exists):
 *   Constants   LATITUDE, LONGITUDE, TIME_ZONE, STORAGE_KEY, MOTION_KEY, THEMES,
 *               DAY_MIN, TWILIGHT_MIN, DARK_MIN
 *   Pure        sunElevation(date, lat, lon) -> degrees; phaseFor(elevation);
 *               normalizeSaved(value) -> theme | null; occasionFor(date) -> name | null;
 *               solarEvent(year, event) -> Date (event: march|june|september|december);
 *               seasonFor(date); resolve({saved, systemDark, forcedColors, occasionMode,
 *               now, lat, lon}); fjordClock(now); autoLabel(result, now)
 *   Browser     readSaved(); apply(root, now); choose(themeOrAuto); mountPicker(select);
 *               mountMotionToggle(button); setClock(fn); start()
 * A site opts out of occasion mode with data-occasion-mode="off" on <html>: occasions then
 * only set data-occasion. Event: `arcologytime:change` on document, detail = resolve() result.
 */
(function (global) {
  'use strict';

  var LATITUDE = 61.20;
  var LONGITUDE = 7.10;
  var TIME_ZONE = 'Europe/Oslo';
  var STORAGE_KEY = 'arcology-theme';
  var MOTION_KEY = 'arcology-motion';
  var THEMES = ['light', 'twilight', 'dark', 'oled', 'whimsical'];
  var DAY_MIN = -0.833; // sunrise/sunset: solar radius plus refraction
  var TWILIGHT_MIN = -6;
  var DARK_MIN = -18;
  var TICK_MS = 60000;
  var SUN_FADE_MS = 1500;
  var CHOICE_FADE_MS = 200;
  var LABELS = { auto: 'Auto', light: 'Light', twilight: 'Twilight', dark: 'Dark', oled: 'OLED', whimsical: 'Whimsical' };
  var BY_SUN = { day: 'light', twilight: 'twilight', dark: 'dark', night: 'oled' };
  var BY_SYSTEM = { day: 'dark', twilight: 'twilight', dark: 'dark', night: 'oled' };
  var WHIMSY = { day: 'day', twilight: 'twilight', dark: 'dark', night: 'night' };
  var OCCASION_NAMES = {
    'new-year': 'New Year', midsummer: 'Midsummer', halloween: 'Halloween',
    'spring-equinox': 'Spring Equinox', 'summer-solstice': 'Summer Solstice',
    'autumn-equinox': 'Autumn Equinox', 'winter-solstice': 'Winter Solstice',
    'first-winter': 'First Day of Winter', 'first-spring': 'First Day of Spring',
    'first-summer': 'First Day of Summer', 'first-autumn': 'First Day of Autumn',
    'pi-day': 'Pi Day', 'star-wars-day': 'Star Wars Day', 'pirate-day': 'Pirate Day', 'earth-day': 'Earth Day'
  };
  var SEASON_BY_MONTH = [null, 'winter', 'winter', 'winter', 'spring', 'spring', 'summer', 'summer', 'summer',
    'autumn', 'autumn', 'autumn', 'winter'];

  // ---- Pure functions -------------------------------------------------------

  function rad(deg) { return deg * Math.PI / 180; }
  function deg(radians) { return radians * 180 / Math.PI; }

  // Sun's geometric height in degrees (NOAA low-precision algorithm, error ~0.01 degrees).
  function sunElevation(date, lat, lon) {
    var jd = date.getTime() / 86400000 + 2440587.5;
    var t = (jd - 2451545) / 36525;
    var meanLong = 280.46646 + t * (36000.76983 + 0.0003032 * t);
    var anomaly = rad(357.52911 + t * (35999.05029 - 0.0001537 * t));
    var center = Math.sin(anomaly) * (1.914602 - t * (0.004817 + 0.000014 * t)) +
      Math.sin(2 * anomaly) * (0.019993 - 0.000101 * t) + Math.sin(3 * anomaly) * 0.000289;
    var omega = rad(125.04 - 1934.136 * t);
    var eclipticLong = rad(meanLong + center - 0.00569 - 0.00478 * Math.sin(omega));
    var obliquity = rad(23 + (26 + (21.448 - t * (46.815 + t * (0.00059 - t * 0.001813))) / 60) / 60 +
      0.00256 * Math.cos(omega));
    var declination = Math.asin(Math.sin(obliquity) * Math.sin(eclipticLong));
    var rightAscension = Math.atan2(Math.cos(obliquity) * Math.sin(eclipticLong), Math.cos(eclipticLong));
    var gmst = 280.46061837 + 360.98564736629 * (jd - 2451545) + 0.000387933 * t * t;
    var hourAngle = rad(gmst + lon) - rightAscension;
    var sinElevation = Math.sin(rad(lat)) * Math.sin(declination) +
      Math.cos(rad(lat)) * Math.cos(declination) * Math.cos(hourAngle);
    return deg(Math.asin(sinElevation));
  }

  // A boundary value belongs to the brighter phase.
  function phaseFor(elevation) {
    if (elevation >= DAY_MIN) return 'day';
    if (elevation >= TWILIGHT_MIN) return 'twilight';
    if (elevation >= DARK_MIN) return 'dark';
    return 'night';
  }

  function normalizeSaved(value) {
    return typeof value === 'string' && THEMES.indexOf(value) !== -1 ? value : null;
  }

  // The fjord's calendar date: occasions and seasons are dated in Europe/Oslo.
  function osloDate(date) {
    var parts = {};
    new Intl.DateTimeFormat('en-GB', { timeZone: TIME_ZONE, year: 'numeric', month: 'numeric', day: 'numeric' })
      .formatToParts(date).forEach(function (part) { parts[part.type] = Number(part.value); });
    return { year: parts.year, month: parts.month, day: parts.day };
  }

  // Equinox and solstice instants: Jean Meeus, Astronomical Algorithms, 2nd ed., chapter 27.
  // Step 1, the mean instant (Table 27.b, valid for years 1000 to 3000), as a Julian Ephemeris Day.
  // Each row is the polynomial in y = (year - 2000) / 1000, constant term first.
  var MEAN_EVENT = {
    march: [2451623.80984, 365242.37404, 0.05169, -0.00411, -0.00057],
    june: [2451716.56767, 365241.62603, 0.00325, 0.00888, -0.00030],
    september: [2451810.21715, 365242.01767, -0.11575, 0.00337, 0.00078],
    december: [2451900.05952, 365242.74049, -0.06223, -0.00823, 0.00032]
  };
  // Step 2, the 24 periodic terms of Table 27.c: amplitude A, angle B (degrees) and rate C
  // (degrees per Julian century), summed as A * cos(B + C * T).
  var PERIODIC = [
    [485, 324.96, 1934.136], [203, 337.23, 32964.467], [199, 342.08, 20.186], [182, 27.85, 445267.112],
    [156, 73.14, 45036.886], [136, 171.52, 22518.443], [77, 222.54, 65928.934], [74, 296.72, 3034.906],
    [70, 243.58, 9037.513], [58, 119.81, 33718.147], [52, 297.17, 150.678], [50, 21.02, 2281.226],
    [45, 247.54, 29929.562], [44, 325.15, 31555.956], [29, 60.93, 4443.417], [18, 155.12, 67555.328],
    [17, 288.79, 4562.452], [16, 198.04, 62894.029], [14, 199.76, 31436.921], [12, 95.39, 14577.848],
    [12, 287.11, 31931.756], [12, 320.81, 34777.259], [9, 227.73, 1222.114], [8, 15.45, 16859.074]
  ];
  var solarEvents = {}; // year + event -> Date, since occasionFor asks for the same year all day long

  // Terrestrial Time runs ahead of UT by delta-T seconds; this is the Espenak and Meeus fit for 2005 to 2050
  // (69 s in 2026), good to a few seconds there and far inside the 15 minutes the tests allow beyond it.
  function deltaTSeconds(year) {
    var t = year - 2000;
    return 62.92 + 0.32217 * t + 0.005589 * t * t;
  }

  // The instant (a Date, UTC) at which the sun reaches the equinox or solstice of that year.
  function solarEvent(year, event) {
    var key = year + event;
    if (solarEvents[key]) return solarEvents[key];
    var c = MEAN_EVENT[event];
    var y = (year - 2000) / 1000;
    var jdeMean = c[0] + y * (c[1] + y * (c[2] + y * (c[3] + y * c[4])));
    var t = (jdeMean - 2451545) / 36525;
    var w = rad(35999.373 * t - 2.47);
    var lambda = 1 + 0.0334 * Math.cos(w) + 0.0007 * Math.cos(2 * w);
    var sum = 0;
    PERIODIC.forEach(function (term) { sum += term[0] * Math.cos(rad(term[1] + term[2] * t)); });
    var jde = jdeMean + 0.00001 * sum / lambda;
    var ms = (jde - 2440587.5) * 86400000 - deltaTSeconds(year) * 1000;
    solarEvents[key] = new Date(Math.round(ms));
    return solarEvents[key];
  }

  // True when the Oslo calendar day (month, day) of `year` is the day on which `event` falls in Oslo time.
  function isSolarEventDay(o, event) {
    var at = osloDate(solarEvent(o.year, event));
    return at.month === o.month && at.day === o.day;
  }

  // Contract section 9 and OCCASIONS.md: the occasion name for the fjord's calendar date, or null.
  // No two occasions share a day (the tests walk 2024 to 2035), so the order below decides nothing.
  function occasionFor(date) {
    var o = osloDate(date);
    var m = o.month;
    var d = o.day;
    if ((m === 12 && d === 31) || (m === 1 && d === 1)) return 'new-year';
    if (m === 6 && (d === 23 || d === 24)) return 'midsummer';
    if (m === 10 && d >= 25) return 'halloween';
    if (m === 12 && d === 1) return 'first-winter';
    if (m === 4 && d === 1) return 'first-spring';
    if (m === 6 && d === 1) return 'first-summer';
    if (m === 9 && d === 1) return 'first-autumn';
    if (m === 3 && d === 14) return 'pi-day';
    if (m === 5 && d === 4) return 'star-wars-day';
    if (m === 9 && d === 19) return 'pirate-day';
    if (m === 4 && d === 22) return 'earth-day';
    if (m === 3 && isSolarEventDay(o, 'march')) return 'spring-equinox';
    if (m === 6 && isSolarEventDay(o, 'june')) return 'summer-solstice';
    if (m === 9 && isSolarEventDay(o, 'september')) return 'autumn-equinox';
    if (m === 12 && isSolarEventDay(o, 'december')) return 'winter-solstice';
    return null;
  }

  function seasonFor(date) {
    return SEASON_BY_MONTH[osloDate(date).month];
  }

  // Contract section 2: saved choice, then an occasion, then a dark device, then the sun.
  function resolve(input) {
    var lat = input.lat === undefined ? LATITUDE : input.lat;
    var lon = input.lon === undefined ? LONGITUDE : input.lon;
    var phase = phaseFor(sunElevation(input.now, lat, lon));
    var saved = normalizeSaved(input.saved);
    var occasion = occasionFor(input.now);
    var theme;
    var source;
    if (saved) {
      theme = saved;
      source = 'saved';
    } else if (occasion && input.occasionMode !== false) {
      theme = 'whimsical';
      source = 'occasion';
    } else if (input.systemDark) {
      theme = BY_SYSTEM[phase];
      source = 'system';
    } else {
      theme = BY_SUN[phase];
      source = 'sun';
    }
    var whimsy = theme === 'whimsical' ? WHIMSY[phase] : null;
    var light = theme === 'light' || (theme === 'whimsical' && whimsy === 'day');
    return {
      theme: theme, phase: phase, source: source, whimsy: whimsy, occasion: occasion, season: seasonFor(input.now),
      colorScheme: light ? 'light' : 'dark', forcedColors: Boolean(input.forcedColors)
    };
  }

  function fjordClock(now) {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: TIME_ZONE, hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
    }).format(now);
  }

  function autoLabel(result, now) {
    if (result.source === 'occasion') return 'Auto: Whimsical for ' + OCCASION_NAMES[result.occasion];
    return 'Auto: ' + LABELS[result.theme] + ' at the fjord, ' + fjordClock(now);
  }

  // ---- Browser side ---------------------------------------------------------
  // Everything below looks globals up when called, so Node can load the file without a DOM.

  var state = {
    clock: function () { return new Date(); },
    memory: undefined, // a choice kept for this visit when storage is blocked; null means Auto
    last: null,        // key of the last applied result, to dispatch only on change
    fadeTimer: null,
    started: false,
    pickers: new Set(),
    pickerObserver: null,
    pickerPruneTimer: null
  };

  function matches(query) {
    return typeof global.matchMedia === 'function' && Boolean(global.matchMedia(query).matches);
  }

  function readSaved() {
    if (state.memory !== undefined) return state.memory;
    try {
      var raw = global.localStorage.getItem(STORAGE_KEY);
      if (raw === null) return null;
      var saved = normalizeSaved(raw);
      if (!saved) global.localStorage.removeItem(STORAGE_KEY);
      return saved;
    } catch (storageBlocked) {
      return null; // blocked storage behaves as Auto
    }
  }

  function motionStopped(root) {
    return matches('(prefers-reduced-motion: reduce)') || root.getAttribute('data-motion') === 'paused';
  }

  function syncThemeColor(root) {
    var meta = global.document.querySelector('meta[name="theme-color"]');
    var canvas = typeof global.getComputedStyle === 'function' &&
      global.getComputedStyle(root).getPropertyValue('--at-canvas').trim();
    if (meta && canvas) meta.setAttribute('content', canvas);
  }

  function markTransition(root, cause) {
    root.setAttribute('data-theme-transition', cause);
    global.clearTimeout(state.fadeTimer);
    state.fadeTimer = global.setTimeout(function () {
      root.removeAttribute('data-theme-transition');
    }, cause === 'sun' ? SUN_FADE_MS + 100 : CHOICE_FADE_MS + 50);
  }

  function occasionModeOn(root) {
    return root.getAttribute('data-occasion-mode') !== 'off';
  }

  function prunePickers() {
    state.pickerPruneTimer = null;
    state.pickers.forEach(function (select) {
      if (select.isConnected) return;
      select.removeEventListener('change', chooseFromPicker);
      state.pickers.delete(select);
    });
    if (state.pickers.size === 0 && state.pickerObserver) {
      state.pickerObserver.disconnect();
      state.pickerObserver = null;
    }
  }

  function schedulePickerPrune() {
    if (state.pickerPruneTimer !== null) return;
    // Astro can reattach the same select from a microtask after swapping the body.
    state.pickerPruneTimer = global.setTimeout(prunePickers, 0);
  }

  function watchPickers() {
    if (state.pickerObserver || typeof global.MutationObserver !== 'function') return;
    state.pickerObserver = new global.MutationObserver(function () {
      for (var select of state.pickers) {
        if (!select.isConnected) {
          schedulePickerPrune();
          break;
        }
      }
    });
    state.pickerObserver.observe(global.document, { childList: true, subtree: true });
  }

  function refreshPickers(now) {
    var autoText = autoLabel(resolve({
      saved: null, systemDark: matches('(prefers-color-scheme: dark)'),
      occasionMode: occasionModeOn(global.document.documentElement), now: now
    }), now);
    var saved = readSaved();
    state.pickers.forEach(function (select) {
      if (!select.isConnected) schedulePickerPrune();
      select.options[0].textContent = autoText;
      select.value = saved || 'auto';
    });
  }

  function applyFor(root, now, cause) {
    var result = resolve({
      saved: readSaved(), systemDark: matches('(prefers-color-scheme: dark)'),
      forcedColors: matches('(forced-colors: active)'), occasionMode: occasionModeOn(root), now: now
    });
    var key = [result.theme, result.phase, result.source, result.whimsy, result.occasion, result.season,
      result.forcedColors].join('|');
    var changed = key !== state.last;
    var firstPaint = state.last === null;
    state.last = key;
    if (changed && !firstPaint && !motionStopped(root)) markTransition(root, cause);
    root.setAttribute('data-theme', result.theme);
    root.setAttribute('data-phase', result.phase);
    root.setAttribute('data-theme-source', result.source);
    root.setAttribute('data-season', result.season);
    if (result.occasion) root.setAttribute('data-occasion', result.occasion);
    else root.removeAttribute('data-occasion');
    root.setAttribute('data-forced-colors', String(result.forcedColors));
    if (result.whimsy) root.setAttribute('data-whimsy', result.whimsy);
    else root.removeAttribute('data-whimsy');
    root.style.colorScheme = result.colorScheme;
    syncThemeColor(root);
    refreshPickers(now);
    if (changed) global.document.dispatchEvent(new global.CustomEvent('arcologytime:change', { detail: result }));
    return result;
  }

  function apply(root, now) {
    return applyFor(root || global.document.documentElement, now || state.clock(), 'sun');
  }

  function choose(themeOrAuto) {
    if (themeOrAuto !== 'auto' && !normalizeSaved(themeOrAuto)) return null;
    // Keep the choice in memory as well: storage may accept a write yet fail the read back.
    state.memory = themeOrAuto === 'auto' ? null : themeOrAuto;
    try {
      if (themeOrAuto === 'auto') global.localStorage.removeItem(STORAGE_KEY);
      else global.localStorage.setItem(STORAGE_KEY, themeOrAuto);
    } catch (storageBlocked) { /* the choice still lasts for this visit */ }
    return applyFor(global.document.documentElement, state.clock(), 'choice');
  }

  function chooseFromPicker(event) {
    var select = event.currentTarget;
    if (select.isConnected) choose(select.value);
  }

  function mountPicker(select) {
    var doc = global.document;
    if (!select.options || select.options.length === 0) {
      ['auto'].concat(THEMES).forEach(function (name) {
        var option = doc.createElement('option');
        option.value = name;
        option.textContent = LABELS[name];
        select.appendChild(option);
      });
    }
    if (!select.getAttribute('aria-label') && !(select.labels && select.labels.length)) {
      select.setAttribute('aria-label', 'Theme');
    }
    if (!state.pickers.has(select)) {
      select.addEventListener('change', chooseFromPicker);
      state.pickers.add(select);
      watchPickers();
    }
    refreshPickers(state.clock());
  }

  function readMotion() {
    try { return global.localStorage.getItem(MOTION_KEY) === 'paused'; } catch (storageBlocked) { return false; }
  }

  function setMotion(root, paused) {
    if (paused) root.setAttribute('data-motion', 'paused');
    else root.removeAttribute('data-motion');
  }

  function mountMotionToggle(button) {
    var root = global.document.documentElement;
    var paused = readMotion();
    setMotion(root, paused);
    button.setAttribute('aria-pressed', String(paused));
    button.addEventListener('click', function () {
      paused = button.getAttribute('aria-pressed') !== 'true';
      button.setAttribute('aria-pressed', String(paused));
      setMotion(root, paused);
      try {
        if (paused) global.localStorage.setItem(MOTION_KEY, 'paused');
        else global.localStorage.removeItem(MOTION_KEY);
      } catch (storageBlocked) { /* the toggle still works for this visit */ }
    });
  }

  function setClock(fn) { state.clock = fn; }

  // Apply now, then follow the sun and the device. A second call does nothing.
  function start() {
    if (state.started) return;
    state.started = true;
    var root = global.document.documentElement;
    var syncColor = function () { syncThemeColor(root); };
    setMotion(root, readMotion());
    apply(root);
    global.setInterval(function () { apply(root); }, TICK_MS);
    // The meta tag and the stylesheet (which defines --at-canvas) arrive after this script runs.
    global.document.addEventListener('DOMContentLoaded', syncColor);
    global.addEventListener('load', syncColor);
    global.document.addEventListener('visibilitychange', function () {
      if (global.document.visibilityState === 'visible') apply(root);
    });
    // A device setting is the visitor's own change, so it switches quickly like a picker choice.
    ['(prefers-color-scheme: dark)', '(forced-colors: active)'].forEach(function (query) {
      if (typeof global.matchMedia !== 'function') return;
      global.matchMedia(query).addEventListener('change', function () {
        applyFor(root, state.clock(), 'choice');
      });
    });
  }

  var api = {
    LATITUDE: LATITUDE, LONGITUDE: LONGITUDE, TIME_ZONE: TIME_ZONE, STORAGE_KEY: STORAGE_KEY,
    MOTION_KEY: MOTION_KEY, THEMES: THEMES, DAY_MIN: DAY_MIN, TWILIGHT_MIN: TWILIGHT_MIN, DARK_MIN: DARK_MIN,
    sunElevation: sunElevation, phaseFor: phaseFor, normalizeSaved: normalizeSaved, occasionFor: occasionFor,
    solarEvent: solarEvent, seasonFor: seasonFor, resolve: resolve, fjordClock: fjordClock, autoLabel: autoLabel, readSaved: readSaved, apply: apply, choose: choose,
    mountPicker: mountPicker, mountMotionToggle: mountMotionToggle, setClock: setClock, start: start
  };

  global.ArcologyTime = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (global.document && global.document.documentElement && typeof global.document.addEventListener === 'function') start();
})(globalThis);
