/* 2 稿纸：整个界面是一张原稿纸。一格一字，读音写在上面的窄行，意思写在下面的窄行，收藏就是把格子涂满 */
{
const cj = t => /[\u3040-\u30ff\u4e00-\u9fff]/.test(t);
const cells = t => cj(t) ? [...t].map(c => h`<u>${c}</u>`) : h`<u style="--w:${Math.max(1, Math.ceil(t.length * .34))}">${t}</u>`;
const cell = p => cells(p.t);
const big = r => r.kind == 'word' || r.kind == 'phrase';
const slip = (t, w, x, c = '') => h`<div class="sl ${c}" style="--w:${w}">${t && h`<h3>${t}</h3>`}${x}</div>`;
const res = r => h`${r.kind == 'image' ? h`<div class="sl ph" style="--w:9">${pic(r)}</div>` : ''}
<div class="tx${big(r) ? ' big' : ''}" lang="${r.lang}">${r.kind == 'word' ? h`<span class="t"><small>${r.read}</small><b>${cells(r.q)}</b><i lang="zh-CN">${r.pos}</i></span>` : toks(r, cell)}</div>
<p class="zh tr">${r.mean}</p>
<div class="ac">${saveB('all', '收藏', '已收')}<button class="sy" data-a="say" data-t="${r.q}">${I('say')}<span>朗读</span></button>${r.kind == 'word' ? '' : hint}</div>
<div class="sls">${r.senses.map(s => slip('', 9, h`<b>${s.m}</b><q lang="${r.lang}">${s.t}</q><p>${s.z}</p>`))}
${slip({ word: '来源', phrase: '来源', sentence: '结构', image: '这是什么' }[r.kind], 9, h`<p>${r.note}</p>`)}
${r.gram.map((g, i) => h`<button class="sl gm${has(g.t) ? ' on' : ''}" style="--w:9" data-a="save" data-i="g${i}" aria-pressed="${has(g.t)}"><h3>语法</h3><b lang="${r.lang}">${g.t}</b><p>${g.m}。${g.d}</p></button>`)}
${r.near.length ? slip('相近的词，点一下就收藏', 9, r.near.map((n, i) => h`<button class="nr${has(n.t) ? ' on' : ''}" data-a="save" data-i="c${i}" aria-pressed="${has(n.t)}"><b lang="${r.lang}">${n.t}</b>${n.m}</button>`)) : ''}
${r.more.length ? slip('接着问', 9, qaF(r)) : ''}</div>`;
V.push({
  name: '稿纸', sw: ['#fff', '#e5531f'], desc: '整个界面是一张原稿纸：一格一字，收藏就是把格子涂满',
  page: () => h`<nav>${navF()}</nav><div class="pg" data-sc><div class="gr">${askF('想查什么', false)}${S.view == 'fav'
    ? h`<div class="fv">${favs(f => h`<div class="fi"><button data-a="open" data-t="${f.t}" class="t on"><small lang="ja">${f.r}</small><b lang="ja">${cells(f.t)}</b></button><p>${f.m}</p><button class="ib" data-a="drop" data-t="${f.t}" aria-label="取消收藏">${I('x')}</button></div>`)}</div>`
    : S.busy || S.err ? h`<div class="wt">${S.err ? h`<p class="er" role="alert">${S.err}</p>` : h`<div class="tx" role="status">${S.img ? cells('正在看这张图片') : cells(S.q)}</div>`}</div>`
    : S.view == 'res' ? res(S.r)
    : h`<div class="st">${tryF((k, r) => h`<button data-a="ex" data-k="${k}" class="e-${k}"><small>${{ word: '单词', phrase: '短语', sentence: '整句话', image: '图片' }[k]}</small>${k == 'image' ? NOTICE : h`<b lang="ja">${cells(r.q)}</b>`}</button>`)}</div>`}</div></div>`,
  after(f) {
    const u = f.clientWidth / (f.clientWidth > 700 ? 26 : 8), cols = f.clientWidth > 700 ? 21 : 8, b = $('.big', f);
    if (b) { const n = $$('u', b).reduce((a, e) => a + (+e.style.getPropertyValue('--w') || 1), 0), k = [5, 3].find(k => n * k <= cols) || 1; b.style.setProperty('--k', k) }
    /* 意思比字长的时候，多占一格，保证格子始终对齐 */
    $$('.tx .t:not(.x)', f).forEach(t => { const k = +getComputedStyle(t.closest('.tx')).getPropertyValue('--k') || 1, c = $$('u', t).reduce((a, x) => a + (+x.style.getPropertyValue('--w') || 1), 0) * k, w = Math.max(...$$('small,i', t).map(x => { const s = document.createRange(); s.selectNodeContents(x); return s.getBoundingClientRect().width })); t.style.width = `calc(var(--u)*${Math.max(c, Math.ceil((w - 12) / u))} + .2px)` });
    $$('.sl', f).forEach(s => { s.style.minHeight = ''; s.style.minHeight = Math.ceil((s.scrollHeight - 2) / u) * u + 1 + 'px' });
  }
});
document.addEventListener('input', e => { if (e.target.id == 'q') e.target.classList.toggle('la', !!e.target.value && !cj(e.target.value)) });
}
