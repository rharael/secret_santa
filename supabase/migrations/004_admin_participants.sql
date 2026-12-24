-- Amigo Oculto — migração 004: administrador vê as pessoas e os links
-- Como aplicar: Supabase Dashboard > SQL Editor > colar este arquivo > Run.
-- Esta migração só ADICIONA uma função; não apaga nem altera nenhum dado.
-- Não é preciso rodar as migrações 001/002/003 de novo para esta funcionar
-- (a 002 já precisa estar aplicada, pois é ela que cria o código mestre).
--
-- Por que: na área do administrador (#/admin) só aparecia o evento, não as
-- pessoas dele. O administrador precisava reenviar um link e não tinha onde
-- copiar o link daquela pessoa.
--
-- O que a função devolve: nome, WhatsApp, token do link de revelação e se a
-- pessoa já viu quem tirou — para cada participante do evento. Ela NÃO
-- devolve quem a pessoa tirou: o resultado do sorteio continua guardado só
-- na tabela assignments, sem nenhuma leitura. O link em si é o mesmo de
-- antes: abrir o link só mostra o resultado daquela pessoa.

create or replace function public.admin_list_participants(
  p_event_id uuid,
  p_admin_code text
)
returns table (
  participant_id uuid,
  participant_name text,
  participant_whatsapp text,
  participant_token uuid,
  revealed_at timestamptz,
  created_at timestamptz
)
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  perform public._check_master_admin(p_admin_code);
  if not exists (select 1 from public.events where id = p_event_id) then
    raise exception 'Evento nao encontrado';
  end if;
  return query
  select
    p.id, p.name, p.whatsapp, p.token, p.revealed_at, p.created_at
  from public.participants p
  where p.event_id = p_event_id
  order by p.created_at asc;
end;
$$;

grant execute on function public.admin_list_participants(uuid, text) to anon, authenticated;
