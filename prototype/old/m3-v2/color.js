/* ================= Material 3 的颜色：HCT 色彩空间和色阶 =================
   和官方做法一样：给一个种子色，按色相和彩度生成一条色阶，再按角色取不同的明度。
   换书就换种子色，整套界面跟着变。 */
const HCT=(()=>{const Yl=t=>t>8?((t+16)/116)**3*100:t/903.2962962962963*100,Ly=y=>{y/=100;return 116*(y>216/24389?Math.cbrt(y):(24389/27*y+16)/116)-16};
const La=200/Math.PI*Yl(50)/100,n=Yl(50)/100,c=.69,W=[95.047,100,108.883],m=(M,v)=>M.map(r=>r[0]*v[0]+r[1]*v[1]+r[2]*v[2]);
const M16=[[.401288,.650173,-.051461],[-.250268,1.204414,.045854],[-.002079,.048952,.953127]],MI=[[1.86206786,-1.01125463,.14918677],[.38752654,.62144744,-.00897398],[-.0158415,-.03412294,1.04996444]];
const RX=[[.41233895,.35762064,.18051042],[.2126,.7152,.0722],[.01932141,.11916382,.95034478]],XR=[[3.2413774792388685,-1.5376652402851851,-.49885366846268053],[-.9691452513005321,1.8758853451067872,.04156585616912061],[.05562093689691305,-.20395524564742123,1.0571799111220335]];
const w=m(M16,W),d=1-1/3.6*Math.exp((-La-42)/92),D=w.map(x=>d*(100/x)+1-d),k=1/(5*La+1),k4=k**4,Fl=k4*La+.1*(1-k4)**2*Math.cbrt(5*La),z=1.48+Math.sqrt(n),nb=.725/n**.2;
const ad=x=>{const f=(Fl*Math.abs(x)/100)**.42;return Math.sign(x)*400*f/(f+27.13)},A=w.map((x,i)=>ad(x*D[i])),aw=(2*A[0]+A[1]+.05*A[2])*nb,ex=(1.64-.29**n)**.73;
const lin=v=>{v/=255;return 100*(v<=.040449936?v/12.92:((v+.055)/1.055)**2.4)},enc=v=>{v/=100;return Math.max(0,Math.min(255,Math.round(255*(v<=.0031308?v*12.92:1.055*v**(1/2.4)-.055))))};
/* 颜色 → 色相、彩度、明度 */
function from(hex){const v=[1,3,5].map(i=>lin(parseInt(hex.slice(i,i+2),16))),X=m(RX,v),[r,g,b]=m(M16,X).map((x,i)=>ad(x*D[i])),a=(11*r-12*g+b)/11,q=(r+g-2*b)/9,h=(Math.atan2(q,a)*180/Math.PI+360)%360;
const J=100*((2*r+g+.05*b)*nb/aw)**(c*z),e=.25*(Math.cos((h<20.14?h+360:h)*Math.PI/180+2)+3.8),t=50000/13*e*nb*Math.hypot(a,q)/((20*r+20*g+21*b)/20+.305);return{h,c:t**.9*ex*Math.sqrt(J/100),t:Ly(X[1])}}
function xyz(J,C,h){const t=C&&J?(C/Math.sqrt(J/100)/ex)**(1/.9):0,H=h*Math.PI/180,e=.25*(Math.cos(H+2)+3.8),p2=aw*(J/100)**(1/c/z)/nb,s=Math.sin(H),o=Math.cos(H),y=23*(p2+.305)*t/(23*e*50000/13*nb+11*t*o+108*t*s),a=y*o,b=y*s;
return m(MI,[(460*p2+451*a+288*b)/1403,(460*p2-891*a-261*b)/1403,(460*p2-220*a-6300*b)/1403].map((x,i)=>Math.sign(x)*100/Fl*Math.max(0,27.13*Math.abs(x)/(400-Math.abs(x)))**(1/.42)/D[i]))}
/* 色相、彩度、明度 → 颜色；超出屏幕能显示的范围就降低彩度 */
function hex(h,C,t){if(t<=0)return'#000000';if(t>=100)return'#ffffff';const Y=Yl(t),at=q=>{let lo=0,hi=100;for(let i=0;i<22;i++){const J=(lo+hi)/2;xyz(J,q,h)[1]<Y?lo=J:hi=J}return m(XR,xyz(hi,q,h))},ok=v=>v.every(x=>x>-.02&&x<100.02);
let v=at(C);if(!ok(v)){let lo=0,hi=C;for(let i=0;i<12;i++){const q=(lo+hi)/2;ok(at(q))?lo=q:hi=q}v=at(lo)}return'#'+v.map(x=>enc(x).toString(16).padStart(2,'0')).join('')}
return{from,hex}})();

/* 角色：[色阶, 浅色模式的明度, 深色模式的明度]
   hero 是这本书的深色大色块，accent 是画里最亮的那个颜色（太阳、灯笼、车窗），两个一起用。 */
const ROLE={primary:['p',40,80],'on-primary':['p',100,20],'primary-container':['p',90,30],'on-primary-container':['p',16,92],secondary:['s',40,80],'on-secondary':['s',100,20],'secondary-container':['s',89,30],'on-secondary-container':['s',16,92],tertiary:['t',42,80],'on-tertiary':['t',100,20],'tertiary-container':['t',90,32],'on-tertiary-container':['t',18,92],
hero:['p',30,27],'on-hero':['p',98,95],'hero-2':['p',38,36],'hero-3':['p',24,20],accent:['a',82,82],'on-accent':['a',16,16],
error:['e',40,80],'on-error':['e',100,20],surface:['n',98,7],'surface-container-lowest':['n',100,4],'surface-container-low':['n',96,11],'surface-container':['n',94,14],'surface-container-high':['n',91,19],'surface-container-highest':['n',88,24],'on-surface':['n',10,92],'on-surface-variant':['v',30,82],outline:['v',50,60],'outline-variant':['v',80,32],
'inverse-surface':['n',20,90],'inverse-on-surface':['n',95,20],'inverse-primary':['p',80,40],wn:['wn',36,80],wv:['wv',40,80],wj:['wj',36,80],wd:['wd',36,80],wnc:['wn',91,25],wvc:['wv',92,25],wjc:['wj',91,24],wdc:['wd',91,25]};
const SCH=new Map();
/* 种子是 [主色, 亮色的色相]。没有给亮色就用标准做法：色相转 60 度 */
function scheme([seed,th]){const id=seed+(th??'');if(SCH.has(id))return SCH.get(id);const{h,c}=HCT.from(seed),near=x=>{let d=((h-x+540)%360)-180;return x+Math.sign(d)*Math.min(Math.abs(d)*.5,12)},t=th??h+60;
const P={p:[h,Math.max(46,Math.min(c+6,62))],s:[h,26],t:[t,44],a:[t,60],n:[h,8],v:[h,14],e:[25,84],wn:[near(262),50],wv:[near(18),58],wj:[near(150),42],wd:[near(70),50]},o={};
for(const[k,[q,l,d]]of Object.entries(ROLE)){const[H,C]=P[q],a=(H+360)%360;o[k]=[HCT.hex(a,/c$/.test(k)&&q[0]=='w'?C*.6:k=='primary-container'?Math.min(C,27):C,l),HCT.hex(a,C,d)]}SCH.set(id,o);return o}
const vars=(seed,L=Object.keys(ROLE))=>{const s=scheme(seed);return L.map(k=>`--${k}:light-dark(${s[k][0]},${s[k][1]})`).join(';')};
