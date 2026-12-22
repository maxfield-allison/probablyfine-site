// Arcology Time supplies the clock and calendar. Only the artwork lives here.
// The central 190 units hold the landmarks even on a narrow phone. The long
// ridges extend into the margins without stretching the sun or the building.
(function () {
  'use strict';
  const NS = 'http://www.w3.org/2000/svg';

  function draw(parent, tag, attributes) {
    const node = document.createElementNS(NS, tag);
    for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
    parent.appendChild(node);
    return node;
  }

  function path(parent, d, name = '') {
    return draw(parent, 'path', { d, class: name });
  }

  function disc(parent, x, y, r, name) {
    return draw(parent, 'circle', { cx: x, cy: y, r, class: name });
  }

  function scatter(count, callback) {
    // Fixed positions keep stars, trees and snow in place across navigation.
    let seed = 731;
    const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
    for (let i = 0; i < count; i++) callback(random(), random(), random());
  }

  function light(svg, phase) {
    const sky = draw(svg, 'g', { 'data-light': phase });
    if (phase === 'day') {
      disc(sky, -64, 24, 10, 'fj-sun');
      path(sky, 'M-110 25h31m-25 4h17m112-10h29m-7 4h34m50 5h57', 'fj-haze');
    } else if (phase === 'twilight') {
      disc(sky, -63, 43, 15, 'fj-sun');
      path(sky, 'M-100 38h62m-84 5h66m-32 5h50m100-24h57m-36 4h47', 'fj-haze');
    } else {
      let stars = '';
      scatter(180, (x, y, size) => {
        stars += 'M' + Math.round(960 * x - 480) + ' ' + Math.round(3 + y * 48) + 'h' + (size > .85 ? 1.2 : .25);
      });
      path(sky, stars, 'fj-stars');
      if (phase === 'night') {
        disc(sky, -64, 23, 8, 'fj-moon');
        path(sky, 'M-260 27Q-175 58-112 20T28 14T213 12', 'fj-aurora');
      } else {
        path(sky, 'M-64 14a10 10 0 1 0 10 14a9 9 0 0 1-10-14Z', 'fj-moon');
      }
    }
  }

  function ridge(svg, season) {
    path(svg, 'M-740 78V60l107-23 47 10 57-19 55 14 42-12 84 27 65-34 30 14 18-6 62 22 45-26 14 6 13-2 46 26 22-8 11 6 42-20 27 10 25-12 20 5 31-20 49 30 16-7 18 9 61-26 72 35 78-29 62 24 69-21 40 17 105-17V78Z', 'fj-far');
    path(svg, 'M-318 41l35-18 30 14-24-6-5 5-5-6ZM-149 39l21-12 14 6 13-2 22 13-24-8-8 3-14-6-5 4-3-3ZM107 30l18-12 24 15-20-7-4 4-6-5Z', 'fj-snowcap');
    path(svg, 'M-740 80V59l183-8 109 14 80-12 43 8 103-23 52 18 36-6 21 8 42 6 49-19 47 9 32-5 38 15 44-9 24 6 78-28 68 26 119-13 59 12 85-22 65 20 113-7V80Z', 'fj-near');
    let pines = '';
    scatter(155, (x, y, size) => {
      const left = Math.round(x * 720 - 360);
      if (left > -58 && left < 62) return;
      const base = Math.round(71 + y * 4);
      const height = Math.round(6 + size * 16);
      pines += 'M' + left + ' ' + base + 'l4-' + height + ' 4 ' + height + 'Z';
    });
    path(svg, pines, 'fj-trees');
    if (season === 'winter') {
      path(svg, 'M-190 62l21-9 24 5 33 2 41 6 49-19 45 10 35-6 33 15 45-9 17 4-23 1-43 8-35-13-31 4-42-9-47 18-54-6Z', 'fj-snowcap');
    }
  }

  function hall(svg, site) {
    const town = draw(svg, 'g', { class: 'fj-town' });
    path(town, 'M-52 75V59H2V26H28V56H49V75Z', 'fj-wall');
    path(town, 'M-56 59V56H3V50H51V54H30V60ZM-1 26V23H31V26ZM14 23V16H15V23Z', 'fj-roof');
    path(town, 'M-47 62H1V71H-47ZM6 31H24V48H6ZM6 55H24V71H6ZM31 60H45V70H31Z', 'fj-glass');
    let panes = '';
    for (let x = -45; x <= 45; x += 5) panes += 'M' + x + ' 61V71';
    path(town, panes + 'M5 36H25M5 42H25M5 60H25M11 31V48M18 31V48', 'fj-ribs');
    if (site === 'library') {
      let books = '';
      for (const y of [35, 41, 47, 59]) {
        for (const x of [7, 9, 13, 15, 20, 22]) books += 'M' + x + ' ' + y + 'v-' + (2 + (x + y) % 3);
      }
      path(town, books, 'fj-books');
    } else if (site === 'workshop') {
      path(town, 'M-51 56l13-9v9l13-9v9l13-9v9M34 50V38h4v12', 'fj-wall');
      path(town, 'M-50 56l12-8m1 8 12-8m1 8 12-8', 'fj-roof');
    } else if (site === 'portfolio') {
      path(town, 'M-57 58Q-26 46 2 53M-58 60H-3M-4 25H34M-4 28H34', 'fj-trim');
    } else {
      path(town, 'M-65 71h-8V59h-7m129 8h13v-7h9M34 56h20V45h6', 'fj-trim');
    }
    path(svg, 'M-740 75H740M-280 78h136m28 0h157m43 0h127M-147 85h64m33-4h78m-36 5h58m77-4h91M-58 94h21m-2-5h45m74 3h36', 'fj-water');
    path(svg, 'M-41 77H28M-28 80H1M6 82H26M10 86H22M7 90H17M12 94h6', 'fj-reflection');
  }

  // Each palette has its own detail. Whimsical combines them into a little
  // harbour with a lit pier, reflected lamps and a second row of firs.
  function harbour(svg) {
    path(svg, 'M-225 18q8-8 16-4q10-14 22 0q8-2 16 4ZM93 21q5-6 12-5q10-10 17 1q6-1 9 4Z', 'fj-cloud');
    path(svg, 'M-184 23l17-11 13 13 18-12 10 2M86 8l12 7 20-8 15 6 23-3', 'fj-chart');
    for (const [x, y] of [[-184,23],[-167,12],[-154,25],[-136,13],[-126,15],[86,8],[98,15],[118,7],[133,13],[156,10]]) {
      disc(svg, x, y, 1.35, 'fj-chart');
    }
    let firs = '';
    for (const x of [-165,-151,-136,-120,-108,-100,89,101,114,124,141,159]) {
      const height = 17 + Math.abs(x % 15);
      firs += 'M' + x + ' ' + (75 - height) + 'l4 9h-2l4 7h-3l5 ' + (height - 16) + 'h-16l5-' + (height - 16) + 'h-3l4-7h-2Z';
    }
    path(svg, firs, 'fj-firs');
    path(svg, 'M48 73h51v2H48m10 0v5m12-5v5m12-5v5m12-5v5M54 73V62m19 11V62m19 11V62', 'fj-pier');
    for (const x of [54, 73, 92]) {
      disc(svg, x, 61, 4, 'fj-lamp-halo');
      disc(svg, x, 61, 1.7, 'fj-lamp');
      path(svg, 'M' + (x - 3) + ' 79h6m-7 4h6m-2 5h3m-5 4h3', 'fj-lamp-light');
    }
  }

  function seasonArt(svg, season) {
    const layer = draw(svg, 'g', { 'data-weather': season });
    if (season === 'spring') {
      path(layer, 'M-38 22q4-2 8 4q3-6 9-6m-36 15q4-1 7 3q2-5 7-5m6-21q3-1 6 3q2-4 6-4M88 34q5-2 8 4q4-6 9-5', 'fj-flight');
      path(layer, 'M-65 74v-9q-10 0-10-7q9 0 10 7q2-10 10-10q0 9-10 10', 'fj-bud');
    } else if (season === 'summer') {
      path(layer, 'M-88 82h30l-6 5h-18ZM-74 80V56l14 24ZM-77 80V63l-9 17Z', 'fj-sail');
      path(layer, 'M-130 90h26m13-1h19m-11 4h13m40-74h14m-5-4h32', 'fj-haze');
    } else {
      let flakes = '';
      scatter(season === 'winter' ? 156 : 42, (x, y, size) => {
        flakes += 'M' + Math.round(x * 500 - 250) + ' ' + Math.round(y * 73 + 4);
        flakes += season === 'winter' ? (size > .85 ? 'h1.2' : 'h.2') : 'q5-4 6-4q0 5-6 4Z';
      });
      path(layer, flakes, season === 'winter' ? 'fj-snow' : 'fj-leaves');
    }
  }

  // Calendar IDs come from the pinned module, including astronomical events.
  const emblems = {
    'new-year': 'M0-6V-18M4-4L13-13M6 0H18M4 4L13 13M0 6V18M-4 4L-13 13M-6 0H-18M-4-4L-13-13M-18-11l-3-2M16-9l4-2M8-16l2-4',
    midsummer: 'M-13 15L13 10M-13 10L13 15M0 8C-18 4-6-10-5-13Q-5-3 0-3Q4-11 1-18C14-10 17 5 0 8ZM0 8Q-6 4 0-1Q6 4 0 8Z',
    halloween: 'M-1-7Q-3-13 5-15M-1-7C-20-15-20 16-1 12C19 16 19-13-1-7ZM-10 1l4-4 3 4ZM3 1l3-4 4 4ZM-9 5l5 3 4-2 4 2 5-3M-29-12q4-1 6 3q3-4 7-3l-7 6Z',
    'spring-equinox': 'M-19 0H19M-14 0A14 14 0 0 1 14 0M-14 0A14 14 0 0 0 14 0Q0 16-14 0ZM-7-6H7M0-15V-20',
    'summer-solstice': 'M-12 11a12 12 0 1 1 24 0M-20 11H20M0-6V-21M-9-3L-17-15M9-3L17-15M-15 3L-22-2M15 3L22-2',
    'autumn-equinox': 'M12 1a12 12 0 1 1-24 0a12 12 0 1 1 24 0M-24-8l7 4 7-4m-3-7 5 3 5-3m4-4 5 3 5-3',
    'winter-solstice': 'M-19 10l10-11 5 6 10-12 14 17ZM-13 3A13 13 0 0 1 12-4M-7 0l-2 4-2-2M4-3l2 3 3-2',
    'first-winter': 'M0-18V18M-15-9L15 9M-15 9L15-9M-5-15L0-10 5-15M-5 15L0 10 5 15M-15-3L-9-5-10-11M15-3L9-5 10-11M-15 3L-9 5-10 11M15 3L9 5 10 11',
    'first-spring': 'M-12 15L9-13M-5 5Q-15 6-16-7Q-5-8-5 5ZM2-4Q-3-16 10-17Q13-5 2-4ZM0 1Q12-5 16 4Q8 10 0 1Z',
    'first-summer': 'M-22 1Q-11-2-6 6Q1-4 11 0M-6-9Q2-11 6-5Q11-13 21-11M6 9Q12 7 15 12Q18 5 24 6',
    'first-autumn': 'M-21 9H20M-18 14H9M-12 3H22M-18-1Q-13-10-3-4Q2-17 12-12Q16-11 18-6',
    'pi-day': 'M16 0a16 16 0 1 1-32 0a16 16 0 1 1 32 0M-9-6H9M-4-6Q-3 3-7 7M4-6V5Q5 9 9 6',
    'star-wars-day': 'M-4-8a7 7 0 1 1-14 0a7 7 0 1 1 14 0M10-13a4 4 0 1 1-8 0a4 4 0 1 1 8 0M-12 13L17 1 10 11ZM-19 14H-25',
    'pirate-day': 'M-12 16V-15Q-5-19 1-15T15-15V7Q8 11 1 7T-12 7M-3-6a5 5 0 1 1 8 4V0H-1V-2ZM-5 0L8 5M-5 5L8 0',
    'earth-day': 'M15 0a15 15 0 1 1-30 0a15 15 0 1 1 30 0M-14-4l8-4 3-6 2 6-4 5 8 4-7 10-2-7-6-2M8-12L4-6 10 0 14-1',
  };

  function render() {
    const frame = document.querySelector('[data-fjord]');
    const { phase, season, occasion, theme } = document.documentElement.dataset;
    if (!frame || !phase || !season) return;
    // ProbablyFine already has a full, animated phosphor drawing.
    if (frame.dataset.fjord === 'terminal' && theme === 'whimsical') return;
    const key = [phase, season, occasion].join('/');
    if (frame.dataset.scene === key) return;
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '-740 0 1480 100');
    svg.setAttribute('focusable', 'false');
    light(svg, phase);
    ridge(svg, season);
    hall(svg, frame.dataset.fjord);
    harbour(svg);
    seasonArt(svg, season);
    if (Object.hasOwn(emblems, occasion)) {
      const emblem = draw(svg, 'g', { transform: 'translate(60 23)', 'data-festival': occasion });
      path(emblem, emblems[occasion]);
    }
    frame.replaceChildren(svg);
    frame.dataset.scene = key;
  }

  document.addEventListener('arcologytime:change', render);
  document.addEventListener('astro:after-swap', render);
  render();
})();
