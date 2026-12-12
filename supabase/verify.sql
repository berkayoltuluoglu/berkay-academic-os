-- Read-only installation check; run after the migration as the SQL Editor user.
select public.aos_backend_version();

select relrowsecurity as rls_enabled
from pg_class where oid = 'public.aos_records'::regclass;

select
    has_table_privilege('authenticated', 'public.aos_records', 'SELECT') as signed_in_can_read,
    has_table_privilege('anon', 'public.aos_records', 'SELECT') as anonymous_can_read,
    has_table_privilege('authenticated', 'public.aos_records', 'INSERT') as direct_insert_allowed,
    has_table_privilege('authenticated', 'public.aos_records', 'UPDATE') as direct_update_allowed,
    has_table_privilege('authenticated', 'public.aos_records', 'DELETE') as direct_delete_allowed;

select policyname, roles, cmd from pg_policies
where schemaname = 'public' and tablename = 'aos_records';
