-- Sonhos (planejamentos): editar, pular mês e excluir de forma atômica.
-- Aditiva: nenhuma linha existente é alterada por esta migração.
-- Contas pagas nunca são alteradas nem apagadas; ao excluir um sonho elas apenas deixam de apontar para ele.

-- Permite apenas DESVINCULAR (plan_id -> null) uma conta paga; qualquer outra mudança em conta paga continua bloqueada.
create or replace function private.protect_paid_financial_entry() returns trigger language plpgsql set search_path to '' as $$
begin
 if old.status='paid'
    and (new.description,new.amount,new.entry_type,new.category_id,new.due_date,new.month_ref,new.recurrence_type,new.series_id,new.installment_number,new.installment_total,coalesce(new.plan_id,old.plan_id),new.notes)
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

-- Editar planejamento: atualiza o sonho e refaz somente as reservas PENDENTES, do mês atual (p_from_month) até o mês do objetivo.
-- Reservas pagas ficam intactas e seus meses não são recriados. O que falta (meta - guardado a mais - reservas pagas) é dividido em centavos exatos.
create or replace function public.edit_financial_plan(p_plan_id uuid,p_title text,p_target numeric,p_saved numeric,p_start date,p_end date,p_description text,p_from_month date,p_expected_updated_at timestamptz default null) returns jsonb language plpgsql security invoker set search_path='' as $$
declare v public.financial_plans%rowtype;paid_sum numeric;rem numeric;cnt integer;per numeric;amt numeric;cat uuid;i integer:=0;created integer:=0;removed integer:=0;first_m date;m date;
begin
 if auth.uid() is null or not private.is_finance_member() then raise exception 'Acesso não autorizado.';end if;
 select * into v from public.financial_plans where id=p_plan_id for update;
 if not found then raise exception 'Planejamento não encontrado. Reabra a lista.';end if;
 if p_expected_updated_at is not null and p_expected_updated_at is distinct from v.updated_at then raise exception 'Este planejamento mudou em outro acesso. Reabra a edição.';end if;
 if p_title is null or char_length(btrim(p_title)) not between 1 and 120 or p_target is null or p_target<=0 or p_target<>round(p_target,2) or p_saved is null or p_saved<0 or p_saved<>round(p_saved,2) or p_start is null or p_end is null or p_from_month is null then raise exception 'Confira nome, valor, valor guardado e meses.';end if;
 if pg_catalog.date_trunc('month',p_start)::date<>p_start or pg_catalog.date_trunc('month',p_end)::date<>p_end or pg_catalog.date_trunc('month',p_from_month)::date<>p_from_month then raise exception 'Informe meses válidos.';end if;
 if p_end<p_start then raise exception 'O mês do objetivo deve ser igual ou posterior ao início.';end if;
 if p_saved>p_target then raise exception 'O valor já guardado não pode ser maior que o valor do objetivo.';end if;
 select coalesce(sum(amount),0) into paid_sum from public.financial_entries where plan_id=p_plan_id and status='paid';
 select category_id into cat from public.financial_entries where plan_id=p_plan_id and category_id is not null order by created_at limit 1;
 if cat is null then select id into cat from public.finance_categories where upper(name)='SONHOS' limit 1;end if;
 update public.financial_plans set title=btrim(p_title),target_amount=p_target,saved_amount=p_saved,start_month=p_start,target_month=p_end,description=coalesce(p_description,'') where id=p_plan_id;
 delete from public.financial_entries where plan_id=p_plan_id and status='pending';
 get diagnostics removed=row_count;
 first_m:=greatest(p_start,p_from_month);
 select count(*) into cnt from pg_catalog.generate_series(first_m,p_end,interval '1 month') g where not exists(select 1 from public.financial_entries e where e.plan_id=p_plan_id and e.status='paid' and e.month_ref=g::date);
 rem:=greatest(0,p_target-p_saved-paid_sum);
 if cnt>0 and rem>0 then
  per:=floor(rem/cnt*100)/100;
  for m in select g::date from pg_catalog.generate_series(first_m,p_end,interval '1 month') g where not exists(select 1 from public.financial_entries e where e.plan_id=p_plan_id and e.status='paid' and e.month_ref=g::date) order by 1 loop
   i:=i+1;amt:=case when i=cnt then round(rem-per*(cnt-1),2) else per end;
   if amt>0 then
    insert into public.financial_entries(description,amount,entry_type,category_id,due_date,month_ref,status,recurrence_type,plan_id,created_by) values('RESERVA: '||btrim(p_title),amt,'reserve',cat,m,m,'pending','monthly',p_plan_id,auth.uid());created:=created+1;
   end if;
  end loop;
 end if;
 return pg_catalog.jsonb_build_object('removed',removed,'created',created);
end;$$;

-- Pular mês: remove a reserva pendente do mês e redistribui o valor entre as demais reservas pendentes (do mês atual em diante).
-- Se não sobrar nenhuma, o objetivo é estendido em um mês para receber o valor.
create or replace function public.skip_financial_plan_month(p_plan_id uuid,p_month date,p_from_month date,p_expected_updated_at timestamptz default null) returns jsonb language plpgsql security invoker set search_path='' as $$
declare v public.financial_plans%rowtype;e public.financial_entries%rowtype;a numeric;cnt integer;per numeric;i integer:=0;r record;x numeric;nm date;extended boolean:=false;
begin
 if auth.uid() is null or not private.is_finance_member() then raise exception 'Acesso não autorizado.';end if;
 select * into v from public.financial_plans where id=p_plan_id for update;
 if not found then raise exception 'Planejamento não encontrado. Reabra a lista.';end if;
 if p_expected_updated_at is not null and p_expected_updated_at is distinct from v.updated_at then raise exception 'Este planejamento mudou em outro acesso. Reabra a lista.';end if;
 if p_month is null or p_from_month is null or pg_catalog.date_trunc('month',p_month)::date<>p_month or pg_catalog.date_trunc('month',p_from_month)::date<>p_from_month then raise exception 'Informe um mês válido.';end if;
 select * into e from public.financial_entries where plan_id=p_plan_id and status='pending' and month_ref=p_month order by due_date,id limit 1 for update;
 if not found then raise exception 'Não há reserva pendente deste sonho nesse mês.';end if;
 a:=e.amount;
 delete from public.financial_entries where id=e.id;
 select count(*) into cnt from public.financial_entries where plan_id=p_plan_id and status='pending' and month_ref>=p_from_month;
 if cnt>0 then
  per:=floor(a/cnt*100)/100;
  for r in select id,amount from public.financial_entries where plan_id=p_plan_id and status='pending' and month_ref>=p_from_month order by month_ref,id for update loop
   i:=i+1;x:=case when i=cnt then round(a-per*(cnt-1),2) else per end;
   update public.financial_entries set amount=r.amount+x where id=r.id;
  end loop;
 else
  nm:=(greatest(v.target_month,p_month)+interval '1 month')::date;
  insert into public.financial_entries(description,amount,entry_type,category_id,due_date,month_ref,status,recurrence_type,plan_id,created_by,notes) values(e.description,a,e.entry_type,e.category_id,nm,nm,'pending','monthly',p_plan_id,auth.uid(),coalesce(e.notes,''));
  update public.financial_plans set target_month=nm where id=p_plan_id;
  extended:=true;
 end if;
 return pg_catalog.jsonb_build_object('skipped_amount',a,'redistributed_to',cnt,'extended',extended);
end;$$;

-- Excluir planejamento: apaga as reservas pendentes e o sonho; reservas já pagas permanecem como contas pagas, sem vínculo com o sonho.
create or replace function public.delete_financial_plan(p_plan_id uuid,p_expected_updated_at timestamptz default null) returns jsonb language plpgsql security invoker set search_path='' as $$
declare v public.financial_plans%rowtype;removed integer:=0;kept integer:=0;
begin
 if auth.uid() is null or not private.is_finance_member() then raise exception 'Acesso não autorizado.';end if;
 select * into v from public.financial_plans where id=p_plan_id for update;
 if not found then raise exception 'Planejamento não encontrado. Reabra a lista.';end if;
 if p_expected_updated_at is not null and p_expected_updated_at is distinct from v.updated_at then raise exception 'Este planejamento mudou em outro acesso. Reabra a lista.';end if;
 delete from public.financial_entries where plan_id=p_plan_id and status='pending';
 get diagnostics removed=row_count;
 update public.financial_entries set plan_id=null where plan_id=p_plan_id;
 get diagnostics kept=row_count;
 delete from public.financial_plans where id=p_plan_id;
 return pg_catalog.jsonb_build_object('removed',removed,'kept',kept);
end;$$;

revoke all on function public.edit_financial_plan(uuid,text,numeric,numeric,date,date,text,date,timestamptz) from public,anon;
revoke all on function public.skip_financial_plan_month(uuid,date,date,timestamptz) from public,anon;
revoke all on function public.delete_financial_plan(uuid,timestamptz) from public,anon;
grant execute on function public.edit_financial_plan(uuid,text,numeric,numeric,date,date,text,date,timestamptz) to authenticated;
grant execute on function public.skip_financial_plan_month(uuid,date,date,timestamptz) to authenticated;
grant execute on function public.delete_financial_plan(uuid,timestamptz) to authenticated;
