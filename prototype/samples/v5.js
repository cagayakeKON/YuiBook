/* 5 竖排：外语按日本书的方向竖着排，字很大，从右往左翻；中文解释仍然横排，读起来不累 */
{
const hz = (t, x, c = '') => h`<section class="hz ${c}">${t && h`<h3>${t}</h3>`}${x}</section>`;
const own = r => r.kind == 'word' || r.kind == 'phrase';
const res = r => h`${r.kind == 'image' ? h`<div class="shot">${pic(r)}</div>` : ''}
<div class="tx" lang="${r.lang}">${r.kind == 'word' ? h`<span class="t"><small>${r.read}</small><b>${r.q}</b></span>` : toks(r)}</div>
<div class="hzs">${hz('', h`<p class="hm">${r.mean}</p>${own(r) ? h`<p class="nt">${r.note}</p>` : ''}<div class="ac">${saveB('all')}${sayB(r.q)}</div>${r.kind == 'word' ? '' : hint}`, 'mn')}
${r.senses.length ? hz('例句', r.senses.map(s => h`<div class="it"><b>${s.m}</b><q lang="${r.lang}">${s.t}</q><p>${s.z}</p></div>`)) : ''}
${r.near.length ? hz('相近的词', r.near.map((n, i) => h`<button class="it nr${has(n.t) ? ' on' : ''}" data-a="save" data-i="c${i}" aria-pressed="${has(n.t)}"><b lang="${r.lang}">${n.t}</b><p>${n.m}</p></button>`)) : ''}
${own(r) ? '' : hz(r.kind == 'image' ? '这是什么' : '结构', h`<p>${r.note}</p>`)}
${r.gram.length ? hz('语法', r.gram.map((g, i) => h`<button class="it nr${has(g.t) ? ' on' : ''}" data-a="save" data-i="g${i}" aria-pressed="${has(g.t)}"><b lang="${r.lang}">${g.t}</b><p>${g.m}。${g.d}</p></button>`)) : ''}
${r.more.length ? hz('接着问', qaF(r)) : ''}</div>`;
V.push({
  name: '竖排', sw: ['#cfc5ea', '#17121f'], desc: '外语竖着排，字很大，从右往左翻，解释仍然横排',
  page: () => h`<nav>${navF()}</nav><div class="pg" data-sc><div class="in">${S.view == 'fav'
    ? h`<div class="fv">${favs(f => h`<div class="fi"><button data-a="open" data-t="${f.t}"><b lang="ja">${f.t}</b><span>${f.m}</span></button><button class="ib" data-a="drop" data-t="${f.t}" aria-label="取消收藏">${I('x')}</button></div>`)}</div>`
    : S.err ? hz('', h`<p class="hm" role="alert">${S.err}</p>`, 'mn') : S.busy ? h`<div class="tx ld" role="status">${S.img ? '正在看这张图片' : S.q}</div>`
    : S.view == 'res' ? res(S.r)
    : tryF((k, r) => h`<button class="st e-${k}" data-a="ex" data-k="${k}"><small>${NAME[k]}</small>${k == 'image' ? NOTICE : h`<b lang="ja">${r.q}</b>`}</button>`)}</div></div>${askF('写在这里')}`,
  after(f) { f.style.setProperty('--len', Math.max(2, S.r?.q.length || 2)) }
});
/* 鼠标滚轮往下，就往左翻 */
document.addEventListener('wheel', e => { const p = e.target.closest?.('.v5 .pg'); if (p && Math.abs(e.deltaY) > Math.abs(e.deltaX) && !e.ctrlKey) p.scrollLeft -= e.deltaY }, { passive: true });
}
