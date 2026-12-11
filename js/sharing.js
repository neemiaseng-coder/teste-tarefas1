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
    else if(data&&!data.already)await AppDialog.alert('Pronto! Agora você acessa o Meu Financeiro compartilhado com a permissão: '+LABEL[data.access_level]+'.',{title:'Convite aceito'});
   }
   const boot=await rpc('finance_bootstrap');if(boot.error)throw boot.error;
   rpc('lunex_log_access',{p_event:'app_visit',p_product:'meu-financeiro',p_user_agent:navigator.userAgent}).then(()=>{},()=>{});
   await refresh();
  }
  async function refresh(){const {data,error}=await rpc('finance_sharing_list');if(error)throw error;state=data;access=data.my_access;applyMode();render()}

  function render(){
   const box=$('shareContent');if(!box||!state)return;
   const owner=access==='master',members=state.members||[],invites=state.invites||[],max=state.household?.max_members||3,used=members.length+invites.length;
   const people=members.map(m=>'<div class="share-person"><span class="share-avatar">'+esc((m.name||'?').trim().charAt(0).toUpperCase())+'</span><span class="share-who"><b>'+esc(m.name)+(m.is_me?' (você)':'')+'</b>'+(m.email?'<small>'+esc(m.email)+'</small>':'')+'</span>'+
    (owner&&m.access_level!=='master'?'<span class="share-actions"><select data-share-access="'+m.user_id+'" aria-label="Permissão de '+esc(m.name)+'"><option value="editor"'+(m.access_level==='editor'?' selected':'')+'>Pode alterar</option><option value="viewer"'+(m.access_level==='viewer'?' selected':'')+'>Somente visualizar</option></select><button type="button" class="secondary share-remove" data-share-remove="'+m.user_id+'" data-name="'+esc(m.name)+'">Remover</button></span>':'<span class="share-badge share-'+m.access_level+'">'+LABEL[m.access_level]+'</span>')+'</div>').join('');
   if(!owner){box.innerHTML='<div class="share-list">'+people+'</div><p class="muted share-note">Somente o titular pode convidar pessoas ou mudar permissões.</p>';return}
   const pend=invites.map(i=>'<div class="share-person share-pending"><span class="share-avatar">✉</span><span class="share-who"><b>Convite aguardando</b><small>'+LABEL[i.access_level]+' · válido até '+fmtDate(i.expires_at)+'</small></span><button type="button" class="secondary share-remove" data-share-revoke="'+i.id+'">Cancelar</button></div>').join('');
   const full=used>=max;
   box.innerHTML='<p class="share-intro">Compartilhe seu Meu Financeiro com até <b>'+(max-1)+' pessoas</b>. Cada pessoa cria o próprio login e acessa os mesmos lançamentos que você.</p>'+
    '<div class="share-count"><span>'+used+' de '+max+' vagas usadas</span><i style="--p:'+Math.min(100,Math.round(used/max*100))+'%"></i></div>'+
    '<div class="share-list">'+people+pend+'</div>'+
    '<div class="share-invite'+(full?' is-full':'')+'"><h3>Convidar pessoa</h3>'+(full?'<p class="muted">Todas as vagas estão em uso. Remova alguém ou cancele um convite para gerar outro link.</p>':
     '<div class="share-options" role="radiogroup" aria-label="Permissão do convidado"><label class="share-option"><input type="radio" name="shareAccess" value="editor" checked><span><b>Pode alterar</b><small>Lança, edita e paga contas</small></span></label><label class="share-option"><input type="radio" name="shareAccess" value="viewer"><span><b>Somente visualizar</b><small>Vê tudo, sem alterar nada</small></span></label></div><button type="button" id="shareGenerate">Gerar link de convite</button>')+
     (lastLink?'<div class="share-link"><label for="shareLinkField">Link de convite ('+LABEL[lastLink.access_level]+')</label><input id="shareLinkField" readonly value="'+esc(lastLink.url)+'"><div class="share-link-actions"><button type="button" id="shareCopy" class="secondary">Copiar link</button><a id="shareWhats" class="share-whats" target="_blank" rel="noopener" href="https://wa.me/?text='+encodeURIComponent('Te convidei para acessar meu Meu Financeiro. Abra o link, crie seu login (ou entre) e pronto:\n'+lastLink.url)+'">Enviar pelo WhatsApp</a></div><small class="muted">Link de uso único, válido até '+fmtDate(lastLink.expires_at)+'. Depois de usado, ele não funciona para mais ninguém.</small></div>':'')+
    '</div><div id="shareMsg" class="muted" role="status"></div>';
  }

  document.addEventListener('click',async ev=>{
   const t=ev.target.closest('#shareGenerate,#shareCopy,[data-share-remove],[data-share-revoke]');if(!t)return;
   const msg=m=>{const el=$('shareMsg');if(el)el.textContent=m||''};
   try{
    if(t.id==='shareGenerate'){
     const level=(document.querySelector('input[name="shareAccess"]:checked')||{}).value||'editor';t.disabled=true;
     const {data,error}=await rpc('finance_invite_create',{p_access:level});if(error)throw error;
     lastLink={url:inviteLink(data.token),access_level:data.access_level,expires_at:data.expires_at};await refresh();
     const f=$('shareLinkField');if(f){f.focus();f.select()}
    }else if(t.id==='shareCopy'){
     const v=$('shareLinkField').value;try{await navigator.clipboard.writeText(v)}catch(e){$('shareLinkField').select();document.execCommand('copy')}
     t.textContent='Link copiado ✓';setTimeout(()=>{t.textContent='Copiar link'},2200);
    }else if(t.dataset.shareRemove){
     if(!await AppDialog.confirm('Remover '+t.dataset.name+'? A pessoa perde o acesso aos lançamentos na hora. Nada do que foi lançado é apagado.',{title:'Remover acesso',ok:'Remover'}))return;
     const {error}=await rpc('finance_member_remove',{p_user:t.dataset.shareRemove});if(error)throw error;await refresh();msg('Acesso removido.');
    }else if(t.dataset.shareRevoke){
     const {error}=await rpc('finance_invite_revoke',{p_invite:t.dataset.shareRevoke});if(error)throw error;if(lastLink)lastLink=null;await refresh();msg('Convite cancelado. O link deixou de funcionar.');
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
   box.innerHTML='<div class="invite-card"><span class="invite-icon">🔑</span><span><b>'+esc(data.invited_by)+' convidou você para o Meu Financeiro</b><small>Permissão: '+LABEL[data.access_level]+' · válido até '+fmtDate(data.expires_at)+'</small><small>Crie sua conta abaixo ou entre, se já tiver uma.</small></span></div>';
   const hero=document.querySelector('.auth-hero');if(hero){const h=hero.querySelector('h2'),t=hero.querySelector('p');if(h)h.textContent='Você recebeu um convite';if(t)t.textContent='Crie seu login para acessar o Meu Financeiro compartilhado com você.'}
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
    else out.innerHTML='<b>Quase lá!</b> Enviamos um e-mail de confirmação para <b>'+esc(email)+'</b>. Abra o e-mail e toque em confirmar: você volta para cá já com o acesso liberado. Veja também a pasta de spam.';
   }catch(e){out.textContent=/already|registered/i.test(e.message||'')?'Este e-mail já tem conta. Toque em "Entrar" e use sua senha.':(e.message||String(e))}
   finally{btn.disabled=false}
  });

  return {ensureAccess,refresh,render,showInvite,setMode,reset(){access=null;state=null;lastLink=null;applyMode()},get access(){return access}};
 }
 root.FinanceSharing={create,captureInvite};
})(window);
