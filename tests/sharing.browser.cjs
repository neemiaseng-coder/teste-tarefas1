// Teste visual do compartilhamento: tela do convite, painel do titular e modo somente visualização.
const {chromium}=require('playwright');const http=require('http');const fs=require('fs');const path=require('path');const assert=require('assert/strict');
const root=path.resolve(__dirname,'..'),out=process.env.SHOTS||'/tmp';
const mock=role=>`(()=>{
 const role=${JSON.stringify(role)};
 const me={id:'u-owner',email:'titular@exemplo.com',user_metadata:{}};
 const members=[{user_id:'u-owner',access_level:'master',status:'active',name:'Neemias',email:'titular@exemplo.com',is_me:role==='master'},{user_id:'u-2',access_level:role==='viewer'?'viewer':'editor',status:'active',name:'Anelisa',email:role==='master'?'anelisa@exemplo.com':null,is_me:role!=='master'}].concat(role==='master'?[{user_id:'u-3',access_level:'viewer',status:'pending',name:'Carla',email:'carla@exemplo.com',requested_at:new Date().toISOString()}]:[]);
 let invites=[];window.calls=[];
 const data={profiles:{id:'u-owner',full_name:'Neemias',active:true},finance_categories:[{id:'c1',name:'DESPESAS FIXAS',category_type:'expense',is_system:true,active:true,position:1}],financial_entries:[],financial_plans:[],finance_user_preferences:{user_id:'u-owner',display_name:'Neemias',theme_key:'forest'},finance_salaries:[],finance_installment_history_links:[],finance_notifications:[]};
 const q=t=>{let one=false,write=null;const p=()=>Promise.resolve(write?{data:null,error:null}:{data:one?(Array.isArray(data[t])?data[t][0]:data[t]):(Array.isArray(data[t])?data[t]:[data[t]]),error:null});
  const chain=new Proxy({}, {get:(_,k)=>k==='then'?(a,b)=>p().then(a,b):k==='single'||k==='maybeSingle'?()=>{one=true;return chain}:['insert','update','delete','upsert'].includes(k)?(v)=>{write=k;window.calls.push(t+'.'+k);return chain}:()=>chain});return chain};
 const rpcs={finance_bootstrap:()=>({ok:true}),finance_sharing_list:()=>({household:{max_members:3},my_access:role,members,invites}),
  finance_invite_create:a=>{invites=[{id:'i1',access_level:a.p_access,created_at:new Date().toISOString(),token:'a'.repeat(48),uses:0}];return {id:'i1',token:'a'.repeat(48),access_level:a.p_access,expires_at:null}},
  finance_my_membership:()=>({status:'active',access_level:role,owner:'Neemias'}),
  finance_member_approve:a=>{const m=members.find(x=>x.user_id===a.p_user);m.status='active';m.access_level=a.p_access;return null},
  finance_invite_info:()=>({valid:true,status:'ativo',access_level:'editor',invited_by:'Neemias',expires_at:null}),
  finance_invite_accept:()=>({ok:true,access_level:'editor'})};
 const rpc=(fn,a)=>{window.calls.push('rpc.'+fn);const v=rpcs[fn]?rpcs[fn](a||{}):null;const pr=Promise.resolve({data:v,error:null});return new Proxy({}, {get:(_,k)=>k==='then'?(x,y)=>pr.then(x,y):()=>pr})};
 const logged=role!=='anon';
 window.supabase={createClient:()=>({from:q,rpc,channel:()=>({on(){return this},subscribe(){return this}}),removeChannel(){},
  storage:{from:()=>({createSignedUrl:async()=>({data:null,error:null}),upload:async()=>({error:null}),remove:async()=>({error:null})})},
  auth:{getSession:async()=>({data:{session:logged?{user:me}:null}}),onAuthStateChange:()=>{},signInWithPassword:async()=>({error:{message:'x'}}),signUp:async()=>({data:{session:null,user:null},error:null}),resend:async()=>({}),signOut:async()=>({})}})};
})();`;
(async()=>{
 const server=http.createServer((req,res)=>{const p=new URL(req.url,'http://localhost').pathname;const f=path.join(root,p==='/'?'index.html':p);try{res.setHeader('Content-Type',({'.js':'application/javascript','.css':'text/css','.html':'text/html','.png':'image/png','.svg':'image/svg+xml','.woff2':'font/woff2'})[path.extname(f)]||'text/plain');res.end(fs.readFileSync(f))}catch{res.statusCode=404;res.end()}});
 await new Promise(r=>server.listen(8781,'127.0.0.1',r));
 const b=await chromium.launch({executablePath:'/usr/bin/google-chrome',args:['--no-sandbox']});
 async function page(role,url,vw){const c=await b.newContext({viewport:vw||{width:430,height:900},serviceWorkers:'block'});const p=await c.newPage();const errors=[];p.on('pageerror',e=>errors.push(e.message));
  await p.route(/https:\/\/(cdn.jsdelivr.net|unpkg.com)\//,r=>r.fulfill({contentType:'application/javascript',body:mock(role)}));
  await p.addInitScript(()=>{window.PublicKeyCredential=undefined});
  await p.goto('http://127.0.0.1:8781/'+(url||''));await p.waitForFunction(()=>{const i=document.getElementById('lunex-intro');return !i||!i.isConnected||getComputedStyle(i).display==='none'||getComputedStyle(i).opacity==='0'},null,{timeout:15000});return {p,errors}}

 // 1) link de convite, sem login
 let {p,errors}=await page('anon','?convite='+'b'.repeat(48));
 await p.locator('#inviteBanner:not(.hidden) b').filter({hasText:'convidou'}).waitFor();
 assert.ok(await p.locator('#signupForm').isVisible(),'formulário de cadastro visível');
 assert.ok(!(await p.locator('#loginForm').isVisible()),'login escondido no modo cadastro');
 assert.equal(new URL(p.url()).search,'','código removido da barra de endereço');
 await p.screenshot({path:out+'/convite.png',fullPage:true});
 await p.click('[data-auth-mode="login"]');assert.ok(await p.locator('#loginForm').isVisible());
 await p.fill('#signupName','x').catch(()=>{});
 assert.deepEqual(errors,[]);

 // 2) titular: painel compartilhar, gerar link
 ({p,errors}=await page('master'));
 await p.waitForFunction(()=>!document.getElementById('app').classList.contains('hidden'));
 await p.evaluate(()=>{document.querySelectorAll('.view').forEach(v=>v.classList.remove('active'));document.getElementById('settings').classList.add('active');document.getElementById('settings').scrollIntoView()});
 await p.locator('#shareContent .share-person').first().waitFor();
 assert.match(await p.locator('#accessSummary').innerText(),/titular/);
 assert.match(await p.locator('#shareContent').innerText(),/Aguardando liberação/);
 await p.click('input[name="shareAccess"][value="viewer"]');await p.click('#shareGenerate');
 await p.locator('[data-copy-link]').first().waitFor();
 assert.match(await p.locator('[data-copy-link]').first().getAttribute('data-copy-link'),/\?convite=a{48}$/);
 assert.match(await p.locator('.share-link-row .share-whats').first().getAttribute('href'),/^https:\/\/wa\.me\/\?text=/);
 await p.locator('#sharePanel').screenshot({path:out+'/painel-pendente.png'});
 await p.selectOption('[data-approve-level="u-3"]','editor');await p.click('[data-share-approve="u-3"]');
 await p.waitForFunction(()=>!document.querySelector('[data-share-approve="u-3"]'));
 assert.ok(await p.evaluate(()=>window.calls.includes('rpc.finance_member_approve')));
 assert.ok(!(await p.locator('details.fold').getAttribute('open')),'grupos de contas recolhido');
 await p.locator('#sharePanel').screenshot({path:out+'/painel-titular-celular.png'});
 assert.deepEqual(errors,[]);

 // 3) visualizador: aviso + escrita bloqueada no navegador
 ({p,errors}=await page('viewer'));
 await p.waitForFunction(()=>!document.getElementById('app').classList.contains('hidden'));
 assert.ok(await p.locator('#readonlyBanner').isVisible(),'aviso somente visualizar');
 assert.ok(await p.evaluate(()=>document.body.classList.contains('mf-readonly')));
 await p.evaluate(()=>{document.querySelectorAll('.view').forEach(v=>v.classList.remove('active'));document.getElementById('settings').classList.add('active')});
 assert.match(await p.locator('#accessSummary').innerText(),/Somente visualizar/);
 assert.match(await p.locator('#shareContent').innerText(),/Somente o titular/);
 await p.screenshot({path:out+'/visualizador.png'});
 assert.deepEqual(errors,[]);
 await b.close();server.close();console.log('sharing.browser: ok');
})().catch(e=>{console.error(e);process.exit(1)});
