-- PCPR Zywiec: baza osob dla SATIS i gabinetu; usuwanie tylko SATIS. Bez zmiany innych tabel.
-- Uruchomic jednorazowo w SQL Editor, po migracjach zabezpieczen SATIS.
begin;
create table if not exists public.mail_merge_people (
  id uuid primary key,
  data jsonb not null check (jsonb_typeof(data) = 'object' and octet_length(data::text) <= 16384),
  revision bigint not null default 1,
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  updated_by uuid not null
);
alter table public.mail_merge_people add column if not exists application_year integer
  check (application_year between 2025 and 9999);
-- Existing rows keep their creation year. Repeated PESELs in one year produce a warning, not a write failure.
create index if not exists mail_merge_people_year_pesel_idx on public.mail_merge_people
  ((coalesce(application_year, extract(year from (created_at at time zone 'Europe/Warsaw'))::integer)), (data->>'pesel'))
  where coalesce(data->>'pesel','') <> '';
drop index if exists public.mail_merge_people_pesel_idx;
create index if not exists mail_merge_people_updated_idx on public.mail_merge_people(updated_at desc,id);
create table if not exists public.mail_merge_write_requests (
  id uuid primary key,
  actor_id uuid not null,
  fingerprint text not null,
  result jsonb
);
create table if not exists public.mail_merge_access_log (
  id bigint generated always as identity primary key,
  person_id uuid not null,
  actor_id uuid not null,
  operation text not null check (operation in ('OPEN','SAVE','DELETE')),
  created_at timestamptz not null default clock_timestamp()
);
do $$ declare t text; begin
  foreach t in array array['mail_merge_people','mail_merge_write_requests','mail_merge_access_log'] loop
    execute format('alter table public.%I enable row level security',t);
    execute format('alter table public.%I force row level security',t);
    execute format('revoke all on public.%I from public, anon, authenticated',t);
  end loop;
end $$;

create or replace function public.satis_mail_merge_list(p_query text,p_offset integer,p_year integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare result jsonb; total bigint;
begin
  if auth.uid() is null or public.is_satis_app_user() is not true
    or not ((coalesce(lower(auth.jwt()->>'email')='satis@pracowniasluchu.pl',false) and public.is_satis_owner() is true)
      or coalesce(lower(auth.jwt()->>'email')='gabinet@pracowniasluchu.pl',false)) then
    raise exception 'Access denied' using errcode='42501';
  end if;
  if p_query is null or length(p_query)>160 or p_offset is null or p_offset<0 or p_offset>100000
    or (p_year is not null and p_year not between 2025 and 9999) then
    raise exception 'Invalid query' using errcode='22023';
  end if;
  select count(*) into total from public.mail_merge_people p
    where (p_year is null or coalesce(p.application_year, extract(year from (p.created_at at time zone 'Europe/Warsaw'))::integer)=p_year)
      and (p_query='' or position(lower(p_query) in lower(concat_ws(' ',p.data->>'firstName',p.data->>'middleName',p.data->>'surname',p.data->>'pesel',p.data->>'phone',p.data->>'applicationNumber',p.data->>'orderNumber',p.data->>'orderNumber2',p.data->>'city',p.data->>'subject',p.data->>'subject2'))) > 0);
  select coalesce(jsonb_agg(to_jsonb(s)),'[]') into result from (
    select p.id,p.revision,p.updated_at,right(p.data->>'pesel',4) as pesel_tail,
      coalesce(p.application_year, extract(year from (p.created_at at time zone 'Europe/Warsaw'))::integer) as application_year,
      coalesce(p.data->'submitted'='true'::jsonb,false) as submitted,
      case when p.data->'submitted'='true'::jsonb then p.data->>'submittedDate' end as submitted_date,
      jsonb_build_object('firstName',p.data->>'firstName','middleName',p.data->>'middleName','surname',p.data->>'surname',
        'phone',p.data->>'phone','city',p.data->>'city','degree',p.data->>'degree','applicationNumber',p.data->>'applicationNumber',
        'subject',p.data->>'subject','orderNumber',p.data->>'orderNumber',
        'subject2',p.data->>'subject2','orderNumber2',p.data->>'orderNumber2') as data
    from public.mail_merge_people p
    where (p_year is null or coalesce(p.application_year, extract(year from (p.created_at at time zone 'Europe/Warsaw'))::integer)=p_year)
      and (p_query='' or position(lower(p_query) in lower(concat_ws(' ',p.data->>'firstName',p.data->>'middleName',p.data->>'surname',p.data->>'pesel',p.data->>'phone',p.data->>'applicationNumber',p.data->>'orderNumber',p.data->>'orderNumber2',p.data->>'city',p.data->>'subject',p.data->>'subject2'))) > 0)
    order by p.updated_at desc,p.id limit 50 offset p_offset
  ) s;
  return jsonb_build_object('rows',result,'total',total,'schemaVersion',15);
end $$;

-- Keep the previous client callable during deployment.
create or replace function public.satis_mail_merge_list(p_query text default '',p_offset integer default 0)
returns jsonb language sql set search_path = '' as $$
  select public.satis_mail_merge_list(p_query,p_offset,null::integer);
$$;

create or replace function public.satis_mail_merge_detail(p_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare result jsonb;
begin
  if auth.uid() is null or public.is_satis_app_user() is not true
    or not ((coalesce(lower(auth.jwt()->>'email')='satis@pracowniasluchu.pl',false) and public.is_satis_owner() is true)
      or coalesce(lower(auth.jwt()->>'email')='gabinet@pracowniasluchu.pl',false)) then
    raise exception 'Access denied' using errcode='42501';
  end if;
  select jsonb_build_object('id',p.id,'revision',p.revision,'data',p.data,
    'application_year',coalesce(p.application_year, extract(year from (p.created_at at time zone 'Europe/Warsaw'))::integer))
    into result from public.mail_merge_people p where p.id=p_id;
  if result is null then raise exception 'Not found' using errcode='P0002'; end if;
  insert into public.mail_merge_access_log(person_id,actor_id,operation) values(p_id,auth.uid(),'OPEN');
  return result;
end $$;

create or replace function public.satis_mail_merge_write(p_request_id uuid,p_action text,p_id uuid,p_expected_revision bigint,p_data jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
<<merge_write>>
declare actor uuid:=auth.uid(); fp text; req public.mail_merge_write_requests%rowtype; person public.mail_merge_people%rowtype;
  result jsonb; pair record; digits text; checksum integer; i integer; weights integer[]:=array[1,3,7,9,1,3,7,9,1,3];
  yy integer; mm integer; dd integer; birth date; clean jsonb; amount numeric; cost numeric; nfz numeric; requested numeric;
  target_year integer; existing_year integer; duplicate_pesel boolean := false;
begin
  if actor is null or public.is_satis_app_user() is not true
    or not ((coalesce(lower(auth.jwt()->>'email')='satis@pracowniasluchu.pl',false) and public.is_satis_owner() is true)
      or coalesce(lower(auth.jwt()->>'email')='gabinet@pracowniasluchu.pl',false)) then
    raise exception 'Access denied' using errcode='42501';
  end if;
  if p_action='DELETE' and (public.is_satis_owner() is not true
    or coalesce(lower(auth.jwt()->>'email')='satis@pracowniasluchu.pl',false) is not true) then
    raise exception 'Delete requires SATIS owner' using errcode='42501';
  end if;
  if p_request_id is null or p_id is null or p_action is null or p_action not in ('SAVE','DELETE','SET_SUBMITTED')
    or jsonb_typeof(p_data) is distinct from 'object' or octet_length(p_data::text)>16384 then
    raise exception 'Invalid input' using errcode='22023';
  end if;
  fp:=encode(sha256(convert_to(jsonb_build_object('action',p_action,'id',p_id,'revision',p_expected_revision,'data',p_data)::text,'UTF8')),'hex');
  insert into public.mail_merge_write_requests(id,actor_id,fingerprint) values(p_request_id,actor,fp) on conflict do nothing;
  select * into strict req from public.mail_merge_write_requests where id=p_request_id for update;
  if req.actor_id is distinct from actor or req.fingerprint is distinct from fp then raise exception 'Request reused' using errcode='22023';end if;
  if req.result is not null then return req.result;end if;
  perform pg_advisory_xact_lock(hashtext('satis-mail-merge-'||p_id::text));
  select * into person from public.mail_merge_people where id=p_id for update;
  if (person.id is null and p_expected_revision is not null) or (person.id is not null and person.revision is distinct from p_expected_revision) then
    raise exception 'Revision conflict' using errcode='PT409';
  end if;
  if p_action='DELETE' then
    if p_data<>'{}'::jsonb or person.id is null then raise exception 'Invalid delete' using errcode='22023';end if;
    delete from public.mail_merge_people where id=p_id;
    result:=jsonb_build_object('id',p_id,'deleted',true);
  elsif p_action='SET_SUBMITTED' then
    if person.id is null or p_data - 'submitted' <> '{}'::jsonb
      or jsonb_typeof(p_data->'submitted') is distinct from 'boolean' then
      raise exception 'Invalid submission status' using errcode='22023';
    end if;
    update public.mail_merge_people
      set data=case
        when p_data->'submitted'='false'::jsonb then data-array['submitted','submittedDate']
        when data->'submitted'='true'::jsonb then data
        else data||jsonb_build_object('submitted',true,'submittedDate',(clock_timestamp() at time zone 'Europe/Warsaw')::date)
      end,
        revision=revision+1,updated_at=clock_timestamp(),updated_by=actor
      where id=p_id
      returning jsonb_build_object('id',id,'revision',revision,'submitted',p_data->'submitted','submitted_date',data->>'submittedDate') into result;
  else
    existing_year:=coalesce(person.application_year, extract(year from (person.created_at at time zone 'Europe/Warsaw'))::integer);
    if p_data ? 'applicationYear' then
      if jsonb_typeof(p_data->'applicationYear') is distinct from 'number' or (p_data->>'applicationYear') !~ '^[0-9]{4}$' then
        raise exception 'Invalid application year' using errcode='22023';end if;
      target_year:=(p_data->>'applicationYear')::integer;
      if target_year<2025 or (existing_year is not null and target_year<>existing_year) then
        raise exception 'Invalid application year' using errcode='22023';end if;
      p_data:=p_data-'applicationYear';
    end if;
    if p_data - array['gender','localityType','invalidityGroup','incapacity','personRole','firstName','middleName','surname','pesel','province','county','municipality','city','street','house','flat','postal','postOffice','phone','email','applicationNumber','degree','disabilityType','disabilityTypes','combinedDisability','disabilityCauseCount','certificateNumber','certificateValidity','certificateUntil','subject','orderNumber','subject2','orderNumber2','itemCount','cost','nfz','requested','monthlyIncome','householdSize','sameAddress','careHome','householdType','paymentMode','bankOwner','bankName','bankAccount','correspondenceStreet','correspondenceHouse','correspondenceFlat','correspondencePostal','correspondenceCity','correspondencePostOffice','correspondenceMunicipality','correspondenceCounty','correspondenceProvince','submissionChecklist'] <> '{}'::jsonb
      or length(btrim(coalesce(p_data->>'firstName',''))) not between 1 and 100
      or length(btrim(coalesce(p_data->>'surname',''))) not between 1 and 160
      or coalesce(p_data->>'personRole','') not in ('applicant','ward')
      or coalesce(p_data->>'itemCount','1') not in ('1','2')
      or coalesce(p_data->>'gender','') not in ('','male','female')
      or coalesce(p_data->>'localityType','') not in ('','city','village')
      or coalesce(p_data->>'invalidityGroup','') not in ('','I','II','III','none')
      or coalesce(p_data->>'incapacity','') not in ('','total-dependent','farm-allowance','total','partial','farm','none')
      or coalesce(p_data->>'degree','') not in ('','severe','moderate','mild','none')
      or coalesce(p_data->>'disabilityType','') not in ('','01-U','02-P','03-L','04-O','05-R','06-E','07-S','08-T','09-M','10-N','11-I','12-C')
      or coalesce(p_data->>'combinedDisability','') not in ('','yes','no')
      or coalesce(p_data->>'disabilityCauseCount','') not in ('','2','3')
      or coalesce(p_data->>'careHome','') not in ('','yes','no','unknown')
      or coalesce(p_data->>'householdType','') not in ('','individual','shared')
      or coalesce(p_data->>'paymentMode','') not in ('','transfer','cash','contractor')
      or coalesce(p_data->>'certificateValidity','') not in ('','indefinite','periodic') then
      raise exception 'Invalid fields' using errcode='22023';
    end if;
    clean:=case when person.data->'submitted'='true'::jsonb
      then jsonb_strip_nulls(jsonb_build_object('submitted',true,'submittedDate',person.data->'submittedDate'))
      else '{}'::jsonb end;
    if p_data ? 'disabilityTypes' then
      if jsonb_typeof(p_data->'disabilityTypes') is distinct from 'array' then
        raise exception 'Invalid disability list' using errcode='22023';
      end if;
      if jsonb_array_length(p_data->'disabilityTypes')>12 or exists (
        select 1 from jsonb_array_elements(p_data->'disabilityTypes') v
        where jsonb_typeof(v)<>'string' or (v#>>'{}') not in ('01-U','02-P','03-L','04-O','05-R','06-E','07-S','08-T','09-M','10-N','11-I','12-C')
      ) or (select count(*)<>count(distinct v) from jsonb_array_elements(p_data->'disabilityTypes') v) then
        raise exception 'Invalid disability codes' using errcode='22023';
      end if;
    end if;
    if p_data ? 'submissionChecklist' then
      if jsonb_typeof(p_data->'submissionChecklist') is distinct from 'object' then
        raise exception 'Invalid submission checklist' using errcode='22023';
      end if;
      if exists (
        select 1 from jsonb_each(p_data->'submissionChecklist') item
        where item.key not in ('referralValid','referralCallDone','hearingTestCurrent','nfzOrderAvailable','certificatePrinted')
          or item.value <> 'true'::jsonb
      ) then raise exception 'Invalid submission check' using errcode='22023';end if;
    elsif person.data ? 'submissionChecklist' then
      -- Older clients omit the field entirely; an empty object explicitly clears it.
      clean:=clean||jsonb_build_object('submissionChecklist',person.data->'submissionChecklist');
    end if;
    if not (p_data ? 'incapacity') and person.data ? 'incapacity' then
      clean:=clean||jsonb_build_object('incapacity',person.data->'incapacity');
    end if;
    for pair in select * from jsonb_each(p_data) loop
      if pair.key='disabilityTypes' then
        clean:=clean||jsonb_build_object(pair.key,pair.value);
      elsif pair.key='submissionChecklist' then
        if pair.value<>'{}'::jsonb then clean:=clean||jsonb_build_object(pair.key,pair.value);end if;
      elsif pair.key='sameAddress' then
        if jsonb_typeof(pair.value)<>'boolean' then raise exception 'Invalid checkbox' using errcode='22023';end if;
        clean:=clean||jsonb_build_object(pair.key,pair.value);
      else
        if jsonb_typeof(pair.value)<>'string' or length(pair.value#>>'{}') > (case when pair.key in ('subject','orderNumber','subject2','orderNumber2') then 1000 else 240 end) then
          raise exception 'Invalid field type or length' using errcode='22023';
        end if;
        clean:=clean||jsonb_build_object(pair.key,btrim(pair.value#>>'{}'));
      end if;
    end loop;
    if clean->>'incapacity'='' then clean:=clean-'incapacity';end if;
    if clean ? 'disabilityTypes' then
      if jsonb_array_length(clean->'disabilityTypes')=0 then clean:=clean-'disabilityType';
      else clean:=jsonb_set(clean,'{disabilityType}',clean#>'{disabilityTypes,0}');end if;
    end if;
    if coalesce(clean->>'combinedDisability','')<>'yes' then clean:=clean-'disabilityCauseCount';end if;
    if coalesce(clean->>'sameAddress','true')='true' then clean:=clean-array['correspondenceStreet','correspondenceHouse','correspondenceFlat','correspondencePostal','correspondenceCity','correspondencePostOffice','correspondenceMunicipality','correspondenceCounty','correspondenceProvince'];end if;
    if clean ? 'certificateNumber' then clean:=jsonb_set(clean,'{certificateNumber}',to_jsonb(upper(clean->>'certificateNumber')));end if;
    if clean->>'certificateValidity'='indefinite' then clean:=clean||jsonb_build_object('certificateUntil','');end if;
    if coalesce(clean->>'itemCount','1')='1' then clean:=clean-array['subject2','orderNumber2'];end if;
    if coalesce(clean->>'paymentMode','transfer')<>'transfer' then
      clean:=clean-array['bankOwner','bankName','bankAccount'];
    elsif coalesce(clean->>'bankAccount','')<>'' then
      digits:=regexp_replace(upper(clean->>'bankAccount'),'[[:space:]  ]','','g');
      if left(digits,2)='PL' then digits:=substr(digits,3);end if;
      if digits !~ '^[0-9]{26}$' then raise exception 'Invalid bank account length' using errcode='22023';end if;
      if digits ~ '^0+$' or mod((substr(digits,3)||'2521'||left(digits,2))::numeric,97)<>1 then
        raise exception 'Invalid bank account checksum' using errcode='22023';
      end if;
      clean:=jsonb_set(clean,'{bankAccount}',to_jsonb(digits));
    end if;
    digits:=coalesce(clean->>'pesel','');
    if digits<>'' then
      if digits !~ '^[0-9]{11}$' then raise exception 'Invalid PESEL' using errcode='22023';end if;
      if coalesce(clean->>'gender','')<>'' and clean->>'gender'<>(case when substr(digits,10,1)::integer%2=1 then 'male' else 'female' end) then raise exception 'PESEL gender mismatch' using errcode='22023';end if;
      checksum:=0;for i in 1..10 loop checksum:=checksum+substr(digits,i,1)::integer*weights[i];end loop;
      if (10-checksum%10)%10<>right(digits,1)::integer then raise exception 'Invalid PESEL' using errcode='22023';end if;
      yy:=left(digits,2)::integer;mm:=substr(digits,3,2)::integer;dd:=substr(digits,5,2)::integer;
      if mm between 1 and 12 then yy:=yy+1900;
      elsif mm between 21 and 32 then yy:=yy+2000;mm:=mm-20;
      elsif mm between 41 and 52 then yy:=yy+2100;mm:=mm-40;
      elsif mm between 61 and 72 then yy:=yy+2200;mm:=mm-60;
      elsif mm between 81 and 92 then yy:=yy+1800;mm:=mm-80;
      else raise exception 'Invalid PESEL date' using errcode='22023';end if;
      begin birth:=make_date(yy,mm,dd);exception when others then raise exception 'Invalid PESEL date' using errcode='22023';end;
      if birth>(clock_timestamp() at time zone 'Europe/Warsaw')::date then raise exception 'Future birth' using errcode='22023';end if;
    end if;
    if coalesce(clean->>'postal','') !~ '^([0-9]{2}-[0-9]{3})?$' then raise exception 'Invalid postal code' using errcode='22023';end if;
    if coalesce(clean->>'correspondencePostal','') !~ '^([0-9]{2}-[0-9]{3})?$' then raise exception 'Invalid correspondence postal code' using errcode='22023';end if;
    digits:=regexp_replace(coalesce(clean->>'phone',''),'[^0-9]','','g');
    if digits !~ '^((48|0048)?[0-9]{9})?$' then raise exception 'Invalid phone' using errcode='22023';end if;
    if coalesce(clean->>'email','') not in ('','-') and clean->>'email' !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
      raise exception 'Invalid email' using errcode='22023';
    end if;
    for pair in select key,value from jsonb_each_text(clean) where key in ('cost','nfz','requested','monthlyIncome') loop
      digits:=replace(regexp_replace(pair.value,'[[:space:]  ]','','g'),',','.');
      if right(digits,2)='zł' then digits:=left(digits,length(digits)-2);end if;
      if digits<>'' then
        if digits !~ '^[0-9]+(\.[0-9]{1,2})?$' or length(digits)>16 then raise exception 'Invalid amount' using errcode='22023';end if;
        amount:=digits::numeric;if amount*100>9007199254740991 then raise exception 'Amount too large' using errcode='22023';end if;
        if pair.key='cost' then cost:=amount;elsif pair.key='nfz' then nfz:=amount;elsif pair.key='requested' then requested:=amount;end if;
        clean:=clean||jsonb_build_object(pair.key,digits);
      end if;
    end loop;
    if coalesce(clean->>'householdSize','')<>'' and clean->>'householdSize' !~ '^[1-9][0-9]?$' then raise exception 'Invalid household size' using errcode='22023';end if;
    if nfz>cost or nfz+requested>cost then raise exception 'Grant exceeds cost' using errcode='22023';end if;
    target_year:=coalesce(target_year,existing_year,extract(year from (clock_timestamp() at time zone 'Europe/Warsaw'))::integer);
    if coalesce(clean->>'pesel','')<>'' then
      perform pg_advisory_xact_lock(hashtext('satis-mail-merge-pesel-'||target_year::text||'-'||(clean->>'pesel')));
      select exists(select 1 from public.mail_merge_people p where p.id<>p_id and p.data->>'pesel'=clean->>'pesel'
        and coalesce(p.application_year, extract(year from (p.created_at at time zone 'Europe/Warsaw'))::integer)=target_year) into duplicate_pesel;
    end if;
    insert into public.mail_merge_people(id,data,updated_by,application_year) values(p_id,clean,actor,target_year)
    on conflict(id) do update set data=excluded.data,revision=mail_merge_people.revision+1,updated_at=clock_timestamp(),updated_by=actor
    returning jsonb_build_object('id',mail_merge_people.id,'revision',mail_merge_people.revision) into result;
    if duplicate_pesel then result:=result||jsonb_build_object('duplicatePesel',true);end if;
  end if;
  insert into public.mail_merge_access_log(person_id,actor_id,operation)
    values(p_id,actor,case when p_action='SET_SUBMITTED' then 'SAVE' else p_action end);
  update public.mail_merge_write_requests set result=merge_write.result where id=p_request_id;
  return result;
end $$;

revoke all on function public.satis_mail_merge_list(text,integer) from public,anon;
revoke all on function public.satis_mail_merge_list(text,integer,integer) from public,anon;
revoke all on function public.satis_mail_merge_detail(uuid) from public,anon;
revoke all on function public.satis_mail_merge_write(uuid,text,uuid,bigint,jsonb) from public,anon;
grant execute on function public.satis_mail_merge_list(text,integer) to authenticated;
grant execute on function public.satis_mail_merge_list(text,integer,integer) to authenticated;
grant execute on function public.satis_mail_merge_detail(uuid) to authenticated;
grant execute on function public.satis_mail_merge_write(uuid,text,uuid,bigint,jsonb) to authenticated;
notify pgrst,'reload schema';
commit;
