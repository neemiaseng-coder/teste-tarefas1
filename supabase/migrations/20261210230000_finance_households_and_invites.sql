-- Meu Financeiro: grupos (households), permissões e convites por link.
-- Mantém todos os dados atuais no grupo do Neemias (dono) sem alterar lançamentos.

-- 1) Grupos
create table if not exists public.finance_households(
  id uuid primary key default gen_random_uuid(),
  name text not null default 'Meu Financeiro',
  owner_id uuid not null references auth.users(id) on delete cascade,
  max_members integer not null default 3 check (max_members between 1 and 50),
  created_at timestamptz not null default now()
);
alter table public.finance_households enable row level security;

-- grupo atual (dono = master/admin Neemias)
insert into public.finance_households(name, owner_id)
select 'Meu Financeiro', u.id from auth.users u where lower(u.email)='neemias.eng@gmail.com'
and not exists (select 1 from public.finance_households);

-- 2) Membros: grupo + permissão
alter table public.finance_members add column if not exists household_id uuid references public.finance_households(id) on delete cascade;
alter table public.finance_members add column if not exists invited_by uuid references auth.users(id) on delete set null;
update public.finance_members set household_id=(select id from public.finance_households order by created_at limit 1) where household_id is null;
alter table public.finance_members alter column household_id set not null;
alter table public.finance_members drop constraint if exists finance_members_access_level_check;
alter table public.finance_members add constraint finance_members_access_level_check check (access_level in ('master','editor','viewer'));
create index if not exists finance_members_household_idx on public.finance_members(household_id);

-- 3) Funções de apoio
create or replace function private.my_household() returns uuid
language sql stable security definer set search_path='' as $$
  select fm.household_id from public.finance_members fm where fm.user_id=(select auth.uid());
$$;
create or replace function private.can_edit_finance() returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.finance_members fm where fm.user_id=(select auth.uid()) and fm.access_level in ('master','editor'));
$$;
-- is_finance_member passa a significar "membro com permissão de alterar" (usado como trava nas funções de edição)
create or replace function private.is_finance_member() returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.finance_members fm where fm.user_id=(select auth.uid()) and fm.access_level in ('master','editor'));
$$;
create or replace function private.is_finance_owner() returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.finance_members fm where fm.user_id=(select auth.uid()) and fm.access_level='master');
$$;
grant execute on function private.my_household(), private.can_edit_finance(), private.is_finance_owner() to authenticated;

-- 4) household_id em todas as tabelas de dados
do $$
declare t text; h uuid := (select id from public.finance_households order by created_at limit 1);
begin
  foreach t in array array['finance_categories','financial_entries','financial_plans','finance_salaries','finance_notifications','finance_installment_history_links'] loop
    execute format('alter table public.%I add column if not exists household_id uuid references public.finance_households(id) on delete cascade', t);
    execute format('update public.%I set household_id=$1 where household_id is null', t) using h;
    execute format('alter table public.%I alter column household_id set default private.my_household()', t);
    execute format('alter table public.%I alter column household_id set not null', t);
    execute format('create index if not exists %I on public.%I(household_id)', t||'_household_idx', t);
  end loop;
end $$;

-- nome de grupo de contas único por grupo (antes era único no sistema todo)
alter table public.finance_categories drop constraint if exists finance_categories_name_key;
create unique index if not exists finance_categories_household_name_key on public.finance_categories(household_id, name);

-- 5) Políticas por grupo
drop policy if exists "finance categories shared access" on public.finance_categories;
drop policy if exists "financial entries shared access" on public.financial_entries;
drop policy if exists "financial plans shared access" on public.financial_plans;
drop policy if exists "finance salaries shared access" on public.finance_salaries;
drop policy if exists "finance members read household" on public.finance_members;
drop policy if exists "finance members read installment history links" on public.finance_installment_history_links;
drop policy if exists "Members read own finance notifications" on public.finance_notifications;
drop policy if exists "Members update own finance notifications" on public.finance_notifications;

do $$
declare t text;
begin
  foreach t in array array['finance_categories','financial_entries','financial_plans','finance_salaries'] loop
    execute format('create policy household_read on public.%I for select to authenticated using (household_id = (select private.my_household()))', t);
    execute format('create policy household_insert on public.%I for insert to authenticated with check (household_id = (select private.my_household()) and (select private.can_edit_finance()))', t);
    execute format('create policy household_update on public.%I for update to authenticated using (household_id = (select private.my_household()) and (select private.can_edit_finance())) with check (household_id = (select private.my_household()))', t);
    execute format('create policy household_delete on public.%I for delete to authenticated using (household_id = (select private.my_household()) and (select private.can_edit_finance()))', t);
  end loop;
end $$;

create policy household_read on public.finance_installment_history_links for select to authenticated
  using (household_id = (select private.my_household()));
create policy household_read on public.finance_members for select to authenticated
  using (household_id = (select private.my_household()));
create policy household_read on public.finance_households for select to authenticated
  using (id = (select private.my_household()));
create policy own_read on public.finance_notifications for select to authenticated
  using (recipient_id = (select auth.uid()) and household_id = (select private.my_household()));
create policy own_update on public.finance_notifications for update to authenticated
  using (recipient_id = (select auth.uid()) and household_id = (select private.my_household()))
  with check (recipient_id = (select auth.uid()) and household_id = (select private.my_household()));

-- nomes visíveis só entre pessoas do mesmo grupo (antes: todos os usuários ativos)
drop policy if exists "profiles read authenticated" on public.profiles;
create policy "profiles read authenticated" on public.profiles for select to authenticated using (
  id = (select auth.uid())
  or (select private.current_app_role()) = 'admin'::app_role
  or id in (select fm.user_id from public.finance_members fm where fm.household_id = (select private.my_household()))
);

-- 6) Notificações só para o grupo do lançamento
create or replace function public.notify_finance_entry_change()
 returns trigger language plpgsql security definer set search_path to '' as $function$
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
 if auth.uid() is not null and not exists(select 1 from public.finance_members where user_id=auth.uid() and household_id=new.household_id) then raise exception 'Acesso não autorizado.';end if;
 select coalesce(nullif(btrim(f.display_name),''),nullif(btrim(p.full_name),''),'Um usuário') into v_actor_name from public.profiles p left join public.finance_user_preferences f on f.user_id=p.id where p.id=v_actor;
 v_actor_name:=coalesce(v_actor_name,'Um usuário');
 if tg_op='INSERT' then v_message:=v_actor_name||' cadastrou "'||new.description||'"'||case when new.amount>0 then ' no valor de R$ '||replace(to_char(new.amount,'FM999999990D00'),'.',',') else ' com valor em aberto' end||'.';
 elsif new.status='paid' then v_message:=v_actor_name||' pagou "'||new.description||'".';
 else v_message:=v_actor_name||' desfez o pagamento de "'||new.description||'".';end if;
 insert into public.finance_notifications(recipient_id,actor_id,entry_id,event_type,title,message,household_id)
 select user_id,v_actor,new.id,v_event,v_title,v_message,new.household_id from public.finance_members where household_id=new.household_id;
 return new;
end;$function$;

-- 7) Convites por link
create table if not exists public.finance_invites(
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.finance_households(id) on delete cascade,
  token_hash text not null unique,
  access_level text not null check (access_level in ('editor','viewer')),
  created_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '7 days',
  accepted_by uuid references auth.users(id) on delete set null,
  accepted_at timestamptz,
  revoked_at timestamptz
);
alter table public.finance_invites enable row level security;

create or replace function private.invite_hash(p_token text) returns text
language sql immutable set search_path='' as $$ select encode(extensions.digest(coalesce(p_token,''),'sha256'),'hex') $$;

-- copia os grupos de contas padrão para um grupo novo
create or replace function private.seed_finance_household(p_household uuid) returns void
language plpgsql security definer set search_path='' as $$
declare tpl uuid := (select id from public.finance_households order by created_at limit 1);
begin
  insert into public.finance_categories(name,category_type,is_system,active,position,household_id)
  select name,category_type,true,true,position,p_household from public.finance_categories
  where household_id=tpl and is_system
  on conflict (household_id,name) do nothing;
end $$;

-- lista pessoas e convites do grupo
create or replace function public.finance_sharing_list() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare h uuid := private.my_household(); me text;
begin
  if h is null then raise exception 'Você ainda não participa de um Meu Financeiro.'; end if;
  select access_level into me from public.finance_members where user_id=auth.uid();
  return jsonb_build_object(
    'household', (select jsonb_build_object('id',id,'name',name,'max_members',max_members,'owner_id',owner_id) from public.finance_households where id=h),
    'my_access', me,
    'members', coalesce((select jsonb_agg(jsonb_build_object(
        'user_id',m.user_id,'access_level',m.access_level,'joined_at',m.created_at,
        'name',coalesce(nullif(btrim(f.display_name),''),nullif(btrim(p.full_name),''),split_part(u.email,'@',1)),
        'email',case when me='master' then u.email end,
        'is_me',m.user_id=auth.uid()) order by (m.access_level='master') desc, m.created_at)
      from public.finance_members m join auth.users u on u.id=m.user_id
      left join public.profiles p on p.id=m.user_id left join public.finance_user_preferences f on f.user_id=m.user_id
      where m.household_id=h),'[]'),
    'invites', case when me='master' then coalesce((select jsonb_agg(jsonb_build_object('id',i.id,'access_level',i.access_level,'created_at',i.created_at,'expires_at',i.expires_at) order by i.created_at desc)
      from public.finance_invites i where i.household_id=h and i.accepted_at is null and i.revoked_at is null and i.expires_at>now()),'[]') else '[]'::jsonb end
  );
end $$;

-- gera link (só o dono). Retorna o código uma única vez; no banco fica só o hash.
create or replace function public.finance_invite_create(p_access text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare h uuid := private.my_household(); lim int; used int; tok text; inv public.finance_invites%rowtype;
begin
  if not private.is_finance_owner() then raise exception 'Somente o titular pode compartilhar o acesso.'; end if;
  if p_access not in ('editor','viewer') then raise exception 'Escolha Pode alterar ou Somente visualizar.'; end if;
  select max_members into lim from public.finance_households where id=h;
  select (select count(*) from public.finance_members where household_id=h)
       + (select count(*) from public.finance_invites where household_id=h and accepted_at is null and revoked_at is null and expires_at>now())
    into used;
  if used >= lim then raise exception 'Limite de % pessoas atingido (contando convites pendentes). Cancele um convite ou remova alguém.', lim; end if;
  tok := encode(extensions.gen_random_bytes(24),'hex');
  insert into public.finance_invites(household_id,token_hash,access_level,created_by)
  values(h, private.invite_hash(tok), p_access, auth.uid()) returning * into inv;
  return jsonb_build_object('id',inv.id,'token',tok,'access_level',inv.access_level,'expires_at',inv.expires_at);
end $$;

-- dados do convite para a tela do link (funciona sem login)
create or replace function public.finance_invite_info(p_token text) returns jsonb
language sql stable security definer set search_path='' as $$
  select coalesce((
    select jsonb_build_object(
      'valid', i.accepted_at is null and i.revoked_at is null and i.expires_at>now(),
      'status', case when i.revoked_at is not null then 'cancelado' when i.accepted_at is not null then 'usado' when i.expires_at<=now() then 'expirado' else 'ativo' end,
      'access_level', i.access_level,
      'invited_by', coalesce(nullif(btrim(f.display_name),''),nullif(btrim(p.full_name),''),'Um usuário'),
      'expires_at', i.expires_at)
    from public.finance_invites i
    left join public.profiles p on p.id=i.created_by left join public.finance_user_preferences f on f.user_id=i.created_by
    where i.token_hash = private.invite_hash(p_token)), jsonb_build_object('valid',false,'status','inexistente'));
$$;

-- aceita o convite: o usuário entra no grupo de quem compartilhou
create or replace function public.finance_invite_accept(p_token text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare inv public.finance_invites%rowtype; cur public.finance_members%rowtype; lim int; cnt int; alone boolean; has_data boolean;
begin
  if auth.uid() is null then raise exception 'Entre ou crie sua conta para aceitar o convite.'; end if;
  select * into inv from public.finance_invites where token_hash=private.invite_hash(p_token) for update;
  if not found then raise exception 'Link de convite inválido.'; end if;
  if inv.revoked_at is not null then raise exception 'Este convite foi cancelado. Peça um novo link.'; end if;
  if inv.accepted_at is not null then
    if inv.accepted_by=auth.uid() then return jsonb_build_object('ok',true,'already',true); end if;
    raise exception 'Este link já foi usado. Peça um novo link.';
  end if;
  if inv.expires_at<=now() then raise exception 'Este convite expirou. Peça um novo link.'; end if;

  select * into cur from public.finance_members where user_id=auth.uid();
  if found then
    if cur.household_id=inv.household_id then
      update public.finance_invites set accepted_by=auth.uid(), accepted_at=now() where id=inv.id;
      return jsonb_build_object('ok',true,'already',true);
    end if;
    select count(*)=1 into alone from public.finance_members where household_id=cur.household_id;
    select exists(select 1 from public.financial_entries where household_id=cur.household_id)
        or exists(select 1 from public.financial_plans where household_id=cur.household_id)
        or exists(select 1 from public.finance_salaries where household_id=cur.household_id) into has_data;
    if not alone or has_data then raise exception 'Sua conta já tem um Meu Financeiro com dados. Use outro e-mail para aceitar este convite.'; end if;
    -- grupo próprio vazio: descarta e entra no grupo do convite
    delete from public.finance_members where user_id=auth.uid();
    delete from public.finance_households where id=cur.household_id;
  end if;

  select max_members into lim from public.finance_households where id=inv.household_id;
  select count(*) into cnt from public.finance_members where household_id=inv.household_id;
  if cnt >= lim then raise exception 'Este Meu Financeiro já atingiu o limite de pessoas.'; end if;

  insert into public.finance_members(user_id,access_level,household_id,invited_by)
  values(auth.uid(), inv.access_level, inv.household_id, inv.created_by);
  update public.finance_invites set accepted_by=auth.uid(), accepted_at=now() where id=inv.id;
  insert into public.profiles(id,full_name) select auth.uid(), '' where not exists(select 1 from public.profiles where id=auth.uid());
  return jsonb_build_object('ok',true,'access_level',inv.access_level);
end $$;

-- titular: muda permissão, remove pessoa, cancela convite
create or replace function public.finance_member_set_access(p_user uuid, p_access text) returns void
language plpgsql security definer set search_path='' as $$
begin
  if not private.is_finance_owner() then raise exception 'Somente o titular pode alterar permissões.'; end if;
  if p_access not in ('editor','viewer') then raise exception 'Permissão inválida.'; end if;
  update public.finance_members set access_level=p_access
   where user_id=p_user and household_id=private.my_household() and access_level<>'master';
  if not found then raise exception 'Pessoa não encontrada ou é o titular.'; end if;
end $$;

create or replace function public.finance_member_remove(p_user uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
  if not private.is_finance_owner() then raise exception 'Somente o titular pode remover pessoas.'; end if;
  delete from public.finance_members where user_id=p_user and household_id=private.my_household() and access_level<>'master';
  if not found then raise exception 'Pessoa não encontrada ou é o titular.'; end if;
end $$;

create or replace function public.finance_invite_revoke(p_invite uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
  if not private.is_finance_owner() then raise exception 'Somente o titular pode cancelar convites.'; end if;
  update public.finance_invites set revoked_at=now() where id=p_invite and household_id=private.my_household() and accepted_at is null and revoked_at is null;
end $$;

-- quem comprou o Meu Financeiro e ainda não tem grupo ganha um grupo próprio (titular)
create or replace function public.finance_bootstrap() returns jsonb
language plpgsql security definer set search_path='' as $$
declare h uuid;
begin
  if auth.uid() is null then raise exception 'Entre novamente.'; end if;
  if exists(select 1 from public.finance_members where user_id=auth.uid()) then return jsonb_build_object('ok',true,'created',false); end if;
  if not central.has_access('meu-financeiro') then
    raise exception 'Sua conta ainda não tem o Meu Financeiro. Use o link de convite que recebeu ou fale com o suporte.';
  end if;
  insert into public.finance_households(name,owner_id) values('Meu Financeiro',auth.uid()) returning id into h;
  insert into public.finance_members(user_id,access_level,household_id) values(auth.uid(),'master',h);
  perform private.seed_finance_household(h);
  insert into public.profiles(id,full_name) select auth.uid(), '' where not exists(select 1 from public.profiles where id=auth.uid());
  return jsonb_build_object('ok',true,'created',true);
end $$;

revoke all on function public.finance_sharing_list(), public.finance_invite_create(text), public.finance_invite_accept(text),
  public.finance_member_set_access(uuid,text), public.finance_member_remove(uuid), public.finance_invite_revoke(uuid), public.finance_bootstrap() from public, anon;
grant execute on function public.finance_sharing_list(), public.finance_invite_create(text), public.finance_invite_accept(text),
  public.finance_member_set_access(uuid,text), public.finance_member_remove(uuid), public.finance_invite_revoke(uuid), public.finance_bootstrap() to authenticated;
revoke all on function public.finance_invite_info(text) from public;
grant execute on function public.finance_invite_info(text) to anon, authenticated;
