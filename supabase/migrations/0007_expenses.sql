-- Expenses, for the monthly profit view. Each row belongs to one PG; the owner manages them fully.
create table expenses (
  id uuid primary key default gen_random_uuid(),
  pg_id uuid not null references pgs(id) on delete cascade,
  spent_on date not null,
  category text not null check (category in ('electricity','water','internet','gas','groceries','salaries','maintenance','lease','taxes','other')),
  amount int not null check (amount between 1 and 10000000),
  note text check (note is null or char_length(note) <= 200),
  created_at timestamptz not null default now()
);
create index on expenses (pg_id, spent_on);

alter table expenses enable row level security;
revoke all on expenses from anon;
create policy own on expenses for all to authenticated using (owns_pg(pg_id)) with check (owns_pg(pg_id));
