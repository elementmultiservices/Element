-- Element — staff corrections of intake forms. An administrator may fix the
-- answers of a submitted form (a typo in a name, a wrong SSN, a missing
-- dependent...). The signatures, the face photo and the documents are never
-- touched: only `data` and the columns derived from it.
--
-- Every correction keeps the answers as they were before it in
-- intake_corrections (who, when, why, which fields changed), so the original
-- signed version can always be recovered. The change is applied by the server
-- (service role) through admin_correct_intake(), which compares the version
-- number so two administrators cannot overwrite each other's correction.

alter table public.intake_submissions
  add column if not exists correction_count integer not null default 0 check (correction_count >= 0),
  add column if not exists corrected_by uuid references public.profiles (id) on delete set null,
  add column if not exists corrected_at timestamptz;

create table if not exists public.intake_corrections (
  id               uuid primary key default gen_random_uuid(),
  submission_id    uuid not null references public.intake_submissions (id) on delete cascade,
  version          integer not null check (version >= 1),
  previous_data    jsonb not null,
  changed_fields   text[] not null default '{}',
  note             text check (note is null or char_length(note) <= 500),
  corrected_by     uuid references public.profiles (id) on delete set null,
  created_at       timestamptz not null default now(),
  unique (submission_id, version)
);

create index if not exists intake_corrections_submission_idx on public.intake_corrections (submission_id, version desc);

alter table public.intake_corrections enable row level security;
revoke all on public.intake_corrections from anon, authenticated;
grant select on public.intake_corrections to authenticated;

drop policy if exists intake_corrections_select_admin on public.intake_corrections;
create policy intake_corrections_select_admin on public.intake_corrections
  for select to authenticated
  using ((select public.is_admin()));

-- Applies one correction atomically. Returns the new version, or null when the
-- form does not exist or someone corrected it in the meantime.
create or replace function public.admin_correct_intake(
  p_id uuid,
  p_version integer,
  p_data jsonb,
  p_taxpayer_name text,
  p_filing_status text,
  p_tax_year smallint,
  p_contact_email text,
  p_changed_fields text[],
  p_note text,
  p_actor uuid
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_previous jsonb;
begin
  select s.data into v_previous
  from public.intake_submissions s
  where s.id = p_id and s.correction_count = p_version
  for update;
  if not found then
    return null;
  end if;

  insert into public.intake_corrections (submission_id, version, previous_data, changed_fields, note, corrected_by)
  values (p_id, p_version + 1, v_previous, coalesce(p_changed_fields, '{}'), nullif(trim(p_note), ''), p_actor);

  update public.intake_submissions
  set data = p_data,
      taxpayer_name = p_taxpayer_name,
      filing_status = p_filing_status,
      tax_year = p_tax_year,
      contact_email = p_contact_email,
      correction_count = p_version + 1,
      corrected_by = p_actor,
      corrected_at = now()
  where id = p_id;

  return p_version + 1;
end;
$$;

revoke all on function public.admin_correct_intake(uuid, integer, jsonb, text, text, smallint, text, text[], text, uuid) from public, anon, authenticated;
grant execute on function public.admin_correct_intake(uuid, integer, jsonb, text, text, smallint, text, text[], text, uuid) to service_role;
