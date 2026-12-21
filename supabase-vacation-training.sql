-- Add training without replacing other vacation rules or changing existing data.
-- Run after supabase-vacation-l4.sql.
begin;
do $migration$
declare
  definition text;
  previous_types constant text := $types$('WYPOCZYNKOWY','NA ŻĄDANIE','ZA SOBOTĘ','ZA WEEKEND','NADGODZINY','WCZEŚNIEJSZE WYJŚCIE','L4','INNY')$types$;
  updated_types constant text := $types$('WYPOCZYNKOWY','NA ŻĄDANIE','ZA SOBOTĘ','ZA WEEKEND','NADGODZINY','WCZEŚNIEJSZE WYJŚCIE','L4','INNY','SZKOLENIE')$types$;
begin
  if to_regprocedure('public.vacation_guard_request()') is null then
    raise exception 'Install vacation migrations first.';
  end if;
  definition := pg_get_functiondef('public.vacation_guard_request()'::regprocedure);
  if position('Only SATIS may manage L4' in definition) = 0 then
    raise exception 'Install supabase-vacation-l4.sql first.';
  end if;
  if position(updated_types in definition) > 0 then return; end if;
  if length(definition) - length(replace(definition, previous_types, '')) <> length(previous_types) then
    raise exception 'Unexpected vacation guard version; no changes made.';
  end if;
  execute replace(definition, previous_types, updated_types);
end;
$migration$;
notify pgrst, 'reload schema';
commit;
