/* SoundWeaver project page: the composition-graph demo and the results.
   Shared helpers come from ../lembas/lembas.js (window.LB), the method logic from sw-core.js.
   Result numbers are from Tables 1 and 2 of the paper (arXiv v2). */
(() => {
  'use strict';
  const { $, $$, S, svgIn, css, showTip, hideTip, redraws, seg } = window.LB;
  // the stylesheet sets the fill of chart text, so a per-label colour has to be an inline style
  const text = (parent, x, y, str, cls, attrs = {}) => {
    const t = window.LB.text(parent, x, y, str, cls, attrs);
    if (attrs.fill) t.style.fill = attrs.fill;
    return t;
  };
  const C = window.SWCore;
  const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
  const fmtInt = n => Math.round(n).toLocaleString('en-US');

  /* ---------- 02: Acoustic Composition Graph ---------- */
  const acgBox = $('#acg-chart');
  const A = { seedC: 274, seedP: 45, alpha: 0.25, d: 1, n: 5 };
  const LETTER = 'ABCDEFGH';
  const hexMix = (a, b, t) => {
    const p = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16));
    const x = p(a), z = p(b);
    return `rgb(${x.map((v, i) => Math.round(v + (z[i] - v) * t)).join(',')})`;
  };

  function drawACG() {
    if (!acgBox) return;
    const cache = C.makeCache(A.seedC), rho = C.relevance(cache, A.seedP);
    const res = C.search(cache, rho, A.alpha, A.d, A.n), single = C.bestSingle(cache, rho, A.n);
    const { K, S: NS, seg: segs } = cache;
    const W = acgBox.clientWidth, narrow = W < 560;
    const lw = narrow ? 30 : 68, gx = narrow ? 6 : 14, rh = narrow ? 34 : 40, gy = narrow ? 12 : 14, top = 20;
    const cw = (W - lw - (NS - 1) * gx) / NS;
    const H = top + K * (rh + gy);
    const nx = pos => lw + pos * (cw + gx), ny = a => top + a * (rh + gy);
    const svg = svgIn(acgBox, W, H);
    svg.setAttribute('aria-label', `Synthetic cache of ${K} audios with ${NS} segments each, and the path of ${A.n} segments found by the dynamic program`);
    text(svg, lw, 11, narrow ? 'segments over time →' : 'segments of each cached audio, in time order →', 'lane');
    const fill0 = css('--frame-3'), fill1 = css('--frame'), ink = css('--ink'), orange = css('--text');
    const onPath = new Map();
    res.path.forEach((v, i) => onPath.set(v, (onPath.get(v) || '') + LETTER[i]));

    for (let a = 0; a < K; a++) text(svg, 0, ny(a) + rh / 2 + 4, narrow ? `${a + 1}` : `Audio ${a + 1}`, 'lab');
    const fmtW = w => 'ω = ' + (Math.abs(w) >= 10 ? w.toFixed(0) : w.toFixed(2)).replace('-', '−');
    const hoverG = S('g', {}, null), nodeG = S('g', {}, svg);
    svg.appendChild(hoverG);
    const pathG = S('g', {}, svg);

    // outgoing edges of every segment, for hover
    const out = segs.map(() => []);
    res.inc.forEach((list, v) => list.forEach(([u, w]) => out[u].push([v, w])));
    const cx = v => nx(segs[v].pos), cy = v => ny(segs[v].audio) + rh / 2;

    segs.forEach(s => {
      const t = clamp((rho[s.id] - 0.08) / 0.64);
      const g = S('g', { class: 'node' }, nodeG);
      S('rect', { x: nx(s.pos), y: ny(s.audio), width: cw, height: rh, rx: 6, fill: hexMix(fill0, fill1, t), stroke: onPath.has(s.id) ? ink : 'none', 'stroke-width': 2 }, g);
      text(g, nx(s.pos) + cw - 7, ny(s.audio) + rh / 2 + 4, rho[s.id].toFixed(2), 'ax', { 'text-anchor': 'end', fill: t > 0.5 ? '#fff' : css('--ink-2') });
      // the d-token prefix of the segment's first frame (the first token when d = 0, where it is not used)
      if (!narrow) text(g, nx(s.pos) + 8, ny(s.audio) + rh / 2 + 4, s.tok.slice(0, Math.max(1, A.d)).join(''), 'tok', { fill: t > 0.5 ? '#fff' : css('--mute'), opacity: A.d ? 1 : 0.45 });
      const hit = S('rect', { x: nx(s.pos) - gx / 2, y: ny(s.audio) - gy / 2, width: cw + gx, height: rh + gy, fill: 'transparent' }, g);
      hit.addEventListener('pointerenter', () => {
        hoverG.innerHTML = '';
        out[s.id].forEach(([v, w]) => {
          if (w === 0) return;
          S('line', { x1: cx(s.id) + cw, y1: cy(s.id), x2: cx(v), y2: cy(v), stroke: orange, 'stroke-width': 1.2, opacity: 0.55 }, hoverG);
          S('rect', { x: cx(v), y: cy(v) - rh / 2, width: cw, height: rh, rx: 6, fill: 'none', stroke: orange, 'stroke-width': 1.5 }, hoverG);
          if (!narrow) text(hoverG, cx(v) + cw - 2, cy(v) - rh / 2 - 3, fmtW(w), 'ax', { 'text-anchor': 'end', fill: orange });
        });
      });
      hit.addEventListener('pointermove', ev => {
        const cr = out[s.id].filter(e => e[1] !== 0).sort((a, b) => b[1] - a[1]), nc = cr.length;
        const best = cr.slice(0, 3).map(([v, w]) => `Audio ${segs[v].audio + 1} seg. ${segs[v].pos + 1} (${fmtW(w)})`).join(', ');
        showTip(`<b>Audio ${s.audio + 1}, segment ${s.pos + 1}</b><br><span class="k">prompt alignment ρ</span> ${rho[s.id].toFixed(2)}<br><span class="k">first-frame tokens</span> (${s.tok.join(', ')})<br>` +
          (cache.next[s.id] < 0 ? 'last segment of its audio: no outgoing edge' : `${nc} cross-audio transition${nc === 1 ? '' : 's'} admitted at <i>d</i> = ${A.d}` + (nc ? `<br><span class="k">smallest penalties</span> ${best}` : '')), ev);
      });
      hit.addEventListener('pointerleave', () => { hoverG.innerHTML = ''; hideTip(); });
    });

    // whole-clip reuse for comparison: the best run of n consecutive segments of one audio
    S('rect', { x: nx(single.start) - 3, y: ny(single.audio) - 3, width: (single.len - 1) * (cw + gx) + cw + 6, height: rh + 6, rx: 8, fill: 'none', stroke: css('--base'), 'stroke-width': 1.5, 'stroke-dasharray': '5 4' }, pathG);

    // the path: continuations in ink, cross-audio transitions in orange
    const wLabels = [];
    res.path.forEach((v, i) => {
      if (!i) return;
      const u = res.path[i - 1], crossEdge = res.omega[i - 1] !== 0;
      const x1 = cx(u) + cw, y1 = cy(u), x2 = cx(v), y2 = cy(v);
      if (!crossEdge) {
        S('line', { x1: x1 + 1, y1, x2: x2 - 5, y2, stroke: ink, 'stroke-width': 2 }, pathG);
        S('path', { d: `M${x2 - 6},${y2 - 4}L${x2 - 1},${y2}L${x2 - 6},${y2 + 4}Z`, fill: ink }, pathG);
      } else if (x2 > x1 + 8) {
        const k = Math.max(26, (x2 - x1) * 0.45), dpath = `M${x1},${y1}C${x1 + k},${y1} ${x2 - k},${y2} ${x2 - 6},${y2}`;
        S('path', { d: dpath, fill: 'none', stroke: '#fff', 'stroke-width': 5, opacity: 0.9 }, pathG);
        S('path', { d: dpath, fill: 'none', stroke: orange, 'stroke-width': 2 }, pathG);
        S('path', { d: `M${x2 - 7},${y2 - 4.5}L${x2 - 1},${y2}L${x2 - 7},${y2 + 4.5}Z`, fill: orange }, pathG);
        wLabels.push([(x1 + x2) / 2, (y1 + y2) / 2, res.omega[i - 1]]);
      } else {
        // the target lies at an earlier position: leave through the top or bottom edge instead
        const up = y2 < y1, sgn = up ? -1 : 1;
        const ax = cx(u) + cw * 0.62, ay = y1 + sgn * rh / 2, bx = cx(v) + cw * 0.62, by = y2 - sgn * rh / 2;
        const k = Math.max(gy * 0.9, Math.abs(by - ay) * 0.6);
        const dpath = `M${ax},${ay}C${ax},${ay + sgn * k} ${bx},${by - sgn * k} ${bx},${by - sgn * 6}`;
        S('path', { d: dpath, fill: 'none', stroke: '#fff', 'stroke-width': 5, opacity: 0.9 }, pathG);
        S('path', { d: dpath, fill: 'none', stroke: orange, 'stroke-width': 2 }, pathG);
        S('path', { d: `M${bx - 4.5},${by - sgn * 7}L${bx},${by - sgn}L${bx + 4.5},${by - sgn * 7}Z`, fill: orange }, pathG);
        wLabels.push([(ax + bx) / 2, (ay + by) / 2, res.omega[i - 1]]);
      }
    });
    // the penalty of each cross-audio transition on the path
    if (!narrow) wLabels.forEach(([mx, my, w]) => {
      const tw = 74;
      S('rect', { x: mx - tw / 2, y: my - 9, width: tw, height: 18, rx: 9, fill: '#fff', stroke: orange, 'stroke-width': 1 }, pathG);
      text(pathG, mx, my + 4, fmtW(w), 'ax', { 'text-anchor': 'middle', fill: orange });
    });
    onPath.forEach((letters, v) => {
      // the badge sits on the corner of the segment so that it covers neither the token nor the score
      const wB = 16 + (letters.length - 1) * 9;
      const bx = cx(v) - 6, by = ny(segs[v].audio) + 1;
      S('rect', { x: bx, y: by - 9, width: wB, height: 18, rx: 9, fill: ink }, pathG);
      text(pathG, bx + wB / 2, by + 4, letters.split('').join(','), 'ax', { 'text-anchor': 'middle', fill: '#fff', 'font-weight': 700 });
    });

    // composed prior
    $('#acg-prior').innerHTML = res.path.map((v, i) => {
      const cut = i > 0 && res.omega[i - 1] !== 0;
      return `<div class="blk${cut ? ' cut' : ''}" title="prompt alignment ${rho[v].toFixed(2)}${cut ? `, transition penalty ${res.omega[i - 1].toFixed(2)}` : ''}"><b>${LETTER[i]}</b>${narrow ? `${segs[v].audio + 1}.${segs[v].pos + 1}` : `Audio ${segs[v].audio + 1} · seg. ${segs[v].pos + 1}`}</div>`;
    }).join('');

    $('#acg-stats').innerHTML =
      `<dt>Path objective</dt><dd>${res.objective.toFixed(3)}</dd>` +
      `<dt>Cross-audio transitions on the path</dt><dd>${res.switches} of ${A.n - 1}</dd>` +
      `<dt>Transition penalty Σω</dt><dd>${res.sumOmega === 0 ? '0' : res.sumOmega.toFixed(2).replace('-', '−')}</dd>` +
      `<dt>Cross-audio edges admitted</dt><dd>${fmtInt(res.cross)}</dd>`;
    const rows = [['Best single audio', single.sumRho / single.len, false], ['Composed path', res.sumRho / A.n, true]];
    $('#acg-compare').innerHTML = rows.map(([n, v, me]) =>
      `<div class="lb-cmp-row${me ? ' me' : ''}"><span>${n}</span><span class="track"><b style="width:${(v / 0.72) * 100}%"></b></span><span>${v.toFixed(3)}</span></div>`).join('');
    $('#acg-alpha-out').textContent = A.alpha.toFixed(2);
    $('#acg-n-out').textContent = A.n;
  }
  if (acgBox) {
    A.d = +seg($('#acg-d'), 'd', v => { A.d = +v; drawACG(); });
    $('#acg-alpha').addEventListener('input', e => { A.alpha = +e.target.value; drawACG(); });
    $('#acg-n').addEventListener('input', e => { A.n = +e.target.value; drawACG(); });
    $('#acg-prompt').addEventListener('click', () => { A.seedP = (A.seedP * 31 + 17) % 100003; drawACG(); });
    $('#acg-cache').addEventListener('click', () => { A.seedC = (A.seedC * 29 + 11) % 100003; A.seedP = (A.seedP * 31 + 17) % 100003; drawACG(); });
    drawACG();
    redraws.push(drawACG);
  }

  /* ---------- 04: results (Table 1) ---------- */
  // fd, kl, clap, ccds, ps (LLM-judged win rate against Vanilla), ovl, rel (human win rates), latency (s)
  const T1 = {
    aldm: [
      { n: 'Vanilla', v: [30.00, 1.56, 0.41, 0.72, null, null, null, 3.95] },
      { n: 'TeaCache', v: [43.86, 1.87, 0.36, 0.74, 0.33, null, null, 2.67] },
      { n: 'DeepCache', v: [39.68, 1.73, 0.38, 0.78, 0.30, null, null, 1.68] },
      { n: 'MoDM', v: [25.54, 1.78, 0.39, 0.78, 0.37, null, null, 2.81] },
      { n: 'SoundWeaver', sup: 'S', me: true, v: [23.81, 1.41, 0.44, 0.75, 0.41, 0.43, 0.61, 2.12] },
      { n: 'SoundWeaver', sup: 'R', me: true, v: [20.53, 1.50, 0.44, 0.72, 0.40, 0.68, 0.70, 2.67] },
      { n: 'w/o ACG', abl: true, v: [22.63, 1.68, 0.41, 0.82, 0.37, null, null, 2.62] },
      { n: 'w/o SG', abl: true, v: [24.08, 1.45, 0.42, 0.79, 0.36, null, null, 2.63] },
    ],
    sao: [
      { n: 'Vanilla', v: [35.04, 1.98, 0.29, 0.65, null, null, null, 14.66] },
      { n: 'TeaCache', v: [41.38, 2.00, 0.27, 0.68, 0.43, null, null, 8.45] },
      { n: 'SmoothCache', v: [36.27, 2.01, 0.27, 0.67, 0.42, null, null, 12.61] },
      { n: 'MoDM', v: [36.99, 1.88, 0.29, 0.67, 0.37, null, null, 8.41] },
      { n: 'SoundWeaver', sup: 'S', me: true, v: [27.88, 1.72, 0.36, 0.69, 0.50, 0.30, 0.43, 6.10] },
      { n: 'SoundWeaver', sup: 'R', me: true, v: [27.48, 1.72, 0.34, 0.64, 0.42, 0.70, 0.59, 3.92] },
      { n: 'w/o ACG', abl: true, v: [29.30, 1.83, 0.33, 0.81, 0.38, null, null, 4.39] },
      { n: 'w/o SG', abl: true, v: [27.96, 1.65, 0.33, 0.72, 0.43, null, null, 4.69] },
    ],
  };
  const BACK = { aldm: 'AudioLDM 2', sao: 'Stable Audio Open' };
  const MET = {
    fd: { i: 0, name: 'FD', up: false, dp: 2, note: 'Fréchet distance (FD) measures the distributional similarity of the generated audio to reference audio; lower is better.' },
    kl: { i: 1, name: 'KL', up: false, dp: 2, note: 'KL compares the acoustic-event posteriors of generated and reference audio; lower is better.' },
    clap: { i: 2, name: 'CLAP', up: true, dp: 2, note: 'CLAP measures text–audio semantic alignment; higher is better.' },
    ccds: { i: 3, name: 'CCDS', up: false, dp: 2, note: 'CCDS is the CLAP similarity of two outputs generated from different seeds; lower means more diverse outputs.' },
    ps: { i: 4, name: 'PS', up: true, dp: 2, note: 'The preference score (PS) is the fraction of pairwise comparisons against Vanilla that an LLM judge awards to the method, over 100 audio pairs.' },
  };
  const HUMAN = {
    aldm: 'In the listening study, participants preferred SoundWeaver<sup>R</sup> over Vanilla in 68% of comparisons for overall quality and 70% for relevance, and SoundWeaver<sup>S</sup> in 43% and 61%.',
    sao: 'In the listening study, participants preferred SoundWeaver<sup>R</sup> over Vanilla in 70% of comparisons for overall quality and 59% for relevance, and SoundWeaver<sup>S</sup> in 30% and 43%.',
  };
  const R = { bk: 'sao', met: 'fd' };
  const label = r => r.n + (r.sup ? ` (${r.sup === 'R' ? 'real-audio cache' : 'synthetic cache'})` : '');

  function drawMain() {
    const box = $('#res-chart');
    if (!box) return;
    const W = box.clientWidth, narrow = W < 600;
    const rows = T1[R.bk].filter(r => !r.abl), met = MET[R.met];
    const lw = narrow ? 104 : 236, cwid = narrow ? 92 : 230, gap = narrow ? 8 : 26;
    const pw = W - lw - cwid - gap * 2;
    const rh = 32, top = 26, H = top + rows.length * rh + 22;
    const vals = rows.map(r => r.v[met.i]).filter(v => v != null);
    const span = Math.max(...vals) - Math.min(...vals) || 1;
    const lo = Math.min(...vals) - span * 0.12, hi = Math.max(...vals) + span * (narrow ? 0.6 : 0.16);
    const x = v => lw + gap + ((v - lo) / (hi - lo)) * pw;
    const maxL = Math.max(...rows.map(r => r.v[7]));
    const xl = t => W - cwid + (t / maxL) * (cwid - (narrow ? 44 : 96));
    const van = rows[0].v[7];
    const svg = svgIn(box, W, H);
    svg.setAttribute('aria-label', `${met.name} and latency per method on ${BACK[R.bk]}`);
    text(svg, lw + gap, 12, narrow ? `${met.name} ${met.up ? '↑' : '↓'}` : `${met.name} ${met.up ? '(higher is better)' : '(lower is better)'}`, 'lane');
    text(svg, W - cwid, 12, 'Latency (s)', 'lane');
    rows.forEach((r, k) => {
      const yy = top + k * rh + rh / 2, v = r.v[met.i], lat = r.v[7];
      const name = narrow ? r.n.replace('SoundWeaver', 'SW') + (r.sup ? ` ${r.sup}` : '') : label(r);
      text(svg, 0, yy + 4, name, 'lab', r.me ? { 'font-weight': 700 } : {});
      S('line', { x1: lw + gap, x2: lw + gap + pw, y1: yy, y2: yy, stroke: css('--line') }, svg);
      if (v == null) text(svg, lw + gap, yy + 4, 'reference of the comparison', 'ax');
      else {
        S('circle', { cx: x(v), cy: yy, r: r.me ? 6.5 : 5, fill: r.me ? css('--frame') : css('--base'), stroke: '#fff', 'stroke-width': 2 }, svg);
        text(svg, x(v) + 11, yy + 4, v.toFixed(met.dp), r.me ? 'lab' : 'ax', r.me ? { 'font-weight': 700 } : {});
      }
      S('rect', { x: W - cwid, y: yy - 3, width: Math.max(4, xl(lat) - (W - cwid)), height: 6, rx: 3, fill: r.me ? css('--frame') : css('--base') }, svg);
      text(svg, xl(lat) + 6, yy + 4, lat.toFixed(2) + (k && !narrow ? ` · ${(van / lat).toFixed(1)}×` : ''), 'ax', r.me ? { fill: css('--ink'), 'font-weight': 700 } : {});
      const hit = S('rect', { x: 0, y: yy - rh / 2, width: W, height: rh, fill: 'transparent' }, svg);
      hit.addEventListener('pointermove', ev => showTip(`<b>${label(r)}</b><br>` +
        ['fd', 'kl', 'clap', 'ccds', 'ps'].map(m => `<span class="k">${MET[m].name}</span> ${r.v[MET[m].i] == null ? '–' : r.v[MET[m].i].toFixed(2)}`).join(' &nbsp;') +
        `<br><span class="k">latency</span> ${lat.toFixed(2)} s${k ? ` <span class="k">(${(van / lat).toFixed(2)}× vs Vanilla)</span>` : ''}`, ev));
      hit.addEventListener('pointerleave', hideTip);
    });
    $('#res-title').textContent = `${met.name} and latency on ${BACK[R.bk]}`;
    $('#res-note').innerHTML = met.note + ' ' + HUMAN[R.bk];
  }

  function cell(v, dp = 2) { return v == null ? '–' : v.toFixed(dp); }
  function drawTables() {
    const abl = $('#abl-chart');
    if (abl) {
      const pick = bk => T1[bk].filter(r => r.abl || r.sup === 'R');
      abl.innerHTML = '<table class="lb-table"><thead><tr><th></th><th>FD ↓</th><th>KL ↓</th><th>CLAP ↑</th><th>CCDS ↓</th><th>PS ↑</th><th>Latency (s)</th></tr></thead><tbody>' +
        ['aldm', 'sao'].map(bk => `<tr class="grp"><td colspan="7">${BACK[bk]}</td></tr>` + pick(bk).map(r =>
          `<tr class="${r.me ? 'me' : ''}"><td>${r.me ? 'SoundWeaver<sup>R</sup>' : r.n}</td>${[0, 1, 2, 3, 4].map(i => `<td>${cell(r.v[i])}</td>`).join('')}<td>${r.v[7].toFixed(2)}</td></tr>`).join('')).join('') +
        '</tbody></table>';
    }
    const full = $('#res-table');
    if (full) {
      full.innerHTML = '<table class="lb-table"><thead><tr><th>Method</th><th>FD ↓</th><th>KL ↓</th><th>CLAP ↑</th><th>CCDS ↓</th><th>PS ↑</th><th>OVL ↑</th><th>REL ↑</th><th>Latency (s) ↓</th><th>Speedup ↑</th></tr></thead><tbody>' +
        ['aldm', 'sao'].map(bk => `<tr class="grp"><td colspan="10">${BACK[bk]}</td></tr>` + T1[bk].map((r, k) =>
          `<tr class="${r.me ? 'me' : ''}"><td>${r.n}${r.sup ? `<sup>${r.sup}</sup>` : ''}</td>${[0, 1, 2, 3, 4, 5, 6].map(i => `<td>${cell(r.v[i])}</td>`).join('')}<td>${r.v[7].toFixed(2)}</td><td>${k ? (T1[bk][0].v[7] / r.v[7]).toFixed(1) + '×' : '–'}</td></tr>`).join('')).join('') +
        '</tbody></table><p class="lb-note">S: synthetic-audio cache. R: real-audio cache. PS, OVL and REL are win rates against Vanilla. w/o ACG and w/o SG ablate the real-audio variant.</p>';
    }
    const cs = $('#cache-table');
    if (cs) {
      const rowsC = [['100', '0.04 GB', 0.38, 3.47, 0.29, 4.90], ['500', '0.20 GB', 0.39, 3.05, 0.29, 3.96], ['1K', '0.39 GB', 0.42, 2.55, 0.30, 3.49], ['5K', '1.97 GB', 0.43, 2.04, 0.36, 3.19]];
      cs.innerHTML = '<table class="lb-table"><thead><tr><th rowspan="2">Cache size</th><th rowspan="2">Memory</th><th colspan="2">AudioLDM 2</th><th colspan="2">Stable Audio Open</th></tr><tr><th>CLAP ↑</th><th>Latency (s) ↓</th><th>CLAP ↑</th><th>Latency (s) ↓</th></tr></thead><tbody>' +
        rowsC.map(r => `<tr><td>${r[0]}</td><td>${r[1]}</td><td>${r[2].toFixed(2)}</td><td>${r[3].toFixed(2)}</td><td>${r[4].toFixed(2)}</td><td>${r[5].toFixed(2)}</td></tr>`).join('') + '</tbody></table>';
    }
  }

  // per-request time of the two SoundWeaver components against vanilla generation (Section 04, Table 1)
  function drawOver() {
    const box = $('#over-chart');
    if (!box) return;
    const W = box.clientWidth, narrow = W < 420;
    const rows = [['ACG search', 79, '68–79 ms', true], ['Skip Gater', 29, '27–29 ms', true], ['Vanilla, AudioLDM 2', 3950, '3.95 s', false], ['Vanilla, Stable Audio Open', 14660, '14.66 s', false]];
    const lw = narrow ? 128 : 178, rw = 70, rh = 28, top = 22, H = top + rows.length * rh + 6;
    const pw = W - lw - rw;
    const svg = svgIn(box, W, H);
    svg.setAttribute('aria-label', 'Median time per request of ACG search and the Skip Gater, against the latency of vanilla generation');
    text(svg, lw, 12, 'time per request', 'lane');
    rows.forEach(([n, ms, lab, me], k) => {
      const yy = top + k * rh + rh / 2, w = Math.max(3, (ms / 14660) * pw);
      text(svg, 0, yy + 4, narrow ? n.replace('Stable Audio Open', 'SAO') : n, 'lab', me ? { 'font-weight': 700 } : {});
      S('rect', { x: lw, y: yy - 4, width: w, height: 8, rx: 3, fill: me ? css('--frame') : css('--base') }, svg);
      text(svg, lw + w + 7, yy + 4, lab, 'ax', me ? { fill: css('--ink'), 'font-weight': 700 } : {});
    });
  }

  if ($('#res-chart')) {
    R.bk = seg($('#res-backbone'), 'v', v => { R.bk = v; drawMain(); }) || R.bk;
    R.met = seg($('#res-metric'), 'v', v => { R.met = v; drawMain(); }) || R.met;
    drawMain();
    drawTables();
    drawOver();
    redraws.push(drawMain, drawOver);
  }
  if (window.LB.renderMath) window.LB.renderMath();
})();
