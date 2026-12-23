/* 共用部分：查询、收藏、图片。五个版本只负责自己的样子，见 v1.js 到 v5.js */
const esc = t => String(t ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt() + ';');
class Raw { constructor(s) { this.s = s } }
const put = v => v instanceof Raw ? v.s : Array.isArray(v) ? v.map(put).join('') : v === false || v == null ? '' : esc(v);
/* h`…` 默认转义，AI 和用户给的文字不会变成标签 */
const h = (s, ...v) => new Raw(s.reduce((a, x, i) => a + put(v[i - 1]) + x));
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];

const IC = {
  img: 'M4 5.500h16v13H4zM4 16l4.500-4.500 4 4 2.500-2.500 5 5M15.500 9.200h.01', go: 'M5 12h14M13 6l6 6-6 6', mark: 'M7 4h10v16l-5-4-5 4z',
  find: 'M10.500 4.500a6 6 0 1 0 0 12a6 6 0 0 0 0-12zM15 15l5 5', shelf: 'M4.500 4v16H9V4zM9 7v13h4V7zM14.500 6.200l3.200-.9 3 13.800-3.300.8z',
  say: 'M4.500 9.800v4.400h3l4 3.800V6l-4 3.800zM15.500 9a4.200 4.200 0 0 1 0 6', x: 'M6.500 6.500l11 11M17.500 6.500l-11 11', back: 'M14.500 5.500L8 12l6.500 6.500'
};
const I = n => h`<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="${IC[n]}"/></svg>`;

/* 词的写法：原文|读音|意思|词性|原形|修饰第几个词 */
const P = s => s.split(';').map(x => { const [t, r, m, p, b, to] = x.split('|'); return { t, r: r || '', m: m || '', p: p || '', b: b || t, to: to ? +to : null } });
const EX = {
  word: {
    kind: 'word', lang: 'ja', q: '名残', read: 'なごり', mean: '事情过去之后留下的痕迹', pos: '名词',
    note: '来自「波残り」：潮水退去后，留在沙滩上的海水和海草。',
    parts: P('名残|なごり|余韵，痕迹|名词'),
    senses: [{ m: '残留的痕迹、余韵', t: '祭りの名残がまだ街に漂っている。', z: '街上还留着节日的余韵。' }, { m: '惜别之情', t: '名残を惜しんで、駅まで見送った。', z: '依依不舍，一直送到了车站。' }],
    near: [{ t: '余韻', r: 'よいん', m: '回味，余音' }, { t: '名残惜しい', r: 'なごりおしい', m: '舍不得分开' }, { t: '痕跡', r: 'こんせき', m: '痕迹' }],
    gram: [], lines: [],
    more: [{ q: '和「余韻」有什么不同？', a: '「余韻」偏向声音、感动过后留在心里的回味。「名残」指事情过去后还看得见的痕迹，也能指舍不得分别的心情。' }, { q: '「名残惜しい」怎么用？', a: '是形容词，表示舍不得分开。告辞时常说「名残惜しいですが、そろそろ失礼します」：虽然舍不得，我也该走了。' }]
  },
  phrase: {
    kind: 'phrase', lang: 'ja', q: '腑に落ちない', read: 'ふにおちない', mean: '想不通，心里总觉得不对劲', pos: '惯用语',
    note: '「腑」是内脏。古人觉得心思装在脏腑里，话落不进肚子，就是没法真正接受。',
    parts: P('腑|ふ|脏腑，内心|名词||2;に|に|到……里|助词;落ちない|おちない|落不下去|动词·否定|落ちる'),
    senses: [{ m: '听了解释仍然不能接受', t: '彼の説明はどうも腑に落ちない。', z: '他的解释我怎么也想不通。' }, { m: '肯定形：终于想明白了', t: 'それを聞いて、ようやく腑に落ちた。', z: '听了这个，我才终于明白过来。' }],
    near: [{ t: '納得できない', r: 'なっとくできない', m: '无法信服' }, { t: '釈然としない', r: 'しゃくぜんとしない', m: '无法释怀' }],
    gram: [], lines: [],
    more: [{ q: '可以说「腑に落ちる」吗？', a: '可以。以前多用否定，现在「腑に落ちた」也很常见，意思是终于想通了。' }, { q: '和「納得できない」哪个更重？', a: '「納得できない」直接表示不同意，语气更硬。「腑に落ちない」说的是自己心里过不去，比较委婉。' }]
  },
  sentence: {
    kind: 'sentence', lang: 'ja', q: '真白な頬の底に温かい血の色がほどよく差して、唇の色は無論赤い。', read: '', mean: '雪白的面颊深处恰到好处地透着温热的血色，嘴唇自然也是红的。', pos: '句子',
    note: '两个分句并列：「血の色が差して」和「唇の色は赤い」。前面一长串「真白な頬の底に」说的是血色从哪里透出来。',
    parts: P('真白な|まっしろな|雪白的|形容动词|真白|1;頬|ほお|面颊|名词||3;の|の|的|助词;底|そこ|深处|名词||11;に|に|在|助词;温かい|あたたかい|温热的|形容词||6;血|ち|血|名词||8;の|の|的|助词;色|いろ|颜色|名词||11;が|が|主语|助词;ほどよく|ほどよく|恰到好处|副词||11;差して|さして|泛出|动词·て形|差す|18;、;唇|くちびる|嘴唇|名词||15;の|の|的|助词;色|いろ|颜色|名词||18;は|は|主题|助词;無論|むろん|当然|副词||18;赤い|あかい|红的|形容词;。'),
    senses: [], near: [],
    gram: [{ t: '色が差す', m: '脸上泛起血色', d: '「差す」表示光、颜色照进来或透出来，不是“刺”。' }, { t: '〜て、〜', m: '并列两件事', d: '用「て」停顿一下接着说，前后同等重要，没有先后。' }],
    lines: [{ t: '真白な頬の底に', m: '在雪白的面颊深处' }, { t: '温かい血の色がほどよく差して、', m: '恰到好处地透着温热的血色，' }, { t: '唇の色は', m: '嘴唇的颜色' }, { t: '無論赤い。', m: '当然是红的。' }],
    more: [{ q: '「差して」为什么不是“刺”？', a: '「さす」写成「差す」时，有“泛出、照进来”的意思，比如「赤みが差す」。“刺”写作「刺す」。' }, { q: '为什么特意写「無論赤い」？', a: '她刚说自己要死了，可是脸色红润，嘴唇当然也是红的。作者用鲜活的颜色让人起疑。' }]
  },
  image: {
    kind: 'image', lang: 'ja', q: '本日は都合により臨時休業いたします。またのお越しをお待ちしております。店主', read: '', mean: '因故今日临时停业，期待您再次光临。店主', pos: '图片',
    note: '贴在店门口的停业告示。整段用的是对客人说话的敬语，没有说明具体原因。',
    parts: P('本日|ほんじつ|今天|名词||5;は|は|主题|助词;都合|つごう|情况，缘故|名词||3;により|により|因为|助词||5;臨時休業|りんじきゅうぎょう|临时停业|名词||5;いたします|いたします|做（自谦）|动词·礼貌形|いたす;。;また|また|再次|副词||9;の|の|的|助词;お越し|おこし|光临|名词||11;を|を|宾语|助词;お待ちしております|おまちしております|恭候|动词·自谦|待つ;。;店主|てんしゅ|店主|名词'),
    senses: [], near: [],
    gram: [{ t: '〜により', m: '因为……', d: '书面说法，告示和公文里常见。口语用「〜で」。' }, { t: 'お〜しております', m: '自谦地说自己在做', d: '把「待っています」说得更恭敬。' }],
    lines: [{ t: '本日は都合により', m: '今日因故', at: [27, 21, 50, 9] }, { t: '臨時休業いたします。', m: '临时停业。', at: [22, 33, 60, 9] }, { t: 'またのお越しを', m: '您的再次光临，', at: [28, 50, 43, 9] }, { t: 'お待ちしております。', m: '我们恭候着。', at: [22, 62, 60, 9] }, { t: '店主', m: '店主', at: [66, 76, 14, 8] }],
    more: [{ q: '请假时能写「都合により」吗？', a: '可以，比如「一身上の都合により」。它只说“因故”，不交代具体原因，语气正式。' }, { q: '平时怎么说「休業いたします」？', a: '跟朋友说「今日は休みです」就行。「いたします」是店家对客人的自谦说法。' }]
  }
};
const NAME = { word: '单词', phrase: '短语', sentence: '句子', image: '图片' };

/* 示例图片：卷帘门上的停业告示 */
const NOTICE = new Raw(`<svg class="pic" viewBox="0 0 600 450" role="img" aria-label="贴在卷帘门上的停业告示"><defs><linearGradient id="sl" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#b9c0c2"/><stop offset=".55" stop-color="#99a3a6"/><stop offset="1" stop-color="#6f7a7e"/></linearGradient><linearGradient id="pp" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fffefa"/><stop offset="1" stop-color="#ece8dd"/></linearGradient></defs><rect width="600" height="450" fill="#6f7a7e"/>${[...Array(13)].map((_, i) => `<rect y="${i * 36 - 8}" width="600" height="33" fill="url(#sl)"/>`).join('')}<path d="M0 0h600v450H470L300 0z" fill="#22303a" opacity=".13"/><rect x="0" y="416" width="600" height="34" fill="#4c565a"/><rect x="250" y="425" width="100" height="12" rx="3" fill="#2f373a"/>
<g transform="rotate(-1.300 300 225)"><path d="M118 62h374v330H130z" fill="#1d282d" opacity=".28"/><path d="M110 50h374v330H110z" fill="url(#pp)"/><path d="M484 344v36h-40z" fill="#cfc9ba"/><path d="M484 344l-40 36 4-31z" fill="#fffefa"/>
<g font-family="'Yuji Syuku','Klee One','Shippori Mincho',serif" font-size="33" fill="#1c1c22"><text x="164" y="127" textLength="292">本日は都合により</text><text x="134" y="181" textLength="338">臨時休業いたします。</text><text x="168" y="257" textLength="252">またのお越しを</text><text x="134" y="311" textLength="338">お待ちしております。</text><text x="396" y="365" font-size="30">店主</text></g>
<path d="M92 40l58-14 6 22-58 14zM446 28l58 12-5 22-58-12z" fill="#d9cf9f" opacity=".82"/></g></svg>`);

/* ---------- 状态 ---------- */
const V = [];                                   // 各版本自己登记
const S = { v: 0, view: 'ask', r: null, q: '', busy: false, err: '', qa: [], img: null, fav: new Map(), phone: false, ai: null };
const mem = (k, v) => { try { if (v === undefined) return JSON.parse(localStorage.getItem('yui5-' + k)); localStorage.setItem('yui5-' + k, JSON.stringify(v)) } catch { return null } };
for (const f of mem('fav') || []) S.fav.set(f.t, f);
const has = t => S.fav.has(t);
const pick = i => { const r = S.r, n = +i.slice(1); return i == 'all' ? { t: r.q, r: r.read, m: r.mean, k: NAME[r.kind] } : i[0] == 'p' ? { t: r.parts[n].b, r: r.parts[n].b == r.parts[n].t ? r.parts[n].r : '', m: r.parts[n].m, k: '单词' } : i[0] == 'g' ? { t: r.gram[n].t, r: '', m: r.gram[n].m, k: '语法' } : { t: r.near[n].t, r: r.near[n].r, m: r.near[n].m, k: '单词' } };

/* ---------- 各版本共用的小零件 ---------- */
const isP = p => /^助词/.test(p.p), isX = p => !p.m;             // 助词、标点
const group = p => /^(形|连)/.test(p.p) ? 'j' : /^动/.test(p.p) ? 'v' : /^(副|接)/.test(p.p) ? 'd' : isP(p) ? 'p' : 'n';
const tok = (p, i, cell) => isX(p) ? h`<span class="t x"><b>${cell ? cell(p) : p.t}</b></span>` : h`<button class="t ${group(p)}${has(p.b) ? ' on' : ''}" data-a="save" data-i="p${i}" data-n="${i}" aria-pressed="${has(p.b)}" title="${p.p}${p.b != p.t ? '，原形 ' + p.b : ''}"><small>${p.r != p.t ? p.r : ''}</small><b>${cell ? cell(p) : p.t}</b><i lang="zh-CN">${p.m}</i></button>`;
/* 标点跟着前一个词，不会落到行首 */
const toks = (r, cell) => { const G = []; r.parts.forEach((p, i) => isX(p) && G.length ? G.at(-1).push(tok(p, i, cell)) : G.push([tok(p, i, cell)])); return G.map(g => g.length > 1 ? h`<span class="nb">${g}</span>` : g) };
const saveB = (i, a = '收藏', b = '已收藏') => { const on = has(pick(i).t); return h`<button class="sv${on ? ' on' : ''}" data-a="save" data-i="${i}" aria-pressed="${on}">${I('mark')}<span>${on ? b : a}</span></button>` };
const hint = h`<p class="hint">点一下词，可以单独收藏它</p>`;
const sayB = t => h`<button class="ib" data-a="say" data-t="${t}" aria-label="朗读">${I('say')}</button>`;
const pic = r => r.src ? h`<img class="pic" src="${r.src}" alt="你放进来的图片">` : NOTICE;
const askF = (ph, big) => h`<form class="ask" id="ask"><textarea id="q" rows="1" placeholder="${ph}" aria-label="想查的单词、短语或句子" enterkeyhint="search">${S.view == 'res' && !S.busy ? '' : S.q}</textarea><button type="button" class="ib im" data-a="file" aria-label="放一张图片">${I('img')}${big ? h`<span>图片</span>` : ''}</button><button class="ib go" aria-label="查询">${I('go')}</button></form>`;
const navF = () => [['shelf', '书架'], ['fav', '收藏'], ['ask', '查询']].map(([k, t]) => h`<button data-a="go" data-v="${k}"${(k == 'fav' ? S.view == 'fav' : k == 'ask' && S.view != 'fav') ? new Raw(' aria-current="page"') : ''}>${t}${k == 'fav' && S.fav.size ? h`<small>${S.fav.size}</small>` : ''}</button>`);
const tryF = f => Object.entries(EX).map(([k, r]) => f(k, r));
const qaF = r => h`<div class="qa">${S.qa.map(x => h`<div class="an"><b>${x.q}</b><p>${x.a || '正在想……'}</p></div>`)}${r.more.filter(m => !S.qa.some(x => x.q == m.q)).map(m => h`<button data-a="more" data-q="${m.q}">${m.q}</button>`)}</div>`;
const favs = f => { const L = [...S.fav.values()].reverse(); return L.length ? L.map(f) : h`<p class="none">还没有收藏。查到的词、短语、句子，点一下就会留在这里。</p>` };
const wait = () => S.err ? h`<div class="wait" role="alert"><p>${S.err}</p></div>` : h`<div class="wait" role="status"><p class="wq">${S.img ? '正在看这张图片' : S.q}</p><span class="dot">${[0, 1, 2].map(i => h`<i style="--d:${i}"></i>`)}</span></div>`;

/* ---------- 画面 ---------- */
let ro;
function draw(keep) {
  const f = $('#app'), v = V[S.v], sc = keep ? $$('[data-sc]', f).map(e => [e.scrollTop, e.scrollLeft]) : [];
  f.removeAttribute('style'); f.className = 'v' + (S.v + 1) + ' is-' + S.view + (S.busy || S.err ? ' is-wait' : '') + (S.view == 'res' && S.r ? ' k-' + S.r.kind + ' l-' + S.r.lang : '');
  f.innerHTML = put(v.page());
  if (keep) $$('[data-sc]', f).forEach((e, i) => { if (sc[i]) { e.scrollTop = sc[i][0]; e.scrollLeft = sc[i][1] } });
  ro?.disconnect(); if (v.after) { ro = new ResizeObserver(() => v.after(f)); ro.observe(f); document.fonts?.ready.then(() => v.after(f)); v.after(f) }
}
function bar() {
  $('#tabs').innerHTML = put(V.map((v, i) => h`<button data-a="ver" data-v="${i}" aria-pressed="${i == S.v}"><i style="background:${v.sw[0]}"><u style="background:${v.sw[1]}"></u></i>${v.name}</button>`));
  $('#desc').textContent = V[S.v].desc; $('#ph').setAttribute('aria-pressed', S.phone); document.body.classList.toggle('phone', S.phone); $('#tabs [aria-pressed=true]').scrollIntoView({ block: 'nearest', inline: 'center' });
}
let tt; const toast = m => { const t = $('#toast'); t.textContent = m; t.hidden = false; clearTimeout(tt); tt = setTimeout(() => t.hidden = true, 2600) };

/* ---------- 查询：四个例子直接给结果，其他内容问 Claude ---------- */
const ASK = `你是给中文母语者用的外语（日语、英语）查询助手。用户给出单词、短语、句子，或一张含有外语文字的图片。只输出一个 JSON 对象，不要其他文字。解释一律用简体中文，准确、简短。
字段：
kind: "word" | "phrase" | "sentence" | "image"（有图片时用 image）
lang: "ja" 或 "en"
q: 原文。单词用原形；图片填识别出的全部外语文字，不加换行
read: 单词或短语的读音（日语用平假名，英语用 IPA），句子和图片留空
mean: 中文意思；句子和图片给通顺的整句译文
pos: 词性，如 名词、动词、惯用语、句子
note: 一两句话。单词或短语讲来源或语感；句子讲结构；图片讲这是什么场合的文字
parts: 把 q 按顺序拆成词，拼起来必须等于 q（英语不用管空格）。每项 {"t":原文,"r":读音,"m":在这里的意思，不超过 8 个字,"p":词性（助词写“助词”）,"b":原形,"to":它修饰的词在 parts 里的序号，没有就 null}。标点单独一项，m 留空。最多 40 项
senses: 单词或短语给 1 到 3 个义项 {"m":意思,"t":例句,"z":例句译文}；句子和图片给 []
near: 单词或短语给 2 到 3 个相近或相关的词 {"t","r","m"}；其他给 []
gram: 句子和图片给 1 到 3 个语法点 {"t":形式,"m":意思,"d":一句说明}；其他给 []
lines: 句子和图片按意群拆成 2 到 6 段 {"t":原文,"m":对应的中文}；其他给 []
more: 用户可能会接着问的两个问题，字符串数组
如果没有可以解释的外语文字，输出 {"error":"一句话说明"}`;
const str = (x, n = 400) => typeof x == 'string' ? x.slice(0, n) : typeof x == 'number' ? String(x) : '';
const arr = (x, n, f) => Array.isArray(x) ? x.slice(0, n).filter(Boolean).map(f) : [];
function clean(j) {
  const parts = arr(j.parts, 48, p => ({ t: str(p.t, 60), r: str(p.r, 60), m: str(p.m, 40), p: str(p.p, 20), b: str(p.b, 60) || str(p.t, 60), to: Number.isInteger(p.to) ? p.to : null })).filter(p => p.t);
  const kind = NAME[j.kind] ? j.kind : 'sentence', q = str(j.q, 600);
  return { kind, lang: j.lang == 'en' ? 'en' : 'ja', q, read: str(j.read, 80), mean: str(j.mean, 600), pos: str(j.pos, 20) || NAME[kind], note: str(j.note, 500), parts: parts.length ? parts : [{ t: q, r: '', m: str(j.mean, 40), p: '', b: q, to: null }], senses: arr(j.senses, 3, s => ({ m: str(s.m), t: str(s.t), z: str(s.z) })), near: arr(j.near, 3, s => ({ t: str(s.t, 60), r: str(s.r, 60), m: str(s.m, 80) })), gram: arr(j.gram, 3, s => ({ t: str(s.t, 60), m: str(s.m, 80), d: str(s.d) })), lines: arr(j.lines, 8, s => ({ t: str(s.t), m: str(s.m) })), more: arr(j.more, 2, q => ({ q: str(q, 80) })).filter(m => m.q) };
}
const ai = () => S.ai ??= Promise.resolve(window.claude?.use?.('sample') ?? null).catch(() => null);
const NOAI = '这里连不上 AI，只能看四个例子。在 claude.ai 里打开这个页面，就可以查任意内容。';
const why = e => e?.code == 'not_granted' ? '没有允许这个页面使用 Claude，所以查不了。可以再查一次并选择允许，或者先看四个例子。' : e?.code == 'rate_limited' ? '查得太快了，过一会儿再试。' : '这次没有查到，请再试一次。';
let job = 0;
async function ask(q, blob) {
  q = q.trim(); if (!q && !blob) return $('#q')?.focus();
  const id = ++job; Object.assign(S, { view: 'res', q, img: blob || null, busy: true, err: '', qa: [], r: null }); draw();
  const own = !blob && Object.values(EX).find(r => r.q == q || q == '示例图片' && r.kind == 'image');
  let r = null, err = '';
  if (own) { await new Promise(f => setTimeout(f, 520)); r = own }
  else try {
    const m = await ai(); if (!m) err = NOAI;
    else if (blob && !(await m.limits()).images) err = '当前的 Claude 不能看图片，请先用文字查。';
    else { const j = await m.json(ASK + '\n\n' + (blob ? '请看附上的图片。' : '要查的内容：\n' + q), blob ? { images: [blob], modelTier: 'default' } : { modelTier: 'default' }); if (j?.error) err = str(j.error); else { r = clean(j || {}); if (blob) r.src = await small(blob, 900, 1); if (!r.q || !r.mean) { r = null; err = '这次没有查到，请再试一次。' } } }
  } catch (e) { err = why(e) }
  if (id != job) return; Object.assign(S, { busy: false, r, err }); draw();
}
/* 图片先缩小再送出去 */
async function small(blob, max = 1400, url) { const m = await createImageBitmap(blob), k = Math.min(1, max / Math.max(m.width, m.height)), c = document.createElement('canvas'); c.width = m.width * k; c.height = m.height * k; c.getContext('2d').drawImage(m, 0, 0, c.width, c.height); return url ? c.toDataURL('image/jpeg', .85) : new Promise(f => c.toBlob(f, 'image/jpeg', .88)) }
async function gotImg(f) { if (!f || !/^image\//.test(f.type)) return; try { ask('', await small(f)) } catch { toast('打不开这张图片，请换成 JPG 或 PNG') } }
async function more(q) {
  const m = S.r.more.find(x => x.q == q), x = { q, a: m?.a || '' }, r = S.r; S.qa.push(x); draw(true); if (x.a) return;
  try { const s = await ai(); x.a = s ? (await s(`用户刚查了：「${r.q}」（${r.mean}）。现在接着问：${q}\n用简体中文回答，不超过 90 字，不用标题、列表和 Markdown。`, { modelTier: 'default' })).text.trim() : NOAI } catch (e) { x.a = why(e) }
  if (S.r == r) draw(true);
}

/* ---------- 操作 ---------- */
const A = {
  ver(d) { S.v = +d.v; mem('v', S.v); history.replaceState(null, '', '#' + (S.v + 1)); bar(); draw() },
  phone() { S.phone = !S.phone; bar(); draw() },
  go(d) { if (d.v == 'shelf') return toast('小样只做了查询和收藏，书架等你选定方向后再做'); job++; Object.assign(S, { view: d.v, busy: false, err: '', q: '' }); draw() },
  ex(d) { ask(d.k == 'image' ? '示例图片' : EX[d.k].q) },
  file() { $('#file').click() },
  save(d) { const x = pick(d.i); if (has(x.t)) S.fav.delete(x.t); else S.fav.set(x.t, x); mem('fav', [...S.fav.values()]); draw(true); $(`#frame [data-a=save][data-i="${d.i}"]`)?.focus({ preventScroll: true }); toast(has(x.t) ? `已收藏「${x.t.length > 12 ? x.t.slice(0, 12) + '…' : x.t}」` : '已取消收藏') },
  drop(d) { S.fav.delete(d.t); mem('fav', [...S.fav.values()]); draw(true); toast('已取消收藏') },
  open(d) { ask(d.t) },
  more(d) { more(d.q) },
  say(d) { const s = window.speechSynthesis; if (!s) return toast('这台设备不能朗读'); s.cancel(); const u = new SpeechSynthesisUtterance(d.t); u.lang = /[\u3040-\u30ff\u4e00-\u9fff]/.test(d.t) ? 'ja-JP' : 'en-US'; u.voice = s.getVoices().find(v => v.lang.replace('_', '-').startsWith(u.lang.slice(0, 2))) || null; u.rate = .9; s.speak(u) }
};
document.addEventListener('click', e => { const b = e.target.closest('[data-a]'); if (b) A[b.dataset.a](b.dataset) });
document.addEventListener('submit', e => { e.preventDefault(); ask($('#q').value) });
document.addEventListener('keydown', e => { if (e.target.id == 'q' && e.key == 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); ask(e.target.value) } });
document.addEventListener('paste', e => { const f = [...e.clipboardData?.files || []].find(f => /^image/.test(f.type)); if (f) { e.preventDefault(); gotImg(f) } });
document.addEventListener('dragover', e => e.preventDefault());
document.addEventListener('drop', e => { e.preventDefault(); gotImg(e.dataTransfer.files[0]) });
const start = () => { $('#file').addEventListener('change', e => { gotImg(e.target.files[0]); e.target.value = '' }); const n = +location.hash.slice(1); S.v = n >= 1 && n <= V.length ? n - 1 : Math.min(mem('v') || 0, V.length - 1); addEventListener('hashchange', () => { const n = +location.hash.slice(1) - 1; if (V[n] && n != S.v) { S.v = n; bar(); draw() } }); bar(); draw() };
