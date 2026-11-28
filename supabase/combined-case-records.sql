-- Upgrade an existing project to combined case, sanction, and remarks records.
-- Run once in the Supabase SQL editor.

begin;

alter table public.students drop constraint if exists students_status_check;

update public.students
set status = case status
    when 'routine' then 'cleared'
    when 'closed' then 'cleared'
    when 'monitoring' then 'for_counseling'
    when 'critical' then 'for_counseling'
    when 'referred' then 'for_recommendation'
    else status
end;

alter table public.students
    alter column status set default 'cleared',
    add constraint students_status_check
        check (status in ('under_assessment', 'for_counseling', 'cleared', 'for_recommendation'));

update public.status_events
set from_status = case from_status
        when 'routine' then 'cleared'
        when 'closed' then 'cleared'
        when 'monitoring' then 'for_counseling'
        when 'critical' then 'for_counseling'
        when 'referred' then 'for_recommendation'
        else from_status
    end,
    to_status = case to_status
        when 'routine' then 'cleared'
        when 'closed' then 'cleared'
        when 'monitoring' then 'for_counseling'
        when 'critical' then 'for_counseling'
        when 'referred' then 'for_recommendation'
        else to_status
    end;

alter table public.case_history
    add column if not exists violations text[],
    add column if not exists sanctions text[] not null default '{}',
    add column if not exists sanction_remarks text,
    add column if not exists sanction_progress text not null default 'pending',
    add column if not exists updated_at timestamptz not null default now();

-- Existing cases are older than the one-hour edit window. Remove that lock
-- before rewriting them into the combined case, sanction, and remarks shape.
drop trigger if exists case_history_edit_window on public.case_history;

update public.case_history
set violations = coalesce(violations, array['other']::text[]),
    sanctions = case
        when category = 'sanction' then array_remove(array[
            case when nullif(btrim(students_conference), '') is not null then 'student_conference' end,
            case when nullif(btrim(parental_conference), '') is not null then 'parent_conference' end
        ], null)
        else sanctions
    end,
    narrative = coalesce(nullif(btrim(narrative), ''), nullif(btrim(description), ''), title),
    sanction_remarks = coalesce(
        sanction_remarks,
        nullif(concat_ws(
            E'\n\n',
            case when nullif(btrim(students_conference), '') is not null
                then 'Student conference: ' || students_conference end,
            case when nullif(btrim(parental_conference), '') is not null
                then 'Parent conference: ' || parental_conference end
        ), '')
    ),
    updated_at = created_at;

alter table public.case_history
    alter column violations set not null,
    alter column narrative set not null,
    drop constraint if exists case_history_sanction_progress_check,
    add constraint case_history_sanction_progress_check
        check (sanction_progress in ('pending', 'ongoing', 'completed')),
    add constraint case_history_violations_check
        check (
            cardinality(violations) > 0
            and violations <@ array[
                'vape', 'cigarettes', 'alcohol', 'illegal_drugs', 'deadly_weapons',
                'bullying', 'cheating', 'physical_abuse', 'frequent_absences',
                'behavioral_concerns', 'other'
            ]::text[]
        ),
    add constraint case_history_sanctions_check
        check (
            sanctions <@ array[
                'student_conference', 'parent_conference', 'suspension_1_day',
                'suspension_2_days', 'suspension_3_days', 'suspension_4_days',
                'suspension_5_days', 'transfer_out', 'other'
            ]::text[]
        );

alter table public.case_history
    drop column if exists category,
    drop column if exists description,
    drop column if exists students_conference,
    drop column if exists parental_conference;

create or replace function public.touch_case_history()
returns trigger
language plpgsql
as $$
begin
    new.created_at := old.created_at;
    new.updated_at := now();
    return new;
end;
$$;

drop trigger if exists case_history_touch on public.case_history;
create trigger case_history_touch
    before update on public.case_history
    for each row execute function public.touch_case_history();

alter table public.alerts
    add column if not exists case_history_id uuid references public.case_history (id) on delete cascade;

-- Previous alerts were status-based and no longer match the conference-only rule.
delete from public.alerts;

alter table public.alerts alter column case_history_id set not null;
create unique index if not exists alerts_parent_conference_idx
    on public.alerts (case_history_id);

create or replace function public.log_student_status()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
    if tg_op = 'INSERT' or new.status is distinct from old.status then
        insert into public.status_events (student_id, from_status, to_status, description, changed_by)
        values (
            new.id,
            case when tg_op = 'UPDATE' then old.status else null end,
            new.status,
            nullif(btrim(new.status_note), ''),
            auth.uid()
        );
    end if;

    return null;
end;
$$;

create or replace function public.manage_parent_conference_alert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
    if 'parent_conference' = any(new.sanctions) then
        insert into public.alerts (student_id, case_history_id, message)
        values (new.student_id, new.id, 'Parent conference required: ' || new.title)
        on conflict (case_history_id) do nothing;
    elsif tg_op = 'UPDATE' then
        delete from public.alerts
        where case_history_id = new.id
          and acknowledged_at is null;
    end if;

    return null;
end;
$$;

drop trigger if exists case_history_parent_conference_alert on public.case_history;
create trigger case_history_parent_conference_alert
    after insert or update of title, sanctions on public.case_history
    for each row execute function public.manage_parent_conference_alert();

insert into public.alerts (student_id, case_history_id, message)
select student_id, id, 'Parent conference required: ' || title
from public.case_history
where 'parent_conference' = any(sanctions)
on conflict (case_history_id) do nothing;

create or replace function public.mark_new_case_for_assessment()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
    update public.students
    set status = 'under_assessment',
        status_note = 'New guidance case: ' || new.title
    where id = new.student_id
      and status = 'cleared';

    return null;
end;
$$;

drop trigger if exists case_history_mark_for_assessment on public.case_history;
create trigger case_history_mark_for_assessment
    after insert on public.case_history
    for each row execute function public.mark_new_case_for_assessment();

create or replace function public.protect_alert_row()
returns trigger
language plpgsql
as $$
begin
    if new.student_id is distinct from old.student_id
       or new.case_history_id is distinct from old.case_history_id
       or new.message is distinct from old.message
       or new.created_at is distinct from old.created_at then
        raise exception 'Only acknowledgement fields can change on an alert';
    end if;
    return new;
end;
$$;

commit;
