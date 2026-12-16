-- =====================================================================
-- BIMCORE — migração 054: orçamentos de serviços para clientes
-- 1) orc_base: os valores da cooperativa usados em todo orçamento
--    (produtividade por serviço, softwares, deslocamento, drone, topografia).
-- 2) orcamentos: cada orçamento feito para um cliente, com uma cópia dos
--    valores usados, para que mudar a base não mude orçamentos já feitos.
-- Só a coordenação vê e mexe.
-- =====================================================================

create table if not exists public.orc_base (
  id            int primary key default 1 check (id = 1),
  dados         jsonb not null default '{}'::jsonb,
  atualizado_em timestamptz not null default now(),
  atualizado_por uuid references public.perfis(id) on delete set null default auth.uid()
);
insert into public.orc_base (id) values (1) on conflict (id) do nothing;

create table if not exists public.orcamentos (
  id            uuid primary key default gen_random_uuid(),
  cliente       text not null check (char_length(cliente) between 2 and 150),
  local_obra    text,
  status        text not null default 'rascunho' check (status in ('rascunho', 'enviado', 'aceito', 'recusado')),
  dados         jsonb not null default '{}'::jsonb,
  total         numeric(14,2),
  criado_por    uuid references public.perfis(id) on delete set null default auth.uid(),
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

alter table public.orc_base enable row level security;
alter table public.orcamentos enable row level security;

drop policy if exists orcb_coord on public.orc_base;
create policy orcb_coord on public.orc_base for all to authenticated
  using (public.is_coordenacao()) with check (public.is_coordenacao());
drop policy if exists orc_coord on public.orcamentos;
create policy orc_coord on public.orcamentos for all to authenticated
  using (public.is_coordenacao()) with check (public.is_coordenacao());

grant select, insert, update, delete on public.orc_base to authenticated;
grant select, insert, update, delete on public.orcamentos to authenticated;
grant select, insert, update, delete on public.orc_base to service_role;
grant select, insert, update, delete on public.orcamentos to service_role;
