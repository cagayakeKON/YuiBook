/* 所有函数都写好以后才启动 */
boot();setTimeout(()=>CL2.add('rdy'),80);if(S.v=='shelf'&&!calm()){$('#shelf').classList.add('first');setTimeout(()=>$('#shelf').classList.remove('first'),1300)}addEventListener('hashchange',()=>enter($({shelf:'#shelf',notes:'#notes',lookup:'#find'}[S.v]||'#x')));
}
