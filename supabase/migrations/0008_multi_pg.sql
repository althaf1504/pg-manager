-- One owner, several PGs. The schema has been per-PG from the start (pgs.owner_id, pg_id on every
-- table), so this only stops two PGs of one owner having the same name, which would make the
-- PG switcher ambiguous.
alter table pgs add constraint pgs_owner_name_unique unique (owner_id, name);
