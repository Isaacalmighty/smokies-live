/* Smokies Live brand: LeConte Sunset mark, animated intro, motion helpers, adaptive map resolution.
   Runs early (right after the loader markup) so the intro plays while the map library downloads.
   Motion follows the 12 principles: anticipation, squash and stretch, overlap, slow in and out, arcs, follow-through. */
(() => {
  'use strict';
  let uid = 0;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Mount LeConte's ridgeline, traced from a photo of it (the long left shoulder, the summit knobs, the slow fall to the east),
  // a spruce and fir treeline with a few bare Fraser fir snags, all in a 100x100 box.
  const LECONTE = 'M-10 70.7L-8 70.7L-3.8 67.8L8.9 61.5L20.2 54.3L28.6 49.3L37.1 44.2L41.6 40L43.9 38.8L46.7 40.9L49.5 42.1L52.3 37.9L54.9 36.3L58 37.5L60.8 36.3L63.3 35L65.6 37.1L69 38.8L72.6 40.9L76.9 43L81.1 45.1L84.5 45.9L88.4 47.6L93.8 48.4L99.4 47.6L104.8 49.3L108 51.4L110 51.4V100H-10Z';
  const TREES = 'M-10 61.3L-7.5 70.4L-8 72.7L-5 79.6L-7 81.9L-2.5 88.7L-6 91L0 97.8L-20 97.8L-14 91L-17.5 88.7L-13 81.9L-15 79.6L-12 72.7L-12.5 70.4ZM-5.6 62.2L-3.2 70.8L-3.7 72.9L-0.9 79.3L-2.7 81.4L1.5 87.8L-1.8 90L3.8 96.4L-15 96.4L-9.3 90L-12.6 87.8L-8.4 81.4L-10.3 79.3L-7.4 72.9L-7.9 70.8ZM-1 64.1L1.3 72.1L0.8 74.1L3.6 80.1L1.7 82.1L5.9 88.2L2.7 90.2L8.2 96.2L-10.3 96.2L-4.7 90.2L-8 88.2L-3.8 82.1L-5.7 80.1L-2.9 74.1L-3.3 72.1ZM3.1 69.7L5.1 76.6L4.7 78.3L7.1 83.5L5.5 85.3L9.1 90.5L6.3 92.2L11.1 97.4L-4.9 97.4L-0.1 92.2L-2.9 90.5L0.7 85.3L-0.9 83.5L1.5 78.3L1.1 76.6ZM6.8 67.9L9 75.3L8.5 77.1L11.2 82.6L9.4 84.4L13.3 90L10.3 91.8L15.5 97.3L-2 97.3L3.3 91.8L0.2 90L4.2 84.4L2.4 82.6L5 77.1L4.6 75.3ZM11.5 73.2L12.9 79.2L12.6 80.7L14.4 85.1L13.2 86.6L15.8 91.1L13.8 92.6L17.2 97.1L5.7 97.1L9.2 92.6L7.2 91.1L9.8 86.6L8.6 85.1L10.3 80.7L10.1 79.2ZM15.2 73.8L16.6 79.3L16.3 80.7L18 84.9L16.9 86.3L19.4 90.5L17.5 91.9L20.9 96.1L9.5 96.1L12.9 91.9L10.9 90.5L13.5 86.3L12.4 84.9L14.1 80.7L13.8 79.3ZM19.6 75.6L21.2 81L20.9 82.3L22.7 86.3L21.5 87.7L24.3 91.7L22.1 93L25.9 97L13.4 97L17.1 93L15 91.7L17.8 87.7L16.5 86.3L18.4 82.3L18.1 81ZM24.4 77.1L25.8 82L25.5 83.3L27.2 87L26 88.2L28.5 92L26.6 93.2L29.9 96.9L18.8 96.9L22.2 93.2L20.2 92L22.7 88.2L21.6 87L23.3 83.3L23 82ZM28.5 77.3L30 82.4L29.7 83.7L31.5 87.5L30.3 88.8L33.1 92.6L30.9 93.9L34.6 97.7L22.4 97.7L26 93.9L23.9 92.6L26.7 88.8L25.4 87.5L27.3 83.7L27 82.4ZM33.4 80.4L34.4 84.4L34.2 85.5L35.4 88.5L34.6 89.5L36.4 92.5L35 93.5L37.5 96.6L29.3 96.6L31.7 93.5L30.3 92.5L32.1 89.5L31.3 88.5L32.5 85.5L32.3 84.4ZM37.1 80.7L38.2 84.9L38 86L39.3 89.2L38.4 90.2L40.5 93.4L38.9 94.5L41.6 97.7L32.6 97.7L35.3 94.5L33.7 93.4L35.7 90.2L34.8 89.2L36.2 86L36 84.9ZM41.4 79.1L42.6 83.4L42.4 84.4L43.8 87.6L42.9 88.6L45.1 91.8L43.3 92.8L46.3 96L36.5 96L39.4 92.8L37.7 91.8L39.9 88.6L38.9 87.6L40.4 84.4L40.2 83.4ZM45.4 81.9L46.4 85.9L46.2 86.9L47.5 90L46.6 91L48.6 94L47.1 95L49.7 98L41.1 98L43.6 95L42.1 94L44.1 91L43.2 90L44.5 86.9L44.3 85.9ZM49.7 85.3L50.5 88.3L50.4 89.1L51.4 91.4L50.7 92.2L52.2 94.5L51 95.3L53.1 97.6L46.3 97.6L48.3 95.3L47.1 94.5L48.6 92.2L48 91.4L49 89.1L48.8 88.3ZM53.8 85.3L54.6 88.5L54.4 89.3L55.4 91.6L54.7 92.4L56.2 94.8L55.1 95.6L57 97.9L50.5 97.9L52.4 95.6L51.3 94.8L52.8 92.4L52.1 91.6L53.1 89.3L52.9 88.5ZM58.7 82.7L59.6 86.1L59.4 86.9L60.4 89.4L59.8 90.3L61.3 92.8L60.1 93.7L62.2 96.2L55.3 96.2L57.3 93.7L56.1 92.8L57.7 90.3L57 89.4L58 86.9L57.9 86.1ZM62.4 80.1L63.5 84.4L63.3 85.4L64.6 88.6L63.7 89.7L65.6 92.9L64.1 93.9L66.7 97.1L58.2 97.1L60.7 93.9L59.2 92.9L61.2 89.7L60.3 88.6L61.6 85.4L61.4 84.4ZM66.8 80.5L68 84.5L67.7 85.4L69.1 88.4L68.2 89.4L70.2 92.3L68.6 93.3L71.3 96.3L62.4 96.3L65 93.3L63.5 92.3L65.5 89.4L64.6 88.4L65.9 85.4L65.7 84.5ZM71.6 79.5L72.7 83.7L72.5 84.8L73.8 88L72.9 89L75 92.2L73.4 93.3L76.1 96.4L67.1 96.4L69.8 93.3L68.2 92.2L70.3 89L69.4 88L70.7 84.8L70.5 83.7ZM75.7 74.9L77.2 80.3L76.9 81.7L78.8 85.7L77.6 87.1L80.4 91.2L78.2 92.5L81.9 96.6L69.4 96.6L73.2 92.5L71 91.2L73.8 87.1L72.5 85.7L74.4 81.7L74.1 80.3ZM80.9 77L82.2 82.2L82 83.5L83.6 87.4L82.5 88.7L85 92.5L83.1 93.8L86.3 97.7L75.4 97.7L78.7 93.8L76.8 92.5L79.2 88.7L78.1 87.4L79.8 83.5L79.5 82.2ZM85.6 74.1L87.3 79.7L87 81.1L89 85.3L87.6 86.7L90.6 90.9L88.3 92.2L92.3 96.4L79 96.4L83 92.2L80.6 90.9L83.6 86.7L82.3 85.3L84.3 81.1L84 79.7ZM89.7 69.8L91.4 76.5L91.1 78.1L93.2 83.2L91.8 84.8L94.9 89.9L92.5 91.6L96.7 96.6L82.7 96.6L86.9 91.6L84.5 89.9L87.6 84.8L86.2 83.2L88.3 78.1L88 76.5ZM93.4 70.6L95.2 77L94.9 78.7L97 83.5L95.6 85.1L98.8 90L96.3 91.6L100.6 96.5L86.3 96.5L90.6 91.6L88.1 90L91.3 85.1L89.9 83.5L92 78.7L91.6 77ZM98.1 68.4L100.1 75.8L99.7 77.7L102 83.2L100.5 85L104 90.6L101.3 92.4L106 97.9L90.2 97.9L95 92.4L92.2 90.6L95.7 85L94.2 83.2L96.5 77.7L96.1 75.8ZM102.6 63.6L105 71.8L104.5 73.9L107.4 80L105.4 82L109.7 88.2L106.4 90.2L112.1 96.4L93 96.4L98.8 90.2L95.4 88.2L99.7 82L97.8 80L100.7 73.9L100.2 71.8ZM106.5 60.2L109.1 69.3L108.6 71.6L111.7 78.4L109.6 80.6L114.3 87.4L110.7 89.7L116.9 96.5L96 96.5L102.3 89.7L98.6 87.4L103.3 80.6L101.2 78.4L104.4 71.6L103.8 69.3ZM-10 94H110V100H-10Z';
  const SNAGS = 'M19 95V70M19 73l1.8 -1.6M19 75.5l-1.8 -1.6M19 78.5l1.8 -1.6M69 95V75M69 78l1.8 -1.6M69 80.5l-1.8 -1.6M69 83.5l1.8 -1.6M88 95V69M88 72l1.8 -1.6M88 74.5l-1.8 -1.6M88 77.5l1.8 -1.6';

  // The round emblem: the sun setting behind Mount LeConte, evening haze between the ridges, the treeline up front.
  // full: true draws the scene edge to edge (app icons), without the round frame.
  function mark(size = 32, { anim = false, ring = true, full = false, cls = '' } = {}) {
    const k = 'sl' + (++uid);
const clip=full?`<rect width="100" height="100"/>`:`<circle cx="50" cy="50" r="44"/>`;
return `<svg class="slmark ${anim ? 'anim' : ''} ${cls}" width="${size}" height="${size}" viewBox="0 0 100 100" aria-hidden="true">
<defs>
<linearGradient id="${k}s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#27264f"/><stop offset=".28" stop-color="#6a3a6e"/><stop offset=".45" stop-color="#d4615a"/><stop offset=".56" stop-color="#f49a4a"/><stop offset=".66" stop-color="#fcd27f"/></linearGradient>
<linearGradient id="${k}u" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff7dc"/><stop offset="1" stop-color="#ffd27a"/></linearGradient>
<linearGradient id="${k}l" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7a4a78"/><stop offset="1" stop-color="#4c3463"/></linearGradient>
<linearGradient id="${k}m" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffd9c4" stop-opacity="0"/><stop offset=".5" stop-color="#ffd9c4" stop-opacity=".42"/><stop offset="1" stop-color="#ffd9c4" stop-opacity="0"/></linearGradient>
<radialGradient id="${k}g"><stop offset="0" stop-color="#fff1c8" stop-opacity=".95"/><stop offset=".45" stop-color="#ffc56e" stop-opacity=".45"/><stop offset="1" stop-color="#ff9a5a" stop-opacity="0"/></radialGradient>
<radialGradient id="${k}e" gradientUnits="userSpaceOnUse" cx="57" cy="40" r="22"><stop offset="0" stop-color="#ffe2a6"/><stop offset=".6" stop-color="#ffb46a" stop-opacity=".6"/><stop offset="1" stop-color="#ffb46a" stop-opacity="0"/></radialGradient>
<clipPath id="${k}c">${clip}</clipPath>
</defs>
<g clip-path="url(#${k}c)">
<rect class="sky" x="0" y="0" width="100" height="100" fill="url(#${k}s)"/>
<circle cx="78" cy="20" r=".8" fill="#fff4dd" opacity=".85"/>
<g class="sunarc"><circle class="glow" cx="57" cy="40" r="26" fill="url(#${k}g)"/><circle class="sun" cx="57" cy="40" r="11.5" fill="url(#${k}u)"/></g>
<path class="r r1" d="${LECONTE}" fill="url(#${k}l)"/>
<path class="r r1" d="${LECONTE}" fill="none" stroke="url(#${k}e)" stroke-width="1" stroke-linejoin="round"/>
<rect class="m m1" x="-40" y="51.5" width="180" height="6" fill="url(#${k}m)"/>
<path class="r r2" d="M-10 63 Q8 54 22 58 Q34 61 44 56 Q56 51 70 58 Q82 63 94 57 Q102 54 110 57 V100H-10Z" fill="#45305c"/>
<rect class="m m2" x="-40" y="62.5" width="180" height="6" fill="url(#${k}m)" opacity=".7"/>
<path class="r r3" d="M-10 74 Q8 66 26 70 Q40 73 54 68 Q68 64 84 70 Q98 74 110 69 V100H-10Z" fill="#2c2645"/>
<g class="r r4" fill="#0f1d1a"><path d="${TREES}"/><path d="${SNAGS}" stroke="#0f1d1a" stroke-width="1.3" stroke-linecap="round" fill="none"/></g>
</g>
${ring&&!full?`<circle class="rim" cx="50" cy="50" r="44" fill="none" stroke="#16241f" stroke-width="3.5"/><circle class="rim2" cx="50" cy="50" r="48.5" fill="none" stroke="#f3c48a" stroke-width="1.2" opacity=".4"/>`:''}
</svg>`;}
  const wordmark = () => `<span class="slword">Smokies <em>Live</em></span>`;

  // favicon follows the mark
  function favicon() {
    const svg = mark(64).replace(/class="[^"]*"/g, '');
    let l = document.querySelector('link[rel="icon"]');
    if (!l) { l = document.createElement('link'); l.rel = 'icon'; document.head.appendChild(l); }
    l.href = 'data:image/svg+xml,' + encodeURIComponent(svg);
  }

  // ---------- intro ----------
  function intro() {
    const L = document.getElementById('loader'); if (!L) return;
    const msg = document.getElementById('loadMsg');
    // after the first open the intro is skipped: the app should feel like it was already open
    let quick = false; try { quick = localStorage.getItem('sl-opened') === '1'; } catch (e) { }
    if (quick) L.classList.add('quick');
    const inner = L.querySelector('.inner');
    inner.innerHTML = `<div class="slintro">${mark(132, { anim: !reduce })}</div><h2>${wordmark()}</h2><div class="sltrail"><i></i></div>`;
    if (msg) inner.appendChild(msg);
    // the trail fills as map pieces arrive, never quite finishing until the map is ready
    const bar = inner.querySelector('.sltrail i'); let p = 0.04;
    const tick = setInterval(() => { p += (0.92 - p) * 0.06; bar.style.transform = `scaleX(${p})`; }, 120);
    // hand-off: when the loader fades, the emblem flies along an arc into the header badge
    const mo = new MutationObserver(() => {
      if (!L.classList.contains('done')) return;
      mo.disconnect(); clearInterval(tick); bar.style.transform = 'scaleX(1)';
      try { localStorage.setItem('sl-opened', '1'); } catch (e) { }
      // once it has faded out, take it off the page: its fog and contour loops kept the phone redrawing an invisible screen forever
      setTimeout(() => { L.style.display = 'none'; }, quick ? 260 : 600);
      if (!quick) flyHome(inner.querySelector('.slintro svg'));
      document.body.classList.add('sl-revealed');
    });
    mo.observe(L, { attributes: true, attributeFilter: ['class'] });
  }
  function flyHome(svg) {
    const dest = document.querySelector('#brand .slmark');
    if (!svg || !dest || reduce || !svg.animate) return;
    const a = svg.getBoundingClientRect(), b = dest.getBoundingClientRect();
    if (!b.width) return;
    const clone = svg.cloneNode(true); clone.classList.remove('anim');
    Object.assign(clone.style, { position: 'fixed', left: a.left + 'px', top: a.top + 'px', width: a.width + 'px', height: a.height + 'px', zIndex: 40, pointerEvents: 'none', transformOrigin: '0 0' });
    document.body.appendChild(clone); dest.style.opacity = '0';
    const s = b.width / a.width, dx = b.left - a.left, dy = b.top - a.top;
    // arc: travel up first, then across (two keyframes offset the path), squash on landing
    clone.animate([
      { transform: 'translate(0,0) scale(1)' },
      { transform: `translate(${dx * 0.35}px,${dy * 0.75}px) scale(${(1 + s) / 2})`, offset: 0.55 },
      { transform: `translate(${dx}px,${dy}px) scale(${s * 1.08},${s * 0.92})`, offset: 0.88 },
      { transform: `translate(${dx}px,${dy}px) scale(${s})` }
    ], { duration: 950, easing: 'cubic-bezier(.65,0,.35,1)', fill: 'forwards' }).onfinish = () => {
      dest.style.opacity = ''; dest.classList.add('land'); clone.remove();
    };
  }

  // ---------- header badge ----------
  function header() {
    const b = document.getElementById('brand'); if (!b) return;
    const old = b.querySelector(':scope > svg'); if (old) old.outerHTML = mark(38);
    const h = b.querySelector('h1'); if (h) h.innerHTML = wordmark();
  }

  // ---------- motion helpers ----------
  // Squash on press, follow-through on release, for every button and tappable row.
  const TAP = 'button, .li, .stop, .post .media, .story, [role="tab"], .chips > *, .rbtn';
  function presses() {
    document.addEventListener('pointerdown', e => {
      const t = e.target.closest && e.target.closest(TAP); if (!t || t.disabled) return;
      t.classList.remove('sl-release'); t.classList.add('sl-press');
      const up = () => { t.classList.remove('sl-press'); t.classList.add('sl-release'); setTimeout(() => t.classList.remove('sl-release'), 520); removeEventListener('pointerup', up); removeEventListener('pointercancel', up); };
      addEventListener('pointerup', up); addEventListener('pointercancel', up);
    }, { passive: true });
  }
  // Newly inserted feed cards, results and rows arrive in a staggered cascade (overlapping action).
  const ENTER = '#results > *, .sideHead ~ *, .gcard, .grow';
  function cascade() {
    if (reduce) return;
    let batch = [], raf = 0;
    const flush = () => {
      raf = 0; const vis = batch.filter(el => el.isConnected); batch = [];
      vis.forEach((el, i) => { el.style.setProperty('--sl-i', Math.min(i, 8)); el.classList.add('sl-enter'); setTimeout(() => el.classList.remove('sl-enter'), 900 + i * 60); });
    };
    new MutationObserver(ms => {
      for (const m of ms) for (const n of m.addedNodes) {
        if (n.nodeType !== 1) continue;
        if (n.matches(ENTER)) batch.push(n);
        else if (n.querySelectorAll) n.querySelectorAll(ENTER).forEach(x => batch.push(x));
      }
      if (batch.length && !raf) raf = requestAnimationFrame(flush);
    }).observe(document.body, { childList: true, subtree: true });
  }

  // ---------- adaptive map resolution ----------
  // Phones with 3x screens render the 3D map at up to 2x, then the governor steps the
  // resolution down while frames run slow and back up when there is headroom.
  function governor() {
    const wait = setInterval(() => {
      const map = window.__smokies && window.__smokies.map; if (!map || !map.setPixelRatio) return;
      clearInterval(wait);
      const dpr = devicePixelRatio || 1, phone = matchMedia('(pointer:coarse)').matches;
      // text turns soft below 1.5x on phone screens; labels are drawn larger on phones to match
      // phones: sharp text matters (labels drawn at 1.6x on a 2.6x screen looked soft). The lighter terrain mesh and still clouds pay for it;
      // the governor starts at 2x, climbs to the screen's own sharpness when frames are quick, and never drops below 1.75x
      // phones top out at 2.25x: past that the extra sharpness can't be seen, but the GPU works ~35% harder and the phone heats up
      const cap = Math.min(dpr, phone ? 2.25 : 2.5), floor = Math.min(dpr, phone ? 1.75 : 1);
      let pr = phone ? Math.min(dpr, 2) : Math.min(map.getPixelRatio(), cap); map.setPixelRatio(pr);
      let last = 0, frames = [], moving = false, calm = 0, want = pr;
      map.on('movestart', () => { moving = true; });
      // resizing the canvas mid-gesture causes a hitch, so changes wait until the map stops
      map.on('moveend', () => { moving = false; last = 0; if (want !== pr) { pr = want; map.setPixelRatio(pr); } });
      map.on('render', () => {
        const now = performance.now(); if (moving && last && now - last < 250) frames.push(now - last); last = now; // only gesture frames count: idle redraws are paced on purpose
        if (frames.length < 45) return;
        frames.sort((a, b) => a - b); const med = frames[frames.length >> 1]; frames = [];
        if (med > 28 && want > floor) { want = Math.max(floor, +(want - 0.25).toFixed(2)); calm = 0; }
        else if (med < 17.5 && want < cap && moving) { if (++calm > 3) { want = Math.min(cap, +(want + 0.25).toFixed(2)); calm = 0; } }
        if (!moving && want !== pr) { pr = want; map.setPixelRatio(pr); }
      });
      window.__smokies.quality = () => ({ pixelRatio: pr, cap });
      // 120 Hz phone screens (Pixel, Galaxy, iPhone Pro) would draw the 3D map 120 times a second while it moves.
      // A steady 60 looks the same for a gliding camera and halves the GPU work, which is what was heating the phone.
      if (phone && map._render) {
        const draw = map._render; let lastDraw = 0;
        map._render = function (ts) {
          const now = performance.now();
          if (now - lastDraw < 12) { this.triggerRepaint(); return this; } // too soon: skip this screen refresh, draw on the next
          lastDraw = now; return draw.call(this, ts);
        };
      }
      // body.sl-moving pauses decorative loops during gestures
      map.on('movestart', () => document.body.classList.add('sl-moving'));
      map.on('moveend', () => document.body.classList.remove('sl-moving'));
      // coming back to the map from the feed: redraw once so the animated layers resume
      new MutationObserver(() => { if (document.body.dataset.view === 'map' || document.body.classList.contains('picking')) map.triggerRepaint(); }).observe(document.body, { attributes: true, attributeFilter: ['data-view', 'class'] });
    }, 500);
  }


  // ---------- phone navigation: one clear row of labeled buttons under the search ----------
  // The panels themselves belong to other modules; the dock drives their existing buttons so it never drifts out of sync.
  const ICON = {
    local: '<path d="M3 20h18M5 20l5-8 3 4 2-3 4 7"/><circle cx="17" cy="6" r="2.5"/>',
    live: '<path d="M7 18h10a4 4 0 0 0 .6-7.95A6 6 0 0 0 6.2 9.2 4.5 4.5 0 0 0 7 18z"/>',
    tours: '<path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.3"/>',
    layers: '<path d="M12 3l9 5-9 5-9-5 9-5z"/><path d="M3 13l9 5 9-5"/>'
  };
  const DOCK = [['local', 'm-local', 'Local'], ['live', 'm-live', 'Weather'], ['tours', 'm-tours', 'Places'], ['layers', 'm-layers', 'Layers']];
  const phone = () => matchMedia('(max-width:760px)').matches;
  const pressed = id => { const b = document.getElementById(id); return !!b && b.getAttribute('aria-pressed') === 'true'; };
  function closeAll(except) {
    if (except !== 'm-local' && pressed('m-local')) { const x = document.querySelector('#lhub [data-close]'); if (x) x.click(); }
    for (const id of ['m-live', 'm-tours', 'm-layers']) if (id !== except && pressed(id)) document.getElementById(id).click();
  }
  function dock() {
    const mb = document.getElementById('mobileBar'); if (!mb || document.getElementById('sldock')) return;
    const nav = document.createElement('nav'); nav.id = 'sldock'; nav.setAttribute('aria-label', 'Map menus');
    nav.innerHTML = DOCK.map(([k, id, label]) => `<button data-proxy="${id}" aria-pressed="false"><svg viewBox="0 0 24 24" aria-hidden="true">${ICON[k]}</svg><span>${label}</span></button>`).join('');
    document.body.appendChild(nav);
    const sync = () => nav.querySelectorAll('[data-proxy]').forEach(b => { const t = document.getElementById(b.dataset.proxy); b.hidden = !t; b.setAttribute('aria-pressed', pressed(b.dataset.proxy)); });
    nav.addEventListener('click', e => {
      const b = e.target.closest('[data-proxy]'); if (!b) return; const id = b.dataset.proxy, t = document.getElementById(id); if (!t) return;
      const was = pressed(id); closeAll(id);
      if (was && id === 'm-local') { const x = document.querySelector('#lhub [data-close]'); if (x) x.click(); } else t.click();
      setTimeout(sync, 30);
    });
    new MutationObserver(sync).observe(mb, { subtree: true, childList: true, attributes: true, attributeFilter: ['aria-pressed'] });
    sync();
    // tapping the map itself puts any open menu away
    const wait = setInterval(() => {
      const map = window.__smokies && window.__smokies.map; if (!map) return; clearInterval(wait);
      map.on('click', () => { if (phone()) closeAll(); });
    }, 500);
  }
  // the logo moves into the search bar on phones, so the header row is gone and the map gets the space
  function searchLogo() {
    const box = document.querySelector('#search .box'); if (!box || box.querySelector('.slmark')) return;
    box.insertAdjacentHTML('afterbegin', mark(26, { cls: 'insearch' }));
  }

  // ---------- desktop: the long side panel folds into sections you can open and close ----------
  const FOLD_KEY = 'sl-fold', FOLD_DEFAULT = { 'Layers': true, 'Live': true };
  let fold = FOLD_DEFAULT; try { fold = { ...FOLD_DEFAULT, ...JSON.parse(localStorage.getItem(FOLD_KEY) || '{}') }; } catch (e) {}
  function folds() {
    const rail = document.getElementById('rail'); if (!rail) return;
    const apply = () => rail.querySelectorAll(':scope > .group').forEach(g => {
      const h = g.querySelector(':scope > .eyebrow'); if (!h) return;
      const k = h.textContent.trim(); if (!h.dataset.fold) { h.dataset.fold = k; h.setAttribute('role', 'button'); h.tabIndex = 0; }
      g.classList.toggle('sl-folded', !!fold[k]); h.setAttribute('aria-expanded', !fold[k]);
    });
    rail.addEventListener('click', e => {
      const h = e.target.closest('.group > .eyebrow[data-fold]'); if (!h) return;
      const k = h.dataset.fold; fold[k] = !fold[k];
      try { localStorage.setItem(FOLD_KEY, JSON.stringify(fold)); } catch (err) {}
      apply();
    });
    new MutationObserver(apply).observe(rail, { childList: true });
    apply();
  }

  window.Brand = { mark, wordmark, closeAll };
  favicon(); intro(); presses(); cascade();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => { header(); governor(); searchLogo(); folds(); setTimeout(dock, 0); addEventListener('load', () => setTimeout(dock, 2500)); });
  else { header(); governor(); searchLogo(); folds(); dock(); }
})();
