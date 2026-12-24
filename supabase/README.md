# Supabase — Amigo Oculto

## Aplicar o banco (uma única vez)

1. Abra o projeto `secret-santa-sp-project` no [Supabase Dashboard](https://supabase.com/dashboard).
2. Vá em **SQL Editor** → **New query**.
3. Cole o conteúdo de `migrations/001_init.sql` e clique em **Run**.

Pronto. O site passa a funcionar — não é preciso mais nada no painel.

## O que a migração cria

| Objeto | Para quê |
| --- | --- |
| `events` | Um evento de amigo oculto (nome, descrição, data, valor do presente, `drawn_at`). Guarda só o **hash SHA-256** do código de administrador — o código em si nunca fica no banco. |
| `participants` | Nome + WhatsApp de cada participante, `token` (UUID secreto do link de revelação) e `revealed_at` (quando a pessoa viu quem tirou). |
| `assignments` | Quem tirou quem (`giver_id` → `receiver_id`, ambos únicos). **Sem nenhuma política de leitura**: ninguém consegue ler essa tabela pelo cliente, nem o organizador. |
| RPC `create_event` | Cria o evento e guarda o hash do código de administrador. |
| RPC `add_participant` / `remove_participant` | Só com o código de administrador correto; remover só funciona antes do sorteio. |
| RPC `save_assignments` | Salva o sorteio validado no servidor (cobertura total, ninguém tira a si mesmo) e marca `drawn_at`. Permite re-sortear. |
| RPC `reveal_assignment` | Dada a `token` do link, devolve só o nome da pessoa sorteada por **aquela** pessoa e marca `revealed_at`. |

## Chaves

- O frontend usa **só** a chave **publishable / anon** (`VITE_SUPABASE_ANON_KEY`).
  Ela é feita para o navegador: o Row Level Security + as RPCs `SECURITY DEFINER`
  são o que protegem os dados, não o segredo da chave.
- A chave **service_role nunca é usada** por este app. Não a coloque no
  frontend, não a commite no repositório e não a compartilhe.
- Se trocar de projeto, basta atualizar `VITE_SUPABASE_URL` e
  `VITE_SUPABASE_ANON_KEY` (ver `.env.example`) e rodar a migração no novo projeto.

## Migrações depois da inicial

- `migrations/002_admin.sql` — área do administrador (`#/admin`): código mestre
  (só o hash SHA-256 fica no banco), RPCs `admin_list_events` e
  `admin_delete_event`. Apagar um evento apaga participantes e sorteio.
- `migrations/003_sem_duplicados.sql` — **ainda não aplicada**: bloqueia
  cadastrar a mesma pessoa duas vezes no mesmo evento. Rode só quando quiser
  ativar essa proteção.
- `migrations/004_admin_participants.sql` — o administrador passa a ver as
  pessoas de cada evento e os links secretos delas, para reenviar. A função
  `admin_list_participants` **não** devolve quem cada pessoa tirou.

Cada uma é aplicada do mesmo jeito: SQL Editor → New query → colar → Run.
Elas só adicionam funções e não apagam nenhum dado.

## Re-sortear

Chamar `save_assignments` de novo apaga as atribuições antigas e grava as
novas. Os links de revelação continuam os mesmos (o `token` não muda), mas
passam a mostrar o novo resultado.
