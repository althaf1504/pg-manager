-- Today's reminders: each tenant's message language, each PG's late fee and heads-up days, and the
-- day the owner last opened a reminder for a tenant (so the list doesn't nag the same person daily).
alter table tenants add column language text not null default 'en'
  check (language in ('en', 'hi', 'te', 'ta', 'kn'));
alter table tenants add column last_reminded_on date;
alter table pgs add column late_fee integer not null default 0 check (late_fee between 0 and 100000);
alter table pgs add column remind_days_before integer not null default 3 check (remind_days_before between 0 and 10);
