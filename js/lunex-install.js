/* LUNEX — instalação do app (aberto pela Central com ?instalar=1). Não altera dados. */
(function(){
  var deferred=null, wanted=/[?&]instalar=1\b/.test(location.search);
  window.addEventListener('beforeinstallprompt',function(e){e.preventDefault();deferred=e;var b=document.getElementById('lxi-go');if(b){b.disabled=false;b.textContent='Instalar agora';}});
  window.addEventListener('appinstalled',function(){deferred=null;var t=document.getElementById('lxi-text');if(t)t.textContent='Pronto! O app foi instalado. Procure o ícone na tela inicial.';var b=document.getElementById('lxi-go');if(b)b.remove();});
  if(!wanted)return;
  try{var u=new URL(location.href);u.searchParams.delete('instalar');history.replaceState(history.state,'',u.pathname+u.search+u.hash);}catch(e){}
  var ua=navigator.userAgent||'',ios=/iphone|ipad|ipod/i.test(ua)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1),
      standalone=window.matchMedia('(display-mode: standalone)').matches||navigator.standalone===true,
      name=(document.querySelector('meta[name="application-name"]')||{}).content||document.title||'app';
  var css='#lxi{position:fixed;inset:0;z-index:2147483600;display:flex;align-items:flex-end;justify-content:center;background:#070b18a6;backdrop-filter:blur(3px);font-family:Inter,system-ui,-apple-system,"Segoe UI",sans-serif;animation:lxiF .2s ease}'+
  '#lxi .b{width:min(440px,100%);background:#fff;color:#1e2a3b;border-radius:26px 26px 0 0;padding:22px 22px calc(22px + env(safe-area-inset-bottom));box-shadow:0 -14px 40px #0005;animation:lxiU .25s cubic-bezier(.2,.9,.3,1.1)}'+
  '@media(min-width:600px){#lxi{align-items:center}#lxi .b{border-radius:26px}}'+
  '#lxi .h{display:flex;align-items:center;gap:14px;margin-bottom:12px}#lxi .h img{width:56px;height:56px;border-radius:15px}'+
  '#lxi small{display:block;font-size:11px;font-weight:700;letter-spacing:.28em;color:#6c83eb}#lxi b{font-size:19px;letter-spacing:-.02em}'+
  '#lxi p{margin:0 0 16px;font-size:14.5px;line-height:1.55;color:#4b5873}#lxi ol{margin:0 0 16px;padding-left:20px;font-size:14.5px;line-height:1.7;color:#334}'+
  '#lxi .a{display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap}#lxi button{min-height:46px;padding:0 20px;border-radius:999px;border:0;font:700 14.5px inherit;font-family:inherit;cursor:pointer}'+
  '#lxi .p{background:linear-gradient(100deg,#8b5cf6,#6c83eb 55%,#43bcf3);color:#fff}#lxi .p:disabled{opacity:.55;cursor:wait}#lxi .s{background:#eef0fe;color:#4f5fe0}'+
  '@keyframes lxiF{from{opacity:0}}@keyframes lxiU{from{transform:translateY(40px);opacity:0}}';
  function show(){
    var icon=(document.querySelector('link[rel="apple-touch-icon"]')||document.querySelector('link[rel="icon"]')||{}).href||'';
    var st=document.createElement('style');st.textContent=css;document.head.appendChild(st);
    var body;
    if(standalone) body='<p id="lxi-text">Este app já está instalado e aberto como aplicativo.</p><div class="a"><button class="p" data-x>Continuar</button></div>';
    else if(ios) body='<p id="lxi-text">No iPhone/iPad a instalação é feita pelo Safari:</p><ol><li>Toque em <b style="font-size:inherit">Compartilhar</b> (quadrado com seta ↑).</li><li>Escolha <b style="font-size:inherit">Adicionar à Tela de Início</b>.</li><li>Toque em <b style="font-size:inherit">Adicionar</b>.</li></ol><div class="a"><button class="p" data-x>Entendi</button></div>';
    else body='<p id="lxi-text">Verificando este aparelho…</p><div class="a"><button class="s" data-x>Agora não</button><button class="p" id="lxi-go"'+(deferred?'':' disabled')+'>'+(deferred?'Instalar agora':'Preparando…')+'</button></div>';
    var el=document.createElement('div');el.id='lxi';el.setAttribute('role','dialog');el.setAttribute('aria-modal','true');el.setAttribute('aria-label','Instalar aplicativo');
    el.innerHTML='<div class="b"><div class="h">'+(icon?'<img src="'+icon+'" alt="">':'')+'<div><small>LUNEX</small><b>Instalar '+name.replace(/</g,'&lt;')+'</b></div></div>'+body+'</div>';
    document.body.appendChild(el);
    el.addEventListener('click',function(e){if(e.target===el||e.target.hasAttribute('data-x'))el.remove();});
    var go=document.getElementById('lxi-go');
    if(!go)return;
    var txt=document.getElementById('lxi-text'), done=false, B='<b style="font-size:inherit">';
    var removeTip='Apagar o ícone da tela inicial <u>não desinstala</u> o app no Android. Para instalar de novo: '+B+'Configurações › Apps › '+name.replace(/</g,'&lt;')+' › Desinstalar</b> e depois volte aqui e toque em '+B+'Baixar app</b> outra vez.';
    function ready(){if(done)return;done=true;txt.innerHTML='Instale para abrir direto da tela inicial, em tela cheia, como um aplicativo.';go.disabled=false;go.textContent='Instalar agora';}
    function installed(){if(done)return;done=true;txt.innerHTML=B+'Este app já está instalado neste aparelho.</b> Abra pelo ícone na tela inicial ou na lista de apps.<br><br>'+removeTip;go.remove();var x=el.querySelector('[data-x]');if(x)x.textContent='Entendi';}
    function manual(){if(done)return;done=true;txt.innerHTML='Toque no menu do navegador '+B+'⋮</b> e escolha '+B+'Instalar app</b> ou '+B+'Adicionar à tela inicial</b>.<br><br>Se o navegador disser que já está instalado: '+removeTip;go.remove();var x=el.querySelector('[data-x]');if(x)x.textContent='Entendi';}
    if(deferred)ready();
    window.addEventListener('beforeinstallprompt',function(){ready();});
    try{if(navigator.getInstalledRelatedApps)navigator.getInstalledRelatedApps().then(function(l){if(l&&l.length&&!deferred)installed();}).catch(function(){});}catch(e){}
    go.onclick=function(){if(!deferred)return;deferred.prompt();deferred.userChoice.then(function(c){if(c.outcome!=='accepted')el.remove();deferred=null;});};
    setTimeout(function(){if(!deferred)manual();},5000);
  }
  var start=function(){setTimeout(show,document.getElementById('lunex-intro')?3700:300);};
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start);else start();
})();
