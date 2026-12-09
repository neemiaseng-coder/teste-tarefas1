-- Conta com valor em aberto: amount = 0 significa "valor ainda não informado" (ex.: fatura de cartão não fechada).
-- Aditiva: nenhum lançamento existente é alterado (todos já têm amount > 0). Totais continuam somando amount, então 0 não afeta nada até o valor ser informado.
alter table public.financial_entries drop constraint financial_entries_amount_check;
alter table public.financial_entries add constraint financial_entries_amount_check check (amount >= 0);

create or replace function public.edit_finance_entry(p_entry_id uuid,p_scope text,p_description text,p_amount numeric,p_entry_type text,p_category_id uuid,p_due_date date,p_notes text default '',p_expected_updated_at timestamptz default null,p_recurrence text default null,p_interval integer default null,p_total integer default null) returns jsonb language plpgsql security invoker set search_path='' as $$
declare v public.financial_entries%rowtype; r public.financial_entries%rowtype;mode text;step integer;total integer;s uuid;d date;offset_months integer;affected integer:=0;added integer:=0;n integer;
begin
 if auth.uid() is null or not private.is_finance_member() then raise exception 'Acesso não autorizado.';end if;
 if p_scope is null or p_scope not in ('single','future') then raise exception 'Escolha Somente esta ou Esta e todas as próximas.';end if;
 select * into v from public.financial_entries where id=p_entry_id;
 if not found then raise exception 'Lançamento não encontrado. Reabra a lista.';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(coalesce(v.series_id,v.id)::text,0));
 perform id from public.financial_entries where id=p_entry_id or (v.series_id is not null and series_id=v.series_id) order by id for update;
 select * into v from public.financial_entries where id=p_entry_id;
 if not found then raise exception 'Lançamento excluído em outro acesso.';end if;
 if v.status<>'pending' then raise exception 'Desfaça o pagamento antes de editar este lançamento.';end if;
 if p_expected_updated_at is not null and p_expected_updated_at is distinct from v.updated_at then raise exception 'Este lançamento mudou em outro acesso. Reabra a edição.';end if;
 if p_description is null or length(btrim(p_description)) not between 1 and 170 or p_amount is null or p_amount<0 or p_amount<>round(p_amount,2) or p_due_date is null or p_entry_type is null or p_entry_type not in ('expense','income','reserve') then raise exception 'Confira descrição, valor, tipo e vencimento.';end if;
 mode:=coalesce(p_recurrence,v.recurrence_type);step:=case when mode='monthly' then coalesce(p_interval,v.recurrence_interval_months) else 1 end;total:=coalesce(p_total,v.installment_total);s:=v.series_id;
 if mode is null or mode not in ('once','monthly','installments') or step not between 1 and 120 then raise exception 'Repetição inválida.';end if;
 if (v.recurrence_type='installments') is distinct from (mode='installments') then raise exception 'Preserve o tipo deste parcelamento.';end if;
 if v.series_id is not null and p_scope='single' and (mode is distinct from v.recurrence_type or step is distinct from v.recurrence_interval_months or total is distinct from v.installment_total) then raise exception 'Para alterar a regra da série, escolha Esta e todas as próximas.';end if;
 if mode='installments' then
  if total is null or total<2 or total>120 or total<v.installment_number then raise exception 'Quantidade de parcelas inválida.';end if;
  if total is distinct from v.installment_total then
   if p_scope<>'future' then raise exception 'Altere a quantidade em Esta e todas as próximas.';end if;
   if exists(select 1 from public.financial_entries where series_id=s and status='paid') then raise exception 'Preserve o total da série que já possui pagamentos.';end if;
   if exists(select 1 from public.financial_entries where series_id=s and installment_number>total) then raise exception 'O novo total não pode excluir parcelas existentes.';end if;
  end if;
 end if;
 if mode='monthly' and s is null then s:=gen_random_uuid();end if;
 for r in select * from public.financial_entries e where e.status='pending' and (e.id=p_entry_id or (p_scope='future' and v.series_id is not null and e.series_id=v.series_id and case when v.recurrence_type='installments' then e.installment_number>=v.installment_number else e.due_date>=v.due_date end)) order by e.id loop
  offset_months:=case when r.id=p_entry_id then 0 when mode='installments' then r.installment_number-v.installment_number else ((extract(year from r.due_date)::integer-extract(year from v.due_date)::integer)*12+extract(month from r.due_date)::integer-extract(month from v.due_date)::integer) end;
  if mode='monthly' and v.recurrence_type='monthly' and step<>v.recurrence_interval_months then
   if offset_months%v.recurrence_interval_months<>0 then raise exception 'A série tem datas personalizadas. Preserve o intervalo ou ajuste somente esta cobrança.';end if;
   offset_months:=(offset_months/v.recurrence_interval_months)*step;
  end if;
  d:=(p_due_date+pg_catalog.make_interval(months=>offset_months))::date;
  update public.financial_entries set description=btrim(p_description)||case when mode='installments' then ' ('||r.installment_number||'/'||case when total is distinct from v.installment_total then total else r.installment_total end||')' else '' end,amount=p_amount,entry_type=p_entry_type,category_id=p_category_id,due_date=d,month_ref=pg_catalog.date_trunc('month',d)::date,notes=coalesce(p_notes,''),recurrence_type=mode,recurrence_interval_months=step,series_id=case when mode='once' then null else s end,installment_total=case when mode='installments' then case when total is distinct from v.installment_total then total else r.installment_total end else null end,installment_number=case when mode='installments' then r.installment_number else null end where id=r.id;
  affected:=affected+1;
 end loop;
 -- Only explicit expansion creates new numbers; deleted/missing earlier slots stay absent.
 if mode='installments' and total>v.installment_total then
  for n in (v.installment_total+1)..total loop
   if not exists(select 1 from public.financial_entries where series_id=s and installment_number=n) then
    d:=(p_due_date+pg_catalog.make_interval(months=>n-v.installment_number))::date;
    insert into public.financial_entries(description,amount,entry_type,category_id,due_date,month_ref,status,recurrence_type,series_id,installment_number,installment_total,created_by,notes) values(btrim(p_description)||' ('||n||'/'||total||')',p_amount,p_entry_type,p_category_id,d,pg_catalog.date_trunc('month',d)::date,'pending','installments',s,n,total,auth.uid(),coalesce(p_notes,''));added:=added+1;
   end if;
  end loop;
 elsif v.recurrence_type='once' and mode='monthly' then
  for n in 1..(ceil(24.0/step)::integer-1) loop
   d:=(p_due_date+pg_catalog.make_interval(months=>n*step))::date;
   insert into public.financial_entries(description,amount,entry_type,category_id,due_date,month_ref,status,recurrence_type,recurrence_interval_months,series_id,created_by,notes) values(btrim(p_description),p_amount,p_entry_type,p_category_id,d,pg_catalog.date_trunc('month',d)::date,'pending','monthly',step,s,auth.uid(),coalesce(p_notes,''));added:=added+1;
  end loop;
 end if;
 return pg_catalog.jsonb_build_object('updated',affected,'added',added);
end;$$;
create or replace function public.convert_finance_entry(p_entry_id uuid,p_scope text,p_description text,p_amount numeric,p_entry_type text,p_category_id uuid,p_due_date date,p_notes text,p_expected_updated_at timestamptz,p_recurrence text,p_interval integer default 1,p_number integer default null,p_total integer default null) returns jsonb language plpgsql security invoker set search_path='' as $$
declare v public.financial_entries%rowtype;step integer;num integer;total integer;s uuid;d date;same boolean;affected integer:=0;added integer:=0;removed integer:=0;n integer;
begin
 if auth.uid() is null or not private.is_finance_member() then raise exception 'Acesso não autorizado.';end if;
 if p_scope is null or p_scope not in ('single','future') then raise exception 'Escolha Somente esta ou Esta e todas as próximas.';end if;
 select * into v from public.financial_entries where id=p_entry_id;
 if not found then raise exception 'Lançamento não encontrado. Reabra a lista.';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(coalesce(v.series_id,v.id)::text,0));
 perform id from public.financial_entries where id=p_entry_id or (v.series_id is not null and series_id=v.series_id) order by id for update;
 select * into v from public.financial_entries where id=p_entry_id;
 if not found then raise exception 'Lançamento excluído em outro acesso.';end if;
 if v.status<>'pending' then raise exception 'Desfaça o pagamento antes de editar este lançamento.';end if;
 if p_expected_updated_at is not null and p_expected_updated_at is distinct from v.updated_at then raise exception 'Este lançamento mudou em outro acesso. Reabra a edição.';end if;
 if p_description is null or length(btrim(p_description)) not between 1 and 170 or p_amount is null or p_amount<0 or p_amount<>round(p_amount,2) or p_due_date is null or p_entry_type is null or p_entry_type not in ('expense','income','reserve') then raise exception 'Confira descrição, valor, tipo e vencimento.';end if;
 if p_recurrence is null or p_recurrence not in ('once','monthly','installments') then raise exception 'Repetição inválida.';end if;
 step:=case when p_recurrence='monthly' then coalesce(p_interval,1) else 1 end;
 if step not between 1 and 120 then raise exception 'Informe um intervalo de 1 a 120 meses.';end if;
 same:=v.recurrence_type=p_recurrence;
 if same and p_recurrence<>'installments' then raise exception 'Use a edição comum para esta alteração.';end if;
 if p_recurrence='installments' then
  num:=coalesce(p_number,v.installment_number,1);total:=coalesce(p_total,v.installment_total);
  if total is null or total not between 2 and 120 then raise exception 'Informe de 2 a 120 parcelas.';end if;
  if num not between 1 and total then raise exception 'A parcela atual deve estar entre 1 e o total de parcelas.';end if;
 end if;

 if same then
  s:=v.series_id;
  if total<>v.installment_total and p_scope<>'future' then raise exception 'Altere a quantidade em Esta e todas as próximas.';end if;
  if p_scope='future' then
   delete from public.financial_entries where series_id=s and id<>v.id and status='pending' and installment_number>v.installment_number;
   get diagnostics removed=row_count;
   if exists(select 1 from public.financial_entries where series_id=s and id<>v.id and installment_number>total)
    or exists(select 1 from public.finance_installment_history_links where series_id=s and installment_number>total)
   then raise exception 'Há parcelas pagas ou anteriores acima do novo total. Informe um total maior.';end if;
  end if;
  if exists(select 1 from public.financial_entries where series_id=s and id<>v.id and installment_number=num)
   or exists(select 1 from public.finance_installment_history_links where series_id=s and installment_number=num)
  then raise exception 'Já existe a parcela % neste parcelamento.',num;end if;
 else
  if v.series_id is not null and p_scope='future' then
   if p_recurrence<>'once' and exists(select 1 from public.financial_entries e where e.series_id=v.series_id and e.status='paid' and case when v.recurrence_type='installments' then e.installment_number>v.installment_number else e.due_date>v.due_date end)
   then raise exception 'Há contas seguintes já pagas. Desfaça esses pagamentos ou escolha Somente esta.';end if;
   delete from public.financial_entries e where e.series_id=v.series_id and e.id<>v.id and e.status='pending' and case when v.recurrence_type='installments' then e.installment_number>v.installment_number else e.due_date>v.due_date end;
   get diagnostics removed=row_count;
  end if;
  s:=case when p_recurrence='once' then null else gen_random_uuid() end;
 end if;

 update public.financial_entries set description=btrim(p_description)||case when p_recurrence='installments' then ' ('||num||'/'||total||')' else '' end,amount=p_amount,entry_type=p_entry_type,category_id=p_category_id,due_date=p_due_date,month_ref=pg_catalog.date_trunc('month',p_due_date)::date,notes=coalesce(p_notes,''),recurrence_type=p_recurrence,recurrence_interval_months=step,series_id=s,installment_number=case when p_recurrence='installments' then num end,installment_total=case when p_recurrence='installments' then total end where id=v.id;
 affected:=1;

 if p_recurrence='installments' then
  if same and p_scope='future' and total<>v.installment_total then
   update public.financial_entries set installment_total=total,description=pg_catalog.regexp_replace(description,'\s*\([0-9]+/[0-9]+\)\s*$','')||' ('||installment_number||'/'||total||')' where series_id=s and id<>v.id and status='pending';
  end if;
  if not same or p_scope='future' then
   for n in (num+1)..total loop
    if not exists(select 1 from public.financial_entries where series_id=s and installment_number=n) and not exists(select 1 from public.finance_installment_history_links where series_id=s and installment_number=n) then
     d:=(p_due_date+pg_catalog.make_interval(months=>n-num))::date;
     insert into public.financial_entries(description,amount,entry_type,category_id,due_date,month_ref,status,recurrence_type,series_id,installment_number,installment_total,created_by,notes) values(btrim(p_description)||' ('||n||'/'||total||')',p_amount,p_entry_type,p_category_id,d,pg_catalog.date_trunc('month',d)::date,'pending','installments',s,n,total,auth.uid(),coalesce(p_notes,''));added:=added+1;
    end if;
   end loop;
  end if;
 elsif p_recurrence='monthly' then
  for n in 1..(ceil(24.0/step)::integer-1) loop
   d:=(p_due_date+pg_catalog.make_interval(months=>n*step))::date;
   insert into public.financial_entries(description,amount,entry_type,category_id,due_date,month_ref,status,recurrence_type,recurrence_interval_months,series_id,created_by,notes) values(btrim(p_description),p_amount,p_entry_type,p_category_id,d,pg_catalog.date_trunc('month',d)::date,'pending','monthly',step,s,auth.uid(),coalesce(p_notes,''));added:=added+1;
  end loop;
 end if;
 return pg_catalog.jsonb_build_object('updated',affected,'added',added,'removed',removed);
end;$$;

-- Não permite pagar uma conta cujo valor ainda está em aberto.
create or replace function private.protect_paid_financial_entry() returns trigger language plpgsql set search_path to '' as $$
begin
 if old.status='paid'
    and (new.description,new.amount,new.entry_type,new.category_id,new.due_date,new.month_ref,new.recurrence_type,new.series_id,new.installment_number,new.installment_total,new.plan_id,new.notes)
        is distinct from
        (old.description,old.amount,old.entry_type,old.category_id,old.due_date,old.month_ref,old.recurrence_type,old.series_id,old.installment_number,old.installment_total,old.plan_id,old.notes)
 then
   raise exception 'Para alterar uma conta paga, desfaça o pagamento primeiro.';
 end if;
 if new.status='paid' and old.status<>'paid' then
   if new.amount<=0 then raise exception 'Informe o valor da conta antes de pagar.'; end if;
   new.paid_at:=coalesce(new.paid_at,now());
   new.paid_by:=coalesce(new.paid_by,(select auth.uid()));
 elsif new.status='pending' then
   new.paid_at:=null;
   new.paid_by:=null;
 end if;
 new.updated_at:=now();
 return new;
end;
$$;

-- Notificação de cadastro sem valor não mostra "R$ 0,00".
create or replace function public.notify_finance_entry_change() returns trigger language plpgsql security definer set search_path to '' as $$
declare v_actor uuid;v_actor_name text;v_event text;v_title text;v_message text;
begin
 if tg_op='INSERT' then
  if new.series_id is not null and exists(select 1 from public.financial_entries where series_id=new.series_id and id<>new.id) then return new;end if;
  v_actor:=coalesce(auth.uid(),new.created_by);v_event:='account_created';v_title:='Nova conta cadastrada';
 elsif tg_op='UPDATE' and old.status is distinct from new.status then
  v_actor:=coalesce(auth.uid(),new.paid_by,old.paid_by,new.created_by);
  if new.status='paid' then v_event:='account_paid';v_title:='Conta paga';
  elsif new.status='pending' then v_event:='account_unpaid';v_title:='Pagamento desfeito';
  else return new;end if;
 else return new;end if;
 if auth.uid() is not null and not exists(select 1 from public.finance_members where user_id=auth.uid()) then raise exception 'Acesso não autorizado.';end if;
 select coalesce(nullif(btrim(f.display_name),''),nullif(btrim(p.full_name),''),'Um usuário') into v_actor_name from public.profiles p left join public.finance_user_preferences f on f.user_id=p.id where p.id=v_actor;
 v_actor_name:=coalesce(v_actor_name,'Um usuário');
 if tg_op='INSERT' then v_message:=v_actor_name||' cadastrou "'||new.description||'"'||case when new.amount>0 then ' no valor de R$ '||replace(to_char(new.amount,'FM999999990D00'),'.',',') else ' com valor em aberto' end||'.';
 elsif new.status='paid' then v_message:=v_actor_name||' pagou "'||new.description||'".';
 else v_message:=v_actor_name||' desfez o pagamento de "'||new.description||'".';end if;
 insert into public.finance_notifications(recipient_id,actor_id,entry_id,event_type,title,message)
 select user_id,v_actor,new.id,v_event,v_title,v_message from public.finance_members;
 return new;
end;$$;
