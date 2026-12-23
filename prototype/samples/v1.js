/* 1 青铅笔：正文在中间，解释是校样上的批注，用铅笔线从词引到两边 */
{
const ring = new Raw('<svg class="ring" viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden="true"><path d="M16 9C34 1 78 0 92 11s2 25-24 28S6 37 3 23 24 3 58 3"/></svg>');
/* 批注：data-n 是引线出发的词。句子里每个实词一条；单词和短语则是来源、义项、相近的词 */
const memo = r => r.kind == 'word' || r.kind == 'phrase'
  ? [r.senses.map(s => h`<div class="m" data-n="${r.parts.length - 1}" data-s="r"><b>${s.m}</b><q lang="${r.lang}">${s.t}</q><p>${s.z}</p></div>`),
    r.note && h`<div class="m" data-n="0" data-s="l"><p class="lg">${r.note}</p></div>`,
    r.near.length > 0 && h`<div class="m" data-n="0" data-s="l"><p>相近的词</p>${r.near.map((n, k) => h`<button class="nr${has(n.t) ? ' on' : ''}" data-a="save" data-i="c${k}" aria-pressed="${has(n.t)}"><span lang="${r.lang}">${n.t}</span>${n.m}${ring}</button>`)}</div>`]
  : r.parts.map((p, i) => isX(p) || isP(p) ? '' : h`<button class="m${has(p.b) ? ' on' : ''}" data-n="${i}" data-a="save" data-i="p${i}" aria-pressed="${has(p.b)}"><b>${p.m}</b><p>${p.p}${p.b != p.t ? h`，原形 <span lang="${r.lang}">${p.b}</span>` : ''}</p></button>`);
const text = r => r.kind == 'word' ? h`<span class="t" data-n="0"><small>${r.read}</small><b>${r.q}</b></span>` : toks(r);
const sheet = r => h`<div class="sheet" data-sc><div class="in">
${r.kind == 'image' ? h`<div class="ph">${pic(r)}</div>` : ''}
<div class="tx" lang="${r.lang}">${text(r)}</div>
<p class="tr">${r.mean}</p><div class="ac">${saveB('all')}${sayB(r.q)}${r.senses.length ? '' : hint}</div>
<div class="mm">${memo(r)}</div>
<div class="nt">${r.senses.length ? '' : h`<div><h3>${r.kind == 'image' ? '这是什么' : '结构'}</h3><p>${r.note}</p></div>`}${r.gram.length ? h`<div><h3>语法</h3>${r.gram.map((g, i) => h`<button class="gm${has(g.t) ? ' on' : ''}" data-a="save" data-i="g${i}" aria-pressed="${has(g.t)}"><b lang="${r.lang}">${g.t}${ring}</b><span>${g.m}</span><p>${g.d}</p></button>`)}</div>` : ''}${r.more.length ? h`<div><h3>接着问</h3>${qaF(r)}</div>` : ''}</div>
<svg class="ln" aria-hidden="true"></svg></div></div>`;
const LAB = { word: '查一个单词', phrase: '查一个短语', sentence: '查一整句话', image: '查一张图片' };
V.push({
  name: '青铅笔', sw: ['#fff', '#2456d6'], desc: '像校样上的批注：正文在中间，解释用铅笔线引到两边，收藏就是圈起来',
  page: () => h`<header class="hd"><nav>${navF()}</nav>${askF('写下想查的，或放一张图片')}</header>${S.view == 'fav'
    ? h`<div class="sheet" data-sc><ul class="fv">${favs(f => h`<li><button data-a="open" data-t="${f.t}" class="on"><b lang="ja">${f.t}</b>${ring}</button><span>${f.m}</span><button class="ib" data-a="drop" data-t="${f.t}" aria-label="取消收藏">${I('x')}</button></li>`)}</ul></div>`
    : S.busy || S.err ? wait() : S.view == 'res' ? sheet(S.r)
    : h`<div class="sheet" data-sc><div class="st">${tryF((k, r) => h`<button data-a="ex" data-k="${k}" class="e-${k}">${k == 'image' ? h`<span class="ph">${NOTICE}</span>` : h`<b lang="ja">${r.q}</b>`}<span>${LAB[k]}</span>${ring}</button>`)}</div></div>`}`,
  after(f) {
    const box = $('.in', f); if (!box || !S.r) return;
    const sv = $('.ln', f), mm = $('.mm', f), W = box.clientWidth, wide = W >= 940, tx = $('.tx', f), T = $$('.tx .t', f);
    box.classList.toggle('wide', wide); sv.innerHTML = ''; mm.style.minHeight = ''; $$('.m', f).forEach(m => m.removeAttribute('style')); if (!wide) return;
    const o = box.getBoundingClientRect(), t = tx.getBoundingClientRect(), L = t.left - o.left, R = t.right - o.left, wn = 212;
    const N = $$('.m', f).map(m => { const r = $('b', T.find(t => t.dataset.n == m.dataset.n) || T[0]).getBoundingClientRect(), x = r.left - o.left + r.width / 2; return { m, x, a: r.left - o.left, b: r.right - o.left, y: r.bottom - o.top, big: !!m.dataset.s, side: m.dataset.s || (x < (L + R) / 2 ? 'l' : 'r') } });
    let end = 0, d = '';
    for (const s of ['l', 'r']) {
      const G = N.filter(n => n.side == s).sort((p, q) => Math.abs(p.y - q.y) > 4 ? p.y - q.y : s == 'l' ? p.x - q.x : q.x - p.x);
      let y = 0, row = -9, k = 0;
      for (const n of G) {
        if (Math.abs(n.y - row) > 4) { row = n.y; k = 0 } else k++;
        const v = s == 'l' ? -1 : 1, lane = n.y + 10 + k * 8, e = s == 'l' ? 36 + wn + 10 : W - 36 - wn - 10, g = s == 'l' ? L - 14 : R + 14, x = n.big ? (s == 'l' ? n.a + 16 + k * 18 : n.b - 16 - k * 18) : n.x;
        y = Math.max(y, lane - 30); n.m.style.cssText = `top:${y}px;${s == 'l' ? 'left' : 'right'}:36px;width:${wn}px`;
        const my = y + 17, c = (e + g) / 2;
        if (!n.big || !k) d += `M${n.a + 3} ${n.y + 3}Q${n.a * .4 + n.b * .6} ${n.y + 5.5} ${n.b - 3} ${n.y + 2.5}`;
        d += `M${x} ${n.y + 4}V${lane - 4}Q${x} ${lane} ${x + v * 5} ${lane}L${g} ${lane + .8}C${c} ${lane + 1} ${c} ${my} ${e} ${my}`;
        y += n.m.offsetHeight + 12; end = Math.max(end, y);
      }
    }
    sv.innerHTML = `<path d="${d}"/>`; const need = end - mm.offsetTop; if (need > 0) mm.style.minHeight = need + 'px';
  }
});
}
