-- Apply after 20261216130000_mobile_finance.sql. Old clients keep their original feed.
begin;
create table public.aos_card_debts (
    user_id uuid not null references auth.users(id) on delete cascade,
    entity_kind text not null check (entity_kind in ('card_debt')),
    entity_id text not null check (entity_id ~ '^(world|combo)-[0-9]{4}-(0[1-9]|1[0-2])$'),
    payload jsonb not null check (jsonb_typeof(payload) = 'object'
        and octet_length(payload::text) <= 65536),
    row_version bigint not null check (row_version > 0),
    change_seq bigint not null unique,
    updated_at timestamptz not null,
    is_deleted boolean not null default false,
    primary key (user_id, entity_kind, entity_id)
);
create index aos_card_debts_user_changes on public.aos_card_debts(user_id, change_seq);
alter table public.aos_card_debts enable row level security;
create policy aos_card_debts_read_own on public.aos_card_debts for select to authenticated
    using ((select auth.uid()) = user_id);
revoke all on table public.aos_card_debts from public, anon, authenticated;
grant select on table public.aos_card_debts to authenticated;

create function public.aos_apply_card_debt(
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
    current_record public.aos_card_debts%rowtype;
    saved_record public.aos_card_debts%rowtype;
    record_exists boolean;
    clean_payload jsonb;
begin
    if actor is null then
        raise exception using errcode = '42501', message = 'Sign in required';
    end if;
    if p_entity_kind is null or p_entity_kind not in ('card_debt')
        or p_entity_id is null or p_entity_id !~ '^(world|combo)-[0-9]{4}-(0[1-9]|1[0-2])$'
        or p_operation_id is null or p_expected_version is null or p_expected_version < 0
        or p_is_deleted is null or jsonb_typeof(p_payload) is distinct from 'object'
        or octet_length(p_payload::text) > 65536 then
        raise exception using errcode = '22023', message = 'Invalid sync operation';
    end if;
    if not p_is_deleted and (
        p_payload - 'debt' <> '{}'::jsonb
        or jsonb_typeof(p_payload->'debt') is distinct from 'number'
        or p_payload->>'debt' !~ '^[0-9]{1,12}$') then
        raise exception using errcode = '22023', message = 'Invalid monthly debt';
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

    select * into current_record from public.aos_card_debts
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
        update public.aos_card_debts set payload = clean_payload,
            row_version = current_record.row_version + 1,
            change_seq = nextval('aos_private.change_sequence'::regclass),
            updated_at = clock_timestamp(), is_deleted = p_is_deleted
            where user_id = actor and entity_kind = p_entity_kind and entity_id = p_entity_id
            returning * into saved_record;
    else
        insert into public.aos_card_debts(user_id, entity_kind, entity_id, payload,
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
revoke all on function public.aos_apply_card_debt(text, text, jsonb, bigint, uuid, boolean)
    from public, anon, authenticated;
grant execute on function public.aos_apply_card_debt(text, text, jsonb, bigint, uuid, boolean)
    to authenticated;

-- Both tables allocate from the same transactional change stream.
create view public.aos_finance_feed with (security_invoker = true) as
    select * from public.aos_finance
    union all select * from public.aos_card_debts;
revoke all on public.aos_finance_feed from public, anon, authenticated;
grant select on public.aos_finance_feed to authenticated;

notify pgrst, 'reload schema';
commit;
