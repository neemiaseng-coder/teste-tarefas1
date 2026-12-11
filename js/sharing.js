/* Compartilhamento do Meu Financeiro por link (convites, permissões e modo somente visualização). */
(function(root){
 const KEY='mf_invite';
 const LABEL={master:'Titular',editor:'Pode alterar',viewer:'Somente visualizar'};
 const VIEW_ONLY='Você tem acesso somente para visualizar este Meu Financeiro. Peça ao titular a permissão "Pode alterar".';
 const WRITE_TABLES=new Set(['financial_entries','financial_plans','finance_categories','finance_salaries','finance_installment_history_links']);
 const WRITE_RPCS=new Set(['edit_finance_entry','edit_financial_plan','delete_financial_plan','skip_financial_plan_month','convert_finance_entry','set_finance_recurrence','edit_finance_installment_series']);
 const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const fmtDate=v=>new Date(v).toLocaleDateString('pt-BR',{day:'2-digit',month:'2-digit'});
 const $=id=>document.getElementById(id);

 function captureInvite(){
  try{
   const url=new URL(location.href),tok=url.searchParams.get('convite');
   if(tok&&/^[0-9a-f]{48}$/i.test(tok)){localStorage.setItem(KEY,tok);url.searchParams.delete('convite');history.replaceState(null,'',url.pathname+(url.search||'')+url.hash)}
  }catch(e){}
  try{return localStorage.getItem(KEY)}catch(e){return null}
 }
 const pendingToken=()=>{try{return localStorage.getItem(KEY)}catch(e){return null}};
 const clearToken=()=>{try{localStorage.removeItem(KEY)}catch(e){}};
 const inviteLink=tok=>location.origin+location.pathname+'?convite='+tok;

 function blocked(){const p=Promise.resolve({data:null,error:new Error(VIEW_ONLY)});const chain=new Proxy(function(){},{get:(_,k)=>k==='then'?p.then.bind(p):k==='catch'?p.catch.bind(p):k==='finally'?p.finally.bind(p):()=>chain,apply:()=>chain});return chain}

 function create(sb,ctx){
  let access=null,state=null,lastLink=null;
  // trava de escrita no navegador (o banco também bloqueia)
  const from=sb.from.bind(sb),rpc=sb.rpc.bind(sb);
  sb.from=table=>{const q=from(table);if(access!=='viewer'||!WRITE_TABLES.has(table))return q;return new Proxy(q,{get:(o,k)=>['insert','update','delete','upsert'].includes(k)?()=>blocked():(typeof o[k]==='function'?o[k].bind(o):o[k])})};
  sb.rpc=(fn,args,opts)=>access==='viewer'&&WRITE_RPCS.has(fn)?blocked():rpc(fn,args,opts);

  function applyMode(){
   const viewer=access==='viewer';document.body.classList.toggle('mf-readonly',viewer);
   const banner=$('readonlyBanner');if(banner)banner.classList.toggle('hidden',!viewer);
   const sum=$('accessSummary');if(sum&&state){const owner=(state.members||[]).find(m=>m.access_level==='master');
    sum.textContent=access==='master'?'Você é o titular deste Meu Financeiro. Pessoas convidadas acessam os mesmos lançamentos, conforme a permissão de cada uma.':'Você acessa o Meu Financeiro de '+(owner?owner.name:'outra pessoa')+' com a permissão: '+LABEL[access]+'.'}
  }

  async function ensureAccess(){
   const tok=pendingToken();
   if(tok){
    const {data,error}=await rpc('finance_invite_accept',{p_token:tok});
    clearToken();
    if(error)await AppDialog.alert(error.message,{title:'Convite'});
   }
   const boot=await rpc('finance_bootstrap');if(boot.error)throw boot.error;
   const ms=await rpc('finance_my_membership');
   if(!ms.error&&ms.data&&ms.data.status!=='active'){
    const e=new Error(ms.data.status==='pending'?'Seu pedido de acesso ao Meu Financeiro de '+ms.data.owner+' foi enviado. Assim que '+ms.data.owner+' liberar, entre novamente.':ms.data.status==='blocked'?'Seu acesso ao Meu Financeiro de '+ms.data.owner+' está bloqueado. Fale com o titular.':'Sua conta ainda não tem o Meu Financeiro.');
    e.title=ms.data.status==='pending'?'Aguardando liberação do titular':'Acesso indisponível';throw e;
   }
   rpc('lunex_log_access',{p_event:'app_visit',p_product:'meu-financeiro',p_user_agent:navigator.userAgent}).then(()=>{},()=>{});
   await refresh();
  }
  async function refresh(){const {data,error}=await rpc('finance_sharing_list');if(error)throw error;state=data;access=data.my_access;applyMode();render()}

  const opt=(v,cur)=>'<option value="editor"'+(cur==='editor'?' selected':'')+'>Pode alterar</option><option value="viewer"'+(cur==='viewer'?' selected':'')+'>Somente visualizar</option>';
  function person(m,owner){
   const av='<span class="share-avatar">'+esc((m.name||'?').trim().charAt(0).toUpperCase())+'</span>';
   const who='<span class="share-who"><b>'+esc(m.name)+(m.is_me?' (você)':'')+'</b>'+(m.email?'<small>'+esc(m.email)+'</small>':'')+(m.status==='pending'?'<small>Pediu acesso '+(m.requested_at?'em '+fmtDate(m.requested_at):'')+'</small>':'')+'</span>';
   if(!owner||m.access_level==='master')return '<div class="share-person">'+av+who+'<span class="share-badge share-'+(m.access_level==='master'?'master':m.access_level)+'">'+LABEL[m.access_level]+'</span></div>';
   if(m.status==='pending')return '<div class="share-person share-pend">'+av+who+'<span class="share-badge share-wait">Aguardando liberação</span><span class="share-actions"><select data-approve-level="'+m.user_id+'" aria-label="Permissão">'+opt(0,m.access_level)+'</select><button type="button" class="share-ok" data-share-approve="'+m.user_id+'">Liberar</button><button type="button" class="secondary share-remove" data-share-remove="'+m.user_id+'" data-name="'+esc(m.name)+'" data-deny="1">Recusar</button></span></div>';
   if(m.status==='blocked')return '<div class="share-person share-blocked">'+av+who+'<span class="share-badge share-off">Bloqueado</span><span class="share-actions"><select data-approve-level="'+m.user_id+'" aria-label="Permissão">'+opt(0,m.access_level)+'</select><button type="button" class="share-ok" data-share-approve="'+m.user_id+'">Liberar</button><button type="button" class="secondary share-remove" data-share-remove="'+m.user_id+'" data-name="'+esc(m.name)+'">Remover</button></span></div>';
   return '<div class="share-person">'+av+who+'<span class="share-actions"><select data-share-access="'+m.user_id+'" aria-label="Permissão de '+esc(m.name)+'">'+opt(0,m.access_level)+'</select><button type="button" class="secondary share-remove" data-share-block="'+m.user_id+'" data-name="'+esc(m.name)+'">Bloquear</button><button type="button" class="secondary share-remove" data-share-remove="'+m.user_id+'" data-name="'+esc(m.name)+'">Remover</button></span></div>';
  }
  function render(){
   const box=$('shareContent');if(!box||!state)return;
   const owner=access==='master',members=state.members||[],invites=state.invites||[],max=state.household?.max_members||3;
   const active=members.filter(m=>m.status==='active'),pend=members.filter(m=>m.status==='pending'),others=members.filter(m=>m.status!=='pending');
   if(!owner){box.innerHTML='<div class="share-list">'+active.map(m=>person(m,false)).join('')+'</div><p class="muted share-note">Somente o titular pode convidar pessoas ou mudar permissões.</p>';return}
   const link=i=>inviteLink(i.token);
   box.innerHTML='<p class="share-intro">Gere um link e envie para quem você quiser. A pessoa cria o próprio login pelo link e fica <b>aguardando sua liberação</b>. Você escolhe quem entra e com qual permissão. Até <b>'+(max-1)+' pessoas</b> com acesso, além de você.</p>'+
    '<div class="share-count"><span>'+active.length+' de '+max+' vagas com acesso'+(pend.length?' · '+pend.length+' aguardando':'')+'</span><i style="--p:'+Math.min(100,Math.round(active.length/max*100))+'%"></i></div>'+
    (pend.length?'<h3 class="share-sub">Aguardando liberação</h3><div class="share-list">'+pend.map(m=>person(m,true)).join('')+'</div>':'')+
    '<h3 class="share-sub">Pessoas</h3><div class="share-list">'+others.map(m=>person(m,true)).join('')+'</div>'+
    '<div class="share-invite"><h3>Links de convite</h3>'+
     (invites.length?'<div class="share-list">'+invites.map(i=>'<div class="share-link-row"><span class="share-avatar">🔗</span><span class="share-who"><b>'+LABEL[i.access_level]+'</b><small>Criado em '+fmtDate(i.created_at)+' · usado '+(i.uses||0)+'x</small></span><span class="share-actions"><button type="button" class="secondary" data-copy-link="'+esc(link(i))+'">Copiar</button><a class="share-whats" target="_blank" rel="noopener" href="https://wa.me/?text='+encodeURIComponent('Te convidei para o meu Meu Financeiro. Abra o link, crie seu login (ou entre) e aguarde eu liberar:\n'+link(i))+'">WhatsApp</a><button type="button" class="secondary share-remove" data-share-revoke="'+i.id+'">Desativar</button></span></div>').join('')+'</div>':'<p class="muted">Nenhum link ativo.</p>')+
     '<div class="share-options" role="radiogroup" aria-label="Permissão sugerida"><label class="share-option"><input type="radio" name="shareAccess" value="editor" checked><span><b>Pode alterar</b><small>Lança, edita e paga contas</small></span></label><label class="share-option"><input type="radio" name="shareAccess" value="viewer"><span><b>Somente visualizar</b><small>Vê tudo, sem alterar nada</small></span></label></div><button type="button" id="shareGenerate">Gerar link de convite</button><small class="muted share-note">O link não tem limite de uso nem validade. Desative quando não quiser mais receber pedidos. A permissão do link é só uma sugestão: você decide ao liberar.</small>'+
    '</div><div id="shareMsg" class="muted" role="status"></div>';
  }

  document.addEventListener('click',async ev=>{
   const t=ev.target.closest('#shareGenerate,[data-copy-link],[data-share-remove],[data-share-revoke],[data-share-approve],[data-share-block]');if(!t)return;
   const msg=m=>{const el=$('shareMsg');if(el)el.textContent=m||''};
   try{
    if(t.id==='shareGenerate'){
     const level=(document.querySelector('input[name="shareAccess"]:checked')||{}).value||'editor';t.disabled=true;
     const {data,error}=await rpc('finance_invite_create',{p_access:level});if(error)throw error;await refresh();
     const url=inviteLink(data.token);try{await navigator.clipboard.writeText(url);msg('Link criado e copiado. Envie para quem você quiser.')}catch(e){msg('Link criado. Toque em Copiar para enviar.')}
    }else if(t.dataset.copyLink){
     const v=t.dataset.copyLink;try{await navigator.clipboard.writeText(v)}catch(e){const i=document.createElement('input');i.value=v;document.body.append(i);i.select();document.execCommand('copy');i.remove()}
     t.textContent='Copiado ✓';setTimeout(()=>{t.textContent='Copiar'},2200);
    }else if(t.dataset.shareApprove){
     const sel=document.querySelector('[data-approve-level="'+t.dataset.shareApprove+'"]'),level=sel?sel.value:'editor';
     const {error}=await rpc('finance_member_approve',{p_user:t.dataset.shareApprove,p_access:level});if(error)throw error;await refresh();msg('Acesso liberado: '+LABEL[level]+'.');
    }else if(t.dataset.shareBlock){
     if(!await AppDialog.confirm('Bloquear '+t.dataset.name+'? A pessoa perde o acesso na hora. Você pode liberar de novo depois.',{title:'Bloquear acesso',ok:'Bloquear'}))return;
     const {error}=await rpc('finance_member_block',{p_user:t.dataset.shareBlock});if(error)throw error;await refresh();msg('Acesso bloqueado.');
    }else if(t.dataset.shareRemove){
     const deny=t.dataset.deny;
     if(!await AppDialog.confirm(deny?'Recusar o pedido de '+t.dataset.name+'?':'Remover '+t.dataset.name+'? A pessoa perde o acesso na hora. Nada do que foi lançado é apagado.',{title:deny?'Recusar pedido':'Remover acesso',ok:deny?'Recusar':'Remover'}))return;
     const {error}=await rpc('finance_member_remove',{p_user:t.dataset.shareRemove});if(error)throw error;await refresh();msg(deny?'Pedido recusado.':'Acesso removido.');
    }else if(t.dataset.shareRevoke){
     if(!await AppDialog.confirm('Desativar este link? Quem tentar usar não conseguirá mais pedir acesso. Quem já entrou continua como está.',{title:'Desativar link',ok:'Desativar'}))return;
     const {error}=await rpc('finance_invite_revoke',{p_invite:t.dataset.shareRevoke});if(error)throw error;await refresh();msg('Link desativado.');
    }
   }catch(e){msg(e.message||String(e));AppDialog.alert(e.message||String(e),{title:'Compartilhar acesso'})}
   finally{if(t.id==='shareGenerate')t.disabled=false}
  });
  document.addEventListener('change',async ev=>{
   const s=ev.target.closest('[data-share-access]');if(!s)return;
   try{const {error}=await rpc('finance_member_set_access',{p_user:s.dataset.shareAccess,p_access:s.value});if(error)throw error;await refresh();const el=$('shareMsg');if(el)el.textContent='Permissão atualizada: '+LABEL[s.value]+'.'}
   catch(e){AppDialog.alert(e.message||String(e),{title:'Compartilhar acesso'});await refresh()}
  });

  // tela do link (antes do login)
  async function showInvite(){
   const tok=pendingToken(),box=$('inviteBanner');if(!tok||!box)return;
   box.classList.remove('hidden');box.innerHTML='<div class="invite-card"><b>Verificando convite…</b></div>';
   const {data,error}=await rpc('finance_invite_info',{p_token:tok});
   if(error||!data){box.innerHTML='<div class="invite-card"><b>Não foi possível verificar o convite.</b><span>Tente novamente em instantes.</span></div>';return}
   if(!data.valid){box.classList.add('invite-invalid');box.innerHTML='<div class="invite-card"><b>Este convite não está mais disponível</b><span>Status: '+esc(data.status)+'. Peça um novo link a quem compartilhou.</span></div>';clearToken();return}
   box.innerHTML='<div class="invite-card"><span class="invite-icon">🔑</span><span><b>'+esc(data.invited_by)+' convidou você para o Meu Financeiro</b><small>Crie sua conta abaixo ou entre, se já tiver uma. Depois, '+esc(data.invited_by)+' libera o seu acesso.</small></span></div>';
   const hero=document.querySelector('.auth-hero');if(hero){const h=hero.querySelector('h2'),t=hero.querySelector('p');if(h)h.textContent='Você recebeu um convite';if(t)t.textContent='Crie seu login para pedir acesso ao Meu Financeiro compartilhado com você.'}
   setMode('signup');
  }
  function setMode(mode){
   const su=$('signupForm'),li=$('loginForm');if(!su||!li)return;
   su.classList.toggle('hidden',mode!=='signup');li.classList.toggle('hidden',mode==='signup');
   const sw=$('authSwitch');if(sw)sw.innerHTML=mode==='signup'?'Já tem conta? <button type="button" class="link-button" data-auth-mode="login">Entrar</button>':(pendingToken()?'Ainda não tem conta? <button type="button" class="link-button" data-auth-mode="signup">Criar conta</button>':'');
  }
  document.addEventListener('click',ev=>{const b=ev.target.closest('[data-auth-mode]');if(b)setMode(b.dataset.authMode)});
  document.addEventListener('submit',async ev=>{
   if(ev.target.id!=='signupForm')return;ev.preventDefault();
   const name=$('signupName').value.trim(),email=$('signupEmail').value.trim().toLowerCase(),password=$('signupPassword').value,out=$('signupMsg'),btn=$('signupBtn');
   if(password.length<8){out.textContent='A senha precisa ter pelo menos 8 caracteres.';return}
   btn.disabled=true;out.textContent='Criando sua conta…';
   try{
    const tok=pendingToken();
    const {data,error}=await sb.auth.signUp({email,password,options:{data:{full_name:name},emailRedirectTo:location.origin+location.pathname+(tok?'?convite='+tok:'')}});
    if(error)throw error;
    if(data.session){out.textContent='Conta criada. Abrindo…';ctx.onSignedIn(data.user)}
    else out.innerHTML='<b>Quase lá!</b> Enviamos um e-mail de confirmação para <b>'+esc(email)+'</b>. Abra o e-mail e toque em confirmar: seu pedido de acesso é enviado ao titular. Veja também a pasta de spam.';
   }catch(e){out.textContent=/already|registered/i.test(e.message||'')?'Este e-mail já tem conta. Toque em "Entrar" e use sua senha.':(e.message||String(e))}
   finally{btn.disabled=false}
  });

  return {ensureAccess,refresh,render,showInvite,setMode,reset(){access=null;state=null;lastLink=null;applyMode()},get access(){return access}};
 }
 root.FinanceSharing={create,captureInvite};
})(window);
