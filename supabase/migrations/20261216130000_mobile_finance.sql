-- Requires the initial sync migration. Separate stream for older task clients.
begin;
create table public.aos_finance (
    user_id uuid not null references auth.users(id) on delete cascade,
    entity_kind text not null check (entity_kind in ('expense', 'bank')),
    entity_id text not null check (entity_id ~ '^[a-zA-Z0-9_-]{1,80}$'),
    payload jsonb not null check (jsonb_typeof(payload) = 'object'
        and octet_length(payload::text) <= 65536),
    row_version bigint not null check (row_version > 0),
    change_seq bigint not null unique,
    updated_at timestamptz not null,
    is_deleted boolean not null default false,
    primary key (user_id, entity_kind, entity_id)
);
create index aos_finance_user_changes on public.aos_finance(user_id, change_seq);
alter table public.aos_finance enable row level security;
create policy aos_finance_read_own on public.aos_finance for select to authenticated
    using ((select auth.uid()) = user_id);
revoke all on table public.aos_finance from public, anon, authenticated;
grant select on table public.aos_finance to authenticated;

create function public.aos_apply_finance(
    p_entity_kind text,
    p_entity_id text,
    p_payload jsonb,
    p_expected_version bigint,
    p_operation_id uuid,
    p_is_deleted boolean default false
) returns jsonb
language plpgsql security definer set search_path = ''
as $function$
declare
    actor uuid := auth.uid();
    original_request jsonb;
    previous_receipt aos_private.operation_receipts%rowtype;
    current_record public.aos_finance%rowtype;
    saved_record public.aos_finance%rowtype;
    record_exists boolean;
    clean_payload jsonb;
begin
    if actor is null then
        raise exception using errcode = '42501', message = 'Sign in required';
    end if;
    if p_entity_kind is null or p_entity_kind not in ('expense', 'bank')
        or p_entity_id is null or p_entity_id !~ '^[a-zA-Z0-9_-]{1,80}$'
        or p_operation_id is null or p_expected_version is null or p_expected_version < 0
        or p_is_deleted is null or jsonb_typeof(p_payload) is distinct from 'object'
        or octet_length(p_payload::text) > 65536 then
        raise exception using errcode = '22023', message = 'Invalid sync operation';
    end if;
    if not p_is_deleted then
        if p_entity_kind = 'bank' then
            if p_entity_id <> 'ziraat' or p_payload - 'balance' - 'debt' <> '{}'::jsonb
                or not (p_payload ? 'balance' or p_payload ? 'debt')
                or (p_payload ? 'balance' and (jsonb_typeof(p_payload->'balance') <> 'number'
                    or p_payload->>'balance' !~ '^-?[0-9]{1,12}$'))
                or (p_payload ? 'debt' and (jsonb_typeof(p_payload->'debt') <> 'number'
                    or p_payload->>'debt' !~ '^[0-9]{1,12}$')) then
                raise exception using errcode = '22023', message = 'Invalid bank summary';
            end if;
        elsif p_payload - 'title' - 'bank' - 'cents' - 'date' - 'time' <> '{}'::jsonb
            or jsonb_typeof(p_payload->'title') is distinct from 'string'
            or length(btrim(p_payload->>'title')) not between 1 and 90
            or coalesce(p_payload->>'bank','') not in ('Yapı Kredi','Diğer')
            or jsonb_typeof(p_payload->'cents') is distinct from 'number'
            or p_payload->>'cents' !~ '^[1-9][0-9]{0,11}$'
            or coalesce(p_payload->>'date','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
            or (p_payload->>'date')::date is null
            or coalesce(p_payload->>'time','') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then
            raise exception using errcode = '22023', message = 'Invalid expense';
        end if;
    end if;

    -- Serialize writes per user until transaction COMMIT, including sequence
    -- allocation. This prevents out-of-order commits from losing delta updates.
    perform pg_advisory_xact_lock(hashtextextended(actor::text, 0));
    original_request := jsonb_build_object('kind', p_entity_kind, 'id', p_entity_id,
        'payload', p_payload, 'expected_version', p_expected_version, 'deleted', p_is_deleted);
    select * into previous_receipt from aos_private.operation_receipts
        where user_id = actor and operation_id = p_operation_id;
    if found then
        if previous_receipt.request is distinct from original_request then
            raise exception using errcode = '22023', message = 'Operation ID reused with different content';
        end if;
        return previous_receipt.result;
    end if;

    select * into current_record from public.aos_finance
        where user_id = actor and entity_kind = p_entity_kind and entity_id = p_entity_id;
    record_exists := found;
    if (not record_exists and p_expected_version <> 0)
        or (record_exists and current_record.row_version <> p_expected_version) then
        raise exception using errcode = '40001', message = 'SYNC_CONFLICT: refresh before saving';
    end if;
    if not record_exists and p_is_deleted then
        raise exception using errcode = '22023', message = 'Cannot delete a missing record';
    end if;
    clean_payload := case when p_is_deleted then '{}'::jsonb else p_payload end;
    if record_exists then
        update public.aos_finance set payload = clean_payload,
            row_version = current_record.row_version + 1,
            change_seq = nextval('aos_private.change_sequence'::regclass),
            updated_at = clock_timestamp(), is_deleted = p_is_deleted
            where user_id = actor and entity_kind = p_entity_kind and entity_id = p_entity_id
            returning * into saved_record;
    else
        insert into public.aos_finance(user_id, entity_kind, entity_id, payload,
            row_version, change_seq, updated_at, is_deleted)
            values (actor, p_entity_kind, p_entity_id, clean_payload, 1,
                nextval('aos_private.change_sequence'::regclass), clock_timestamp(), false)
            returning * into saved_record;
    end if;
    insert into aos_private.operation_receipts(user_id, operation_id, request, result)
        values (actor, p_operation_id, original_request, to_jsonb(saved_record));
    return to_jsonb(saved_record);
end;
$function$;
revoke all on function public.aos_apply_finance(text, text, jsonb, bigint, uuid, boolean)
    from public, anon, authenticated;
grant execute on function public.aos_apply_finance(text, text, jsonb, bigint, uuid, boolean)
    to authenticated;

notify pgrst, 'reload schema';
commit;
