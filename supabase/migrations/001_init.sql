-- Amigo Oculto — migração inicial (Postgres 15 / Supabase)
-- Como aplicar: Supabase Dashboard > SQL Editor > colar este arquivo > Run.
-- Não é preciso (nem recomendado) usar a service_role key no app:
-- o frontend usa só a chave publishable/anon e as funções RPC abaixo.
-- As atribuições (quem tirou quem) NUNCA são legíveis via SELECT:
-- a tabela assignments não tem nenhuma política de leitura.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------- eventos
create table if not exists public.events (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  description text,
  event_date date,
  gift_value numeric default 25,
  -- hash SHA-256 (hex) do código de administrador; o código em si nunca é salvo
  admin_token_hash text not null,
  drawn_at timestamptz,
  created_at timestamptz not null default now()
);

-- ----------------------------------------------------------- participantes
create table if not exists public.participants (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events (id) on delete cascade,
  name text not null,
  whatsapp text,
  -- token secreto do link de revelação: #/revelar/<token>
  token uuid not null default gen_random_uuid() unique,
  revealed_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists participants_event_id_idx on public.participants (event_id);

-- ------------------------------------------------------------ atribuições
-- giver_id e receiver_id únicos: cada participante dá e recebe exatamente 1 vez.
create table if not exists public.assignments (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events (id) on delete cascade,
  giver_id uuid not null references public.participants (id) on delete cascade unique,
  receiver_id uuid not null references public.participants (id) on delete cascade unique,
  created_at timestamptz not null default now()
);
create index if not exists assignments_event_id_idx on public.assignments (event_id);

-- ------------------------------------------------------------------- RLS
alter table public.events enable row level security;
alter table public.participants enable row level security;
alter table public.assignments enable row level security;

-- Leitura pública de eventos e participantes: necessária para o painel do
-- organizador e para a página de revelação. Os links de revelação são
-- UUIDs impossíveis de adivinhar; mesmo assim, quem tirou quem NÃO está
-- nestas tabelas — está em assignments, sem nenhuma política (acesso negado).
drop policy if exists "Leitura publica de eventos" on public.events;
create policy "Leitura publica de eventos" on public.events
  for select to anon, authenticated using (true);

drop policy if exists "Leitura publica de participantes" on public.participants;
create policy "Leitura publica de participantes" on public.participants
  for select to anon, authenticated using (true);

-- Sem políticas de INSERT/UPDATE/DELETE em events/participants/assignments:
-- toda escrita passa pelas funções SECURITY DEFINER abaixo, que verificam
-- o código de administrador (hash SHA-256) antes de escrever.

-- ------------------------------------------------- função auxiliar interna
create or replace function public._check_admin(p_event_id uuid, p_admin_token text)
returns void
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_hash text;
begin
  select admin_token_hash into v_hash from public.events where id = p_event_id;
  if v_hash is null then
    raise exception 'Evento nao encontrado';
  end if;
  if v_hash <> encode(extensions.digest(p_admin_token, 'sha256'), 'hex') then
    raise exception 'Codigo de administrador invalido';
  end if;
end;
$$;

-- ---------------------------------------------------------- criar evento
-- O frontend gera um código aleatório (crypto.randomUUID()) e o envia como
-- p_admin_code. O servidor guarda só o hash e devolve o código de volta
-- para o organizador guardar (ele é exibido uma única vez na tela).
create or replace function public.create_event(
  p_name text,
  p_description text,
  p_event_date date,
  p_gift_value numeric,
  p_admin_code text
)
returns table (event_id uuid, admin_token text)
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_event_id uuid;
begin
  if p_name is null or btrim(p_name) = '' then
    raise exception 'Nome do evento obrigatorio';
  end if;
  if p_admin_code is null or btrim(p_admin_code) = '' then
    raise exception 'Codigo de administrador obrigatorio';
  end if;
  insert into public.events (name, description, event_date, gift_value, admin_token_hash)
  values (
    btrim(p_name),
    nullif(btrim(coalesce(p_description, '')), ''),
    p_event_date,
    coalesce(p_gift_value, 25),
    encode(extensions.digest(p_admin_code, 'sha256'), 'hex')
  )
  returning id into v_event_id;
  return query select v_event_id, p_admin_code;
end;
$$;

-- ------------------------------------------------------ adicionar pessoa
create or replace function public.add_participant(
  p_event_id uuid,
  p_admin_token text,
  p_name text,
  p_whatsapp text
)
returns table (participant_id uuid, participant_name text, participant_whatsapp text, participant_token uuid)
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_id uuid;
  v_token uuid;
begin
  perform public._check_admin(p_event_id, p_admin_token);
  if exists (select 1 from public.events where id = p_event_id and drawn_at is not null) then
    raise exception 'Evento ja sorteado. Re-sorteie para alterar participantes.';
  end if;
  if p_name is null or btrim(p_name) = '' then
    raise exception 'Nome do participante obrigatorio';
  end if;
  insert into public.participants (event_id, name, whatsapp)
  values (p_event_id, btrim(p_name), nullif(btrim(coalesce(p_whatsapp, '')), ''))
  returning id, token into v_id, v_token;
  return query select v_id, btrim(p_name), nullif(btrim(coalesce(p_whatsapp, '')), ''), v_token;
end;
$$;

-- ------------------------------------------------------- remover pessoa
create or replace function public.remove_participant(
  p_event_id uuid,
  p_admin_token text,
  p_participant_id uuid
)
returns void
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  perform public._check_admin(p_event_id, p_admin_token);
  if exists (select 1 from public.events where id = p_event_id and drawn_at is not null) then
    raise exception 'Evento ja sorteado. Re-sorteie para alterar participantes.';
  end if;
  delete from public.participants where id = p_participant_id and event_id = p_event_id;
end;
$$;

-- ---------------------------------------------------------- salvar sorteio
-- p_pairs: [{ "giver_id": "<uuid>", "receiver_id": "<uuid>" }, ...]
-- Valida: cobertura total (cada participante dá e recebe exatamente 1 vez),
-- ninguém tira a si mesmo, e todos os ids pertencem ao evento.
-- Permite re-sorteio: apaga as atribuições antigas (os links antigos
-- passam a apontar para o novo resultado) e atualiza drawn_at.
create or replace function public.save_assignments(
  p_event_id uuid,
  p_admin_token text,
  p_pairs jsonb
)
returns void
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_pcount int;
  v_count int;
begin
  perform public._check_admin(p_event_id, p_admin_token);

  select count(*) into v_pcount from public.participants where event_id = p_event_id;
  if v_pcount < 3 then
    raise exception 'Sao necessarios ao menos 3 participantes para sortear';
  end if;

  if p_pairs is null or jsonb_typeof(p_pairs) <> 'array' then
    raise exception 'Pares de sorteio invalidos';
  end if;
  v_count := jsonb_array_length(p_pairs);
  if v_count <> v_pcount then
    raise exception 'O sorteio deve cobrir todos os participantes';
  end if;

  if exists (
    select 1 from jsonb_array_elements(p_pairs) e
    where (e.value ->> 'giver_id')::uuid = (e.value ->> 'receiver_id')::uuid
  ) then
    raise exception 'Ninguem pode tirar a si mesmo';
  end if;

  if (select count(distinct e.value ->> 'giver_id') from jsonb_array_elements(p_pairs) e) <> v_count then
    raise exception 'Cada participante deve dar exatamente um presente';
  end if;
  if (select count(distinct e.value ->> 'receiver_id') from jsonb_array_elements(p_pairs) e) <> v_count then
    raise exception 'Cada participante deve receber exatamente um presente';
  end if;

  if exists (
    select 1 from jsonb_array_elements(p_pairs) e
    where not exists (
      select 1 from public.participants p
      where p.id = (e.value ->> 'giver_id')::uuid and p.event_id = p_event_id
    )
  ) then
    raise exception 'Participante (giver) invalido no sorteio';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_pairs) e
    where not exists (
      select 1 from public.participants p
      where p.id = (e.value ->> 'receiver_id')::uuid and p.event_id = p_event_id
    )
  ) then
    raise exception 'Participante (receiver) invalido no sorteio';
  end if;

  delete from public.assignments where event_id = p_event_id;
  insert into public.assignments (event_id, giver_id, receiver_id)
  select
    p_event_id,
    (e.value ->> 'giver_id')::uuid,
    (e.value ->> 'receiver_id')::uuid
  from jsonb_array_elements(p_pairs) e;

  update public.events set drawn_at = now() where id = p_event_id;
end;
$$;

-- -------------------------------------------------------- revelar sorteio
-- Chamado pela página #/revelar/<token>. Devolve o nome de quem a pessoa
-- tirou e marca revealed_at (só na primeira revelação). Se o evento ainda
-- não foi sorteado, devolve a linha com receiver_name nulo e is_drawn=false.
-- Se o token não existir, não devolve nenhuma linha (link inválido).
create or replace function public.reveal_assignment(p_token uuid)
returns table (
  event_name text,
  event_date date,
  gift_value numeric,
  giver_name text,
  receiver_name text,
  is_drawn boolean
)
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_participant public.participants%rowtype;
  v_event public.events%rowtype;
  v_receiver_name text;
begin
  select * into v_participant from public.participants where token = p_token;
  if v_participant.id is null then
    return;
  end if;

  select * into v_event from public.events where id = v_participant.event_id;

  if v_event.drawn_at is null then
    return query select
      v_event.name, v_event.event_date, v_event.gift_value,
      v_participant.name, null::text, false;
    return;
  end if;

  select p.name into v_receiver_name
  from public.assignments a
  join public.participants p on p.id = a.receiver_id
  where a.event_id = v_event.id and a.giver_id = v_participant.id;

  if v_participant.revealed_at is null then
    update public.participants set revealed_at = now() where id = v_participant.id;
  end if;

  return query select
    v_event.name, v_event.event_date, v_event.gift_value,
    v_participant.name, v_receiver_name, true;
end;
$$;

-- ------------------------------------------------------------- permissões
-- A função auxiliar só pode ser chamada pelas outras funções (que rodam
-- como dono); não é exposta ao anon.
revoke execute on function public._check_admin(uuid, text) from anon, authenticated, public;
grant execute on function public.create_event(text, text, date, numeric, text) to anon, authenticated;
grant execute on function public.add_participant(uuid, text, text, text) to anon, authenticated;
grant execute on function public.remove_participant(uuid, text, uuid) to anon, authenticated;
grant execute on function public.save_assignments(uuid, text, jsonb) to anon, authenticated;
grant execute on function public.reveal_assignment(uuid) to anon, authenticated;
