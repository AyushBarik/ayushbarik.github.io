/* Lembas project page: shared helpers, hero player, Figure 2, token-value chart, math, nav. */
(() => {
  'use strict';
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const NS = 'http://www.w3.org/2000/svg';
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function S(tag, attrs = {}, parent) {
    const e = document.createElementNS(NS, tag);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  }
  function svgIn(box, w, h) {
    box.innerHTML = '';
    return S('svg', { width: w, height: h, viewBox: `0 0 ${w} ${h}`, role: 'img' }, box);
  }
  function text(parent, x, y, s, cls, attrs = {}) {
    const t = S('text', Object.assign({ x, y, class: cls }, attrs), parent);
    t.textContent = s;
    return t;
  }
  const css = name => getComputedStyle(document.body).getPropertyValue(name).trim();

  // one tooltip for the page; it only adds detail, every value is also in text or a table
  const tip = document.createElement('div');
  tip.className = 'lb-tip';
  tip.setAttribute('role', 'tooltip');
  document.body.appendChild(tip);
  function showTip(html, ev) {
    tip.innerHTML = html;
    tip.style.opacity = '1';
    const pad = 14, r = tip.getBoundingClientRect();
    let x = ev.clientX + pad, y = ev.clientY + pad;
    if (x + r.width > innerWidth - 8) x = ev.clientX - r.width - pad;
    if (y + r.height > innerHeight - 8) y = ev.clientY - r.height - pad;
    tip.style.left = x + 'px';
    tip.style.top = y + 'px';
  }
  const hideTip = () => { tip.style.opacity = '0'; };

  const redraws = [];
  let rz, lastW = innerWidth;
  addEventListener('resize', () => {
    if (innerWidth === lastW) return; // ignore mobile URL-bar height changes
    lastW = innerWidth;
    clearTimeout(rz);
    rz = setTimeout(() => redraws.forEach(f => f()), 120);
  });

  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // segmented control: calls onChange(value) and keeps aria-pressed in sync
  function seg(root, attr, onChange) {
    root.addEventListener('click', e => {
      const b = e.target.closest('button');
      if (!b || !root.contains(b)) return;
      $$('button', root).forEach(x => x.setAttribute('aria-pressed', String(x === b)));
      onChange(b.dataset[attr]);
    });
    const on = $('button[aria-pressed="true"]', root);
    return on ? on.dataset[attr] : null;
  }

  window.LB = { $, $$, S, svgIn, text, css, showTip, hideTip, redraws, mulberry32, seg, reduceMotion };

  /* ---------- math ---------- */
  function renderMath() {
    if (!window.katex) return;
    $$('.m').forEach(el => {
      if (el.dataset.done) return;
      katex.render(el.textContent, el, { throwOnError: false });
      el.dataset.done = '1';
    });
    $$('.lb-eq').forEach(el => katex.render(el.dataset.tex, el, { displayMode: true, throwOnError: false }));
  }
  if (window.katex) renderMath();
  else addEventListener('load', renderMath);
  LB.renderMath = renderMath;

  /* ---------- hero player ---------- */
  const vid = $('#lb-video'), vbtn = $('#lb-vbtn'), chapters = $$('#lb-chapters button');
  if (vid) {
    if (reduceMotion) { vid.removeAttribute('autoplay'); vid.pause(); }
    const sync = () => {
      vbtn.classList.toggle('paused', vid.paused);
      vbtn.setAttribute('aria-label', vid.paused ? 'Play video' : 'Pause video');
    };
    vbtn.addEventListener('click', () => (vid.paused ? vid.play() : vid.pause()));
    vid.addEventListener('click', () => (vid.paused ? vid.play() : vid.pause()));
    vid.addEventListener('play', sync);
    vid.addEventListener('pause', sync);
    sync();
    chapters.forEach(b => b.addEventListener('click', () => { vid.currentTime = +b.dataset.t; vid.play(); }));
    const tick = () => {
      const t = vid.currentTime;
      chapters.forEach(b => {
        const a = +b.dataset.t, z = +b.dataset.end;
        const p = Math.max(0, Math.min(1, (t - a) / (z - a)));
        b.style.setProperty('--p', p);
        b.classList.toggle('on', t >= a && t < z);
      });
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  /* ---------- Figure 2 ---------- */
  // kept patches per Lembas frame (8 x 4 grid), measured from the paper's Figure 2
  const MASKS = [
    '00000000000000000100000100111100', '00000000010010000000111000000100',
    '11111111111111111111111111111111', '11111111111111111111111111111111',
    '11111100111111001111110011111100', '11111000111111000001000000000000',
    '00000000000010000000110000000000', '11111111111111111111111111111111',
    '00000000000100001011000000110000', '00111111111111111111111111111111',
    '00010000111101000111100001001000', '11111100111111001111111000111110',
  ];
  const lemGrid = $('.lb-grid-lembas');
  if (lemGrid) {
    lemGrid.innerHTML = MASKS.map((m, i) => {
      const k = m.split('1').length - 1;
      return `<figure><img src="media/lem${i}.jpg" alt=""><figcaption>${k}/32<span class="bar"><b style="width:${(k / 32) * 100}%"></b></span></figcaption></figure>`;
    }).join('');
  }
  const fig2 = $('.lb-fig2');
  if (fig2) {
    fig2.addEventListener('click', e => {
      const b = e.target.closest('button[data-view]');
      if (!b) return;
      const v = b.dataset.view;
      $$('button[data-view]', fig2).forEach(x => x.setAttribute('aria-selected', String(x === b)));
      $$('[data-panel]', fig2).forEach(p => { p.hidden = p.dataset.panel !== v; });
    });
  }

  /* ---------- token value chart ---------- */
  const TAU_F = 38, TAU_T = 13.6;
  const tvBox = $('#tv-chart'), tvSlider = $('#tv-slider'), tvOut = $('#tv-out'), tvRead = $('#tv-read');
  const sliderToB = s => Math.round(Math.pow(10, s / 100));
  const bToSlider = b => Math.round(Math.log10(b) * 100);
  let tvB = 38;

  function drawTV() {
    if (!tvBox) return;
    const W = tvBox.clientWidth, H = Math.round(Math.max(220, Math.min(300, W * 0.42)));
    const m = { l: 40, r: 14, t: 12, b: 34 };
    const iw = W - m.l - m.r, ih = H - m.t - m.b;
    const x = b => m.l + (Math.log10(b) / 3) * iw;
    const y = v => m.t + (1 - v) * ih;
    const svg = svgIn(tvBox, W, H);
    svg.setAttribute('aria-label', 'Token value v(b) against tokens per item, log scale from 1 to 1000 tokens');
    const grid = S('g', {}, svg);
    [0, 0.25, 0.5, 0.75, 1].forEach(v => {
      S('line', { x1: m.l, x2: W - m.r, y1: y(v), y2: y(v), stroke: v === 0 ? css('--axis') : css('--line'), 'stroke-width': 1 }, grid);
      text(grid, m.l - 8, y(v) + 4, v === 0 ? '0' : v === 1 ? '1' : String(v), 'ax', { 'text-anchor': 'end' });
    });
    [1, 10, 100, 1000].forEach(b => text(grid, x(b), H - m.b + 18, String(b), 'ax', { 'text-anchor': 'middle' }));
    [2, 3, 5, 20, 30, 50, 200, 300, 500].forEach(b => S('line', { x1: x(b), x2: x(b), y1: y(0), y2: y(0) + 4, stroke: css('--axis') }, grid));
    text(grid, m.l + iw / 2, H - 2, 'tokens per item (log scale)', 'ax', { 'text-anchor': 'middle' });

    const curve = (tau, color) => {
      let d = '';
      for (let i = 0; i <= 200; i++) { const b = Math.pow(10, (3 * i) / 200); d += (i ? 'L' : 'M') + x(b).toFixed(1) + ',' + y(b / (b + tau)).toFixed(1); }
      S('path', { d, fill: 'none', stroke: color, 'stroke-width': 2, 'stroke-linecap': 'round' }, svg);
    };
    curve(TAU_T, css('--text'));
    curve(TAU_F, css('--frame'));
    // half-value markers
    [[TAU_F, '--frame', 'τ = 38'], [TAU_T, '--text', 'τ = 13.6']].forEach(([tau, c, lab], i) => {
      S('line', { x1: x(tau), x2: x(tau), y1: y(0.5), y2: y(0), stroke: css(c), 'stroke-width': 1, opacity: 0.45 }, svg);
      text(svg, x(tau) + (i ? -5 : 5), y(0) - 6, lab, 'ax', { 'text-anchor': i ? 'end' : 'start' });
    });
    text(svg, m.l + 4, y(0.5) - 6, 'half value', 'ax');

    const cursor = S('g', {}, svg);
    const vline = S('line', { y1: m.t, y2: y(0), stroke: css('--ink'), 'stroke-width': 1, opacity: 0.5 }, cursor);
    const dF = S('circle', { r: 5, fill: css('--frame'), stroke: '#fff', 'stroke-width': 2 }, cursor);
    const dT = S('circle', { r: 5, fill: css('--text'), stroke: '#fff', 'stroke-width': 2 }, cursor);
    function place(b) {
      vline.setAttribute('x1', x(b)); vline.setAttribute('x2', x(b));
      dF.setAttribute('cx', x(b)); dF.setAttribute('cy', y(b / (b + TAU_F)));
      dT.setAttribute('cx', x(b)); dT.setAttribute('cy', y(b / (b + TAU_T)));
    }
    place(tvB);
    drawTV.place = place;

    const hit = S('rect', { x: m.l, y: m.t, width: iw, height: ih, fill: 'transparent', style: 'cursor:ew-resize' }, svg);
    const fromEvent = ev => {
      const r = svg.getBoundingClientRect();
      const px = Math.max(0, Math.min(iw, ev.clientX - r.left - m.l));
      return Math.max(1, Math.round(Math.pow(10, (3 * px) / iw)));
    };
    let dragging = false;
    hit.addEventListener('pointerdown', ev => { dragging = true; hit.setPointerCapture(ev.pointerId); setTV(fromEvent(ev)); });
    hit.addEventListener('pointermove', ev => { if (dragging) setTV(fromEvent(ev)); });
    hit.addEventListener('pointerup', () => { dragging = false; });
  }

  function setTV(b) {
    tvB = b;
    tvSlider.value = bToSlider(b);
    tvOut.textContent = b;
    if (drawTV.place) drawTV.place(b);
    const vf = b / (b + TAU_F), vt = b / (b + TAU_T);
    const worthF = Math.pow((b + TAU_F) / TAU_F, 2); // marginal value of token 1 vs token b
    tvRead.innerHTML =
      `At <b>${b}</b> token${b === 1 ? '' : 's'}, a frame keeps <b>${Math.round(vf * 100)}%</b> of its value and a subtitle <b>${Math.round(vt * 100)}%</b>. ` +
      (b > 1 ? `The next frame token is worth <b>1/${worthF < 10 ? worthF.toFixed(1) : Math.round(worthF)}</b> of the first one, so those tokens buy more on another frame.` : 'The first token is the most valuable one.');
  }
  if (tvBox) {
    drawTV();
    setTV(38);
    tvSlider.addEventListener('input', () => setTV(sliderToB(+tvSlider.value)));
    redraws.push(() => { drawTV(); setTV(tvB); });
  }

  /* ---------- BibTeX copy ---------- */
  const copyBtn = $('#bib-copy');
  if (copyBtn) {
    copyBtn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText($('#bib-text').textContent);
        copyBtn.textContent = 'Copied';
      } catch (e) {
        const r = document.createRange(); r.selectNodeContents($('#bib-text'));
        const s = getSelection(); s.removeAllRanges(); s.addRange(r);
        copyBtn.textContent = 'Selected';
      }
      setTimeout(() => (copyBtn.textContent = 'Copy'), 1600);
    });
  }

  /* ---------- section nav highlight ---------- */
  const links = $$('.lb-toc a');
  const targets = links.map(a => $(a.getAttribute('href'))).filter(Boolean);
  if ('IntersectionObserver' in window && targets.length) {
    const io = new IntersectionObserver(entries => {
      entries.forEach(en => {
        if (!en.isIntersecting) return;
        links.forEach(a => a.classList.toggle('on', a.getAttribute('href') === '#' + en.target.id));
      });
    }, { rootMargin: '-45% 0px -50% 0px' });
    targets.forEach(t => io.observe(t));
  }
})();
