-- Tenant portal: the tenant's private link (/pay/<token>) now also shows their payment history,
-- their stay details and, once they move out, their deposit settlement.
-- Still token-checked and read-only: a tenant sees only their own rows, never another tenant's.
-- Keys from 0002 are kept, so the page and this function can be deployed in either order.

create or replace function get_pay_info(p_token text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'name', t.name, 'pg_name', p.name, 'upi_id', p.upi_id, 'due_day', p.due_day,
    'room', r.name, 'bed', b.label,
    'join', t.join_date, 'leave', t.leave_date, 'plan', t.plan, 'rent', t.rent, 'rate', t.rate, 'deposit', t.deposit,
    'payments', coalesce((select jsonb_agg(jsonb_build_object('month', y.month, 'amount', y.amount, 'method', y.method, 'paid_on', y.paid_on)
                          order by y.paid_on desc, y.created_at desc) from payments y where y.tenant_id = t.id), '[]'),
    'pending', coalesce((select jsonb_agg(jsonb_build_object('month', c.month, 'amount', c.amount, 'utr', c.utr) order by c.created_at)
                         from payment_claims c where c.tenant_id = t.id and c.status = 'pending'), '[]'),
    'rejected', coalesce((select jsonb_agg(jsonb_build_object('month', c.month, 'amount', c.amount, 'utr', c.utr) order by c.created_at desc)
                          from payment_claims c where c.tenant_id = t.id and c.status = 'rejected' and c.decided_at > now() - interval '30 days'), '[]'),
    'settlement', (select jsonb_build_object('leave', s.leave_date, 'deposit', s.deposit, 'rent_charged', s.rent_charged, 'rent_paid', s.rent_paid,
                     'waived', s.waived, 'deductions', s.deductions, 'note', s.deduction_note, 'refund', s.refund,
                     'refund_method', s.refund_method, 'refunded_on', s.refunded_on)
                   from settlements s where s.tenant_id = t.id))
  from tenants t join pgs p on p.id = t.pg_id
  left join beds b on b.id = t.bed_id left join rooms r on r.id = b.room_id
  where p_token is not null and t.pay_token = p_token
    and (t.leave_date is null or t.leave_date > current_date - 60)
$$;

revoke all on function get_pay_info(text) from public;
grant execute on function get_pay_info(text) to anon, authenticated;
