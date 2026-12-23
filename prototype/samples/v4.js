/* 4 结线：谁修饰谁、哪个词是什么意思，都用一根线连起来。收藏就是在线头打一个结 */
{
const leaf = (x, i, c = '') => i ? h`<button class="lf ${c}${has(pick(i).t) ? ' on' : ''}" data-a="save" data-i="${i}" aria-pressed="${has(pick(i).t)}"><s></s>${x}</button>` : h`<div class="lf ${c}"><s></s>${x}</div>`;
const own = r => r.kind == 'word' || r.kind == 'phrase';
const legend = r => h`<p class="lg">${[['n', '名词'], ['j', '形容词'], ['v', '动词'], ['d', '副词']].filter(([g]) => r.parts.some(p => !isX(p) && group(p) == g)).map(([g, t]) => h`<span class="${g}">${t}</span>`)}<em>点一下词，可以单独收藏它</em></p>`;
const words = r => h`<div class="wd"><div class="tx" lang="${r.lang}">${toks(r)}</div><svg class="ar" aria-hidden="true"></svg></div>`;
const res = r => own(r)
  ? h`<div class="web side"><div class="core"><small lang="${r.lang}">${r.read}</small><p class="hq" lang="${r.lang}">${r.q}</p><p class="hm">${r.mean}</p><div class="ac">${saveB('all')}${sayB(r.q)}</div></div>
    <div class="lv">${r.kind == 'phrase' ? r.parts.map((p, i) => isP(p) || isX(p) ? '' : leaf(h`<b lang="${r.lang}">${p.t}</b><span>${p.m}</span>`, 'p' + i, group(p))) : ''}${r.senses.map(s => leaf(h`<b>${s.m}</b><q lang="${r.lang}">${s.t}</q><p>${s.z}</p>`, '', 'v'))}${r.near.map((n, i) => leaf(h`<b lang="${r.lang}">${n.t}</b><span>${n.m}</span>`, 'c' + i, 'n'))}${leaf(h`<p>${r.note}</p>`, '', 'd')}</div><svg class="ar" aria-hidden="true"></svg></div>${foot(r)}`
  : h`${r.kind == 'image' ? h`<div class="web shot"><div class="core">${pic(r)}${r.src ? '' : r.lines.map(l => l.at ? h`<s class="bx" style="left:${l.at[0]}%;top:${l.at[1]}%;width:${l.at[2]}%;height:${l.at[3]}%"></s>` : '')}</div><div class="lv">${r.lines.map((l, i) => leaf(h`<b lang="${r.lang}">${l.t}</b><span>${l.m}</span>`, '', 'njvd'[i % 4]))}</div><svg class="ar" aria-hidden="true"></svg></div>` : ''}
    <div class="bd">${words(r)}<div>${legend(r)}<div class="ms"><p class="hm">${r.mean}</p><div class="ac">${saveB('all')}${sayB(r.q)}</div></div>
    <div class="cols">${r.gram.map((g, i) => leaf(h`<b lang="${r.lang}">${g.t}</b><span>${g.m}</span><p>${g.d}</p>`, 'g' + i, 'j'))}${leaf(h`<b>${r.kind == 'image' ? '这是什么' : '结构'}</b><p>${r.note}</p>`, '', 'd')}</div></div></div>${foot(r)}`;
const foot = r => r.more.length ? h`<div class="ft">${qaF(r)}</div>` : '';
V.push({
  name: '结线', sw: ['#29252b', '#ff9178'], desc: '谁修饰谁、哪个词是什么意思，都用线连起来，收藏就是在线头打个结',
  page: () => h`<header><nav>${navF()}</nav></header><div class="pg" data-sc><div class="in">${S.view == 'fav'
    ? h`<div class="cols fv">${favs(f => h`<div class="lf on n"><s></s><button data-a="open" data-t="${f.t}"><b lang="ja">${f.t}</b><span>${f.m}</span></button><button class="ib" data-a="drop" data-t="${f.t}" aria-label="取消收藏">${I('x')}</button></div>`)}</div>`
    : S.busy || S.err ? wait() : S.view == 'res' ? res(S.r)
    : h`<div class="web hang"><div class="lv">${tryF((k, r) => h`<button class="lf ${{ word: 'n', phrase: 'j', sentence: 'v', image: 'd' }[k]} e-${k}" data-a="ex" data-k="${k}">${k == 'image' ? NOTICE : h`<b lang="ja">${r.q}</b>`}<span>${NAME[k]}</span><s></s></button>`)}</div><svg class="ar" aria-hidden="true"></svg></div>`}</div></div><div class="dk">${askF('单词、短语、句子，或一张图片')}</div>`,
  after(f) {
    const C = { n: 1, j: 1, v: 1, d: 1 }, cls = e => [...e.classList].find(c => C[c]) || 'n', rel = (e, o) => { const r = e.getBoundingClientRect(), b = o.getBoundingClientRect(); return { l: r.left - b.left, r: r.right - b.left, t: r.top - b.top, b: r.bottom - b.top, x: r.left - b.left + r.width / 2, y: r.top - b.top + r.height / 2 } }, nar = f.clientWidth < 760;
    /* 线团：从中间的词、图片或输入框连到每一条 */
    const w = $('.web', f), n = v => Math.round(v * 10) / 10;
    if (w) {
      const L = $$('.lf', w), core = $('.core', w), hang = w.classList.contains('hang'), bx = $$('.bx', w); let c = core && rel(core, w);
      $('.ar', w).innerHTML = L.map((e, i) => {
        const d = rel($('s', e), w); let p;
        if (hang) { const q = rel($('.dk .ask', f), w); p = nar ? `M2 ${n(q.t)}V${n(d.y + 10)}Q2 ${n(d.y)} ${n(d.l)} ${n(d.y)}` : `M${n(q.x)} ${n(q.t)}C${n(q.x)} ${n(q.t - 130)} ${n(d.x)} ${n(d.y + 150)} ${n(d.x)} ${n(d.y)}` }
        else if (nar) p = `M10 ${n(c.b + 4)}V${n(d.y - 12)}Q10 ${n(d.y)} ${n(d.l)} ${n(d.y)}`;
        else { const s = bx[i] ? rel(bx[i], w) : { r: c.r + 6, y: c.t + (c.b - c.t) * (bx.length || !w.classList.contains('shot') ? .5 : (i + .5) / L.length) }, m = (s.r + d.l) / 2; p = `M${n(s.r)} ${n(s.y)}C${n(m)} ${n(s.y)} ${n(m)} ${n(d.y)} ${n(d.l)} ${n(d.y)}` }
        return `<path class="${cls(e)}" d="${p}"/>`;
      }).join('');
    }
    /* 句子：从修饰的词连到被修饰的词。一行放得下就横着，放不下就竖着 */
    const b = $('.wd', f); if (!b) return; const tx = $('.tx', b), sv = $('.ar', b); b.classList.remove('vt');
    const vt = nar || tx.scrollWidth > b.clientWidth + 1; b.classList.toggle('vt', vt);
    const T = $$('.t', tx), P = S.r.parts; let mx = 0;
    const A = P.map((p, i) => p.to != null && P[p.to] && p.to != i && !isX(p) && !isP(p) ? { i, to: p.to, g: group(p) } : 0).filter(Boolean).map(a => {
      const s = rel($('b', T[a.i]), b), e = rel($('b', T[a.to]), b), k = vt ? Math.min(74, 14 + Math.abs(e.y - s.y) * .3) : Math.min(150, 26 + Math.abs(e.x - s.x) * .34); mx = Math.max(mx, k); return { ...a, s, e, k };
    });
    if (!vt) b.style.setProperty('--h', Math.round(mx + 6) + 'px'); const o = vt ? 0 : rel($('b', T[0]), b).t - A[0]?.s.t || 0;
    sv.innerHTML = A.map(a => { const h = a.k * 1.333, v = a.to > a.i ? 5 : -5; const d = vt ? `M${n(a.s.l - 9)} ${n(a.s.y + v)}C${n(a.s.l - 9 - h)} ${n(a.s.y + v)} ${n(a.s.l - 9 - h)} ${n(a.e.y - v)} ${n(a.s.l - 9)} ${n(a.e.y - v)}` : `M${n(a.s.x + v)} ${n(a.s.t + o - 26)}C${n(a.s.x + v)} ${n(a.s.t + o - 26 - h)} ${n(a.e.x - v)} ${n(a.s.t + o - 26 - h)} ${n(a.e.x - v)} ${n(a.s.t + o - 26)}`; return `<path class="${a.g}" data-f="${a.i}" data-g="${a.to}" d="${d}"/>` }).join('');
  }
});
/* 指到一个词，只亮和它有关的线 */
document.addEventListener('pointerover', e => {
  const b = $('#app.v4 .wd'); if (!b) return; const t = e.target.closest?.('.wd .t[data-n]'), n = t?.dataset.n, ps = $$('.ar path', b); b.classList.toggle('foc', !!t && ps.some(p => p.dataset.f == n || p.dataset.g == n));
  const rel = new Set([n]); ps.forEach(p => { const on = p.dataset.f == n || p.dataset.g == n; p.classList.toggle('hi', on); if (on) { rel.add(p.dataset.f); rel.add(p.dataset.g) } }); $$('.t', b).forEach(x => x.classList.toggle('hi', rel.has(x.dataset.n)));
});
}
