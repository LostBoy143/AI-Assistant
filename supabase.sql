create extension if not exists vector;

create table if not exists documents (
  id bigint generated always as identity primary key,
  knowledge_base text not null,
  file_name text not null,
  chunk_index int not null,
  content text not null,
  embedding vector(768) not null,
  created_at timestamp with time zone default now()
);

create index if not exists documents_embedding_idx
  on documents
  using ivfflat (embedding vector_cosine_ops)
  with (lists = 100);

create index if not exists documents_kb_idx on documents (knowledge_base);

create or replace function match_documents (
  query_embedding vector(768),
  filter_knowledge_base text,
  match_threshold float,
  match_count int
)
returns table (
  id bigint,
  knowledge_base text,
  file_name text,
  chunk_index int,
  content text,
  distance float
)
language sql stable
as $$
  select
    d.id,
    d.knowledge_base,
    d.file_name,
    d.chunk_index,
    d.content,
    1 - (d.embedding <=> query_embedding) as distance
  from documents d
  where d.knowledge_base = filter_knowledge_base
    and 1 - (d.embedding <=> query_embedding) > match_threshold
  order by d.embedding <=> query_embedding
  limit match_count;
$$;
