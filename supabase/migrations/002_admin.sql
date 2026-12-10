-- Amigo Oculto — migração 002: acesso administrativo (Postgres 15 / Supabase)
-- Como aplicar: Supabase Dashboard > SQL Editor > colar este arquivo > Run.
-- Depois de aplicar, rode a migração 001 novamente NÃO é necessário; esta
-- migração só ADICIONA funções e não apaga nem altera nenhum dado.
--
-- O que é: um código mestre de administrador que permite listar TODOS os
-- eventos e apagar qualquer um deles pelo site (página #/admin), sem precisar
-- entrar no banco de dados. Serve, por exemplo, para apagar um evento de
-- teste cujo código de organizador foi perdido.
--
-- Segurança: o código em si NÃO está neste arquivo — só o hash SHA-256 dele
-- (abaixo). O código foi entregue ao dono do projeto e deve ser guardado em
-- lugar seguro. Quem não souber o código não consegue listar nem apagar nada:
-- as funções verificam o hash antes de devolver ou apagar qualquer dado, e o
-- resultado do sorteio (tabela assignments) continua sem nenhuma leitura.
-- Para trocar o código, gere um novo, calcule o SHA-256 e atualize o hash
-- na função _check_master_admin abaixo.

create extension if not exists pgcrypto;

-- ------------------------------------------- função auxiliar interna (mestre)
create or replace function public._check_master_admin(p_admin_code text)
returns void
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  if p_admin_code is null or btrim(p_admin_code) = '' then
    raise exception 'Codigo de administrador obrigatorio';
  end if;
  -- Hash SHA-256 (hex) do código mestre. O código em si nunca é salvo.
  if encode(extensions.digest(btrim(p_admin_code), 'sha256'), 'hex')
     <> 'd3c146986e6716e9259ba8e0a5f44b645843beae002ff06adb71c0e5f49b88ae' then
    raise exception 'Codigo de administrador invalido';
  end if;
end;
$$;

-- ------------------------------------------------- listar todos os eventos
-- Devolve todos os eventos com a quantidade de participantes e se já foi
-- sorteado. NÃO devolve quem tirou quem (isso nunca sai do banco).
create or replace function public.admin_list_events(p_admin_code text)
returns table (
  event_id uuid,
  event_name text,
  event_date date,
  gift_value numeric,
  drawn_at timestamptz,
  created_at timestamptz,
  participant_count bigint
)
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  perform public._check_master_admin(p_admin_code);
  return query
  select
    e.id, e.name, e.event_date, e.gift_value, e.drawn_at, e.created_at,
    count(p.id)
  from public.events e
  left join public.participants p on p.event_id = e.id
  group by e.id
  order by e.created_at desc;
end;
$$;

-- --------------------------------------------------------- apagar um evento
-- Apaga o evento e, em cascata, seus participantes e atribuições.
create or replace function public.admin_delete_event(p_event_id uuid, p_admin_code text)
returns void
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  perform public._check_master_admin(p_admin_code);
  if not exists (select 1 from public.events where id = p_event_id) then
    raise exception 'Evento nao encontrado';
  end if;
  delete from public.events where id = p_event_id;
end;
$$;

-- ------------------------------------------------------------- permissões
-- A função auxiliar só pode ser chamada pelas outras funções (que rodam
-- como dono); não é exposta ao anon.
revoke execute on function public._check_master_admin(text) from anon, authenticated, public;
grant execute on function public.admin_list_events(text) to anon, authenticated;
grant execute on function public.admin_delete_event(uuid, text) to anon, authenticated;
