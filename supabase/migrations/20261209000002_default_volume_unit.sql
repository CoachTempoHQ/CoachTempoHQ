-- Add optional per-program default run volume unit ('min' | 'mi') to team_settings

alter table if exists public.team_settings
  add column if not exists default_volume_unit text;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'team_settings_default_volume_unit_check'
  ) then
    alter table public.team_settings
      add constraint team_settings_default_volume_unit_check
      check (default_volume_unit is null or default_volume_unit in ('min', 'mi'));
  end if;
exception
  when undefined_table then
    null;
end $$;
