-- Sonhos → planos → ações → revisão semanal.
-- Um sonho é o porquê; o plano é a meta financeira (tabela goals, já existente); as ações são o que se faz,
-- financeiras (guardar X por mês) ou não (tirar o visto). A revisão semanal é o ritual que mantém vivo.

create table dreams (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  entity_id uuid not null references entities(id) on delete cascade,
  name text not null,
  why text,                                   -- o porquê, em uma ou duas frases
  icon text not null default '🌟',
  image_url text,
  role text,                                  -- papel da vida: marido, pai, empresário, igreja, saúde…
  horizon text not null default '1ano' check (horizon in ('curto','1ano','3anos','longo')),
  status text not null default 'sonhando' check (status in ('sonhando','planejando','andamento','realizado','pausado')),
  rank int not null default 0,
  target_date date,                           -- quando quer realizar (opcional)
  realized_at date,
  notes text,
  created_at timestamptz not null default now()
);
create index on dreams(entity_id, status, rank);

alter table goals add column dream_id uuid references dreams(id) on delete set null;
alter table wishes add column dream_id uuid references dreams(id) on delete set null;
create index on goals(dream_id);

-- Aportes diretos na meta ("+ Guardar valor" e divisões), com data, para medir o ritmo do mês
create table goal_contributions (
  id uuid primary key default gen_random_uuid(),
  goal_id uuid not null references goals(id) on delete cascade,
  amount_cents bigint not null,               -- negativo = retirada
  occurred_at timestamptz not null default now(),
  source text not null default 'manual' check (source in ('manual','divisao','acao')),
  ref_id uuid,
  note text
);
create index on goal_contributions(goal_id, occurred_at);

create table dream_actions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  entity_id uuid not null references entities(id) on delete cascade,
  dream_id uuid not null references dreams(id) on delete cascade,
  title text not null,
  kind text not null default 'unica' check (kind in ('unica','recorrente')),
  owner text,                                 -- quem faz (membro da entidade)
  due_date date,                              -- única: prazo
  recurrence text check (recurrence in ('semanal','mensal')),  -- recorrente
  recur_day int,                              -- mensal: dia do mês (1-28); semanal: 0-6 (dom-sáb)
  amount_cents bigint,                        -- ação financeira: quanto por período
  goal_id uuid references goals(id) on delete set null,       -- ação financeira: em qual plano cai
  done_at timestamptz,                        -- única: concluída
  archived boolean not null default false,
  position int not null default 0,
  created_at timestamptz not null default now()
);
create index on dream_actions(dream_id, archived, position);

-- Conclusões das ações recorrentes, por período ('2026-11' ou '2026-W48')
create table dream_action_log (
  id uuid primary key default gen_random_uuid(),
  action_id uuid not null references dream_actions(id) on delete cascade,
  period text not null,
  done_at timestamptz not null default now(),
  auto boolean not null default false,
  amount_cents bigint,
  unique (action_id, period)
);

create table dream_reviews (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  entity_id uuid not null references entities(id) on delete cascade,
  week_start date not null,                   -- segunda-feira da semana revisada
  mood text check (mood in ('bem','ok','dificil')),
  notes text,
  summary text,                               -- resumo gerado (IA) ou calculado
  snapshot jsonb,                             -- números da semana, para histórico
  created_at timestamptz not null default now(),
  unique (entity_id, week_start)
);
