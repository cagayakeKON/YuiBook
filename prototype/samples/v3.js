/* 3 对开：左半边是外语，右半边是中文，每一行隔着中缝对齐。收藏的圆点压在中缝上，两边颜色互换 */
{
const dot = (i, big) => { const on = has(pick(i).t); return h`<button class="dt${big ? ' bg' : ''}${on ? ' on' : ''}" data-a="save" data-i="${i}" aria-pressed="${on}" aria-label="${on ? '取消收藏' : '收藏'}">${big ? h`<span>收</span><span>藏</span>` : ''}</button>` };
const row = (l, r, i, c = '') => h`<div class="rw ${c}"><div class="l">${l}</div><div class="r">${r}</div>${i ? dot(i, i == 'all') : ''}</div>`;
/* 把词分到所在的那一行；助词跟在前面的词后面 */
const rows = r => {
  const L = r.lines.length ? r.lines : [{ t: r.q, m: r.mean }]; let i = 0;
  return L.map((l, n) => {
    let s = '', w = []; const size = l.t.replace(/\s/g, '').length;
    while (i < r.parts.length && (n == L.length - 1 || s.length < size)) { const p = r.parts[i]; s += p.t.replace(/\s/g, ''); if (isP(p) && w.length) w.at(-1).x.push(p); else if (!isX(p)) w.push({ p, i, x: [] }); i++ }
    return [row(h`<p class="big">${l.t}</p>`, h`<p class="big">${l.m}</p>`, '', 'ln'), w.map(({ p, i, x }) => row(h`<b>${p.t}</b>${x.map(y => h`<em>${y.t}</em>`)}<small>${p.r != p.t ? p.r : ''}</small>`, h`<b>${p.m}</b>${x.map(y => h`<em>${y.m}</em>`)}<small>${p.p}${p.b != p.t ? h`，原形 ${p.b}` : ''}</small>`, 'p' + i, 'wd'))];
  });
};
const res = r => {
  const own = r.kind == 'word' || r.kind == 'phrase';
  return [r.kind == 'image' && row(pic(r), h`<p class="lead">${r.note}</p>`, '', 'pc'),
    own ? row(h`<small>${r.read}</small><p class="hq">${r.q}</p>${sayB(r.q)}`, h`<small>${r.pos}</small><p class="hm">${r.mean}</p>`, 'all', 'hd') : row(h`<div class="sy">${sayB(r.q)}<span>听整句</span></div>`, h`<p class="lead">${r.mean}</p>`, 'all', 'hd se'),
    own ? '' : rows(r),
    r.senses.map(s => row(h`<p class="big">${s.t}</p>`, h`<p class="big">${s.z}</p><small>${s.m}</small>`, '', 'ln')),
    r.kind == 'phrase' && r.parts.map((p, i) => isP(p) || isX(p) ? '' : row(h`<b>${p.t}</b><small>${p.r}</small>`, h`<b>${p.m}</b><small>${p.p}${p.b != p.t ? h`，原形 ${p.b}` : ''}</small>`, 'p' + i, 'wd')),
    r.near.map((n, i) => row(h`<b>${n.t}</b><small>${n.r}</small>`, h`<b>${n.m}</b><small>${i ? '' : '相近的词'}</small>`, 'c' + i, 'wd')),
    r.gram.map((g, i) => row(h`<b>${g.t}</b>`, h`<b>${g.m}</b><p>${g.d}</p>`, 'g' + i, 'wd gm')),
    (own || r.kind == 'sentence') && row(h`<small lang="zh-CN">${own ? '来源' : '结构'}</small>`, h`<p>${r.note}</p>`, '', 'nt'),
    S.qa.map(x => row(h`<p lang="zh-CN">${x.q}</p>`, h`<p>${x.a || '正在想……'}</p>`, '', 'nt')),
    r.more.filter(m => !S.qa.some(x => x.q == m.q)).map(m => row(h`<button data-a="more" data-q="${m.q}" lang="zh-CN">${m.q}</button>`, h`<button data-a="more" data-q="${m.q}" tabindex="-1" aria-hidden="true">看回答</button>`, '', 'nt qa'))];
};
V.push({
  name: '对开', sw: ['#1c4633', '#f3dfe3'], desc: '左边外语，右边中文，隔着中缝一行对一行，收藏点压在中缝上',
  page: () => h`<div class="pg" data-sc><div class="in"><div class="tp">${askF('在这一边写外语')}<nav>${navF()}</nav></div>${S.view == 'fav'
    ? S.fav.size ? favs(f => h`<div class="rw wd fv"><button class="l" data-a="open" data-t="${f.t}"><b lang="ja">${f.t}</b><small lang="ja">${f.r}</small></button><div class="r"><b>${f.m}</b><small>${f.k}</small></div><button class="dt on" data-a="drop" data-t="${f.t}" aria-label="取消收藏"></button></div>`) : row('', favs(), '', 'nt')
    : S.err ? row(h`<p class="big">${S.q}</p>`, h`<p class="lead" role="alert">${S.err}</p>`, '', 'ln') : S.busy ? row(S.img ? h`<p class="big" lang="zh-CN">正在看这张图片</p>` : h`<p class="big">${S.q}</p>`, h`<span class="dot" role="status" aria-label="正在查询">${[0, 1, 2].map(i => h`<i style="--d:${i}"></i>`)}</span>`, '', 'ln')
    : S.view == 'res' ? res(S.r)
    : tryF((k, r) => h`<button class="rw st e-${k}" data-a="ex" data-k="${k}"><span class="l" lang="ja">${k == 'image' ? NOTICE : r.q}</span><span class="r"><span>${r.mean}</span><small>${NAME[k]}</small></span></button>`)}</div></div><nav class="bt">${navF()}</nav>`
});
}
