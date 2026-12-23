/* ================= Material 3 的外壳 =================
   每样东西只有一个含义：
   形状 = 哪本书（太阳、门拱、星、圆窗、宝石、四叶），颜色 = 这本书的画，
   句子条 = 这本书的每一句话（和阅读里的播放条是同一个东西），明朝体 = 书里的字。
   共用的逻辑在 ../core.js */
Object.assign(IC,{arr:'M19.500 12H5M11 5.800L4.800 12l6.200 6.200',go:'M12 19V5.500M6 11l6-6 6 6',menu:'M4 7.500h16M4 12h16M4 16.500h10',drop:'M7.500 10l4.500 4.500 4.500-4.500',more:'M12 5.500h.01M12 12h.01M12 18.500h.01',img:'M6.500 4.500h11a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2h-11a2 2 0 0 1-2-2v-11a2 2 0 0 1 2-2zM5 16l4.200-4.200 3.600 3.600 2-2 4.200 4.200M15.300 8.800h.01',
sun:'M12 8.200a3.800 3.800 0 1 0 0 7.600a3.800 3.800 0 0 0 0-7.600zM12 2.800v1.700M12 19.500v1.700M2.800 12h1.700M19.500 12h1.700M5.500 5.500l1.200 1.200M17.300 17.300l1.200 1.200M5.500 18.500l1.200-1.200M17.300 6.700l1.200-1.200',moon:'M19.500 14.300A7.800 7.800 0 0 1 9.700 4.500a7.800 7.800 0 1 0 9.800 9.800z',lib:'M5 5h3.500v14.500H5zM10.500 5H14v14.500h-3.500zM16 6.300l2.800-.7 3 13.200-2.800.7z',mark:'M7 4.500h10a1 1 0 0 1 1 1V20l-6-4-6 4V5.500a1 1 0 0 1 1-1z',save:'M7 4.500h10a1 1 0 0 1 1 1V20l-6-4-6 4V5.500a1 1 0 0 1 1-1z'});
const RS=document.documentElement,CL2=RS.classList;
const phone=()=>innerWidth<600;

/* ---------- 每本书：颜色、形状、画里最有代表性的一块 [中心x, 中心y, 看多大] ---------- */
const BK={yume:{c:['#5a55a8',36,73],sh:'sunny',f:[.663,.47,.47]},rasho:{c:['#0a6473',74,80],sh:'arch',f:[.668,.52,.78]},ginga:{c:['#1f5cb0',94,86],sh:'star',f:[.84,.735,.42]},neko:{c:['#8a5700',78,80],sh:'round',f:[.663,.43,.74]},oz:{c:['#00704a',98,87],sh:'gem',f:[.668,.46,.5]},alice:{c:['#7d4a9c',18,76],sh:'clover',f:[.67,.42,.52]}};
const SH={sunny:a=>47+2*Math.cos(10*a),round:()=>49,gem:a=>46.4+3.2*Math.cos(6*a),star:a=>42.6+6.6*Math.cos(4*a),clover:a=>35.5+13.6*Math.abs(Math.sin(2*a))**.62,flower:a=>42+7.4*Math.abs(Math.cos(4*a))**.75,penta:a=>45.6+3.6*Math.cos(5*a),squir:a=>44.4-4.8*Math.cos(4*a),tri:a=>42.5+6.2*Math.cos(3*a),arch:'M3 90V49a47 47 0 0 1 94 0v41a8 8 0 0 1-8 8H11a8 8 0 0 1-8-8z'};
for(const[k,f]of Object.entries(SH)){const d=typeof f=='string'?f:'M'+[...Array(240)].map((_,i)=>{const a=i/120*Math.PI,r=f(a);return(50+r*Math.sin(a)).toFixed(1)+' '+(50-r*Math.cos(a)).toFixed(1)}).join('L')+'z';RS.style.setProperty('--'+k,`url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path d="${d}"/></svg>`)}")`)}
const shp=b=>BK[b.id]?.sh||['flower','penta','squir','tri'][hash(b.title)%4];
const seedOf=b=>pic(b)&&CO[b.id].s?[].concat(CO[b.id].s):BK[skin(b)].c;
/* 自己上传的封面：取画面里最突出的色相，再找一个离它远的作亮色 */
function seedPic(c){const k=document.createElement('canvas');k.width=20;k.height=30;const x=k.getContext('2d');x.drawImage(c,0,0,20,30);const d=x.getImageData(0,0,20,30).data,B={};for(let i=0;i<d.length;i+=4){const h='#'+[d[i],d[i+1],d[i+2]].map(v=>v.toString(16).padStart(2,'0')).join(''),q=HCT.from(h);if(q.c<14||q.t<15||q.t>92)continue;const g=Math.round(q.h/24)%15,o=B[g]??={n:0,c:0,h,u:q.h};o.n+=q.c;if(q.c>o.c)Object.assign(o,{c:q.c,h,u:q.h})}const L=Object.values(B).sort((a,b)=>b.n-a.n),m=L[0];if(!m)return['#5f6368'];const f=L.find(o=>Math.abs(((o.u-m.u+540)%360)-180)>40);return f?[m.h,Math.round(f.u)]:[m.h]}
function wear(el,s){if(el._s==s+'')return;el._s=s+'';for(const[k,[l,d]]of Object.entries(scheme(s)))el.style.setProperty('--'+k,`light-dark(${l},${d})`)}
/* 一个画面只穿一本书的颜色：打开了哪本书里的词，整个画面就跟着那本书 */
const who=()=>S.v=='read'?cur:(S.v=='lookup'||S.v=='notes'&&CL2.contains('ld'))&&Q.st=='res'&&Q.r?.b||book(H.b)||cur;
function tint(){const b=who();wear(RS,seedOf(b));$$('.wm').forEach(e=>e.style.setProperty('--shp',`var(--${shp(b)})`))}
const PAL=['primary','primary-container','on-primary-container','secondary-container','hero','on-hero','hero-2','accent','on-accent'],pal=b=>vars(seedOf(b),PAL);
const ini=t=>(t.match(/[一-鿿々]/)||t.match(/[\p{L}]/u)||[t[0]])[0],lenOf=(t,l)=>Math.max(2,l=='en'?t.length*.54:t.length).toFixed(1);
const cover=(b,x='')=>{const u=pic(b),p=plain(b);return`<span class="cover ${b.lang} ${x} ${u?'im':p?'pl':`a-${b.id} c-${b.id}`}" aria-hidden="true" lang="${b.lang}" style="--len:${Math.max(3,b.title.length)};${p?`--shp:var(--${shp(b)});${pal(b)}`:''}">${u?`<img src="${u}" alt="">`:`<b>${b.title}</b>${b.own?'':`<i>${b.author}</i>`}`}</span>`};
/* 印记：这本书的形状，里面是它的画最有代表性的一块。只用来说明“出自哪本书” */
const seal=(b,c='',k=1)=>{const u=pic(b);let st=`--shp:var(--${shp(b)});`;if(u)st+=`background-image:url(${u})`;else if(own(b)){const[x,y,z]=BK[b.id].f,v=Math.min(1,z*k),p=(f,L)=>L<=1.001?50:Math.max(0,Math.min(100,(f*L-.5)/(L-1)*100)).toFixed(1);st+=`background-size:auto ${(100/v).toFixed(0)}%;background-position:${p(x,1.6/v)}% ${p(y,1/v)}%`}else st+=pal(b);return`<i class="seal ${c} ${own(b)?'a-'+b.id:u?'':'noa'}" style="${st}" aria-hidden="true">${plain(b)?`<b lang="${b.lang}">${ini(b.title)}</b>`:''}</i>`};
/* 句子条：一段就是一句话，长短按字数。读过的填满，at 是停下来的地方，mk 是收藏过或出现过的句子 */
const strip=(b,at,mk=[])=>{const n=b.s.length;if(n>90)return`<div class="strip bar" style="--q:${((at+1)/n*100).toFixed(1)}%" aria-hidden="true"><i></i></div>`;return`<div class="strip" aria-hidden="true">${b.s.map((s,i)=>`<i class="${i<at?'p':i==at?'c':''}${mk.includes(i)?' m':''}" style="flex-grow:${Math.max(4,b.lang=='en'?s.x.length/2.4:s.x.length).toFixed(0)}"></i>`).join('')}</div>`};
const ruby=(t,r,l)=>raw(l=='ja'&&r?rb(E(t),E(r)):E(t));
/* 扉页 */
function plate(b){const p=$('#plate'),u=pic(b);p.className=`${b.lang} ${plain(b)?'pl':'im'}${(b.sub||b.title).length>5?' long':''}`;p.style.setProperty('--shp',`var(--${shp(b)})`);p.innerHTML=`${plain(b)?'':`<i class="${u?'':'a-'+b.id}"${u?` style="background-image:url(${u})"`:''}></i>`}<h1 lang="${b.lang}">${b.sub||b.title}</h1><p lang="${b.lang}">${by(b)}</p>`}

/* ---------- 过渡：画面里同一样东西会从旧位置长到新位置 ---------- */
const unname=()=>$$('[data-vo]').forEach(e=>{e.style.viewTransitionName='';e.removeAttribute('data-vo')});
const named=e=>{if(e){e.dataset.vo=1;e.style.viewTransitionName='bk'}};
let vtN=0;/* 只有最后一个过渡负责收尾，不然会把下一个刚记下的名字清掉 */
function vt(f,c){const n=++vtN;if(!document.startViewTransition||calm()||document.hidden){unname();return void f()}CL2.remove('vt-s','vt-o');CL2.add('vt',c);const t=document.startViewTransition(f);t.ready.catch(()=>{});t.finished.catch(()=>{}).then(()=>{if(n==vtN){CL2.remove('vt',c);unname()}})}
/* 打开一本书：封面长成扉页；回到书架时再收回去 */
function wrapV(f,v){if(!H.vt)return f();H.vt=0;const o=S.v;vt(()=>{unname();f();const e=v=='read'?$('#plate'):o=='read'&&v=='shelf'?$('#shelf .art'):null,r=e?.getBoundingClientRect();if(r&&r.right>40&&r.left<innerWidth-40&&r.bottom>40)named(e)},'vt-o')}
const enter=e=>{if(!e||CL2.contains('vt'))return;e.classList.remove('enter');void e.offsetWidth;e.classList.add('enter')};

/* ---------- 导航 ---------- */
const wm=()=>`<span class="wm" role="img" aria-label="YuiBook" style="--shp:var(--${shp(who())})">Yu<i>ı</i>Book</span>`;
const NAV=[['shelf','书架','lib'],['notes','收藏','mark'],['lookup','查询','find']];
const thB=(c='')=>`<button class="iconb ${c}" data-a="th" aria-label="${dk()?'切换到浅色':'切换到深色'}" title="${dk()?'浅色':'深色'}">${I(dk()?'sun':'moon')}</button>`;
function side(){RS.dataset.v=S.v;if(S.v!='notes')CL2.remove('ld');tint();const n=all().length,R=recentB().slice(0,4),lk=NAV.map(([v,t,i])=>`<a href="#${v}"${S.v==v?' aria-current="page"':''}><span class="ind">${I(i)}</span><span class="lb">${t}</span>${v=='notes'&&n?`<small>${n}</small>`:''}</a>`).join('');
$('#side').innerHTML=`<div class="hb">${wm()}<button class="iconb" data-a="slim" aria-label="${CL2.contains('slim')?'展开导航栏':'收起导航栏'}">${I('menu')}</button></div><div class="nv">${lk}</div>${R.length?`<div class="rec"><h3>最近在读</h3>${R.map(b=>`<button data-a="open" data-b="${b.id}" title="${b.title}" aria-label="继续读${b.title}">${seal(b)}<span><b lang="${b.lang}">${b.title}</b><small>${pct(b)}%</small></span></button>`).join('')}</div>`:''}<div class="ft"><button class="im" data-a="import">${I('plus')}<span>导入小说</span></button>${thB()}</div>`;$('#tabs').innerHTML=lk}

/* ---------- 书架：一本摊开的书，其他书立在旁边 ---------- */
const on3=b=>cur===b&&P.on,at3=b=>on3(b)?P.i:PO[b.id]??-1;
/* 一句话的最后一小段：从最后一个逗号之后开始，没有逗号就按长度截 */
const tail=(t,l)=>{if(t.includes('&'))return t;if(l=='en')return t.split(' ').slice(-9).join(' ');const i=t.slice(0,-3).lastIndexOf('、');return t.length<16?t:i>0&&t.length-i<26?t.slice(i+1):t.slice(-16)};
/* 右页就是停下来的那一段正文 */
function pageT(b){const a=at3(b),i=Math.max(0,a),s=b.s;let h='',o=0;for(let n=Math.max(0,i-1);n<Math.min(s.length,i+10);n++){if(!o||s[n].p){h+=(o?'</span>':'')+`<span class="par${s[n].x[0]=='「'||!o&&n&&(n<i||!s[n].p)?' q':''}">`;o=1}h+=`<span class="${a<0?'':n==i?'at':n<i?'be':'af'}">${n<i?tail(s[n].x,b.lang):s[n].x}</span>${b.lang=='en'?' ':''}`}return h+'</span>'}
const posT=b=>{const a=at3(b),n=b.s.length;return a<0?`共 ${n} 句`:`第 ${a+1} 句，共 ${n} 句`};
const savedIn=b=>[...fav.values()].filter(e=>e.b==b.id).map(e=>e.i);
const rdT=b=>on3(b)?`${I('pau2')}<span>暂停</span>`:`${I('play')}<span>${b.au?mm(tk(b).dur-tk(b).seg[Math.max(0,at3(b))]):'朗读'}</span>`;
const artH=b=>{const u=pic(b);return`<button class="art ${b.lang} ${own(b)?'a-'+b.id:u?'im':'pl'}" data-a="open" data-b="${b.id}" data-vn aria-label="打开${b.title}" style="--vn:bk-${b.id};--len:${Math.max(3,b.title.length)};--shp:var(--${shp(b)});${u?`background-image:url(${u})`:''}"><b lang="${b.lang}">${b.title}</b><i lang="${b.lang}">${b.own?'':b.author}</i></button>`};
const spine=b=>{const u=pic(b);return`<button class="sp ${b.lang} ${own(b)?'a-'+b.id:u?'im':'pl'}" data-a="front" data-b="${b.id}" data-vn title="${b.title}" aria-label="摊开${b.title}" style="--vn:bk-${b.id};--ht:${hash(b.title)%4};${own(b)?`background-position:${BK[b.id].f[0]*100}% 50%`:u?`background-image:url(${u})`:plain(b)?pal(b):''}"><b lang="${b.lang}">${b.title}</b></button>`};
const openB=b=>{const a=at3(b);return`<div class="open">${artH(b)}<div class="pg" data-vn style="--vn:bk-page"><p class="wh"><span lang="${b.lang}">${b.sub||''}</span><span data-pg="${b.id}">${posT(b)}</span></p><button class="tx" lang="${b.lang}" data-a="open" data-b="${b.id}" data-lr="${b.id}" title="从这一句接着读">${pageT(b)}</button><div data-st="${b.id}">${strip(b,a,savedIn(b))}</div><div class="ac"><button class="go2 lgb" data-a="open" data-b="${b.id}">${a<0?'开始读':'接着读'}</button><button class="rd lgb" data-a="listen" data-b="${b.id}" aria-label="播放">${rdT(b)}</button></div></div></div>`};
/* 收藏的句子一次只放一句，放大到能慢慢读 */
/* 同一本书的不要挤在一起，几本书轮着来 */
const mix=(L,f)=>L.map((q,i)=>[q,L.slice(0,i).filter(y=>f(y).skin==f(q).skin).length]).sort((x,y)=>x[1]-y[1]).map(q=>q[0]);
/* 封面一排放几本：宽度合适，而且最后一排尽量不留空 */
function colsN(){const e=$('#shelf .lib');if(!e)return;const W=e.clientWidth,g=phone()?16:W<1400?24:36,n=Math.max(4,books.length),lo=Math.ceil((W+g)/(270+g)),hi=Math.max(lo,Math.floor((W+g)/(132+g)));let best=lo,s=9;for(let c=lo;c<=hi;c++){const k=Math.min(c,n),v=(n%k?(k-n%k)/k:0)+Math.abs(Math.log(((W+g)/k-g)/185))*.35;if(v<s){s=v;best=k}}e.style.setProperty('--c',best);e.style.setProperty('--g',g+'px')}
const quoL=()=>mix(all().map(([k,e])=>[k,e,info(k,e)]).filter(([,,x])=>x.ln).sort(([,x],[,y])=>y.t-x.t).filter(([,,x],i,a)=>a.findIndex(y=>y[2].plain==x.plain)==i),q=>q[2]).slice(0,9);
function quoT(){const L=quoL(),n=L.length;if(!n)return'';H.q=((H.q||0)%n+n)%n;const[k,,x]=L[H.q],b=x.b;return`<article class="quo" style="${b?pal(b):''}"><div class="qh">${b?seal(b):''}<span lang="${x.lang}">${E(x.from)}</span><u></u><small>${H.q+1} / ${n}</small><button class="iconb" data-a="qn" data-v="-1" aria-label="上一句收藏">${I('back')}</button><button class="iconb" data-a="qn" data-v="1" aria-label="下一句收藏">${I('fw')}</button></div><button class="qt" data-a="res" data-k="${E(k)}" style="--len:${lenOf(x.plain||x.t,x.lang)}"><q lang="${x.lang}">${x.ln}</q></button><div class="qf"><p>${x.ty=='s'?'':`<b lang="${x.lang}">${E(x.t)}</b>${x.r&&x.r!=x.t?`<span lang="${x.lang}">${E(x.r)}</span>`:''}`}${E(x.m||'')}</p>${b?`<button class="iconb f" data-a="clip" data-b="${b.id}" data-i="${x.i}" aria-label="听这句">${I('play')}</button>`:''}</div></article>`}
function shelf(){const b=book(H.b)||recentB()[0]||books[0],V=inLib();H.b=b.id;H.ord??=[...new Set([...recentB(),...books])].map(x=>x.id);books.forEach(x=>H.ord.includes(x.id)||H.ord.unshift(x.id));const R=H.ord.map(book).filter(x=>x&&x!=b).slice(0,7);
const WS=mix(all().map(([k,e])=>[k,info(k,e),e]).filter(([k,x])=>x.ty=='w').sort((p,q)=>q[2].t-p[2].t),q=>q[1]).slice(0,7),Z=quoT();
$('#shelf').innerHTML=`<div class="in"><div class="tb">${wm()}${thB()}<button class="iconb" data-a="import" aria-label="导入小说">${I('plus')}</button></div><h1 class="vh">书架</h1>
<section class="top" aria-label="正在读">${openB(b)}<div class="sps" aria-label="换一本">${R.map(spine).join('')}</div></section>
<section class="sec"><div class="hd3"><h2>全部小说</h2><div class="seg" role="group" aria-label="筛选">${Object.entries(LB).map(([k,[t,f]])=>`<button data-a="fk" data-k="${k}" aria-pressed="${F.k==k}">${t}<small>${books.filter(f).length}</small></button>`).join('')}</div><label class="pick"><select id="so" aria-label="排序"><option value="read"${F.o=='read'?' selected':''}>最近读过</option><option value="title"${F.o=='title'?' selected':''}>书名</option></select>${I('drop')}</label></div>
<div class="lib">${V.map(x=>{const a=at3(x);return`<article class="bo" data-b="${x.id}" style="${pal(x)}"><button class="cvr" data-a="open" data-b="${x.id}" aria-label="打开${x.title}">${cover(x)}</button>${strip(x,a)}<div class="bi"><span><strong lang="${x.lang}">${x.title}</strong><small lang="${x.lang}">${x.author}${x.au?`${I('wave')}<span class="vh">有声书</span>`:''}</small></span><button class="iconb" data-a="menu" data-b="${x.id}" aria-label="${x.title}的更多操作" aria-haspopup="menu">${I('more')}</button></div></article>`}).join('')||'<p class="foot">这里还没有书。</p>'}</div></section>
${Z?`<section class="sec"><div class="hd3"><h2>收藏</h2><u></u><button class="textb" data-a="go" data-v="notes">全部 ${all().length} 条${I('fw')}</button></div><div class="svd"><div id="quo">${Z}</div>${WS.length?`<ul class="idx">${WS.map(([k,x])=>`<li><button data-a="res" data-k="${E(k)}"><b lang="${x.lang}">${E(x.t)}</b><small lang="${x.lang}">${x.r&&x.r!=x.t?E(x.r):''}</small><span>${E(brief(x.m||''))}</span>${x.b?seal(x.b):'<i></i>'}</button></li>`).join('')}</ul>`:''}</div></section>`:''}</div>`;
colsN();tint();mini()}
/* 换一本：书脊摊开，原来那本合上，颜色一起过渡 */
function pickB(b){if(H.b==b.id)return;const y=$('#shelf').scrollTop;vt(()=>{const o=H.ord.indexOf(b.id),i=H.b;H.b=b.id;if(o>=0){H.ord.splice(H.ord.indexOf(i),1);H.ord.splice(H.ord.indexOf(b.id),0,i)}shelf();$('#shelf').scrollTop=y},'vt-s')}
function lyric(){if(S.v!='shelf')return;const b=cur;$$(`[data-lr="${b.id}"]`).forEach(e=>{e.innerHTML=pageT(b);if(!calm())e.animate([{opacity:.35},{opacity:1}],{duration:350,easing:'cubic-bezier(.2,0,0,1)'})});$$(`[data-st="${b.id}"]`).forEach(e=>e.innerHTML=strip(b,at3(b),savedIn(b)));$$(`[data-pg="${b.id}"]`).forEach(e=>e.textContent=posT(b))}

/* ---------- 收藏：按书分组。宽屏左边列表、右边详情，手机先列表后详情 ---------- */
const two2=()=>S.v=='notes'&&innerWidth>=960&&all().length>0;
const chipsN=()=>{const c={'':0};all().forEach(([k,e])=>{const t=info(k,e).ty;c['']++;c[t]=(c[t]||0)+1});return[['','全部'],...Object.entries(NM)].map(([k,t])=>`<button data-a="kind" data-k="${k}" aria-pressed="${k==N.k}">${t}<small>${c[k]||0}</small></button>`).join('')};
function lsN(){const L=listN(),dm=[...fav.values()].filter(e=>e.demo).length,G2=new Map();L.forEach(q=>{const id=q[2].b?.id||'';G2.has(id)?G2.get(id).push(q):G2.set(id,[q])});
$('#notes .ls').innerHTML=[...G2].map(([id,l])=>{const b=book(id);return put(ht`<section class="grp" style="${raw(b?pal(b):'')}"><h2 class="gh">${b?raw(seal(b)):ico('find')}<span lang="${b?b.lang:'zh-CN'}">${b?b.title:'查询里存的'}</span><small>${l.length}</small></h2><ul>${l.map(([k,e,x])=>ht`<li class="li ty-${x.ty}" data-k="${k}"><button class="tt" data-a="res" data-k="${k}"><span class="w1"><b lang="${x.lang}">${x.t}</b>${x.r&&x.r!=x.t?ht`<small lang="${x.lang}">${x.r}</small>`:''}</span><span class="m1">${x.m||''}</span>${x.ty=='s'||!x.ln?'':ht`<span class="c1" lang="${x.lang}">${raw(kwic(x.ln,x.lang))}</span>`}</button><button class="iconb" data-a="clip" ${x.b?raw(`data-b="${x.b.id}" data-i="${x.i}"`):raw(`data-t="${E(x.ln?x.plain:x.t)}" data-l="${x.lang}"`)} aria-label="听原句" title="听原句">${ico('play')}</button></li>`)}</ul></section>`)}).join('')||'<p class="foot">没有符合条件的收藏。</p>';
$('#notes .foot2').innerHTML=dm?`<p class="foot">其中 ${dm} 条是示例，用来看效果。<button class="textb" data-a="nodemo">清空示例</button></p>`:'';selN()}
/* 列表里的原句从这个词的前面一点开始，保证一定看得到它 */
const kwic=(h,l)=>{const i=h.indexOf('<em>'),k=l=='en'?18:7;if(i<=k+2||h.includes('&'))return h;let p=h.slice(0,i).slice(-k);if(l=='en')p=p.slice(p.indexOf(' ')+1);return'…'+p+h.slice(i)};
const selN=()=>$$('#notes .li').forEach(e=>{const o=CL2.contains('ld')&&e.dataset.k==N.sel;e.classList.toggle('sel',o);e.querySelector('.tt').setAttribute('aria-current',o)});
function detail(k){const r=ofK(k);if(!r)return;N.sel=k;Object.assign(Q,{st:'res',r,q:'',pile:[],qa:[],w:null,err:'',img:null,from:''});lookup();tint();$('#find').scrollTop=0;enter($('#find'));selN()}
function notes(){tint();const p=$('#notes'),A2=all(),on=two2();CL2.toggle('ld',on);$('#find').hidden=!on;if(!A2.length){p.innerHTML=`<div class="in"><div class="void"><h1>还没有收藏</h1><p>读到不懂的词，点一下，再点书签。它会带着原来的那句话留在这里。</p><button class="go2 lgb" data-a="go" data-v="shelf">去读一页</button></div></div>`;return}
const m=new Map();A2.forEach(([k,e])=>{const x=info(k,e);if(x.b)m.set(x.b,(m.get(x.b)||0)+1)});if(N.b&&![...m.keys()].some(b=>b.id==N.b))N.b='';
p.innerHTML=`<div class="in"><div class="hdr"><h1>收藏</h1><label class="pick"><select id="nb" aria-label="哪本书"><option value="">全部书</option>${[...m].map(([b])=>`<option value="${b.id}"${N.b==b.id?' selected':''}>${b.title}</option>`).join('')}</select>${I('drop')}</label><button class="iconb t" data-a="allclip" aria-label="连续播放原句" title="连续播放原句">${I('play')}</button></div><label class="search">${I('find')}<input class="nq" type="search" placeholder="找单词、意思或原句" aria-label="搜索收藏" value="${E(N.q)}"></label><div class="seg" role="group" aria-label="种类">${chipsN()}</div><div class="ls"></div><div class="foot2"></div></div>`;
if(on){const L=listN();if(!L.some(([k])=>k==N.sel))N.sel=(L[0]||A2[0])[0];lsN();const r=ofK(N.sel);if(!r)return;if(Q.r?.k!=N.sel||Q.st!='res')Object.assign(Q,{st:'res',r,q:'',pile:[],qa:[],w:null,err:'',img:null,from:''});lookup(1);tint()}else lsN()}

/* ---------- 查询 ---------- */
const askF=big=>ht`<form class="search${big?' xl':''}" id="ask">${ico('find')}<textarea id="fq" rows="1" placeholder="${phone()?'单词、句子或图片':big?'单词、短语、一句话，或者一张图片':'查别的'}" aria-label="要查的内容" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="search">${big||Q.st!='res'?Q.q:''}</textarea><button type="button" class="iconb" data-a="qfile" aria-label="选择图片" title="选择图片，也可以直接粘贴">${ico('img')}</button><button class="iconb f" aria-label="查询">${ico('go')}</button></form>`;
/* 查询框背后是正在读的那本书的竖排正文，收藏过的词亮着 */
const tate=b=>{if(b.lang!='ja'||!b.s[4])b=book('yume');return`<div class="tate" lang="ja" aria-hidden="true">${b.s.slice(0,34).map(s=>(s.p?'<br>　':'')+pcs(s).map(([t,w])=>w&&fav.has('w'+w.d)?`<em>${t}</em>`:t).join('')).join('')}</div>`};
/* 逐词对照：读音在上，意思在下 */
const gloss2=(r,tap)=>{const gs=[];r.parts.forEach((p,n)=>{if(!p.m&&!p.r&&gs.length&&!/[\p{L}\p{N}]/u.test(p.t))gs.at(-1).post+=p.t;else gs.push({...p,n,pre:p.pre||'',post:p.post||''})});return ht`<span class="gl" lang="${r.lang}">${gs.map(p=>{const c=pos(p.p),m=c=='p'&&p.m.length>3&&r.b?'':brief(p.m),i=ht`<small>${p.r!=p.t?p.r:''}</small><b>${p.pre}${p.t}${p.post}</b><i lang="zh-CN">${m}</i>`;return tap?ht`<button class="g c${c}${Q.w==p.n?' hit':''}" data-a="part" data-n="${p.n}">${i}</button>`:ht`<span class="g c${c}">${i}</span>`})}</span>`};
const NOT2=raw(NOTICE.s.replace('0 0 600 450','70 -16 454 500').replace(/<rect width="600" height="450"[^>]*>/,m=>m.replace('width="600" height="450"','x="-900" width="2400" height="1200" y="-400"')+[...Array(9)].map((_,i)=>`<rect y="${-44-i*36}" width="600" height="33" fill="url(#sl)"/>`).join('')).replace('M0 0h600v450H470L300 0z','M-60-360h1560v900H526z').replace('y="416" width="600" height="34"','y="452" width="600" height="400"').replace(/(<rect y="[^"]+") width="600"/g,'$1 x="-900" width="2400"').replace(/id="(sl|pp)"/g,'id="$12"').replace(/url\(#(sl|pp)\)/g,'url(#$12)'));
/* 四个例子各用自己的样子，看一眼就知道会得到什么 */
const exT=(x,n)=>ht`<button class="ex x-${x.kind}" data-a="ex" data-n="${n}" aria-label="${KN[x.kind]}：${x.q}">${x.kind=='image'?ht`${NOT2}<span class="cap"><b lang="ja">${x.lines[1].t}</b>${x.lines[1].m}</span>`:x.kind=='word'?ht`<b class="xw" lang="${x.lang}">${ruby(x.q,x.read,x.lang)}</b><span class="xm">${x.mean}</span>`:ht`${gloss2(x)}<span class="xm">${x.mean}</span>`}</button>`;
function lookup(keep){const f=$('#find'),y=keep?f.scrollTop:0,r=Q.r,sh=sheet(),ld=CL2.contains('ld')&&S.v=='notes',me=S.v=='read'?cur:book(H.b)||cur,xb=sh?ht`<button class="iconb" data-a="unfind" aria-label="关闭，回到书里">${ico('x')}</button>`:'';let h;
wear(f,seedOf(Q.st!='home'&&r?.b||me));if(S.v!='read')tint();
if(Q.st=='home'){const R=Q.his.filter(x=>x.k?where(x.k)?.[0]:1).slice(0,sh?5:12).map((x,n)=>({...x,n}));h=ht`${sh?ht`<div class="rtop"><u></u>${xb}</div>`:''}<div class="lh">${raw(tate(me))}<h1>想查什么？</h1>${askF(1)}</div>
${R.length?ht`<section class="sec"><div class="hd3"><h2>查过的</h2></div><ul class="idx his">${R.map(x=>ht`<li><button data-a="his" data-n="${x.n}"><b lang="${x.lang}">${x.q}</b><span>${x.mean}</span></button></li>`)}</ul></section>`:''}
<section class="sec"><div class="hd3"><h2>${R.length?'这些也可以查':'这些都可以查'}</h2></div><div class="exs">${EX.map(exT)}</div></section>`}
else h=ht`${ld&&!Q.pile.length?'':ht`<div class="rtop"><button class="iconb" data-a="lback" aria-label="返回">${ico('arr')}</button>${sh||ld?raw('<u></u>'):askF(0)}${xb}</div>`}${r?resV(r):ht`<div class="wt" role="${Q.err?'alert':'status'}">${Q.err?'':raw(`<div class="load">${seal(me)}</div>`)}<p class="wq">${Q.img?'正在看这张图片':Q.q}</p>${Q.err?ht`<p>${Q.err}</p>`:ht`<p>Claude 正在查</p>`}</div>`}`;
f.innerHTML=`<div class="in">${put(h)}</div>`;f.scrollTop=y;if(!keep&&!sh)enter(f)}
function resV(r){const k=keyR(r),on=fav.has(k),S2=isS(r),tx=r.b?x=>raw(x):x=>x,b=r.b,say=b&&r.kind=='sentence'?raw(` data-a="clip" data-b="${b.id}" data-i="${r.i}"`):raw(` data-a="clip" data-t="${E(r.q)}" data-l="${r.lang}"`),
act=ht`<div class="acts"><button class="sv2 lgb${on?' on':''}" data-a="fav" data-k="${k}"${b?raw(` data-b="${b.id}" data-i="${r.i}"`):''} aria-pressed="${on}">${ico('save','sv')}<span>${on?'已收藏':'收藏'}</span></button><button class="onh lgb"${say}>${ico('say')}<span>朗读</span></button>${b?ht`<button class="onh lgb" data-a="goto" data-b="${b.id}" data-i="${r.i}">${ico('read')}<span>回到书里</span></button>`:''}</div>`,
w=Q.w!=null&&r.parts[Q.w],wd=w&&w.m?ht`<div class="wd3 c${pos(w.p)}"><div><p class="w1"><b lang="${r.lang}">${w.b}</b><small lang="${r.lang}">${w.b==w.t?w.r:''}</small></p><p>${w.m}</p><small>${w.p}${w.b!=w.t?`，这里是「${w.t}」`:''}</small></div>${/^助词|助动词/.test(w.p)?'':ht`<button class="iconb" data-a="res" data-k="${regP(w,r)}" aria-label="查这个词">${ico('find')}</button>${favB(regP(w,r),b&&[b,r.i])}`}</div>`:'',
big=r.parts.length&&r.lang=='ja'?raw(r.parts.map(p=>rb(E(p.t),E(p.r||p.t))).join('')):ruby(r.q,r.read,r.lang),
hd=r.kind=='image'?ht`<div class="rh pc"><div class="pi">${r.src?ht`<img class="pic" src="${r.src}" alt="你放进来的图片">`:NOTICE}${r.src?'':r.lines.map((l,n)=>raw(`<u data-n="${n}" style="left:${l.at[0]}%;top:${l.at[1]}%;width:${l.at[2]}%;height:${l.at[3]}%"></u>`))}</div><div class="tx1"><p class="me">${r.mean}</p>${act}<ul class="lns">${r.lines.map((l,n)=>ht`<li><button class="w2" data-a="clip" data-t="${l.t}" data-l="${r.lang}" data-ln="${n}"><b lang="${r.lang}">${l.t}</b><span>${l.m}</span></button></li>`)}</ul></div></div>`
:S2?ht`<div class="rh sen"><p class="lab2">${b?ht`${raw(seal(b))}<span lang="${b.lang}">${b.title}</span>　第 ${r.i+1} 句`:'句子'}</p><h1 class="${r.parts.length?'vh':''}" lang="${r.lang}">${r.q}</h1>${r.parts.length?gloss2(r,1):''}${wd}<p class="me">${r.own?raw(NOAI):r.mean}</p>${act}</div>`
:ht`<div class="rh ${b?'wa':'wn'}"><div class="tx1"><p class="lab2">${r.pos}</p><h1 lang="${r.lang}" style="--len:${lenOf(r.q,r.lang)}">${big}</h1>${r.read&&r.lang!='ja'?ht`<p class="yo" lang="${r.lang}">${r.read}</p>`:''}<p class="me">${tx(r.mean)}</p>${act}</div>${b?raw(seal(b,'xxl',1.55)):r.note?ht`<p class="nt0">${r.note}</p>`:''}</div>`;
const L=[],R=[],bx=(t,h,s,c='')=>ht`<section class="bx ${c}"><h2>${t}${s?ht`<small>${s}</small>`:''}</h2>${h}</section>`,sib=(b,i,c)=>b.s[i]?ht`<span class="${c}">${raw(b.s[i].x)}${b.lang=='en'?' ':''}</span>`:'';
if(r.kind=='image')L.push(bx('逐词',ht`<div class="sht">${gloss2(r,1)}${wd}</div>`,'点一个词看解释'));
if(!S2&&r.parts.length>1)L.push(bx('拆开看',ht`<div class="sht lgx">${gloss2(r,1)}${wd}</div>`));
if(r.senses.length)L.push(bx(b?'原文':'意思和例句',ht`<div class="sht">${r.senses.map(s=>s.b?ht`<div class="oc"><q lang="${s.b.lang}">${sib(s.b,s.i-1,'be')}<span class="at">${s.h}${s.b.lang=='en'?' ':''}</span>${sib(s.b,s.i+1,'af')}</q><p class="zz">${s.z||''}</p>${raw(strip(s.b,-1,[s.i]))}<div class="ol">${raw(seal(s.b))}<button class="gox" data-a="goto" data-b="${s.b.id}" data-i="${s.i}"><span lang="${s.b.lang}">${s.b.title}</span>　第 ${s.i+1} 句${ico('fw')}</button><button class="iconb t" data-a="clip" data-b="${s.b.id}" data-i="${s.i}" aria-label="听这句">${ico('play')}</button></div></div>`:ht`<div class="oc ex2">${s.m?ht`<p class="mm">${s.m}</p>`:''}<q lang="${r.lang}">${s.h||s.t}</q><p class="zz">${s.z||''}</p><button class="iconb t" data-a="clip" data-t="${s.t}" data-l="${r.lang}" aria-label="听这句">${ico('play')}</button></div>`)}</div>`,b&&r.n>1?`${r.n} 处`:''));
if(b&&r.kind=='sentence'&&b.s.length>1)L.push(bx('前后文',ht`<div class="sht"><div class="oc"><q lang="${b.lang}">${sib(b,r.i-2,'be')}${sib(b,r.i-1,'be')}<span class="at">${raw(b.s[r.i].x)}${b.lang=='en'?' ':''}</span>${sib(b,r.i+1,'af')}${sib(b,r.i+2,'af')}</q>${raw(strip(b,-1,[r.i]))}</div></div>`));
if(r.gram.length)(S2?L:R).push(bx('语法',ht`<ul class="grs">${r.gram.map(g=>{const gk=g.k||reg({ty:'g',t:g.t,m:g.m,lang:r.lang,ln:r.q,lt:r.mean});return ht`<li><div><b lang="${r.lang}">${tx(g.t)}</b><span>${tx(g.m)}</span><p>${tx(g.d)}</p></div>${favB(gk,b&&[b,r.i])}</li>`})}</ul>`));
if((r.note||r.ex)&&(b||S2))R.push(bx(S2?r.kind=='image'?'这是什么':'句子结构':r.kind=='grammar'?'用法':'说明',ht`<p class="nt2">${tx(r.note)}</p>${r.ex?ht`<p class="nt2 e">${tx(r.ex)}</p>`:''}`));
if(r.near.length)R.push(bx('相近的词',ht`<ul class="idx nr2">${r.near.map(n=>ht`<li><button data-a="q" data-t="${n.t}"><b lang="${r.lang}">${n.t}</b><small lang="${r.lang}">${n.r!=n.t?n.r:''}</small><span>${n.m}</span></button></li>`)}</ul>`));
R.push(bx('接着问',ht`<div class="qa">${Q.qa.map(x=>ht`<div><b>${x.q}</b><p>${x.a||'正在想……'}</p></div>`)}</div><ul class="sg">${r.more.filter(m=>!Q.qa.some(x=>x.q==m.q)).map(m=>ht`<li><button data-a="ask2" data-q="${m.q}"><span>${m.q}</span>${ico('fw')}</button></li>`)}</ul><form class="search fq" id="ask2"><input name="q" placeholder="关于它，还想知道什么" aria-label="接着问" autocomplete="off" enterkeyhint="send"><button class="iconb" aria-label="提问">${ico('go')}</button></form>`));
if(on)R.push(bx('笔记',ht`<textarea id="nt" data-k="${k}" aria-label="笔记" placeholder="写一点自己的笔记">${fav.get(k).nt||''}</textarea>`));
return ht`${hd}<div class="cols"><div>${L}</div><aside>${R}</aside></div>`}
/* 收藏的详情栏里再点词，就在右边换内容，不离开这个画面 */
function openR(r,add=1){if(!r)return toast('示例词典里没有这个词');if(add&&Q.st=='res'&&Q.r&&!$('#find').hidden)Q.pile.push({r:Q.r,qa:Q.qa,y:$('#find').scrollTop});Object.assign(Q,{st:'res',r,q:'',err:'',img:null,qa:[],w:null});keepH(r);
if(S.v=='read'){find(true,1);return}if(S.v=='lookup'||CL2.contains('ld'))return lookup();Q.from=S.v;Q.y=$('#'+S.v).scrollTop;Q.keep=1;Q.pile=[];location.hash='lookup'}

/* ---------- 离开阅读画面后的播放条 ---------- */
function mini(){const m=$('#mini');if(!m||!cur)return;if(P.on&&!P.one)MB=true;const c=CL.on&&!CL.one?CL.L[CL.n]:null,on=S.v!='read'&&!!(c||MB);m.hidden=!on;CL2.toggle('pl',on);const go=CL.on||P.on;
$$('.rd[data-a=listen]').forEach(e=>{const b=book(e.dataset.b),p=on3(b);e.innerHTML=rdT(b);e.classList.toggle('go',p);e.setAttribute('aria-label',p?'暂停':'播放')});if(!on)return;
const b=c?c.b&&book(c.b):cur,i=c?c.i:P.on?P.i:Math.max(0,S.at),s=b?.s[i];if(b)wear(m,seedOf(b));
m.innerHTML=put(ht`${b?raw(seal(b)):raw('<span></span>')}<button class="mt" data-a="${b?'goto2':'x'}" data-b="${b?.id}" data-i="${i}" title="回到书里"><b lang="${b?b.lang:c.l}">${raw(b?s.x:E(c.t))}</b><small>${raw(b?s.t||b.title:'')}</small></button><div class="ct"><button class="iconb pv" data-a="msk" data-v="-1" aria-label="上一句">${ico('prev')}</button><button class="ppb${go?' go':''}" data-a="mpp" aria-label="${go?'暂停':'播放'}">${ico(go?'pau2':'play')}</button><button class="iconb nx" data-a="msk" data-v="1" aria-label="下一句">${ico('next')}</button><button class="iconb" data-a="mx" aria-label="关闭播放条">${ico('x')}</button></div><u></u>`);tickM()}

/* ---------- 这个版本自己的操作 ---------- */
const fav0=A.fav;
Object.assign(A,{open(d,el){const same=S.v=='shelf'&&H.b==d.b&&$('#shelf .art')?.getBoundingClientRect().bottom>80;if(S.v!='read'){H.vt=1;named(el?.closest('.bo')?.querySelector('.cover')||(same?$('#shelf .art'):null))}open2(d.b)},back(){H.vt=1;const p=$('#plate').getBoundingClientRect();if(p.right>40&&p.bottom>40)named($('#plate'));go2('shelf')},
front(d){pickB(book(d.b))},qn(d){H.q=(H.q||0)+ +d.v;const e=$('#quo');e.innerHTML=quoT();if(!calm())e.querySelector('.qt').animate([{opacity:0,transform:`translateX(${d.v*24}px)`},{opacity:1,transform:'none'}],{duration:320,easing:'cubic-bezier(.2,0,0,1)'});e.querySelector(`[data-v="${d.v}"]`).focus({preventScroll:true})},
slim(){store('slim',CL2.toggle('slim'));side();colsN();$('#side [data-a=slim]').focus({preventScroll:true})},
th(d,el){const n=el?.closest('#shelf');RS.dataset.theme=dk()?'light':'dark';keep();side();if(n)n.querySelector('[data-a=th]').outerHTML=thB()},
res(d,el){if(CL2.contains('ld')&&el?.closest('#notes'))return detail(d.k);openR(ofK(d.k))},
/* 在收藏里取消一条，列表马上跟着变 */
fav(d,el){fav0(d,el);if(S.v!='notes')return;if(!all().length)return notes();$('#notes .seg').innerHTML=chipsN();lsN()},
kind(d){N.k=d.k;$('#notes .seg').innerHTML=chipsN();lsN();$(`#notes [data-a=kind][data-k="${d.k}"]`)?.focus({preventScroll:true})},
clip(d){if(d.ln!=null)$$('.pi u').forEach(u=>u.classList.toggle('on',u.dataset.n==d.ln));$$('.w2').forEach(e=>e.classList.toggle('on',d.ln!=null&&e.dataset.ln==d.ln));clips([d.b?{b:d.b,i:+d.i}:{t:d.t,l:d.l}])}});
/* 指着图片里的一行，就标出它在照片上的位置 */
document.addEventListener('pointerover',e=>{const w=e.target.closest?.('.w2');if(w)$$('.pi u').forEach(u=>u.classList.toggle('on',u.dataset.n==w.dataset.ln))});
let rs=0;addEventListener('resize',()=>{clearTimeout(rs);rs=setTimeout(()=>{if(S.v=='shelf')colsN();if(S.v=='notes'&&two2()!=CL2.contains('ld'))notes()},120)});
matchMedia('(prefers-color-scheme:dark)').addEventListener('change',()=>S.v!='read'&&side());
if(store('slim'))CL2.add('slim');
$('header [data-a=back]').innerHTML=I('arr');$('header [data-a=find]').innerHTML=I('find');$('#pv').innerHTML=I('back');$('#nx').innerHTML=I('fw');
boot();addEventListener('hashchange',()=>enter($({shelf:'#shelf',notes:'#notes',lookup:'#find'}[S.v]||'#x')));
}
