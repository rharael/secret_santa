# Amigo Oculto 🎄 — Sorteio secreto

Site responsivo para organizar amigo oculto: crie o evento, cadastre as
pessoas com o WhatsApp, sorteie em segredo e envie a cada participante um
link único — só aquela pessoa vê quem ela tirou. Nem o organizador consegue
ver quem tirou quem.

**Stack:** Vite + React + TypeScript + CSS puro · Supabase (Postgres + RLS + RPCs) ·
roteamento por hash (`#/`), então funciona em qualquer hospedagem estática
(Vercel, Netlify, GitHub Pages) sem configuração de servidor.

## 1. Criar o banco no Supabase (uma única vez)

1. Abra o projeto `secret-santa-sp-project` no Supabase Dashboard.
2. **SQL Editor → New query**, cole o conteúdo de
   `supabase/migrations/001_init.sql` e clique em **Run**.

Detalhes do modelo e das permissões: ver `supabase/README.md`.

## 2. Rodar localmente

```bash
npm install
npm run dev
```

Abra o endereço mostrado (geralmente http://localhost:5173).

As variáveis `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY` já têm valores
padrão no código (projeto `secret-santa-sp-project`). Para usar outro
projeto, crie um `.env` a partir de `.env.example` com os valores dele.

## 3. Deploy na Vercel

1. Suba este repositório para o GitHub.
2. Na Vercel: **Add New → Project → importe o repositório**.
3. As variáveis de ambiente são opcionais (os padrões já apontam para o
   projeto Supabase); se quiser explicitar, defina:
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
4. Deploy. O `vercel.json` já configura o build Vite.

## Como usar

1. **Criar evento** — nome, descrição, data e valor sugerido do presente
   (padrão R$ 25). Na criação aparece o **código de organizador**: guarde-o,
   ele é a única chave para gerenciar o evento (também fica salvo no navegador).
   Dá para criar quantos eventos quiser.
2. **Cadastrar participantes** — nome + WhatsApp. Mínimo de 3 pessoas.
3. **Sortear** — o sorteio garante que ninguém tira a si mesmo e que todo
   mundo dá e recebe exatamente um presente. Dá para sortear de novo (com
   aviso: o resultado anterior é invalidado, os links passam a mostrar o novo).
4. **Enviar os links** — depois do sorteio, cada participante ganha um link
   único (`#/revelar/<token>`) e um botão **“Enviar no WhatsApp”**.

## WhatsApp — como funciona

Não há integração com a API do WhatsApp Business (ela é paga e exige
aprovação de empresa). O fluxo é manual, mas com um toque só:

- O botão verde abre o WhatsApp (`wa.me`) com a conversa da pessoa e a
  mensagem já escrita, com o link secreto dela.
- É o organizador quem toca em **Enviar** no WhatsApp.

## Privacidade / segurança

- O resultado do sorteio vive na tabela `assignments`, **sem nenhuma política
  de leitura** — ninguém consegue lê-la pelo cliente, nem o organizador.
- A página de revelação chama a RPC `reveal_assignment`, que devolve apenas
  o nome sorteado **daquela** pessoa (identificada pelo token do link).
- O painel do organizador mostra só quantas pessoas já abriram o link — nunca os pares.
- O código de organizador nunca é salvo em texto: o banco guarda só o hash SHA-256.
- O frontend usa **só** a chave publishable/anon do Supabase, feita para o
  navegador. **A service_role key nunca é usada** — não a coloque no frontend
  nem a commite no repositório.

## Scripts

| Comando | Para quê |
| --- | --- |
| `npm run dev` | Servidor de desenvolvimento |
| `npm run build` | Build de produção (TypeScript + Vite) |
| `npm run preview` | Servir o build localmente para testar |
