import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
import {fixtureDatabase} from './helpers/finance-db.mjs';
const U='11111111-1111-4111-8111-111111111111',P='dddddddd-dddd-4ddd-8ddd-dddddddddddd',C='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const read=f=>fs.readFileSync(new URL('../supabase/migrations/'+f,import.meta.url),'utf8');
async function setup(){const db=await fixtureDatabase();
 await db.exec(`alter table public.finance_categories add column name text;alter table public.financial_plans add column title text not null default 'x',add column target_amount numeric not null default 1,add column saved_amount numeric not null default 0,add column start_month date,add column target_month date,add column description text not null default '',add column created_by uuid,add column updated_at timestamptz not null default now();
  create function private.set_financial_plan_updated_at() returns trigger language plpgsql set search_path='' as $$ begin new.updated_at:=now();return new;end;$$;
  create trigger financial_plans_updated_at before update on public.financial_plans for each row execute function private.set_financial_plan_updated_at();
  grant select,insert,update,delete on public.financial_plans,public.finance_categories to authenticated;alter table public.financial_plans enable row level security;create policy m on public.financial_plans for all to authenticated using(private.is_finance_member()) with check(private.is_finance_member());`);
 await db.exec(read('20261209113000_allow_open_amount_entries.sql'));await db.exec(read('20261209130000_dream_plan_actions.sql'));
 await db.query("insert into public.finance_categories(id,name) values($1,'SONHOS')",[C]);
 await db.query("insert into public.financial_plans(id,title,target_amount,saved_amount,start_month,target_month,created_by) values($1,'Viagem',1200,0,'2026-12-01','2027-03-01',$2)",[P,U]);
 for(const m of ['2026-12-01','2027-01-01','2027-02-01','2027-03-01'])await db.query("insert into public.financial_entries(description,amount,entry_type,category_id,due_date,month_ref,status,recurrence_type,plan_id,created_by) values('RESERVA: Viagem',300,'reserve',$1,$2,$2,'pending','monthly',$3,$4)",[C,m,P,U]);
 await db.exec(`set role authenticated;select set_config('request.jwt.claim.sub','${U}',false)`);return db;}
const reserves=async db=>(await db.query("select month_ref::text m,amount::text a,status from public.financial_entries where plan_id=$1 order by month_ref",[P])).rows;
const sum=rows=>rows.reduce((n,r)=>n+Number(r.a),0);
test('pular mês: remove a reserva do mês e redistribui nas demais pendentes mantendo a meta',async()=>{const db=await setup();try{
 const r=(await db.query("select public.skip_financial_plan_month($1,'2026-12-01','2026-12-01') r",[P])).rows[0].r;assert.equal(r.redistributed_to,3);
 const rows=await reserves(db);assert.deepEqual(rows.map(x=>x.m),['2027-01-01','2027-02-01','2027-03-01']);assert.deepEqual(rows.map(x=>x.a),['400.00','400.00','400.00']);assert.equal(sum(rows),1200);
 await assert.rejects(db.query("select public.skip_financial_plan_month($1,'2026-12-01','2026-12-01')",[P]),/Não há reserva pendente/);}finally{await db.close()}});
test('pular mês com centavos fecha exatamente e não mexe em reservas pagas nem em meses anteriores ao atual',async()=>{const db=await setup();try{
 await db.exec("update public.financial_entries set amount=100 where month_ref='2026-12-01'");
 await db.exec("update public.financial_entries set status='paid',paid_at=now() where month_ref='2026-12-01'");
 await db.query("select public.skip_financial_plan_month($1,'2027-01-01','2027-01-01')",[P]);
 const rows=await reserves(db);assert.equal(rows[0].status,'paid');assert.equal(rows[0].a,'100.00');assert.deepEqual(rows.slice(1).map(x=>x.a),['450.00','450.00']);
 await db.query("select public.skip_financial_plan_month($1,'2027-02-01','2027-01-01')",[P]);assert.deepEqual((await reserves(db)).slice(1).map(x=>x.a),['900.00']);
 const last=(await db.query("select public.skip_financial_plan_month($1,'2027-03-01','2027-01-01') r",[P])).rows[0].r;assert.equal(last.extended,true);assert.equal(last.redistributed_to,0);
 const after=await reserves(db);assert.deepEqual(after.map(x=>x.m),['2026-12-01','2027-04-01']);assert.equal(after[1].a,'900.00');assert.equal((await db.query("select target_month::text t from public.financial_plans")).rows[0].t,'2027-04-01');}finally{await db.close()}});
test('1000 dividido em 3 meses: centavos exatos, sem perder nem criar dinheiro',async()=>{const db=await setup();try{
 await db.query("select public.edit_financial_plan($1,'Viagem',1000,0,'2026-12-01','2027-02-01','','2026-12-01')",[P]);const rows=await reserves(db);assert.equal(rows.length,3);assert.equal(Math.round(sum(rows)*100),100000);assert.deepEqual(rows.map(x=>x.a),['333.33','333.33','333.34']);}finally{await db.close()}});
test('editar planejamento: refaz só as pendentes, preserva paga, considera valor guardado e valida',async()=>{const db=await setup();try{
 await db.exec("update public.financial_entries set status='paid',paid_at=now() where month_ref='2026-12-01'");
 const r=(await db.query("select public.edit_financial_plan($1,'Casa nova',2000,500,'2026-12-01','2027-04-01','Entrada','2027-01-01') r",[P])).rows[0].r;assert.equal(r.removed,3);assert.equal(r.created,4);
 const rows=await reserves(db);assert.equal(rows[0].status,'paid');assert.equal(rows[0].a,'300.00');assert.deepEqual(rows.slice(1).map(x=>x.m),['2027-01-01','2027-02-01','2027-03-01','2027-04-01']);assert.equal(Math.round(sum(rows.slice(1))*100),120000);
 const plan=(await db.query("select title,target_amount::numeric(14,2)::text t,saved_amount::numeric(14,2)::text s,target_month::text e,description d from public.financial_plans")).rows[0];assert.deepEqual(plan,{title:'Casa nova',t:'2000.00',s:'500.00',e:'2027-04-01',d:'Entrada'});
 assert.equal((await db.query("select description from public.financial_entries where status='pending' limit 1")).rows[0].description,'RESERVA: Casa nova');
 await assert.rejects(db.query("select public.edit_financial_plan($1,'X',100,200,'2026-12-01','2027-01-01','','2026-12-01')",[P]),/não pode ser maior/);
 await assert.rejects(db.query("select public.edit_financial_plan($1,'X',100,0,'2027-02-01','2027-01-01','','2026-12-01')",[P]),/igual ou posterior/);
 await assert.rejects(db.query("select public.edit_financial_plan($1,'X',100,0,'2026-12-01','2027-01-01','','2026-12-01','2000-01-01T00:00:00Z')",[P]),/mudou em outro acesso/);
 assert.equal((await reserves(db)).length,5);}finally{await db.close()}});
test('excluir planejamento: apaga pendentes, mantém pagas sem vínculo; conta paga continua protegida',async()=>{const db=await setup();try{
 await db.exec("update public.financial_entries set status='paid',paid_at=now() where month_ref in('2026-12-01','2027-01-01')");
 const r=(await db.query("select public.delete_financial_plan($1) r",[P])).rows[0].r;assert.deepEqual(r,{removed:2,kept:2});
 assert.equal((await db.query('select count(*)::int n from public.financial_plans')).rows[0].n,0);
 const left=(await db.query("select status,amount::text a,plan_id from public.financial_entries order by month_ref")).rows;assert.equal(left.length,2);assert.ok(left.every(x=>x.status==='paid'&&x.a==='300.00'&&x.plan_id===null));
 await assert.rejects(db.query("update public.financial_entries set amount=1 where status='paid'"),/desfaça o pagamento/);
 await assert.rejects(db.query("update public.financial_entries set plan_id='dddddddd-dddd-4ddd-8ddd-dddddddddddd' where status='paid'"),/(desfaça|violates)/);
 await assert.rejects(db.query("select public.delete_financial_plan($1)",[P]),/não encontrado/);}finally{await db.close()}});
test('outro usuário sem acesso é recusado',async()=>{const db=await setup();try{await db.exec("select set_config('request.jwt.claim.sub','33333333-3333-4333-8333-333333333333',false)");
 for(const sql of ["select public.delete_financial_plan($1)","select public.skip_financial_plan_month($1,'2026-12-01','2026-12-01')","select public.edit_financial_plan($1,'X',100,0,'2026-12-01','2027-01-01','','2026-12-01')"])await assert.rejects(db.query(sql,[P]),/Acesso não autorizado/);
 assert.equal((await db.query("select count(*)::int n from public.financial_entries")).rows[0].n,0);}finally{await db.close()}});
