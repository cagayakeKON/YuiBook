/* ================= 增、删、改、查 =================
   书、句子、收藏、标签、笔记、查过的，都在这里改。
   规则只有两条：
   一、动手之前先 snap() 记下全部数据，撤销就是整个放回去，所以哪一步都能反悔，也就不用“确定吗”。
   二、删东西时不牵连别的：移除一本书，从它那里收藏的词和句子都留着。 */
Object.assign(IC,{note:'M6.500 4.500h11a2 2 0 0 1 2 2v8l-5 5h-8a2 2 0 0 1-2-2v-11a2 2 0 0 1 2-2zM14.500 19.500v-3a2 2 0 0 1 2-2h3M8.500 9h7M8.500 12.500h4',edit:'M5 19l.9-4L15.6 5.300a1.900 1.900 0 0 1 2.700 0l.400.400a1.900 1.900 0 0 1 0 2.700L9 18.100zM14 7l3 3',
del:'M5 7h14M9.500 7V5.500a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1V7M6.800 7l.800 11.500a1.500 1.500 0 0 0 1.500 1.400h5.800a1.500 1.500 0 0 0 1.500-1.400L17.200 7M10.200 11v5M13.800 11v5',
tag:'M4.500 5.500a1 1 0 0 1 1-1h6.200a2 2 0 0 1 1.400.600l6.300 6.300a2 2 0 0 1 0 2.800l-5.200 5.200a2 2 0 0 1-2.800 0L5.100 13.100a2 2 0 0 1-.600-1.400zM8.700 8.700h.01',
check:'M5.500 12.500l4.300 4.300L18.500 7.500',pick:'M8.300 12.200l2.600 2.600 4.800-5.300M12 3.800a8.200 8.200 0 1 0 0 16.400a8.200 8.200 0 0 0 0-16.400z',
merge:'M6.500 5v4a3 3 0 0 0 3 3H18M6.500 19v-4a3 3 0 0 1 3-3M14.500 8.500L18 12l-3.500 3.500',fin:'M6 20V4.500M6 5.500h11l-2.300 3.700L17 13H6'});

/* ---------- 改过的数据：书名作者 BI、句子 ED、移除的示例书 GN、标签 TG ---------- */
const BI=store('binfo')||{},ED=store('ed')||{},GN=new Set(store('gone')||[]),ORG={};
for(const b of new Set([...books,...Object.values(SMP)])){ORG[b.id]={title:b.title,sub:b.sub,author:b.author,s:[...b.s]};if(BI[b.id])Object.assign(b,BI[b.id]);const e=ED[b.id];if(e?.s?.length)b.s.splice(0,b.s.length,...e.s)}
for(const id of GN){const i=books.findIndex(b=>b.id==id);if(i>=0)books.splice(i,1)}
index();
/* 示例收藏带两个标签和一条笔记，看得出它们是做什么用的 */
const TG=store('tags')||(()=>{const u=[];for(const[t,L]of[['外貌','瓜実顔 輪郭 睫 眸'],['动作','敷く 埋める 首肯く 剥げる 仰向']])for(const w of L.split(' ')){const e=fav.get('w'+w);if(e?.demo){(e.tg??=[]).push(t);if(!u.includes(t))u.push(t)}}const e=fav.get('gmama');if(e?.demo&&!e.nt)e.nt='和「〜ながら」不同：状态放着没变，不是同时在做。';if(u.length)keepFav();store('tags',u);return u})();
/* 录音里每句的时间：微调过就用微调过的，句子拆合过就按现在的句子 */
function segOf(b,seg){const s=ED[b.id]?.seg;return s?.length==b.s.length?[...s]:seg.length==b.s.length?[...seg]:fit(b,VOICE.dur)}
const fit=(b,dur)=>{const m=sum(b);return m.seg.map(x=>x*dur/m.dur)};
const keepSeg=b=>{if(b.au?.keep){ED[b.id]={...ED[b.id],seg:[...b.au.seg]};store('ed',ED)}};

/* ---------- 记下全部，放回全部 ---------- */
const saveAll=()=>{for(const[k,v]of Object.entries({mine,covers:CO,pos:PO,recent:RE,binfo:BI,ed:ED,gone:[...GN],tags:TG,his2:Q.his}))store(k,v);keepFav()};
const snap=()=>({L:[...books],B:[...new Set([...books,...Object.values(SMP),cur])].map(b=>[b,{title:b.title,sub:b.sub,author:b.author,named:b.named,hk:b.hk,sys:b.sys,au:b.au&&{...b.au,seg:[...b.au.seg]}},[...b.s]]),mine:mine.map(o=>({...o})),fav:structuredClone([...fav]),O:[[PO,{...PO}],[CO,{...CO}],[BI,{...BI}],[ED,{...ED}]],RE:[...RE],GN:[...GN],TG:[...TG],his:[...Q.his],hb:H.b,ord:H.ord&&[...H.ord],at:S.at,cur});
const refill=(a,L)=>a.splice(0,a.length,...L);
function restore(z){if(P.on)stop();refill(books,z.L);for(const[b,o,s]of z.B){Object.assign(b,o);refill(b.s,s);b.tk=null}refill(mine,z.mine);fav.clear();z.fav.forEach(([k,e])=>fav.set(k,e));for(const[o,v]of z.O){for(const k in o)delete o[k];Object.assign(o,v)}refill(RE,z.RE);refill(TG,z.TG);GN.clear();z.GN.forEach(x=>GN.add(x));Q.his=z.his;H.b=z.hb;H.ord=z.ord;saveAll();index();
const f=S.v=='read'?S.full:null;if(cur===z.cur)S.at=z.at;retext(f);fresh()}
/* 一次改动：记下现状 → 改 → 存 → 重画 → 说一声，并且可以撤销 */
function commit(msg,f){const z=snap();f();saveAll();fresh();toast(msg);undoT(()=>restore(z))}
/* 按现在的数据重画当前画面，滚动位置不变 */
function fresh(){const again=q=>{if(q?.r?.k)q.r=ofK(q.r.k)||q.r};again(Q);Q.pile.forEach(again);if(S.v=='shelf'&&!books.length)$('#shelf').scrollTop=0;if(S.v=='read'){syncF();if(!$('#find').hidden)lookup(1);return}
side();const e=$({shelf:'#shelf',notes:'#notes',lookup:'#find'}[S.v]),y=e.scrollTop;({shelf,notes,lookup:()=>lookup(1)})[S.v]();e.scrollTop=y}
/* 正文变了：重新排版，开着的解析接着开 */
function retext(i){if(P.on)stop();const ly=!$('#lyr').hidden,n=cur.s.length-1;shut();clear();S.full=S.an=null;$('#full').hidden=true;yume=cur.s;S.at=Math.min(S.at,n);plate(cur);$('#run').textContent=cur.title+(cur.sub?'　'+cur.sub:'');text();rail();if(S.v!='read')return;
if(ly){S.at=Math.max(0,Math.min(H.ly??S.at,n));layout();if(cur.au)lyr();else $('#lyr').hidden=true;return}if(i==null)return layout();i=Math.min(i,n);if(S.side){S.full=i;full(i);layout()}else{layout();full(i)}}

/* ---------- 菜单：同一种样子，按钮、右键、长按都打开它 ---------- */
const mi=(ic,t,a,d='',c='')=>`<button role="menuitem" data-a="${a}" ${d} class="${c}">${ic?I(ic):'<i></i>'}<span>${t}</span></button>`,at4=(b,i)=>`data-b="${b.id}" data-i="${i}"`;
function menuAt(el,h,pt){const m=$('#menu');m.innerHTML=h;m.hidden=false;H.mf=el;const r=pt?{left:pt[0],right:pt[0]+m.offsetWidth,top:pt[1],bottom:pt[1]}:el.getBoundingClientRect();m.style.left=Math.max(10,Math.min(innerWidth-m.offsetWidth-10,r.right-m.offsetWidth))+'px';m.style.top=(r.bottom+m.offsetHeight+10<innerHeight?r.bottom+2:Math.max(8,r.top-m.offsetHeight-2))+'px';m.querySelector('button').focus({preventScroll:true})}
$('#menu').addEventListener('click',()=>$('#menu').hidden=true);
function menu(b,el,pt){H.m=b.id;const n=all().filter(([,e])=>!e.x&&e.b==b.id).length,p=PO[b.id],d=`data-b="${b.id}"`;
menuAt(el,mi('read','打开','open',d)+mi('edit','编辑','edb',d)+mi('img','换封面','cv',d)+mi('wave',b.au?'有声书设置':'上传有声书','mau',d)+(n?mi('mark',`看收藏 ${n} 条`,'mnote',d):'')+'<hr>'+(p!=null?mi('loop','从头读','p0',d):'')+(p>=b.s.length-1?'':mi('fin','标为读完','p1',d))+'<hr>'+mi('del','移除','rmb',d,'dz'),pt)}
const favM=(k,el,pt)=>{const e=fav.get(k),b=!e.x&&book(e.b),d=`data-k="${E(k)}"`;menuAt(el,(k[0]=='s'?mi('edit','改这一句','eds',at4(b,e.i)):mi('edit','编辑','ed',d))+mi('tag','标签','tgd',d)+mi('copy','复制','fcp',d)+(b?mi('read','回到书里','goto',at4(b,e.i)):'')+'<hr>'+mi('pick','选择多条','pkon',d)+'<hr>'+mi('del','取消收藏','fav',d,'dz'),pt)};
const senM=(i,el,pt)=>{const d=at4(cur,i);menuAt(el,mi('say','只听这句','from',d)+mi('note','写笔记','snt',d)+mi('copy','复制原文和译文','scp',d)+'<hr>'+mi('edit','改这一句','eds',d)+(cur.s[i+1]?mi('merge','和下一句合并','mgs',d):'')+'<hr>'+mi('del','删除这一句','rms',d,'dz'),pt)};

/* ---------- 弹窗：取消时如果写过东西，可以接着改 ---------- */
document.body.insertAdjacentHTML('beforeend','<dialog id="dlg" aria-labelledby="dh"><form id="dform" novalidate autocomplete="off"></form></dialog>');
const D={},DL=$('#dlg'),dv=()=>$$('#dform :is(input,textarea)').map(e=>e.value).join('\n')+$$('#dform [aria-pressed=true]').map(e=>e.textContent),
acts=(l='',ok='保存')=>`<div class="act2">${l}<u></u><button type="button" class="btn" data-a="undlg">取消</button><button class="btn p">${ok}</button></div>`,
tool=(ic,t,a,d='',c='')=>`<button type="button" class="textb ${c}" data-a="${a}" ${d}>${I(ic)}${t}</button>`;
function dlg(c,h,save){$('#toast').hidden=true;Object.assign(D,{save,ok:0});DL.className=c;$('#dform').innerHTML=h;DL.showModal();DL.scrollTop=0;(matchMedia('(hover:hover)').matches&&$('#dform [data-af]')||$('#dh')).focus();D.v=dv()}
const shutD=()=>{D.ok=1;DL.close()};
$('#dform').addEventListener('submit',e=>{e.preventDefault();$$('#dform .tgi').forEach(newT);if(D.save(e.target)!==false)shutD()});
DL.addEventListener('close',()=>{if(D.ok||dv()==D.v)return;toast('没有保存');undoT(()=>DL.showModal(),'接着改')});
for(const d of[DL,$('#cvd')])d.addEventListener('pointerdown',e=>{if(e.target!=d)return;const r=d.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)d.close()});
const say2=t=>{const e=$('#dform .imt');if(e)e.textContent=t};

/* ---------- 换掉一本书的句子。mp(i,k) 说明原来的第 i 句现在是第几句，-1 是没有了 ---------- */
const hasK=(s,k)=>k[0]=='s'||(k[0]=='w'?s.w.some(w=>w.d==k.slice(1)):s.g.includes(k.slice(1)));
/* 书或句子没有了，收藏还在：把它要用的内容都带上 */
const loose=(k,e)=>{const x=info(k,e);return['q'+x.t,{x:{ty:x.ty,t:x.t,r:x.r||'',m:x.m||'',lang:x.lang,ps:x.ps||'',nd:x.nd||'',ln:x.ty=='s'?'':x.plain,lt:x.ty=='s'?'':x.lt||'',bk:x.from},t:e.t,nt:e.nt,tg:e.tg,demo:e.demo}]};
const putF=(k,e)=>{const o=fav.get(k);if(o)e={...o,...e,nt:[...new Set([o.nt,e.nt].filter(Boolean))].join('\n'),tg:[...new Set([...o.tg||[],...e.tg||[]])]};fav.set(k,e)};
function setS(b,L,mp,seg){const lo=new Map(),ch=new Map(),n=L.length-1;for(const[k,e]of fav)if(!e.x&&e.b==b.id)lo.set(k,loose(k,e));if(PO[b.id]!=null){const p=mp(PO[b.id]);PO[b.id]=Math.max(0,Math.min(n,p<0?PO[b.id]:p))}
refill(b.s,L);b.tk=null;if(b.au)b.au.seg=seg||fit(b,b.au.dur);ED[b.id]={s:[...L],seg:b.au?.keep?[...b.au.seg]:undefined};index();
const F=[...fav];fav.clear();for(let[k,e]of F){const k0=k;if(!e.x&&e.b==b.id){const j=mp(e.i,k),d=k.slice(1);if(j>=0&&b.s[j]&&hasK(b.s[j],k)){e={...e,i:j};if(k[0]=='s')k='s'+b.id+'-'+j}else{const o=k[0]!='s'&&(k[0]=='w'?OCC:GOC).get(d)?.[0];if(o)e={...e,b:o[0].id,i:o[1]};else[k,e]=lo.get(k)}}putF(k,e);if(k!=k0)ch.set(k0,k)}
/* 别处记着的句子编号也跟着走 */
const mv=k=>{const p='s'+b.id+'-';if(!k?.startsWith(p))return k;const j=mp(+k.slice(p.length),k);return j<0?null:p+j};N.sel=ch.get(N.sel)||mv(N.sel)||'';if(Q.r?.k)Q.r.k=mv(Q.r.k)||(Q.gone=1,Q.r.k);Q.his=Q.his.map(x=>({...x,k:x.k&&mv(x.k)})).filter(x=>x.k!==null)}
/* 从第 i 句起，n 句换成 L */
function putS(b,i,n,L){const o=b.s,d=L.length-n,a=b.au,T=[...o.slice(0,i),...L,...o.slice(i+n)];let seg;if(L[0])L[0]={...L[0],p:o[i].p};else if(o[i].p&&o[i+n])T[i]={...T[i],p:1};
if(a){const z=a.seg[i+n]??a.dur,s=a.seg[i],W=L.map(q=>q.x.length||1),w=W.reduce((x,y)=>x+y,0);let p=0;seg=[...a.seg.slice(0,i),...W.map(q=>{const r=s+(z-s)*p/w;p+=q;return r}),...a.seg.slice(i+n)]}
setS(b,T,(j,k)=>{if(j<i)return j;if(j>=i+n)return j+d;if(!L.length)return-1;const q=k?L.findIndex(s=>hasK(s,k)):0;return q<0?-1:i+q},seg)}
/* 只改了几个字时，没改到的词保留原来的解析 */
function words(s,x,l){const o=s.x;if(x==o)return s.w;let a=0,z=0;while(a<o.length&&a<x.length&&o[a]==x[a])a++;while(z<o.length-a&&z<x.length-a&&o.at(-1-z)==x.at(-1-z))z++;const A1=[],Z=[];let p=0;for(const[t,w]of pcs(s)){const e=p+t.length;if(w){if(e<=a)A1.push([w,e]);else if(p>=o.length-z)Z.push([w,p-o.length+x.length])}p=e}
return[...A1.map(q=>q[0]),...tokens(x.slice(A1.at(-1)?.[1]||0,Z[0]?.[1]??x.length),l),...Z.map(q=>q[0])]}
/* 句子的改动都从这里走：正在读这本书，就在原地重排 */
function doS(b,i,n,L,msg){const op=S.v=='read'&&b===cur&&(S.full!=null&&L.length);Q.gone=0;commit(msg,()=>{putS(b,i,n,L);if(b===cur){if(S.at>i)S.at=Math.max(i,S.at+L.length-n);if(S.v=='read'&&S.at<0)S.at=i;H.ly=Math.min(H.ly??i,b.s.length-1);retext(op?i:null)}
if(Q.gone){Q.gone=0;Q.r=null;Q.pile=[];Q.st='home';if(S.v=='read')find(false);else if(S.v=='lookup'&&Q.from){const v=Q.from;Q.from='';setTimeout(()=>go2(v),0)}}})}
const joinS=(b,i)=>{const a=b.s[i],c=b.s[i+1],sp=b.lang=='en'?' ':'';return{x:a.x+sp+c.x,t:a.t+c.t,a:a.a+c.a,g:[...new Set([...a.g,...c.g])],w:[...a.w,...c.w],p:a.p}};

/* ---------- 改一句 ---------- */
function edS(b,i){const s=b.s[i],W=s.w.map((w,n)=>[w,n]).filter(([w],n)=>pos(w.k)!='p'&&s.w.findIndex(q=>q.s==w.s)==n||!w.k&&s.w.findIndex(q=>q.s==w.s)==n);dlg('sn',`<h2 id="dh" tabindex="-1">改这一句</h2><p class="lab2">${seal(b)}<span lang="${b.lang}">${b.title}</span>　第 ${i+1} 句，共 ${b.s.length} 句</p>
<label>原文<textarea name="x" lang="${b.lang}" rows="2" data-af>${E(s.x)}</textarea></label><p class="hint">按回车，就从那里拆成两句。</p><label>译文<textarea name="t" rows="2" placeholder="可以不写">${E(s.t)}</textarea></label><label>句子结构<textarea name="a" rows="2" placeholder="可以不写">${E(s.a)}</textarea></label>
${W.length?`<details class="wdt"${s.t?'':' open'}><summary>单词解释<small>${W.length} 个</small>${I('drop')}</summary><ul>${W.map(([w,n])=>`<li data-n="${n}"><b lang="${b.lang}">${w.s}</b><input name="wr" value="${w.r==w.s?'':E(w.r)}" lang="${b.lang}" placeholder="读音" aria-label="${w.s}的读音"><input name="wm" value="${E(w.m)}" placeholder="意思" aria-label="${w.s}的意思"></li>`).join('')}</ul></details>`:''}<p class="imt" role="status"></p>
<div class="tls">${b.s[i+1]?tool('merge','和下一句合并','mgs',at4(b,i)):''}${tool('del','删除这一句','rms',at4(b,i),'dz')}</div>${acts()}`,
f=>{const cut=v=>v.split(/\n+/).map(t=>safe(t.trim())).filter(Boolean),X=cut(f.x.value),T=cut(f.t.value),a=safe(f.a.value.trim()),m=X.length;if(!m){say2('原文不能空着。不要这一句，可以点“删除这一句”。');f.x.focus();return false}
let ch=0;const M=new Map($$('.wdt li').map(l=>{const w=s.w[+l.dataset.n],[r,q]=[...l.querySelectorAll('input')].map(e=>safe(e.value.trim())),o={r:r||w.s,m:q};if(o.r!=w.r||q!=w.m)ch=1;return[w.s,o]})),w2=ch?s.w.map(w=>M.has(w.s)?{...w,...M.get(w.s),k:w.k||(M.get(w.s).m?'词组':'')}:w):s.w;
if(m==1&&X[0]==s.x&&T.join('')==s.t&&a==s.a&&!ch)return;doS(b,i,1,X.map((x,n)=>({x,t:T.length==m?T[n]:n?'':T.join(''),a:n?'':a,g:n?[]:s.g,w:words({...s,w:w2},x,b.lang),p:0})),m>1?`已拆成 ${m} 句`:'已保存')})}

/* ---------- 编辑一本书 ---------- */
const textOf=b=>b.s.map((s,i)=>(i?s.p?'\n':b.lang=='en'?' ':'':'')+s.x).join('');
const pvB=()=>{const b=book(D.b);if(b)$('#dform .ipv>button').innerHTML=`<span style="${pal(b)}">${cover({...b,title:safe($('#dform [name=title]').value.trim())||b.title,hk:b.hk||b.title})}</span><span>换封面</span>`};
function edB(b){D.b=b.id;const tx=b.own?textOf(b):'',ch=BI[b.id]||ED[b.id]?.s||CO[b.id];dlg('bk',`<div class="ipv"><button type="button" data-a="cv" data-b="${b.id}"></button></div><h2 id="dh" tabindex="-1">编辑</h2><div class="f2"><label>书名<input name="title" value="${b.title}" lang="${b.lang}" maxlength="80" data-af></label><label>作者<input name="author" value="${b.own&&!b.named?'':b.author}" lang="${b.lang}" placeholder="可以不填"></label></div>${b.own?`<label>正文<textarea name="text" lang="${b.lang}">${E(tx)}</textarea></label>`:`<label>篇名<input name="sub" value="${b.sub}" lang="${b.lang}" placeholder="可以不填"></label>`}<p class="hint">${b.own?'没改到的句子，译文、笔记和收藏都会留着。':'正文在阅读里改：点一句话，再点更多。'}</p>${acts(b.own||!ch?'':tool('loop','恢复原样','orb',`data-b="${b.id}"`))}`,
f=>{const v=n=>safe(f[n]?.value.trim()||''),t=v('title')||b.title,a=v('author');let nx=null;if(b.own&&f.text.value.trim()!=tx.trim()){nx=make({id:b.id,title:'x',text:f.text.value.slice(0,6e4)}).s;if(!nx.length){f.text.focus();return false}}
commit('已保存',()=>{const o={title:t,hk:b.hk||(t!=b.title?b.title:undefined)};if(b.own){Object.assign(b,o,{author:a||'我导入的',named:!!a});Object.assign(mine.find(m=>m.id==b.id),{title:t,author:a,hk:o.hk})}else{Object.assign(o,{author:a,sub:v('sub')});Object.assign(b,o);BI[b.id]=o}
if(nx){const P=new Map(),old=new Map();b.s.forEach(s=>old.has(s.x)||old.set(s.x,s));nx=nx.map((s,j)=>{P.has(s.x)||P.set(s.x,j);const q=old.get(s.x);return q?{...q,p:s.p}:s});const o2=[...b.s];setS(b,nx,j=>P.get(o2[j]?.x)??-1)}if(b===cur)retext(null)})});pvB()}
/* 移除一本书，它的收藏改成自带原句，放回来时再接上 */
function rmB(b){const n=all().filter(([,e])=>!e.x&&e.b==b.id).length;commit(`已移除《${b.title}》${n?`，收藏的 ${n} 条还在`:''}`,()=>{for(const[k,e]of[...fav])if(!e.x&&e.b==b.id){const[k2,e2]=loose(k,e);Object.assign(e2.x,{k0:k,b0:b.id,i0:e.i});fav.delete(k);putF(k2,e2)}
books.splice(books.indexOf(b),1);if(b.own){mine.splice(mine.findIndex(o=>o.id==b.id),1);for(const o of[PO,CO,ED])delete o[b.id]}else GN.add(b.id);refill(RE,RE.filter(x=>x!=b.id));H.ord=H.ord?.filter(x=>x!=b.id);Q.his=Q.his.filter(x=>!x.k||where(x.k)?.[0]);index();
if(cur===b){if(P.on)stop();quiet();MB=false;use(recentB()[0]||books[0]||SMP.yume)}if(H.b==b.id)H.b=(recentB()[0]||books[0])?.id||''})}
function backB(){commit(`已放回 ${GN.size} 本示例书`,()=>{const own2=books.filter(b=>b.own);refill(books,[...own2,...Object.values(SMP).filter(b=>books.includes(b)||GN.has(b.id))]);GN.clear();index();for(const[k,e]of[...fav]){const x=e.x;if(!x?.b0||!book(x.b0)?.s[x.i0]||!hasK(book(x.b0).s[x.i0],x.k0))continue;fav.delete(k);putF(x.k0,{b:x.b0,i:x.i0,t:e.t,nt:e.nt,tg:e.tg,demo:e.demo})}H.b=H.b||books[0].id;H.ord=null})}
function voidB(){const b=SMP.yume;H.b='';$('#shelf').innerHTML=`<div class="in"><div class="tb">${wm()}${thB()}</div><div class="void"><div class="vt1"><h1>书架空了</h1><p>选一个 TXT 文件，或者把正文粘贴进来，就能开始读。日语和英语都可以。</p><div class="acts"><button class="go2 lgb" data-a="import">导入小说</button>${GN.size?`<button class="onh lgb" data-a="regone">放回 ${GN.size} 本示例书</button>`:''}</div></div><button class="try dz2" data-a="import">${tate(b)}<span class="dg">${I('plus')}把 TXT 文件拖到这里</span></button></div></div>`;tint();mini()}
const hiT=(t,q)=>{const i=t.toLowerCase().indexOf(q.toLowerCase());return i<0?t:t.slice(0,i)+'<em>'+t.slice(i,i+q.length)+'</em>'+t.slice(i+q.length)};

/* ---------- 换封面：可以撤销，编辑窗口开着时一起换 ---------- */
function setCo(v){const z=snap(),id=H.m;v?CO[id]=v:delete CO[id];saveAll();$('#cvd').close();if(cur.id==id)plate(cur);fresh();if(DL.open)return pvB();toast('已换封面');undoT(()=>restore(z))}

/* ---------- 收藏：新增和编辑是同一个窗口 ---------- */
const tyN={w:'单词或短语',s:'句子',g:'语法'};
function edF(k,t0='',ty0){const e=k?fav.get(k):null,x=k?info(k,e||undefined):{ty:ty0||N.k||'w',t:t0},own=!k||k[0]=='q',b=x.b;D.ty=x.ty;D.tg=new Set(e?.tg||(N.tg?[N.tg]:[]));D.pre={};const ta=(n,l,v,p='',c='')=>`<label class="${c}">${l}<textarea name="${n}" rows="1" placeholder="${p}"${/^(t|r|ln)$/.test(n)&&x.lang?` lang="${x.lang}"`:''}>${E(v||'')}</textarea></label>`;
dlg('fe ty-'+x.ty,`<h2 id="dh" tabindex="-1">${k?e?'编辑收藏':'改了再收藏':'新增收藏'}</h2>${own?`${k?'':`<div class="seg" role="group" aria-label="种类">${Object.entries(tyN).map(([t,n])=>`<button type="button" data-a="fty" data-t="${t}" aria-pressed="${t==x.ty}">${n}</button>`).join('')}</div>`}<label class="big">${k?tyN[x.ty]:'内容'}<textarea name="t" rows="1" data-af lang="${x.lang||'ja'}" placeholder="日语或英语">${E(x.t||'')}</textarea></label>`:`<div class="fh"><b lang="${x.lang}">${E(x.t)}</b><p>${seal(b)}<span lang="${b.lang}">${b.title}</span>　第 ${x.i+1} 句</p></div>`}
<div class="f2 rm">${ta('r','读音',x.r,'','fw')}${ta('m','意思',x.m)}</div>${own?`<div class="f3">${ta('ln','原句或例句',x.ty=='s'?'':x.plain)}${ta('lt','它的译文',x.ty=='s'?'':x.lt)}</div>`:''}${ta('nt','笔记',e?.nt,'写一点自己的笔记')}<div class="ft2"><span>标签</span>${tagE([...D.tg])}</div><p class="imt" role="status"></p>${acts()}`,
f=>{const v=n=>f[n]?.value.trim()||'',t=own?v('t').replace(/\s*\n\s*/g,' '):x.t,ty=D.ty;if(!t){say2('先写下要收藏的内容。');f.t.focus();return false}const o0=e?{...e}:{t:Date.now()};delete o0.demo;Object.assign(o0,{nt:v('nt'),tg:TG.filter(t=>D.tg.has(t))});let k2=k,at=null;
if(own){const kk=ty=='w'?keyT(t):'q'+t;at=kk[0]=='w'&&!x.mine&&!x.bk&&!k?where(kk):null;k2=at?.[0]?kk:'q'+t}const nw=!k||!e;
commit(nw?'已收藏':'已保存',()=>{if(k&&k2!=k)fav.delete(k);if(k2[0]!='q'){const w=at||[b,x.i],p=info(k2,{b:w[0].id,i:w[1]},1),o={};if(v('m')&&v('m')!=p.m)o.m=v('m');if(ty=='w'&&v('r')!=(p.r||'')&&v('r'))o.r=v('r');fav.set(k2,{...fav.get(k2),...o0,b:w[0].id,i:w[1],o})}
else{const L=ty=='s'?['','']:[v('ln'),v('lt')],r0=x.res,X={ty,t,r:ty=='w'?v('r'):'',m:v('m'),lang:/[\u3040-\u30ff\u4e00-\u9fff]/.test(t)?'ja':'en',ps:x.ps||NM[ty],ln:L[0],lt:L[1],bk:x.bk,nd:x.nd,mine:k?x.mine:1};if(r0)X.res={...r0,q:t,read:X.r,mean:X.m,senses:ty=='s'||!L[0]||r0.senses?.[0]?.t==L[0]?r0.senses:[{m:'',t:L[0],z:L[1]},...r0.senses||[]].slice(0,3)};const p=fav.get(k2);fav.set(k2,{...p,...o0,x:X,nt:[...new Set([k2!=k&&p?.nt,o0.nt].filter(Boolean))].join('\n')});QX.set(k2,X)}
if(S.v=='notes'){N.sel=k2;if(nw)Object.assign(N,{q:'',k:N.k==ty?ty:'',b:'',tg:D.tg.has(N.tg)?N.tg:''})}if((Q.st=='res'&&Q.r||Q.err&&Q.st!='home')&&!$('#find').hidden&&(S.v!='notes'||CL2.contains('ld')))Object.assign(Q,{st:'res',r:ofK(k2),err:''})});if(S.v=='notes'){if(CL2.contains('ld'))detail(k2);$$('#notes .li').find(e=>e.dataset.k==k2)?.scrollIntoView({block:'nearest'})}})}
/* 打字时就告诉它书里有没有、收过没有，并先填上读音和意思 */
function hintF(){const f=$('#dform'),t=f.t.value.trim(),e=D.ty=='w'&&t&&look(t),k=e?'w'+e.w.d:'q'+t,set=(n,v)=>{if(!f[n].value||f[n].value==D.pre[n]){f[n].value=v;D.pre[n]=v}};f.t.lang=f.r.lang=f.ln.lang=/[a-z]/i.test(t)&&!/[\u3040-\u9fff]/.test(t)?'en':'ja';if(e){const p=info(k,{b:e.b.id,i:e.i},1);set('r',p.r||'');set('m',p.m)}else{set('r','');set('m','')}
say2(fav.has(k)?'已经收藏过，保存后会更新它。':e&&book(e.b.id)?`《${e.b.title}》里有这个词，会带上原句。`:'')}

/* ---------- 标签 ---------- */
const tagE=(L,k)=>`<div class="tgs" role="group" aria-label="标签"${k?` data-k="${E(k)}"`:''}>${TG.map(t=>`<button type="button" class="tg" data-a="tgx" data-t="${E(t)}" aria-pressed="${!!L?.includes(t)}">${E(t)}</button>`).join('')}<label class="tg nw">${I('plus')}<input class="tgi" placeholder="新标签" aria-label="新标签" maxlength="12" size="5" enterkeyhint="done"></label></div>`;
/* 收藏详情里点标签马上生效，弹窗里等保存 */
const setT=(k,t,on)=>{const e=fav.get(k),L=new Set(e.tg||[]);on?L.add(t):L.delete(t);e.tg=TG.filter(x=>L.has(x));delete e.demo};
function newT(i){const t=i.value.trim(),g=i.closest('.tgs'),k=g?.dataset.k;if(!t||!g)return;if(!TG.includes(t))TG.push(t);store('tags',TG);if(k){setT(k,t,1);keepFav();if(S.v=='notes')notes2()}else D.tg.add(t);g.outerHTML=tagE(k?fav.get(k).tg:[...D.tg],k)}
const notes2=()=>{const y=$('#notes').scrollTop,a=$('#nf');if(!a)return;notes();$('#notes').scrollTop=y};
function tagD(K){const each=TG.filter(t=>K.every(k=>fav.get(k).tg?.includes(t)));D.tg=new Set(each);const x=K.length==1&&info(K[0]);dlg('td',`<h2 id="dh" tabindex="-1">${x?'标签':`给 ${K.length} 条加标签`}</h2>${x?`<p class="dim" lang="${x.lang}">${E(x.t)}</p>`:''}${tagE(each)}<p class="hint">${TG.length?'点一下加上，再点一下去掉。':'写一个名字，按回车。比如“常忘”“第一章”。'}</p>${acts()}`,()=>commit(D.tg.size?'已加标签':'已保存',()=>{for(const k of K)for(const t of TG)if(D.tg.has(t))setT(k,t,1);else if(each.includes(t))setT(k,t,0);N.pk=null}))}
const tmR=(t='')=>`<li data-o="${E(t)}">${I('tag')}<input value="${E(t)}" aria-label="标签名" maxlength="12" placeholder="新标签">${t?`<small>${all().filter(([,e])=>e.tg?.includes(t)).length} 条</small><button type="button" class="iconb" data-a="tmd" aria-label="删除标签${E(t)}" title="删除">${I('del')}</button>`:''}</li>`;
function tagM(){dlg('tm',`<h2 id="dh" tabindex="-1">管理标签</h2><p class="dim">删掉标签，不会删掉收藏。</p><ul class="tml">${TG.map(tmR).join('')}${tmR()}</ul>${acts()}`,()=>{const M=new Map(),L=[];$$('.tml li').forEach(e=>{const v=e.querySelector('input').value.trim(),o=e.dataset.o;if(o)M.set(o,v||o);if((v||o)&&!L.includes(v||o))L.push(v||o)});commit('已保存标签',()=>{refill(TG,L);for(const e of fav.values())if(e.tg)e.tg=[...new Set(e.tg.map(t=>M.get(t)).filter(Boolean))];if(N.tg)N.tg=M.get(N.tg)||''})})}

/* ---------- 选择多条 ---------- */
function pkBar(){let e=$('#pk');CL2.toggle('pkm',!!N.pk);if(!N.pk)return e?.remove();if(!e){$('#notes .in').insertAdjacentHTML('beforeend','<div id="pk" role="toolbar" aria-label="选择多条"></div>');e=$('#pk')}for(const k of N.pk)if(!fav.has(k))N.pk.delete(k);const L=listN(),n=N.pk.size,al=L.length&&L.every(([k])=>N.pk.has(k)),b=(a,i,t)=>`<button class="iconb" data-a="${a}" aria-label="${t}" title="${t}"${n?'':' disabled'}>${I(i)}</button>`;
e.innerHTML=`<button class="iconb" data-a="pkx" aria-label="退出选择" title="退出选择">${I('x')}</button><b role="status">${n?`选了 ${n} 条`:'点一条选中'}</b><button class="textb" data-a="pkall">${al?'全不选':'全选'}</button>${b('pktag','tag','加标签')}${b('pkcp','copy','复制')}${b('pkdel','del','取消收藏')}`}
const tsv=K=>K.map(k=>{const e=fav.get(k),x=info(k,e);return[x.t,x.r,x.m,x.ty=='s'?'':x.plain,e.nt,(e.tg||[]).join(' ')].map(v=>String(v||'').replace(/[\t\n]+/g,' ')).join('\t').trimEnd()}).join('\n');
const cp=(t,m)=>(navigator.clipboard?.writeText(t)??Promise.reject()).then(()=>toast(m||'已复制'),()=>toast('浏览器没有允许复制'));

/* ---------- 查过的 ---------- */
const hisL=()=>{const q=(Q.hq||'').toLowerCase();return Q.his.map((x,n)=>({...x,n})).filter(x=>x.k?where(x.k)?.[0]?.s[where(x.k)[1]]:x.res).filter(x=>!q||[x.q,x.mean].some(t=>String(t).toLowerCase().includes(q)))};
function hisV(){const R=hisL(),m=Q.hall?99:sheet()?5:12;return R.length?ht`<section class="sec"><div class="hd3"><h2>${Q.hq?'以前查过':'查过的'}</h2><u></u>${Q.hq?'':raw('<button class="textb" data-a="hclr">清空</button>')}</div><ul class="idx his">${R.slice(0,m).map(x=>ht`<li><button data-a="his" data-n="${x.n}"><b lang="${x.lang}">${x.q}</b><span>${x.mean}</span></button><button class="iconb" data-a="hdel" data-n="${x.n}" aria-label="从查过的里删掉「${x.q}」" title="删掉">${ico('x')}</button></li>`)}</ul>${R.length>m?ht`<button class="textb" data-a="hall">看全部 ${R.length} 条</button>`:''}</section>`:''}

/* ---------- 书里：查找这本书、看这本书的收藏 ---------- */
$('header [data-a=find]').insertAdjacentHTML('beforebegin',`<button class="b" data-a="inb" aria-label="在这本书里找" title="在这本书里找，看收藏　Ctrl F">${I('list')}</button>`);
$('#stage').insertAdjacentHTML('beforeend',`<div id="inb" hidden role="dialog" aria-label="在这本书里找"><label class="search">${I('find')}<input id="iq" type="search" placeholder="在这本书里找" aria-label="在这本书里找" autocomplete="off"></label><div class="il"></div></div>`);
const near=h=>{const i=h.indexOf('<em>');return i<14?h:'…'+h.slice(i-11,i).replace(/^[，。、：；？！”’」…]+/,'')+h.slice(i)};
function inbL(){const b=cur,q=$('#iq').value.trim(),lq=q.toLowerCase(),go=(i,n,h)=>`<button data-a="goto" data-b="${b.id}" data-i="${i}"${n>=0?` data-n="${n}"`:''}><small>${i+1}</small><span>${h}</span></button>`;let h;
if(q){const L=b.s.map((s,i)=>[s,i]).filter(([s])=>(s.x+'\n'+s.t).toLowerCase().includes(lq));h=L.length?`<p class="ic">有 ${L.length} 句</p><ul>${L.slice(0,100).map(([s,i])=>`<li>${go(i,-1,`<b lang="${b.lang}">${s.x.toLowerCase().includes(lq)?kwic(hiT(s.x,q),b.lang):s.x}</b>${s.t?`<i>${near(hiT(s.t,q))}</i>`:''}`)}</li>`).join('')}</ul>`:`<p class="ic">这本书里没有「${E(q)}」</p><button class="onh" data-a="nask" data-t="${E(q)}">${I('find')}<span>去查一下</span></button>`}
else{const L=all().filter(([,e])=>!e.x&&e.b==b.id).sort((x,y)=>x[1].i-y[1].i||(x[0][0]=='s'?-1:1));h=L.length?`<p class="ic">收藏了 ${L.length} 条</p><ul>${L.map(([k,e])=>{const x=info(k,e);return`<li>${go(e.i,k[0]=='w'?b.s[e.i].w.findIndex(w=>w.d==k.slice(1)):-1,`<b lang="${b.lang}">${E(x.t)}</b><i>${E(k[0]=='w'?brief(x.m):x.m)}</i>${e.nt?`<em>${I('note')}${E(e.nt)}</em>`:''}`)}${saveB(k,'收藏',b.id,e.i)}</li>`}).join('')}</ul>`:'<p class="ic">这本书里还没有收藏。点一句话，再点书签，它就会出现在这里。</p>'}
$('#inb .il').innerHTML=h}

/* ---------- 解析里：更多操作和笔记 ---------- */
function extra(i){const s=yume[i],k='s'+cur.id+'-'+i,e=fav.get(k),ox=$('.ox'),mb=`<button class="b mo" data-a="smore" data-i="${i}" aria-label="更多操作" title="更多操作" aria-haspopup="menu">${I('more')}</button>`,ta=`<textarea class="snt" data-k="${k}" data-i="${i}" rows="2" aria-label="笔记" placeholder="写一点自己的笔记，会和这句话一起收藏">${E(e?.nt||'')}</textarea>`,ex=s.t?'':`<button class="onh aix" data-a="eds" data-i="${i}">${I('edit')}<span>写上译文和单词</span></button>`;
if(ox){ox.querySelector('.gx [data-a=from]').remove();ox.querySelector('.gx [data-a=fav]').insertAdjacentHTML('afterend',mb);ox.querySelector('.tl').insertAdjacentHTML('afterend',ex);ox.insertAdjacentHTML('beforeend',`<div class="gn"${e?.nt?'':' hidden'}>${ta}</div>`)}
else{$('#full .act').insertAdjacentHTML('beforeend',mb);$('#full .big').insertAdjacentHTML('afterend',ex);$('#full .bd').insertAdjacentHTML('beforeend',`<h2>笔记</h2>${ta}`)}
/* 自己改过意思的词，解析里也用改过的 */
s.w.forEach((w,n)=>{const m=fav.get('w'+w.d)?.o?.m;if(!m)return;if(ox){const g=ox.querySelector(`[data-n="${n}"] i`);if(g)g.textContent=brief(m)}else{const p=$$('#full .w').find(q=>q.dataset.w==w.s)?.querySelector('p');if(p?.firstChild)p.firstChild.data=m}})}
/* 校对时改过时间，可以回到自动对齐的结果 */
function lyT(){const a=cur.au;a.s0??=a.keep&&VOICE.seg.length==a.seg.length?[...VOICE.seg]:[...a.seg];const c=a.s0.length==a.seg.length&&a.seg.some((x,i)=>Math.abs(x-a.s0[i])>.01),e=$('.yt [data-a=rst]');if(!c)return e?.remove();if(!e)$('.yt [data-a=copy]').insertAdjacentHTML('beforebegin',`<button class="onh" data-a="rst" aria-label="恢复自动对齐的时间">${I('loop')}<span>恢复时间</span></button>`)}

/* ---------- 导入时可以写作者 ---------- */
{const l=$('#it').closest('label'),f=document.createElement('div');f.className='f2';l.before(f);f.append(l);f.insertAdjacentHTML('beforeend','<label>作者<input id="iu" autocomplete="off" placeholder="可以不填"></label>')}

/* ---------- 操作 ---------- */
const undo0=A.undo,nud1=A.nud,cv0=A.cv;
const selK=()=>[...N.pk||[]].filter(k=>fav.has(k));
Object.assign(A,{undo(){const u=H.un;if(typeof u!='function')return undo0();H.un=null;$('#toast').hidden=true;u()},undlg(){DL.close()},
/* 书 */
edb(d){edB(book(d.b))},rmb(d){rmB(book(d.b))},regone(){backB()},fall(){F.all=1;$('#lb').innerHTML=libH();colsN()},bqb(){F.on=!F.on;const e=$('.search.sm');e.classList.toggle('on',F.on);if(F.on)$('#bq').focus();else if(F.q){F.q=$('#bq').value='';$('#lb').innerHTML=libH();colsN()}},
p0(d){commit('下次从第一句开始',()=>{delete PO[d.b];if(cur.id==d.b){if(P.on)stop();S.at=-1;S.pg=0}})},p1(d){const b=book(d.b);commit(`《${b.title}》读完了`,()=>{PO[b.id]=b.s.length-1;if(cur===b){if(P.on)stop();S.at=b.s.length-1}})},
cv(d){if(d?.b)H.m=d.b;cv0()},mnote(d){Object.assign(N,{b:d.b,k:'',q:'',tg:''});go2('notes')},
orb(d){const b=book(d.b),o=ORG[b.id];shutD();commit(`《${o.title}》恢复原样了`,()=>{Object.assign(b,{title:o.title,sub:o.sub,author:o.author,hk:undefined});delete BI[b.id];delete CO[b.id];const P=new Map(),old=[...b.s];o.s.forEach((s,j)=>P.has(s.x)||P.set(s.x,j));setS(b,o.s,j=>P.get(old[j]?.x)??Math.min(j,o.s.length-1),b.au?.keep?[...VOICE.seg]:undefined);delete ED[b.id];if(b===cur)retext(null)})},
/* 句子 */
eds(d){edS(d.b?book(d.b):cur,+d.i)},mgs(d){const b=book(d.b)||cur,i=+d.i;if(DL.open)shutD();doS(b,i,2,[joinS(b,i)],'已和下一句合并')},rms(d){const b=book(d.b)||cur;if(DL.open)shutD();if(b.s.length<2)return toast('一本书至少要留一句');doS(b,+d.i,1,[],'已删除这一句')},
smore(d,el){senM(+d.i,el)},scp(d){const s=book(d.b).s[+d.i];cp(s.x+(s.t?'\n'+s.t:''))},snt(d){if(S.full!==+d.i)full(+d.i);const g=$('.ox .gn');if(g)g.hidden=false;const t=(g||$('#full')).querySelector('.snt');t.scrollIntoView({block:'nearest'});t.focus({preventScroll:true});if(!S.side)seen()},
/* 收藏 */
nadd(d){edF('',d.t,d.y);if(d.t)hintF()},ed(d){edF(d.k)},fty(d){D.ty=d.t;DL.className='fe ty-'+d.t;$$('#dform [data-a=fty]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.t==d.t));hintF();$('#dform').t.focus()},
nmore(d,el){menuAt(el,mi('pick','选择多条','pkon')+mi('copy','复制这些收藏','ncp')+mi('tag','管理标签','tgm')+'<hr>'+mi(N.o=='pos'?'':'check','最近收藏的在前','nso','data-o=""')+mi(N.o=='pos'?'check':'','按书里的顺序','nso','data-o="pos"'))},
nso(d){N.o=d.o;lsN()},ncp(){const K=listN().map(q=>q[0]);if(K.length)cp(tsv(K),`已复制 ${K.length} 条，可以粘贴到表格里`)},fcp(d){cp(tsv([d.k]).split('\t').filter(Boolean).join('\n'))},
tgx(d,el){const g=el.closest('.tgs'),k=g.dataset.k,on=el.getAttribute('aria-pressed')!='true';el.setAttribute('aria-pressed',on);if(!k)return on?D.tg.add(d.t):D.tg.delete(d.t);setT(k,d.t,on);keepFav();if(S.v=='notes')lsN()},tgd(d){tagD([d.k])},tgm(){tagM()},tmd(d,el){const l=el.closest('li'),n=(l.nextElementSibling||l.previousElementSibling)?.querySelector('input');l.remove();n?.focus()},
pkon(d){N.pk=new Set(d.k?[d.k]:[]);lsN()},pk1(d,el){const K=N.pk,on=!K.has(d.k),L=$$('#notes .tt'),a=L.findIndex(e=>e.dataset.k==N.pl),z=L.indexOf(el);const R=window.event?.shiftKey&&a>=0?L.slice(Math.min(a,z),Math.max(a,z)+1):[el];R.forEach(e=>{on?K.add(e.dataset.k):K.delete(e.dataset.k);e.setAttribute('aria-pressed',on)});N.pl=d.k;pkBar()},
pkx(){N.pk=null;lsN()},pkall(){const L=listN().map(q=>q[0]),al=L.every(k=>N.pk.has(k));L.forEach(k=>al?N.pk.delete(k):N.pk.add(k));$$('#notes .tt').forEach(e=>e.setAttribute('aria-pressed',N.pk.has(e.dataset.k)));pkBar()},pktag(){tagD(selK())},pkcp(){const K=selK();cp(tsv(K),`已复制 ${K.length} 条，可以粘贴到表格里`)},pkdel(){const K=selK();commit(`已取消 ${K.length} 条收藏`,()=>{K.forEach(k=>fav.delete(k));N.pk=null})},
/* 查询 */
rmore(d,el){const r=Q.r,k=keyR(r),b=r.b,on=fav.has(k),K=`data-k="${E(k)}"`;menuAt(el,(b&&r.kind=='sentence'?mi('edit','改这一句','eds',at4(b,r.i)):mi('edit',on?'编辑':'改了再收藏','ed',K))+mi('copy','复制','rcp')+(Q.his.some(x=>x.q==r.q)?'<hr>'+mi('del','从查过的里删掉','hrm','','dz'):''))},
rcp(){const r=Q.r,t=s=>String(s?.s??s??'').replace(/<[^>]+>/g,'');cp([t(r.q)+(r.read?`（${t(r.read)}）`:''),t(r.mean),t(r.note)].filter(Boolean).join('\n'))},
hdel(d){const x=Q.his[+d.n];commit(`已删掉「${x.q.length>12?x.q.slice(0,12)+'…':x.q}」`,()=>Q.his.splice(+d.n,1))},hrm(){const q=Q.r.q;commit('已从查过的里删掉',()=>Q.his=Q.his.filter(x=>x.q!=q))},hclr(){commit(`已清空 ${Q.his.length} 条`,()=>Q.his=[])},hall(){Q.hall=1;$('#hs').innerHTML=put(hisV())},
qsv(d){const x=Q.qa[+d.n],r=Q.r,k=keyR(r);if(x.sv)return;const z=snap();if(!fav.has(k))fav.set(k,r.b?{b:r.b.id,i:r.i,t:Date.now()}:{x:QX.get(k),t:Date.now()});const e=fav.get(k);e.nt=[e.nt,x.q+'\n'+x.a].filter(Boolean).join('\n\n');x.sv=1;saveAll();if(S.v=='notes')notes2();else if(S.v!='read')side();lookup(1);toast('已存进笔记');undoT(()=>{x.sv=0;restore(z)})},
/* 阅读 */
inb(){const h=$('#inb').hidden;pops();if(!h)return;$('#iq').value='';inbL();$('#inb').hidden=false;$('#inb .il').scrollTop=0;if(matchMedia('(hover:hover)').matches)$('#iq').focus()},
noau(){const z=snap();if(P.on)stop();cur.au=null;rail();toast('已移除录音');undoT(()=>restore(z))},nud(d){const z=!cur.au.s0;if(z)lyT();nud1(d);keepSeg(cur);lyT()},rst(){const z=snap();if(P.on)stop();cur.au.seg=[...cur.au.s0];keepSeg(cur);rail();S.at=H.ly;lyr();toast('已恢复自动对齐的时间');undoT(()=>restore(z))}});

/* ---------- 打字和快捷键 ---------- */
document.addEventListener('input',e=>{const t=e.target;
if(t.matches('.snt')){let f=fav.get(t.dataset.k);if(!f&&t.value.trim()){f={b:cur.id,i:+t.dataset.i,t:Date.now()};fav.set(t.dataset.k,f);syncF()}if(!f)return;f.nt=t.value;delete f.demo;$(`.s[data-i="${t.dataset.i}"]`)?.classList.toggle('nt',!!t.value.trim());clearTimeout(nq);nq=setTimeout(keepFav,300)}
if(t.id=='nt'&&fav.get(t.dataset.k))delete fav.get(t.dataset.k).demo;
if(t.id=='iq')inbL();if(t.id=='bq'){F.q=t.value.trim();F.all=0;$('#lb').innerHTML=libH();colsN()}
if(t.id=='fq'&&Q.st=='home'){Q.hq=t.value.trim();$('#hs').innerHTML=put(hisV())}
if(t.form?.id=='dform'){if(t.name=='title')pvB();if(t.name=='t'&&DL.classList.contains('fe'))hintF()}});
/* 笔记写完，列表里的那一行跟着换 */
document.addEventListener('change',e=>{const t=e.target;if(t.id=='nf'){N.b=t.value[0]=='b'?t.value.slice(1):'';N.tg=t.value[0]=='t'?t.value.slice(1):'';N.sel='';notes();$('#nf').focus()}if(t.id=='nt'&&S.v=='notes')lsN();if(t.classList.contains('tgi'))newT(t)});
document.addEventListener('keydown',e=>{const t=e.target,c=e.ctrlKey||e.metaKey,K=e.key,fld2=t.closest?.('input,textarea,select'),m=$('#menu');
if(t.classList?.contains('tgi')&&K=='Enter'){e.preventDefault();e.stopPropagation();if(e.isComposing)return;const k=t.closest('.tgs').dataset.k;newT(t);($(k?`.tgs[data-k="${CSS.escape(k)}"] .tgi`:'#dform .tgi'))?.focus();return}
if(!m.hidden&&/^(Arrow(Up|Down)|Escape|Tab)$/.test(K)){e.preventDefault();e.stopImmediatePropagation();if(K=='Escape'||K=='Tab'){m.hidden=true;if(H.mf?.isConnected)H.mf.focus({preventScroll:true});return}const L=[...m.querySelectorAll('button')];L[(L.indexOf(document.activeElement)+(K=='ArrowDown'?1:-1)+L.length)%L.length].focus();return}
if(t.form?.id=='dform'&&K=='Enter'&&!e.isComposing&&(c||t.name=='t'&&!e.shiftKey)){e.preventDefault();$('#dform').requestSubmit();return}
if(c&&K.toLowerCase()=='z'&&!e.shiftKey&&!fld2&&!$('#toast').hidden&&$('#toast [data-a=undo]')){e.preventDefault();return A.undo()}
if(c&&K.toLowerCase()=='f'&&S.v=='read'&&$('#find').hidden&&$('#lyr').hidden&&!DL.open){e.preventDefault();if($('#inb').hidden)A.inb();$('#iq').focus();$('#iq').select();return}
if(K=='Escape'&&N.pk&&S.v=='notes'&&!DL.open){e.preventDefault();e.stopImmediatePropagation();return A.pkx()}
if(K=='Delete'&&t.matches?.('#notes .tt')&&!N.pk){e.preventDefault();const L=$$('#notes .tt'),i=L.indexOf(t);A.fav({k:t.dataset.k});const q=$$('#notes .tt');q[Math.min(i,q.length-1)]?.focus()}},true);
/* 右键或长按：书、收藏、正文里的一句 */
let pty='';document.addEventListener('pointerdown',e=>pty=e.pointerType,true);
document.addEventListener('contextmenu',e=>{const t=e.target;if(t.closest('input,textarea,a,dialog'))return;const o=t.closest('.bo,.sp,.art,.rec button'),l=t.closest('#notes .li'),s=t.closest('.s'),pt=[e.clientX,e.clientY];
if(o){e.preventDefault();const b=book(o.dataset.b);if(b)menu(b,o.closest('button')||o.querySelector('button'),pt)}else if(l&&!N.pk){e.preventDefault();favM(l.dataset.k,l.querySelector('.tt'),pt)}else if(s&&pty=='mouse'&&getSelection().isCollapsed){e.preventDefault();senM(+s.dataset.i,s,pt)}});
addEventListener('hashchange',()=>{if(S.v!='notes'&&N.pk){N.pk=null;CL2.remove('pkm')}Q.hq='';Q.hall=0});
