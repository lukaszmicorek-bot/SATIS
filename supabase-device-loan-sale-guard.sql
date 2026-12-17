-- Uruchom raz w Supabase SQL Editor. Nie zmienia istniejacych rekordow.
begin;

create or replace function public.satis_device_loan_date(value text)
returns date language plpgsql immutable set search_path = pg_catalog as $$
begin
  value := btrim(value);
  if value ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then return value::date; end if;
  if value ~ '^[0-9]{1,2}\.[0-9]{1,2}\.[0-9]{4}$' then
    return make_date(split_part(value,'.',3)::int, split_part(value,'.',2)::int, split_part(value,'.',1)::int);
  end if;
  return null;
exception when invalid_datetime_format or datetime_field_overflow then return null;
end;
$$;

create or replace function public.satis_device_loan_serial(value text)
returns text language sql immutable set search_path = pg_catalog as $$
  select regexp_replace(regexp_replace(upper(replace(coalesce(value, ''), chr(160), '')), '[[:space:]-]+', '', 'g'), '^21(.+)$', '\1');
$$;

create or replace function public.satis_device_loan_name(value text)
returns text language sql immutable set search_path = pg_catalog as $$
  select lower(translate(normalize(btrim(regexp_replace(replace(coalesce(value,''),chr(160),' '),'[[:space:]]+',' ','g'))),
    'ĄĆĘŁŃÓŚŹŻ','ąćęłńóśźż'));
$$;

create or replace function public.satis_loan_equipment_serials(data jsonb)
returns text[] language sql immutable set search_path = pg_catalog as $$
  select array[
    public.satis_device_loan_serial(data #>> '{rightDevice,serial}'),
    public.satis_device_loan_serial(data #>> '{leftDevice,serial}'),
    public.satis_device_loan_serial(data->>'chargerSerial'),
    public.satis_device_loan_serial(data #>> '{fmSystem,serial}')
  ] || coalesce((
    select array_agg(public.satis_device_loan_serial(d.item->>'serial'))
    from jsonb_array_elements(case when jsonb_typeof(data->'devices') = 'array' then data->'devices' else '[]'::jsonb end) d(item)
    where (data->>'rightDevice' is null and lower(d.item->>'side') like '%praw%')
       or (data->>'leftDevice' is null and lower(d.item->>'side') like '%lew%')
  ), array[]::text[]);
$$;

-- Protect FM serials across workstations without replacing the existing contract guards.
create or replace function public.satis_check_fm_handover()
returns trigger language plpgsql security definer set search_path = pg_catalog as $$
declare
  new_fm text := public.satis_device_loan_serial(new.data #>> '{fmSystem,serial}');
  serials text[] := public.satis_loan_equipment_serials(new.data);
  new_started date := public.satis_device_loan_date(coalesce(nullif(new.data->>'periodFrom',''),new.data->>'date'));
  new_returned date := public.satis_device_loan_date(new.data->>'returnDate');
begin
  if new.data->'fmSystem' is not null and new.data->'fmSystem' <> 'null'::jsonb and (
    btrim(coalesce(new.data #>> '{fmSystem,model}',''))='' or new_fm in ('','BRAK','BRAKNUMERU','NIEDOTYCZY','NIEZNANY')
  ) then raise exception 'System FM wymaga modelu i numeru seryjnego.' using errcode = '23514';end if;
  if new_fm<>'' and (select count(*) from unnest(serials) as s(serial) where serial=new_fm)>1 then
    raise exception 'Ten sam numer seryjny wpisano w kilku pozycjach umowy.' using errcode = '23514';
  end if;
  if not exists (select 1 from unnest(serials) as s(serial) where serial not in ('','BRAK','BRAKNUMERU','NIEDOTYCZY','NIEZNANY')) then return new; end if;
  perform pg_advisory_xact_lock(731826, 1);
  if exists (
    select 1 from public.loan_contracts c
    cross join lateral (select public.satis_device_loan_serial(c.data #>> '{fmSystem,serial}') as fm,
      public.satis_device_loan_date(coalesce(nullif(c.data->>'periodFrom',''),c.data->>'date')) as started,
      public.satis_device_loan_date(c.data->>'returnDate') as returned) prior
    where c.id<>new.id and (
      (new_fm<>'' and new_fm=any(public.satis_loan_equipment_serials(c.data)))
      or (prior.fm not in ('','BRAK','BRAKNUMERU','NIEDOTYCZY','NIEZNANY') and prior.fm=any(serials))
    ) and (prior.returned<=new_started) is not true and (new_returned<=prior.started) is not true
  ) then raise exception 'Numer seryjny systemu FM ma już wypożyczenie w tym terminie. Sprawdź datę faktycznego zwrotu.' using errcode = '23514';end if;
  return new;
end;
$$;

create or replace function public.satis_check_device_loan_sale()
returns trigger language plpgsql security definer
set search_path = pg_catalog, public as $$
declare
  prior jsonb := '{}'::jsonb;
  sale_type text := upper(btrim(coalesce(new.data->>'type','')));
  invoice text := upper(btrim(coalesce(new.data->>'salesInvoice','')));
  pickup text := btrim(coalesce(new.data->>'pickupDate',''));
  buyer text := public.satis_device_loan_name(new.data->>'customerName');
  serial text := public.satis_device_loan_serial(new.data->>'serialNumber');
  prior_serial text := '';
  serial_changed boolean;
  sale_changed boolean;
  day date := (statement_timestamp() at time zone 'Europe/Warsaw')::date;
  active_count bigint;
  borrower text;
  original_on_loan boolean;
begin
  if new.id like 'demo-%' then return new; end if;
  if tg_op = 'UPDATE' then
    prior := old.data;
    prior_serial := public.satis_device_loan_serial(prior->>'serialNumber');
  end if;
  serial_changed := prior_serial <> '' and prior_serial <> serial;
  sale_changed := (sale_type = 'SPRZEDANY' or invoice <> '' or pickup <> '') and (
    tg_op = 'INSERT' or prior_serial <> serial
    or sale_type <> upper(btrim(coalesce(prior->>'type','')))
    or invoice <> upper(btrim(coalesce(prior->>'salesInvoice','')))
    or pickup <> btrim(coalesce(prior->>'pickupDate',''))
    or buyer <> public.satis_device_loan_name(prior->>'customerName')
  );
  if not (serial_changed or sale_changed) then return new; end if;

  -- The write API and the loan trigger share this lock across workstations.
  perform pg_advisory_xact_lock(731826, 1);
  with active as (
    select public.satis_device_loan_name(c.data->>'customer') as customer, public.satis_loan_equipment_serials(c.data) as serials
    from public.loan_contracts c
    cross join lateral (select
      public.satis_device_loan_date(coalesce(nullif(btrim(c.data->>'periodFrom'),''),c.data->>'date')) as started,
      public.satis_device_loan_date(c.data->>'returnDate') as returned) dates
    where (dates.started is null or dates.started <= day)
      and not (dates.returned is not null and dates.returned <= day and (dates.started is null or dates.returned >= dates.started))
  )
  select count(*) filter (where serial not in ('','BRAK','BRAKNUMERU','NIEDOTYCZY','NIEZNANY') and serial = any(a.serials)),
    min(a.customer) filter (where serial = any(a.serials)),
    coalesce(bool_or(prior_serial not in ('','BRAK','BRAKNUMERU','NIEDOTYCZY','NIEZNANY') and prior_serial = any(a.serials)),false)
  into active_count, borrower, original_on_loan
  from active a;
  if serial_changed and original_on_loan then
    raise exception 'Nie można zmienić numeru seryjnego wypożyczonego aparatu. Najpierw zapisz zwrot w umowie.' using errcode = '23514';
  end if;
  if sale_changed and active_count > 1 then
    raise exception 'Ten aparat ma kilka aktywnych umów. Wyjaśnij je przed zapisaniem sprzedaży.' using errcode = '23514';
  end if;
  if sale_changed and active_count = 1 and (buyer !~ '[^ ]+ [^ ]+' or buyer is distinct from borrower) then
    raise exception 'Sprzedaż i fakturę można zapisać tylko dla osoby z aktywnej umowy. Dla innego klienta najpierw zakończ wypożyczenie.' using errcode = '23514';
  end if;
  return new;
end;
$$;

revoke all on function public.satis_device_loan_date(text), public.satis_device_loan_serial(text),
  public.satis_device_loan_name(text), public.satis_loan_equipment_serials(jsonb), public.satis_check_fm_handover(),
  public.satis_check_device_loan_sale() from public, anon, authenticated;

drop trigger if exists satis_fm_loan_handover_guard on public.loan_contracts;
create trigger satis_fm_loan_handover_guard before insert or update on public.loan_contracts
for each row execute function public.satis_check_fm_handover();

drop trigger if exists satis_device_loan_sale_guard on public.device_records;
create trigger satis_device_loan_sale_guard before insert or update on public.device_records
for each row execute function public.satis_check_device_loan_sale();

commit;
