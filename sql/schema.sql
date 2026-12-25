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

create or replace function public.match_documents_v2(
  query_embedding vector(1024),
  match_count int default 5
)
returns table (id text, content text, type text, priority int, similarity float)
language sql stable
as $$
  select d.id, d.content, d.type, d.priority, 1 - (d.embedding <=> query_embedding) as similarity
  from public.documents_v2 d
  order by d.embedding <=> query_embedding
  limit match_count;
$$;
