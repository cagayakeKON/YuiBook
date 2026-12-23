/* ================= 两个版本共用：阅读进度、收藏、查询、播放、导入 =================
   外观各写各的：shell.js（影像风格）、m3/shell.js（Material 3）。两边都要提供
   plate tint cover side shelf notes lsN lookup mini lyric，最后调用 boot()。
   同名的函数以后写的为准，所以外观文件里可以直接改写这里的函数。 */
/* ht`…` 默认转义，AI 和用户给的文字不会变成标签；raw() 只用在自己写的内容上 */
class Raw{constructor(s){this.s=s}}
const raw=s=>new Raw(s??''),put=v=>v instanceof Raw?v.s:Array.isArray(v)?v.map(put).join(''):v===false||v==null?'':E(v),ht=(s,...v)=>new Raw(s.reduce((a,x,i)=>a+put(v[i-1])+x)),ico=(n,c)=>raw(I(n,c));
const narrow=()=>innerWidth<=700,calm=()=>matchMedia('(prefers-reduced-motion:reduce)').matches;

/* ---------- 每本书的颜色和封面 ---------- */
const SCN={yume:['#ffb896','#17112e'],rasho:['#f2cf9b','#0e171e'],ginga:['#a8cbff','#0a1129'],neko:['#ffc765','#1c100a'],oz:['#a9efbd','#06211f'],alice:['#ffb9a8','#120f2e']},SK=Object.keys(SCN);
const CO=store('covers')||{},pic=b=>CO[b.id]?.u,plain=b=>!pic(b)&&(CO[b.id]?.none||!SCN[b.id]);
const hash=t=>{let n=7;for(const c of String(t))n=n*31+c.codePointAt(0)>>>0;return n},fld=t=>SK[hash(t)%SK.length],own=b=>!pic(b)&&!plain(b);
const skin=b=>own(b)?b.id:fld(b.title),at2=t=>{const n=hash(t+'·');return`--px:${n%89+5}%;--py:${(n>>>7)%80+10}%`};

/* ---------- 读到哪里 ---------- */
const PO=store('pos')||{};let pt=0;
const pct=b=>PO[b.id]==null?0:Math.round((PO[b.id]+1)/b.s.length*100),RE=store('recent')||[];
const recentB=()=>[...RE.map(book).filter(Boolean),...books.filter(b=>PO[b.id]!=null&&!RE.includes(b.id))];
const H={b:store('last')||'yume',step:null};
function mark(){if(S.at<=0&&PO[cur.id]==null)return;PO[cur.id]=Math.max(0,S.at);clearTimeout(pt);pt=setTimeout(()=>store('pos',PO),300)}
function seenB(){store('last',cur.id);const i=RE.indexOf(cur.id);if(i>=0)RE.splice(i,1);RE.unshift(cur.id);RE.length=Math.min(RE.length,12);store('recent',RE)}
function use(b){if(b===cur&&$('#flow').innerHTML)return;if(P.on)stop();hush();MB=false;shut();clear();$('#full').hidden=$('#lyr').hidden=true;pops();cur=b;yume=b.s;S.full=S.an=null;S.at=PO[b.id]>0?PO[b.id]:-1;S.pg=0;document.documentElement.dataset.lang=$('#flow').lang=b.lang;plate(b);$('#run').lang=b.lang;$('#run').textContent=b.title+(b.sub?'　'+b.sub:'');text();rail()}
const draw=()=>{side();({shelf,notes,lookup})[S.v]?.()};

/* ---------- 书架上的数据 ---------- */
const F={k:'all',o:'read'},LB={all:['全部',()=>1],ja:['日语',b=>b.lang=='ja'],en:['英语',b=>b.lang=='en'],au:['有声书',b=>b.au]};
const inLib=()=>{const R=recentB(),rk=b=>{const i=R.indexOf(b);return i<0?99:i};return books.filter(LB[F.k][1]).sort((x,y)=>F.o=='title'?x.title.localeCompare(y.title,'ja'):rk(x)-rk(y))};
/* 停在哪句，就显示哪句；正在播放时跟着声音走 */
const spot=b=>cur===b&&P.on?P.i:Math.max(0,PO[b.id]??0);
const lines=b=>{const i=spot(b),s=b.s;return`<span class="l1">${s[i].x}</span>${s[i+1]?`<span class="l2">${s[i+1].x}</span>`:''}`};
const prog2=b=>{const i=spot(b),n=b.s.length,t=tk(b);return PO[b.id]==null&&!(cur===b&&P.on)?`共 ${n} 句${b.au?`，录音 ${mm(t.dur)}`:''}`:`第 ${i+1} 句，共 ${n} 句${b.au?`，录音还剩 ${mm(t.dur-t.seg[i])}`:''}`};

/* ---------- 一条收藏是什么：w 单词，s 句子，g 语法，q 从查询里存的 ---------- */
const QX=new Map(),NM={w:'单词',s:'句子',g:'语法'};
function where(k){const d=k.slice(1),f=fav.get(k);if(f&&!f.x&&good(f))return[book(f.b),f.i];if(k[0]=='s'){const n=d.lastIndexOf('-');return[book(d.slice(0,n)),+d.slice(n+1)]}const o=(k[0]=='w'?OCC:GOC).get(d)?.[0];return o?[o[0],o[1]]:null}
function info(k,e=fav.get(k)){if(k[0]=='q'){const x=e?.x||QX.get(k);return{...x,ln:x.ln?E(x.ln):'',plain:x.ln,skin:fld(x.t),from:'查询'}}
const[b,i]=e?[book(e.b),e.i]:where(k),d=k.slice(1),s=b.s[i],o={b,i,lang:b.lang,skin:skin(b),from:b.title,lt:s.t,plain:s.x};
return k[0]=='w'?{...o,ty:'w',t:d,r:head(d).rd,m:head(d).m,ln:bold(b,i,d)}:k[0]=='g'?{...o,ty:'g',t:G[d].t,r:'',m:G[d].m,ln:s.x}:{...o,ty:'s',t:s.x,r:'',m:s.t,ln:s.x}}
const favB=(k,at)=>{const o=fav.has(k);return ht`<button class="b${o?' on':''}" data-a="fav" data-k="${k}"${at?raw(` data-b="${at[0].id}" data-i="${at[1]}"`):''} aria-pressed="${o}" aria-label="收藏">${ico('save','sv')}</button>`};

/* ---------- 收藏 ---------- */
const N={k:'',b:'',q:''};
const listN=()=>{const q=N.q.toLowerCase(),hit=t=>t&&t.toLowerCase().includes(q);return all().map(([k,e])=>[k,e,info(k,e)]).filter(([,e,x])=>(!N.k||x.ty==N.k)&&(!N.b||e.b==N.b)&&(!q||[x.t,x.r,x.m,x.plain,e.nt].some(hit))).sort(([,x],[,y])=>y.t-x.t)};

/* ---------- 查询 ----------
   一个入口：单词、短语、句子、图片。书里有的词直接给出原句，其他的问 Claude。结果都能收藏 */
const Pz=s=>s.split(';').map(x=>{const[t,r,m,p,b]=x.split('|');return{t,r:r||'',m:m||'',p:p||'',b:b||t}});
const EX=[
{kind:'word',lang:'ja',q:'名残',read:'なごり',mean:'事情过去之后留下的痕迹',pos:'名词',note:'来自「波残り」：潮水退去后，留在沙滩上的海水和海草。',parts:[],
senses:[{m:'残留的痕迹、余韵',t:'祭りの名残がまだ街に漂っている。',z:'街上还留着节日的余韵。'},{m:'惜别之情',t:'名残を惜しんで、駅まで見送った。',z:'依依不舍，一直送到了车站。'}],
near:[{t:'余韻',r:'よいん',m:'回味，余音'},{t:'名残惜しい',r:'なごりおしい',m:'舍不得分开'},{t:'痕跡',r:'こんせき',m:'痕迹'}],gram:[],lines:[],
more:[{q:'和「余韻」有什么不同？',a:'「余韻」偏向声音、感动过后留在心里的回味。「名残」指事情过去后还看得见的痕迹，也能指舍不得分别的心情。'},{q:'「名残惜しい」怎么用？',a:'是形容词，表示舍不得分开。告辞时常说「名残惜しいですが、そろそろ失礼します」：虽然舍不得，我也该走了。'}]},
{kind:'phrase',lang:'ja',q:'腑に落ちない',read:'ふにおちない',mean:'想不通，心里总觉得不对劲',pos:'惯用语',note:'「腑」是内脏。古人觉得心思装在脏腑里，话落不进肚子，就是没法真正接受。',parts:Pz('腑|ふ|脏腑，内心|名词;に|に|到……里|助词;落ちない|おちない|落不下去|动词·否定|落ちる'),
senses:[{m:'听了解释仍然不能接受',t:'彼の説明はどうも腑に落ちない。',z:'他的解释我怎么也想不通。'},{m:'肯定形：终于想明白了',t:'それを聞いて、ようやく腑に落ちた。',z:'听了这个，我才终于明白过来。'}],
near:[{t:'納得できない',r:'なっとくできない',m:'无法信服'},{t:'釈然としない',r:'しゃくぜんとしない',m:'无法释怀'}],gram:[],lines:[],
more:[{q:'可以说「腑に落ちる」吗？',a:'可以。以前多用否定，现在「腑に落ちた」也很常见，意思是终于想通了。'},{q:'和「納得できない」哪个更重？',a:'「納得できない」直接表示不同意，语气更硬。「腑に落ちない」说的是自己心里过不去，比较委婉。'}]},
{kind:'sentence',lang:'en',q:'She had half a mind to tell him the truth.',read:'',mean:'她有点想把真相告诉他。',pos:'句子',note:'主干是「She had … a mind to tell him」。「to tell him the truth」说明这个念头是什么。',parts:Pz('She|ʃiː|她|代词;had half a mind to|hæd hɑːf ə maɪnd tə|有点想要|惯用语|have half a mind to;tell|tel|告诉|动词;him|hɪm|他|代词;the truth|ðə truːθ|真相|名词;.'),
senses:[],near:[],gram:[{t:'have half a mind to do',m:'有点想做某事',d:'说话人动了念头，但多半不会真的去做，常带一点生气的口气。'}],lines:[],more:[{q:'「half」在这里是一半的意思吗？',a:'不是真的一半，而是“还没下定决心”。如果说「have a good mind to」，语气就更强，表示很想去做。'},{q:'怎么说“我真想辞职”？',a:'可以说「I’ve half a mind to quit」。是气话，听的人知道你还没决定。'}]},
{kind:'image',lang:'ja',q:'本日は都合により臨時休業いたします。またのお越しをお待ちしております。店主',read:'',mean:'因故今日临时停业，期待您再次光临。店主',pos:'图片',note:'贴在店门口的停业告示。整段用的是对客人说话的敬语，没有说明具体原因。',
parts:Pz('本日|ほんじつ|今天|名词;は|は|主题|助词;都合|つごう|情况，缘故|名词;により|により|因为|助词;臨時休業|りんじきゅうぎょう|临时停业|名词;いたします|いたします|做（自谦）|动词·礼貌形|いたす;。;また|また|再次|副词;の|の|的|助词;お越し|おこし|光临|名词;を|を|宾语|助词;お待ちしております|おまちしております|恭候|动词·自谦|待つ;。;店主|てんしゅ|店主|名词'),
senses:[],near:[],gram:[{t:'〜により',m:'因为……',d:'书面说法，告示和公文里常见。口语用「〜で」。'},{t:'お〜しております',m:'自谦地说自己在做',d:'把「待っています」说得更恭敬。'}],
lines:[{t:'本日は都合により',m:'今日因故',at:[27,21,50,9]},{t:'臨時休業いたします。',m:'临时停业。',at:[22,33,60,9]},{t:'またのお越しを',m:'您的再次光临，',at:[28,50,43,9]},{t:'お待ちしております。',m:'我们恭候着。',at:[22,62,60,9]},{t:'店主',m:'店主',at:[66,76,14,8]}],
more:[{q:'请假时能写「都合により」吗？',a:'可以，比如「一身上の都合により」。它只说“因故”，不交代具体原因，语气正式。'},{q:'平时怎么说「休業いたします」？',a:'跟朋友说「今日は休みです」就行。「いたします」是店家对客人的自谦说法。'}]}];
/* 示例图片：卷帘门上的停业告示 */
const NOTICE=raw(`<svg class="pic" viewBox="0 0 600 450" role="img" aria-label="贴在卷帘门上的停业告示"><defs><linearGradient id="sl" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#b9c0c2"/><stop offset=".55" stop-color="#99a3a6"/><stop offset="1" stop-color="#6f7a7e"/></linearGradient><linearGradient id="pp" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fffefa"/><stop offset="1" stop-color="#ece8dd"/></linearGradient></defs><rect width="600" height="450" fill="#6f7a7e"/>${[...Array(13)].map((_,i)=>`<rect y="${i*36-8}" width="600" height="33" fill="url(#sl)"/>`).join('')}<path d="M0 0h600v450H470L300 0z" fill="#22303a" opacity=".13"/><rect y="416" width="600" height="34" fill="#4c565a"/>
<g transform="rotate(-1.300 300 225)"><path d="M118 62h374v330H130z" fill="#1d282d" opacity=".28"/><path d="M110 50h374v330H110z" fill="url(#pp)"/><path d="M484 344v36h-40z" fill="#cfc9ba"/><g font-family="'Shippori Mincho',serif" font-weight="600" font-size="33" fill="#1c1c22"><text x="164" y="127" textLength="292">本日は都合により</text><text x="134" y="181" textLength="338">臨時休業いたします。</text><text x="168" y="257" textLength="252">またのお越しを</text><text x="134" y="311" textLength="338">お待ちしております。</text><text x="396" y="365" font-size="30">店主</text></g><path d="M92 40l58-14 6 22-58 14zM446 28l58 12-5 22-58-12z" fill="#d9cf9f" opacity=".82"/></g></svg>`);
const KN={word:'单词',phrase:'短语',sentence:'句子',image:'图片',grammar:'语法'},isS=r=>r.kind=='sentence'||r.kind=='image';
const Q={st:'home',r:null,q:'',err:'',qa:[],pile:[],w:null,img:null,from:'',his:store('his2')||[]};

/* 书里的词、句子、语法，变成同一种结果 */
function ofK(k){const e=fav.get(k);if(k[0]=='q'){const x=e?.x||QX.get(k);if(!x)return null;return x.res||{kind:x.ty=='s'?'sentence':x.ty=='g'?'grammar':'word',k,lang:x.lang,q:x.t,read:x.r||'',mean:x.m||'',pos:x.ps||NM[x.ty],note:'',parts:[],senses:x.ln&&x.ln!=x.t?[{m:'',t:x.ln,z:x.lt||''}]:[],near:[],gram:[],lines:[],more:[]}}
const at=where(k);if(!at?.[0]?.s[at[1]])return null;const[b,i]=at,d=k.slice(1),s=b.s[i],L=b.lang,r={k,b,i,lang:L,read:'',parts:[],senses:[],near:[],gram:[],lines:[],more:[]};
const occ=(l,f)=>{const o=[...l].sort((x,y)=>(y[0]==b&&y[1]==i)-(x[0]==b&&x[1]==i)),u=new Set();return o.filter(x=>{const z=x[0].id+x[1];return!u.has(z)&&u.add(z)}).slice(0,6).map(([b,i])=>({h:raw(f(b,i)),z:b.s[i].t,b,i}))};
if(k[0]=='w'){const w=head(d),c=OCC.get(d)||[[b,i]];return{...r,kind:'word',q:d,read:w.rd,mean:w.m||'示例词典里没有这个词',pos:w.k.replace(/·.*/,'')||'单词',note:w.n||'',senses:occ(c,(b,i)=>bold(b,i,d)),n:c.length,more:[{q:`「${d}」平时说话会用吗？`},{q:`有哪些意思相近的词？`}]}}
if(k[0]=='g'){const g=G[d],c=GOC.get(d)||[];return{...r,kind:'grammar',q:g.t,mean:g.m,pos:'语法',note:g.d,ex:g.ex,senses:occ(c,(b,i)=>b.s[i].x),n:c.length,more:[{q:`「${g.t}」和相近的说法有什么区别？`}]}}
return{...r,kind:'sentence',q:s.x,mean:s.t||'这是你导入的书，还没有译文。',own:!s.t,pos:'句子',note:s.a||'',parts:glyphs(s).map(({w,a,b})=>({t:w.s,r:w.r!=w.s?w.r:'',m:w.m||'',p:w.k||'',b:w.d,pre:a,post:b})),gram:s.g.map(g=>({t:G[g].t,m:G[g].m,d:G[g].d,k:'g'+g})),more:[{q:'这句话的语气是怎样的？'},{q:'换一种更口语的说法？'}]}}
const keyT=t=>{const e=look(t);return e?'w'+e.w.d:'q'+t};
const reg=x=>{const k=x.ty=='w'?keyT(x.t):'q'+x.t;if(k[0]=='q')QX.set(k,x);return k};
/* 结果里的一个词：带上它出现的那句话 */
const regP=(p,r)=>r.b?'w'+p.b:reg({ty:'w',t:p.b,r:p.b==p.t?p.r:'',m:p.m,lang:r.lang,ps:p.p,ln:isS(r)?(r.lines.find(l=>l.t.includes(p.t))?.t||r.q):r.senses?.[0]?.t||'',lt:isS(r)?(r.lines.find(l=>l.t.includes(p.t))?.m||r.mean):r.senses?.[0]?.z||''});
const keyR=r=>r.k||reg({ty:r.kind=='grammar'?'g':isS(r)?'s':'w',t:r.q,r:r.read,m:r.mean,lang:r.lang,ps:r.pos,ln:isS(r)?r.q:r.senses[0]?.t||'',lt:r.senses[0]?.z||'',res:{...r,src:undefined}});

const sheet=()=>$('#find').classList.contains('sheet');
/* 打开一个结果。from 是从哪个画面来的，返回时回到那里 */
const keepH=r=>{const x={kind:r.kind,q:r.q,mean:String(r.mean).slice(0,40),lang:r.lang,k:r.b?r.k:undefined,sk:r.b?skin(r.b):undefined,res:r.b?undefined:{...r,src:undefined}};if(r.src)return;Q.his=[x,...Q.his.filter(y=>y.q!=x.q)].slice(0,20);store('his2',Q.his)};
function openR(r,add=1){if(!r)return toast('示例词典里没有这个词');if(add&&Q.st=='res'&&Q.r)Q.pile.push({r:Q.r,qa:Q.qa,y:$('#find').scrollTop});Object.assign(Q,{st:'res',r,q:'',err:'',img:null,qa:[],w:null});keepH(r);
if(S.v=='read'){find(true,1);return}if(S.v!='lookup'){Q.from=S.v;Q.y=$('#'+S.v).scrollTop;Q.keep=1;Q.pile=[];location.hash='lookup'}else lookup()}
function find(on=true,res){if(S.v!='read'){if(on){Q.st='home';go2('lookup')}return}const f=$('#find');if(!on){f.hidden=$('#scrim').hidden=true;$('#stage').inert=false;quiet();return}
pops();if(P.on)stop();if(!res)Object.assign(Q,{st:'home',q:'',pile:[]});const was=!f.hidden;f.classList.add('sheet');f.hidden=$('#scrim').hidden=false;$('#stage').inert=true;if(was)f.style.animation='none';else f.style.animation='';lookup();if(!res)$('#fq')?.focus();else f.querySelector('.ib')?.focus({preventScroll:true})}

/* ---------- 问 Claude ---------- */
const ASK=`你是给中文母语者用的外语（日语、英语）查询助手。用户给出单词、短语、句子，或一张含有外语文字的图片。只输出一个 JSON 对象，不要其他文字。解释一律用简体中文，准确、简短。如果用户给的是中文，就查最贴切的日语说法。
字段：
kind: "word" | "phrase" | "sentence" | "image"（有图片时用 image）
lang: "ja" 或 "en"
q: 原文。单词用原形；图片填识别出的全部外语文字，不加换行
read: 单词或短语的读音（日语用平假名，英语用 IPA），句子和图片留空
mean: 中文意思；句子和图片给通顺的整句译文
pos: 词性，如 名词、动词、惯用语、句子
note: 一两句话。单词或短语讲来源或语感；句子讲结构；图片讲这是什么场合的文字
parts: 把 q 按顺序拆成词，拼起来必须等于 q（英语不用管空格）。每项 {"t":原文,"r":读音,"m":在这里的意思，不超过 8 个字,"p":词性（助词写“助词”）,"b":原形}。标点单独一项，m 留空。最多 40 项。单个单词给 []
senses: 单词或短语给 1 到 3 个义项 {"m":意思,"t":例句,"z":例句译文}；句子和图片给 []
near: 单词或短语给 2 到 3 个相近或相关的词 {"t","r","m"}；其他给 []
gram: 句子和图片给 1 到 3 个语法点 {"t":形式,"m":意思,"d":一句说明}；其他给 []
lines: 图片按行或意群拆成 2 到 8 段 {"t":原文,"m":对应的中文}；其他给 []
more: 用户可能会接着问的两个问题，字符串数组
如果没有可以解释的外语文字，输出 {"error":"一句话说明"}`;
const str=(x,n=400)=>typeof x=='string'?x.slice(0,n):typeof x=='number'?String(x):'',arr=(x,n,f)=>Array.isArray(x)?x.slice(0,n).filter(Boolean).map(f):[];
function clean(j){const kind=['word','phrase','sentence','image'].includes(j.kind)?j.kind:'sentence';return{kind,lang:j.lang=='en'?'en':'ja',q:str(j.q,600),read:str(j.read,80),mean:str(j.mean,600),pos:str(j.pos,20)||KN[kind],note:str(j.note,500),parts:arr(j.parts,48,p=>({t:str(p.t,60),r:str(p.r,60),m:str(p.m,40),p:str(p.p,20),b:str(p.b,60)||str(p.t,60)})).filter(p=>p.t),senses:arr(j.senses,3,s=>({m:str(s.m),t:str(s.t),z:str(s.z)})),near:arr(j.near,3,s=>({t:str(s.t,60),r:str(s.r,60),m:str(s.m,80)})),gram:arr(j.gram,3,s=>({t:str(s.t,60),m:str(s.m,80),d:str(s.d)})),lines:arr(j.lines,8,s=>({t:str(s.t),m:str(s.m)})),more:arr(j.more,2,q=>({q:str(q,80)})).filter(m=>m.q)}}
let aiP;const ai=()=>aiP??=Promise.resolve(window.claude?.use?.('sample')??null).catch(()=>null);
const OFF='这里连不上 AI，只能查示例书里的词和下面的例子。在 claude.ai 里打开这个页面，就可以查任意内容。',why=e=>e?.code=='not_granted'?'没有允许这个页面使用 Claude，所以查不了。可以再查一次并选择允许。':e?.code=='rate_limited'?'查得太快了，过一会儿再试。':'这次没有查到，请再试一次。';
let job=0;
async function ask(q,blob){q=q.trim();if(!q&&!blob)return $('#fq')?.focus();const id=++job,loc=!blob&&(look(q)?ofK('w'+look(q).w.d):EX.find(r=>r.q==q)||(()=>{for(const b of books){const i=b.s.findIndex(s=>s.x==q);if(i>=0&&b.s[i].t)return ofK('s'+b.id+'-'+i)}})());if(loc)return openR(loc);
if(Q.st=='res'&&Q.r)Q.pile.push({r:Q.r,qa:Q.qa,y:$('#find').scrollTop});Object.assign(Q,{st:'wait',r:null,q,img:blob||null,err:'',qa:[],w:null});lookup();let r=null,err='';
try{const m=await ai();if(!m)err=OFF;else if(blob&&!(await m.limits()).images)err='当前的 Claude 不能看图片，请先用文字查。';else{const j=await m.json(ASK+'\n\n'+(blob?'请看附上的图片。':'要查的内容：\n'+q),blob?{images:[blob],modelTier:'default'}:{modelTier:'default'});if(j?.error)err=str(j.error);else{r=clean(j||{});if(blob){r.kind='image';r.src=await small(blob,900,1)}if(!r.q||!r.mean){r=null;err='这次没有查到，请再试一次。'}}}}catch(e){err=why(e)}
if(id!=job)return;if(r)openR(r,0);else{Q.err=err;lookup()}}
/* 图片先缩小再送出去 */
async function small(blob,max=1400,url){const m=await createImageBitmap(blob),k=Math.min(1,max/Math.max(m.width,m.height)),c=document.createElement('canvas');c.width=m.width*k;c.height=m.height*k;c.getContext('2d').drawImage(m,0,0,c.width,c.height);return url?c.toDataURL('image/jpeg',.85):new Promise(f=>c.toBlob(f,'image/jpeg',.88))}
async function gotImg(f){if(!f||!/^image\//.test(f.type))return;if(S.v=='read'?$('#find').hidden:S.v!='lookup')find();try{await ask('',await small(f))}catch{toast('打不开这张图片，请换成 JPG 或 PNG')}}
async function ask2(q){q=q.trim();if(!q)return;const r=Q.r,x={q,a:r.more.find(m=>m.q==q)?.a||''};Q.qa.push(x);lookup(1);if(x.a)return;
try{const s=await ai();x.a=s?(await s(`用户刚查了${r.lang=='en'?'英语':'日语'}：「${r.q}」（${String(r.mean).replace(/<[^>]+>/g,'')}）。现在接着问：${q}\n用简体中文回答，不超过 90 字，不用标题、列表和 Markdown。`,{modelTier:'default'})).text.trim():'这里连不上 AI。在 claude.ai 里打开这个页面，就可以接着问。'}catch(e){x.a=why(e)}if(Q.r==r)lookup(1)}

/* ---------- 声音：连续播放用 P，单句和收藏列表用 CL ---------- */
const CL={L:[],n:0,on:false,run:0};let MB=false;
function quiet(){if(!CL.on)return;CL.run++;CL.on=false;clearInterval(CL.tm);clearTimeout(CL.to);syn?.cancel();AU.pause();mini()}
function clips(L,n=0){if(P.on)stop();hush();CL.L=L;CL.n=n;CL.on=true;CL.one=L.length==1;clip1()}
function clip1(){const x=CL.L[CL.n],run=++CL.run,b=x.b&&book(x.b);clearInterval(CL.tm);clearTimeout(CL.to);syn?.cancel();AU.pause();mini();
const end=()=>{if(run!=CL.run)return;clearInterval(CL.tm);AU.pause();if(CL.n+1<CL.L.length){CL.n++;CL.to=setTimeout(clip1,450)}else quiet()};
if(b?.au?.url&&!b.sys){const a=b.au,z=a.seg[x.i+1]??a.dur,go=()=>{if(run!=CL.run)return;AU.playbackRate=P.rate;AU.currentTime=a.seg[x.i];AU.play().catch(()=>{if(run==CL.run)quiet()});CL.tm=setInterval(()=>{if(AU.currentTime>=z-.03||AU.ended)end()},60)};if(AU.src!=a.url){AU.src=a.url;AU.onloadedmetadata=go}else go();return}
if(!utter(b?b.s[x.i].x:x.t,end,b?b.lang:x.l)){quiet();toast('这台设备没有对应的语音')}}
function tickM(){const u=$('#mini u');if(!u||$('#mini').hidden)return;const c=CL.on?(CL.n+1)/CL.L.length:P.on?now()/tk().dur:Math.max(0,S.at)/cur.s.length;u.style.setProperty('--q',(c*100).toFixed(1)+'%')}

/* ---------- 切换画面 ---------- */
const go2=v=>{if(location.hash=='#'+v)show(v);else location.hash=v};
function show(v){if(v=='audio')v='read';if(!['shelf','read','lookup','notes'].includes(v))v='shelf';const o=S.v,f=$('#find');if(o=='read'&&v!='read'){mark();if(S.full!=null)close();pops();if(P.on&&P.one)stop();find(false)}
if(v=='read'){const b=book(H.b)||cur;if(b!==cur||CL.on)hush()}$('#menu').hidden=true;S.v=v;$('#stage').hidden=v!='read';$('#stage').inert=false;$('#scrim').hidden=true;for(const k of['shelf','notes'])$('#'+k).hidden=v!=k;f.classList.toggle('sheet',v=='read');f.hidden=v!='lookup';f.style.animation='';
if(v=='read'){use(book(H.b)||cur);seenB();side();tint(skin(cur));rw=innerWidth;rh=innerHeight;layout();$('#stage').classList.remove('calm');paint()}
else{if(v=='lookup'&&!Q.keep)Object.assign(Q,{st:'home',q:'',pile:[],from:''});Q.keep=0;draw();if(v=='shelf'&&o!='lookup')$('#shelf').scrollTop=0;if(v=='lookup'&&Q.st=='home'&&matchMedia('(hover:hover)').matches)$('#fq')?.focus({preventScroll:true})}mini()}
function open2(id,i,n){const b=book(id);if(!b)return;H.b=b.id;if(i!=null&&P.on)stop();use(b);if(i!=null){shut();clear();S.full=S.an=null;$('#full').hidden=true;S.at=i}if(S.v=='read')find(false);go2('read');if(i!=null)setTimeout(()=>{if(S.v=='read'){layout();full(i,n)}},60)}

/* ---------- 换封面 ---------- */
function setCo(v){const id=H.m;if(v)CO[id]=v;else delete CO[id];store('covers',CO);$('#cvd').close();draw()}
async function gotCo(f){if(!f)return;try{const m=await createImageBitmap(f),c=document.createElement('canvas'),k=Math.max(400/m.width,600/m.height);c.width=400;c.height=600;c.getContext('2d').drawImage(m,(400-m.width*k)/2,(600-m.height*k)/2,m.width*k,m.height*k);setCo({u:c.toDataURL('image/jpeg',.82),s:typeof seedPic=='function'?seedPic(c):undefined})}catch{toast('无法读取这张图片，请换成 JPG 或 PNG')}}
function menu(b,el){const m=$('#menu'),n=all().filter(([,e])=>e.b==b.id).length;H.m=b.id;m.innerHTML=`<button data-a="open" data-b="${b.id}">${I('read')}打开</button><button data-a="mau" data-b="${b.id}">${I('wave')}${b.au?'有声书设置':'上传有声书'}</button>${n?`<button data-a="mnote" data-b="${b.id}">${I('mark')}看收藏 ${n} 条</button>`:''}<button data-a="cv">${I('img')}换封面</button>${b.own?`<button data-a="drop" data-b="${b.id}">${I('x')}${H.del==b.id?'确定移除？收藏也会删掉':'移除'}</button>`:''}`;m.hidden=false;if(el){const r=el.getBoundingClientRect();m.style.left=Math.max(10,Math.min(innerWidth-m.offsetWidth-10,r.right-m.offsetWidth))+'px';m.style.top=(r.bottom+m.offsetHeight+8<innerHeight?r.bottom+2:Math.max(8,r.top-m.offsetHeight-2))+'px';m.firstElementChild.focus({preventScroll:true})}}

/* ---------- 操作 ---------- */
Object.assign(A,{x(){},go(d){go2(d.v)},back(){go2('shelf')},find(){find()},unfind(){find(false)},open(d){open2(d.b)},
goto(d){open2(d.b,+d.i,d.n==null?null:+d.n)},goto2(d){if(CL.on)return open2(d.b,+d.i);H.b=d.b;go2('read')},
listen(d){const b=book(d.b);if(P.on&&cur===b)return stop();use(b);seenB();if(S.at<0)S.at=0;PO[b.id]??=0;play(S.at)},
fk(d){F.k=d.k;const y=$('#shelf').scrollTop;shelf();$('#shelf').scrollTop=y;$(`[data-a=fk][data-k=${d.k}]`).focus({preventScroll:true})},
menu(d,el){H.del=null;menu(book(d.b),el)},mau(d){open2(d.b);setTimeout(()=>{if(S.v=='read'){$('#src').hidden=false;bar()}},120)},mnote(d){Object.assign(N,{b:d.b,k:'',q:''});go2('notes')},
cv(){$('#menu').hidden=true;const id=H.m;$('[data-a=cvre]').hidden=!(SCN[id]&&CO[id]);$('[data-a=cvno]').hidden=plain(book(id));$('#cvd').showModal()},cvup(){$('#cfile').click()},cvno(){setCo(SCN[H.m]?{none:1}:null)},cvre(){setCo(null)},cvx(){$('#cvd').close()},
import(){$('#imp').showModal()},unimp(){$('#imp').close()},pickfile(){$('#ifile').click()},
/* 收藏 */
kind(d){N.k=d.k;$$('#notes [data-a=kind]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.k==N.k));lsN()},nodemo(){[...fav].forEach(([k,e])=>e.demo&&fav.delete(k));keepFav();side();notes()},
allclip(){const u=new Set(),L=listN().map(([,,x])=>x).filter(x=>!u.has(x.plain||x.t)&&u.add(x.plain||x.t)).map(x=>x.b?{b:x.b.id,i:x.i}:{t:x.plain||x.t,l:x.lang});if(L.length)clips(L)},
fav(d){const k=d.k,o=fav.has(k);if(o)fav.delete(k);else{const at=d.b?[{id:d.b},+d.i]:k[0]=='q'?null:where(k);fav.set(k,k[0]=='q'?{x:QX.get(k),t:Date.now()}:{b:at[0].id,i:at[1]??0,t:Date.now()})}keepFav();
$$('[data-a=fav]').forEach(b=>{const q=fav.has(b.dataset.k);b.classList.toggle('on',q);b.setAttribute('aria-pressed',q);const s=b.classList.contains('sv2')&&b.querySelector('span');if(s)s.textContent=q?'已收藏':'收藏'});
$$('.k[data-n]').forEach(e=>e.classList.toggle('sv',fav.has('w'+yume[e.parentNode.dataset.i].w[e.dataset.n].d)));if(S.v!='read')side();if(Q.r&&!$('#find').hidden&&keyR(Q.r)==k){lookup(1);$('.sv2')?.focus({preventScroll:true})}toast(o?'已取消收藏':'已收藏')},
/* 查询 */
res(d){openR(ofK(d.k))},ent(d){openR(ofK(d.k))},q(d){ask(d.t)},ex(d){openR(EX[+d.n])},his(d){const x=Q.his[+d.n];openR(x.k?ofK(x.k):x.res)},qfile(){$('#qfile').click()},ask2(d){ask2(d.q)},
part(d){Q.w=Q.w==+d.n?null:+d.n;lookup(1);$(`#find [data-a=part][data-n="${d.n}"]`)?.focus({preventScroll:true})},
lback(){job++;quiet();const p=Q.pile.pop();if(p){Object.assign(Q,{st:'res',r:p.r,qa:p.qa,w:null,err:''});lookup();$('#find').scrollTop=p.y;return}if(Q.from&&S.v=='lookup'){const v=Q.from,y=Q.y;Q.from='';go2(v);setTimeout(()=>$('#'+v).scrollTop=y,30);return}Object.assign(Q,{st:'home',q:Q.err?Q.q:'',r:null,err:''});lookup();$('#fq')?.focus({preventScroll:true})},
/* 声音 */
clip(d){if(d.ln!=null)$$('.pi u').forEach(u=>u.classList.toggle('on',u.dataset.n==d.ln));$$('.li2').forEach(e=>e.classList.toggle('on',d.ln!=null&&e.dataset.ln==d.ln));clips([d.b?{b:d.b,i:+d.i}:{t:d.t,l:d.l}])},
mpp(){if(CL.on)return quiet();if(P.on)return stop();play(Math.max(0,S.at))},msk(d){if(CL.on){CL.n=Math.max(0,Math.min(CL.L.length-1,CL.n+ +d.v));return clip1()}A.sk(d)},mx(){quiet();if(P.on)stop();MB=false;mini()},
src(){const h=$('#src').hidden;pops();$('#src').hidden=!h;bar()},pickau(){$('#afile').click()},demoau(){if(H.step==null)align(cur,'示例录音（用系统语音代替）')},use(d){const i=P.on&&!P.one?P.i:null;if(P.on)stop();cur.sys=d.v=='sys';rail();if(i!=null)play(i)},noau(){if(P.on)stop();if(cur.au?.url?.startsWith('blob:')&&!cur.au.keep)URL.revokeObjectURL(cur.au.url);cur.au=null;rail();toast('已移除录音')},lyr(){if(P.on)stop();pops();lyr()},unlyr(){if(P.on)stop();$('#lyr').hidden=true;rail()},
nud(d){const a=cur.au,i=+d.i,v=Math.max(a.seg[i-1]+.1,Math.min((a.seg[i+1]??a.dur)-.1,a.seg[i]+ +d.v));a.seg[i]=v;$(`.ly[data-l="${i}"] i`).textContent=T(v)},
copy(){(navigator.clipboard?.writeText(lrc(cur))??Promise.reject()).then(()=>toast('已复制，可以粘贴成 .lrc 文件'),()=>toast('浏览器没有允许复制'))},
drop(d){if(H.del!=d.b){H.del=d.b;menu(book(d.b));return}const i=mine.findIndex(o=>o.id==d.b);if(i>=0)mine.splice(i,1);store('mine',mine);if(cur.id==d.b)use(books[0]);books.splice(books.findIndex(b=>b.id==d.b),1);[...fav].forEach(([k,e])=>e.b==d.b&&fav.delete(k));keepFav();delete PO[d.b];delete CO[d.b];store('covers',CO);store('pos',PO);if(RE.includes(d.b))RE.splice(RE.indexOf(d.b),1);store('recent',RE);H.b='yume';H.del=null;$('#menu').hidden=true;index();draw();toast('已移除')}});

let nq=0;document.addEventListener('input',e=>{const t=e.target;if(t.classList.contains('nq')){N.q=t.value.trim();$$('.nq').forEach(x=>x!=t&&(x.value=t.value));lsN()}if(t.id=='nt'){const f=fav.get(t.dataset.k);if(f){f.nt=t.value;clearTimeout(nq);nq=setTimeout(keepFav,300)}}if(t.id=='fq'){t.style.height='auto';t.style.height=Math.min(160,t.scrollHeight)+'px';t.style.overflow=t.scrollHeight>160?'auto':''}});
document.addEventListener('change',e=>{const t=e.target;if(t.id=='nb'){N.b=t.value;lsN()}if(t.id=='so'){F.o=t.value;const y=$('#shelf').scrollTop;shelf();$('#shelf').scrollTop=y}});
document.addEventListener('submit',e=>{if(e.target.id=='ask'){e.preventDefault();ask($('#fq').value)}if(e.target.id=='ask2'){e.preventDefault();ask2(e.target.q.value)}});
document.addEventListener('keydown',e=>{if(e.target.id=='fq'&&e.key=='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();ask(e.target.value)}if(e.key=='Escape'&&S.v=='read'&&!$('#find').hidden){e.preventDefault();e.stopImmediatePropagation();find(false)}},true);
document.addEventListener('paste',e=>{const f=[...e.clipboardData?.files||[]].find(f=>/^image/.test(f.type));if(f&&!e.target.closest('dialog')){e.preventDefault();gotImg(f)}});
$('#qfile').addEventListener('change',e=>{gotImg(e.target.files[0]);e.target.value=''});$('#cfile').addEventListener('change',e=>{gotCo(e.target.files[0]);e.target.value=''});$('#afile').addEventListener('change',e=>{gotAu(e.target.files[0]);e.target.value=''});
const draft=()=>store('draft',{t:$('#it').value,x:$('#ix').value.slice(0,2e5)}),df=store('draft');if(df){$('#it').value=df.t||'';$('#ix').value=df.x||''}
$('#imp').addEventListener('input',draft);
const novel=f=>f?.text().then(x=>{$('#ix').value=x;if(!$('#it').value)$('#it').value=f.name.replace(/\.[^.]+$/,'');$('#ix').dispatchEvent(new Event('input',{bubbles:true}))});
$('#ifile').addEventListener('change',e=>{novel(e.target.files[0]);e.target.value=''});
document.addEventListener('dragover',e=>e.preventDefault());
document.addEventListener('drop',e=>{e.preventDefault();const f=e.dataTransfer.files[0];if(!f)return;if(/^image/.test(f.type))return void gotImg(f);if(S.v=='read'){if(/^audio/.test(f.type)){$('#src').hidden=false;gotAu(f)}return}if(/^audio/.test(f.type))toast('先打开一本书，再把录音拖进去');else{if(!$('#imp').open)$('#imp').showModal();novel(f)}});
$('#iform').addEventListener('submit',e=>{e.preventDefault();const x=$('#ix').value.trim();if(!x){$('#ix').focus();return}const o={id:'u'+Date.now(),title:$('#it').value.trim()||x.slice(0,8),text:x.slice(0,6e4)},b=make(o);if(!b.s.length)return;mine.push(o);store('mine',mine);books.push(b);index();e.target.reset();store('draft',null);$('#imp').close();F.k='all';H.b=b.id;open2(b.id);toast(b.s.length>=LIM?`已导入，原型只读入前 ${LIM} 句`:`已导入，共 ${b.s.length} 句`)});
/* 《夢十夜》带一段真的录音：合成朗读，每句的时间点是准确的 */
function boot(){
{const s=atob(VOICE.b64),u=new Uint8Array(s.length);for(let i=0;i<s.length;i++)u[i]=s.charCodeAt(i);const b=book('yume');b.au={name:'夢十夜 第一夜（示例，合成朗读）.mp3',url:URL.createObjectURL(new Blob([u],{type:'audio/mpeg'})),dur:VOICE.dur,seg:VOICE.seg,keep:1};b.au0=b.au}
cur=book(H.b)||books[0];{const b=cur;cur=null;use(b)}show(location.hash.slice(1));
/* 外观可以提供 wrapV，给切换画面加过渡 */
addEventListener('hashchange',()=>{const v=location.hash.slice(1);typeof wrapV=='function'?wrapV(()=>show(v),v):show(v)});
}
