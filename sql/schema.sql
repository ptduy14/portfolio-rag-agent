-- Knowledge store for the Ask Me agent: 1024-dim bge-m3 vectors + similarity search RPC. Safe to re-run.
create extension if not exists vector;

create table if not exists public.documents_v2 (
  id text primary key,
  content text not null,
  embedding vector(1024) not null,
  type text,
  "group" text,
  tags text[] default '{}',
  priority int default 2
);

alter table public.documents_v2 enable row level security;
revoke all on public.documents_v2 from anon, authenticated;

-- Finds the closest facts, then returns every fact of the best topics (a topic = one project, company or type),
-- plus what every answer can rely on: the profile facts, the project list and a summary of each project
-- (its facts tagged "description" or "tech").
-- followup_embedding: the previous question joined with the current one, so "it" still finds its project.
create or replace function public.search_knowledge(
  query_embedding vector(1024),
  followup_embedding vector(1024) default null,
  match_count int default 5,
  topic_count int default 2
)
returns table (id text, content text, topic text, role text, similarity float)
language sql stable
as $$
  with scored as (
    select d.id, d.content, coalesce(d."group", d.type) as topic,
      coalesce(d.type = 'project' and d.tags && array['description', 'tech'], false) as is_summary,
      1 - (d.embedding <=> query_embedding) as sim,
      row_number() over (order by d.embedding <=> query_embedding) as rank_now,
      row_number() over (order by d.embedding <=> followup_embedding) as rank_followup
    from public.documents_v2 d
    where d.type is distinct from 'profile'
  ),
  hits as (
    select s.*, case when followup_embedding is null then rank_now * 2
      else least(rank_now * 2, rank_followup * 2 + 1) end as pos
    from scored s
    order by pos
    limit match_count
  ),
  topics as (
    select h.topic, min(h.pos) as pos from hits h group by h.topic order by 2 limit topic_count
  )
  select * from (
    select d.id, d.content, 'profile'::text, 'core'::text, null::float
    from public.documents_v2 d where d.type = 'profile' order by d.priority, d.id
  ) core
  union all
  select 'project_list', 'The projects I can talk about: ' || string_agg(distinct d."group", ', ') || '.',
    'projects', 'core', null
  from public.documents_v2 d where d.type = 'project' having count(d."group") > 0
  union all
  select * from (
    select s.id, s.content, s.topic, 'summary', s.sim from scored s where s.is_summary order by s.topic, s.id
  ) summaries
  union all
  select * from (
    select s.id, s.content, s.topic, case when h.id is null then 'topic' else 'match' end, s.sim
    from scored s
    left join topics t on t.topic = s.topic
    left join hits h on h.id = s.id
    where not s.is_summary and (t.topic is not null or h.id is not null)
    order by coalesce(t.pos, 1000 + h.pos), s.id
  ) found;
$$;

-- Questions the agent could not fully answer, or that a visitor rated. Anonymous; Duy reviews and deletes them.
create table if not exists public.chat_questions (
  id uuid primary key,
  created_at timestamptz not null default now(),
  question text not null check (char_length(question) <= 500),
  context text check (char_length(context) <= 500), -- the previous question, for follow-ups
  answer text not null check (char_length(answer) <= 2000),
  result text not null default 'answered' check (result in ('answered', 'partial', 'missing')),
  rating text check (rating in ('up', 'down')),
  status text not null default 'new' check (status in ('new', 'done'))
);

create index if not exists chat_questions_status_idx on public.chat_questions (status, created_at desc);

-- Only the Worker's secret key may touch this table.
alter table public.chat_questions enable row level security;
revoke all on public.chat_questions from anon, authenticated;
grant select, insert, update, delete on public.chat_questions to service_role;
