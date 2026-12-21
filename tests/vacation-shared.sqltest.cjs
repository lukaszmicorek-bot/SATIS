// Isolated PostgreSQL: real CAS and vacation guards. No production connections.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { PGlite } = require('@electric-sql/pglite');
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
(async () => {
  const db = new PGlite();
  const owner = '00000000-0000-0000-0000-000000000001';
  const staff = '00000000-0000-0000-0000-000000000002';
  const otherStaff = '00000000-0000-0000-0000-000000000003';
  const one = async (sql, args = []) => (await db.query(sql, args)).rows[0];
  const login = async (id, email) => {
    await db.exec('reset role');
    await db.query("select set_config('request.jwt.claims',$1,false)", [JSON.stringify({sub: id, email})]);
    await db.exec('set role authenticated');
  };
  const request = {id: 'pin-request', employeeId: 'oliwia', employeeName: 'Forged', year: 2026,
    dateFrom: '2026-10-19', dateTo: '2026-10-20', type: 'WYPOCZYNKOWY', hours: 0, days: 999,
    status: 'ZATWIERDZONY', ownerLeave: true, decidedBy: 'forged', notes: ''};
  const operation = randomUUID();
  const submit = async (data = request, op = operation) => (await one(
    'select vacation_submit_shared($1,$2,$3) result', [op, data, 'P63'])).result;
  const denied = promise => assert.rejects(promise, e => ['42501','23505','23514','PT409','22023'].includes(e.code));
  try {
    await db.exec(`
      create role anon nologin; create role authenticated nologin;
      create schema auth; create schema storage;
      create table auth.users(id uuid primary key,email text);
      create function auth.jwt() returns jsonb language sql stable as
        $$ select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb $$;
      create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;
      grant usage on schema auth,public to authenticated,anon;
      create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
      create table storage.objects(id uuid,bucket_id text,owner_id text);
      alter table storage.objects enable row level security;
      create publication supabase_realtime;
      alter default privileges in schema public grant select,insert,update,delete,truncate,references,trigger on tables to authenticated;
    `);
    await db.query('insert into auth.users values ($1,$2),($3,$4)', [owner,'satis@pracowniasluchu.pl',staff,'gabinet@example.test']);
    await db.query('insert into auth.users values ($1,$2)', [otherStaff, 'other@example.test']);
    for (const file of ['supabase-schema.sql','supabase-security-hardening.sql','supabase-document-write-guards.sql',
      'supabase-private-payments.sql','supabase-audit-log.sql']) await db.exec(read(file));
    await db.query('insert into vacation_employees(id,data) values ($1,$2),($3,$4)', [
      'oliwia', {id: 'oliwia', name: 'Oliwia Test', year: 2026, allowance: 26, unit: 'DAYS'},
      'justyna', {id: 'justyna', name: 'Justyna Test', year: 2026, allowance: 26, unit: 'DAYS'}]);
    await db.exec(read('supabase-audit-core.sql'));
    await db.exec(read('supabase-audit-vacation.sql'));
    await db.exec(read('supabase-vacation-shared.sql'));
    await db.exec(read('supabase-vacation-shared.sql'));
    await db.exec(read('supabase-vacation-weekend-range.sql'));
    await db.exec(read('supabase-vacation-weekend-range.sql'));
    await db.exec(read('supabase-vacation-l4.sql'));
    await db.exec(read('supabase-vacation-l4.sql'));
    await login(staff, 'gabinet@example.test');
    await denied(submit({...request, employeeId: 'unknown'}, randomUUID()));
    const saved = await submit();
    assert.equal(saved.ok, true);
    assert.equal(saved.receipt[0].data.status, 'OCZEKUJE');
    assert.equal(saved.receipt[0].data.employeeName, 'Oliwia Test');
    assert.equal(saved.receipt[0].data.ownerLeave, false);
    assert.equal(saved.receipt[0].data.days, 2);
    assert.deepEqual(await submit(), saved, 'same operation returns same receipt, not another insert');
    assert.equal((await one("select vacation_is_my_employee('oliwia') allowed")).allowed, false);
    assert.equal((await one('select count(*)::int n from vacation_requests')).n, 0, 'no persistent read grant');
    const before = (await one('select vacation_read_authorized() result')).result;
    assert.equal(before.requests.some(row => row.id === request.id), false,
      'reproduce the bug: a saved shared-account pending request disappears from the read');
    await db.exec('reset role');
    await db.exec(read('supabase-vacation-read-submitted.sql'));
    await db.exec(read('supabase-vacation-read-submitted.sql'));
    await login(staff, 'gabinet@example.test');
    const reread = (await one('select vacation_read_authorized() result')).result;
    const pending = reread.requests.find(row => row.id === request.id);
    assert.equal(pending.data.status, 'OCZEKUJE');
    assert.equal(pending.data.redacted, true);
    assert.equal(pending.data.notes, undefined);
    assert.equal(pending.data.hours, undefined);
    assert.equal(pending.revision, null);
    assert.equal((await one('select count(*)::int n from vacation_requests')).n, 0,
      'the fix does not grant raw-table access or editing');
    await login(otherStaff, 'other@example.test');
    assert.equal((await one('select vacation_read_authorized() result')).result.requests
      .some(row => row.id === request.id), false, 'another account cannot see this pending submission');
    await login(owner, 'satis@pracowniasluchu.pl');
    const ownerRead = (await one('select vacation_read_authorized() result')).result;
    assert.equal(ownerRead.requests.find(row => row.id === request.id).data.redacted, false);
    const approved = { ...saved.receipt[0].data, status: 'ZATWIERDZONY' };
    await db.query('select satis_write_records($1,$2,$3)', [randomUUID(),
      [{table: 'vacation_requests', id: request.id, data: approved, expectedRevision: 1, delete: false}], 'SATIS']);
    await login(staff, 'gabinet@example.test');
    assert.equal((await one('select vacation_read_authorized() result')).result.requests
      .find(row => row.id === request.id).data.status, 'ZATWIERDZONY');
    await denied(submit({...request, id: 'duplicate'}, randomUUID()));
    await denied(submit({...request, id: 'holiday', dateFrom: '2026-12-25', dateTo: '2026-12-25'}, randomUUID()));
    await denied(db.query('select * from private.vacation_submission_grants'));
    const direct = data => db.query('select satis_write_records($1,$2,$3)', [randomUUID(),
      [{table: 'vacation_requests', id: 'pin-request', data, expectedRevision: 2, delete: false}], 'P63']);
    await denied(direct({...saved.receipt[0].data, status: 'ZATWIERDZONY'}));
    await denied(db.query('select satis_write_records($1,$2,$3)', [randomUUID(),
      [{table: 'vacation_requests', id: 'no-pin', data: {...saved.receipt[0].data, id: 'no-pin'},
        expectedRevision: null, delete: false}], 'P63']));
    await db.exec('reset role');
    assert.equal((await one('select count(*)::int n from private.vacation_submission_grants')).n, 0);
    assert.equal((await one('select count(*)::int n from vacation_requests')).n, 1);
    await db.query('insert into vacation_employee_accounts(employee_id,user_id) values ($1,$2)', ['justyna', staff]);
    await login(staff, 'gabinet@example.test');
    assert.equal((await one("select vacation_is_my_employee('justyna') allowed")).allowed, true,
      'personal account mappings still work');
    const weekend = {...request, id: 'weekend-range', type: 'ZA WEEKEND',
      dateFrom: '2026-06-15', dateTo: '2026-06-16', compensationDate: '2026-06-13', compensationDateTo: '2026-06-14', compensationAmount: 2};
    const rangeSaved = await submit(weekend, randomUUID());
    assert.equal(rangeSaved.receipt[0].data.days, 2);
    assert.equal(rangeSaved.receipt[0].data.compensationDateTo, '2026-06-14');
    await denied(submit({...weekend, id: 'reuse-sunday', dateFrom: '2026-06-17', dateTo: '2026-06-17',
      compensationDate: '2026-06-14', compensationAmount: 1}, randomUUID()));
    await denied(submit({...weekend, id: 'weekday', compensationDate: '2026-06-11', compensationDateTo: '2026-06-11'}, randomUUID()));
    await denied(submit({...weekend, id: 'too-long', compensationDateTo: '2026-06-15'}, randomUUID()));
    const legacySaved = await submit({...weekend, id: 'single', dateFrom: '2026-06-18', dateTo: '2026-06-18',
      compensationDate: '2026-06-07', compensationDateTo: '', compensationAmount: 1}, randomUUID());
    assert.equal(legacySaved.receipt[0].data.compensationDateTo, '2026-06-07');
    await login(owner, 'satis@pracowniasluchu.pl');
    await db.query('select satis_write_records($1,$2,$3)', [randomUUID(),
      [{table: 'vacation_requests', id: request.id, data: {...approved, status: 'ODRZUCONY'}, expectedRevision: 2, delete: false}], 'SATIS']);
    await login(staff, 'gabinet@example.test');
    assert.equal((await one('select vacation_read_authorized() result')).result.requests
      .find(row => row.id === request.id).data.status, 'ODRZUCONY', 'a rejected submission remains visible to the submitting account');
    await login(otherStaff, 'other@example.test');
    assert.equal((await one('select vacation_read_authorized() result')).result.requests
      .some(row => row.id === request.id), false);
    await db.exec('reset role');

    // Carryover is derived from real yearly pools, without mutating historical records.
    await login(owner, 'satis@pracowniasluchu.pl'); await db.exec('reset role');
    await db.exec(read('supabase-vacation-carryover.sql'));
    await db.exec(read('supabase-vacation-carryover.sql'));
    const pool = async (id,name,year,allowance,unit='DAYS') => db.query('select satis_write_records($1,$2,$3)',[randomUUID(),
      [{table:'vacation_employees',id,data:{id,name,year,allowance,unit},expectedRevision:null,delete:false}],'SATIS']);
    await pool('oliwia-2025','Oliwia Test',2025,10);
    await pool('oliwia-2027','Oliwia Test',2027,26);
    await pool('hour-2025','Godzinowa Test',2025,40,'HOURS');
    await pool('hour-2026','Godzinowa Test',2026,40,'HOURS');
    const addLeave = async(id,employeeId,year,from,to,hours=0,notes='',status='ZATWIERDZONY') => db.query(
      'select satis_write_records($1,$2,$3)',[randomUUID(),[{table:'vacation_requests',id,data:{id,employeeId,employeeName:'Ignored',year,dateFrom:from,dateTo:to,hours,
        type:'WYPOCZYNKOWY',status,notes,requestedBy:'satis@pracowniasluchu.pl'},expectedRevision:null,delete:false}],'SATIS']);
    await addLeave('past-days','oliwia-2025',2025,'2025-10-06','2025-10-10');
    await addLeave('future-days','oliwia-2027',2027,'2027-01-04','2027-01-05');
    await addLeave('past-hours','hour-2025',2025,'2025-10-13','2025-10-14',8.5);
    await addLeave('current-hours','hour-2026',2026,'2026-10-14','2026-10-15',12.5);
    await addLeave('ignored-l4','hour-2025',2025,'2025-10-15','2025-10-15',8,'L4');
    const balance=async id=>(await one('select private.vacation_annual_balance($1) b',[id])).b;
    let b=await balance('oliwia-2027');
    assert.equal(b.carryover,31);assert.equal(b.remaining,55);assert.equal(b.carryoverRemaining,29);assert.equal(b.currentRemaining,26);
    assert.deepEqual(b.allocations['future-days'],[{year:2025,amount:2}]);
    b=await balance('hour-2026');assert.equal(b.carryover,31.5);assert.equal(b.remaining,59);assert.equal(b.currentRemaining,40);
    const originalPast=(await one("select data from vacation_requests where id='past-days'")).data;
    await login(staff,'gabinet@example.test');
    const carryRead=(await one('select vacation_read_authorized() result')).result;
    const aggregated=carryRead.employees.find(e=>e.id==='oliwia-2027').data;
    assert.equal(aggregated.remaining,55);assert.equal(aggregated.annualBalance.carryover,31);
    assert.equal(aggregated.annualBalance.allowance,undefined);assert.equal(aggregated.annualBalance.used,undefined);
    assert.equal(aggregated.annualBalance.pending,undefined);assert.equal(aggregated.redacted,true);
    assert.equal(aggregated.annualBalance.allocations,undefined,'shared redaction does not disclose the type/source of someone else’s leave');
    assert.ok(carryRead.requests.filter(r=>!carryRead.employeeIds.includes(r.data.employeeId)).every(r=>r.data.notes===undefined));
    await denied(db.query("select private.vacation_annual_balance('oliwia-2027')"));
    await denied(db.query('select * from vacation_change_watermark'));
    await login(owner,'satis@pracowniasluchu.pl');await db.exec('reset role');
    assert.deepEqual((await one("select data from vacation_requests where id='past-days'")).data,originalPast);
    await db.query('insert into vacation_employee_accounts(employee_id,user_id) values ($1,$2)',['oliwia-2027',staff]);
    await login(staff,'gabinet@example.test');
    const personalCarry=(await one('select vacation_read_authorized() result')).result.employees.find(e=>e.id==='oliwia-2027').data.annualBalance;
    assert.deepEqual(personalCarry.allocations['future-days'],[{year:2025,amount:2}]);
    await login(owner,'satis@pracowniasluchu.pl');await db.exec('reset role');
    await pool('oliwia-duplicate','Oliwia Test',2025,26);
    b=await balance('oliwia-2027');assert.equal(b.carryoverIssue,true);assert.equal(b.carryover,0);assert.equal(b.remaining,24);

    // L4 is a SATIS-only whole-day absence, including for hourly employees.
    await login(staff, 'gabinet@example.test');
    const sick = {...request, id:'l4-private', employeeId:'hour-2026', type:'L4',
      dateFrom:'2026-11-06', dateTo:'2026-11-11', hours:12, status:'ZATWIERDZONY', ownerLeave:false};
    await assert.rejects(submit(sick, randomUUID()), e => e.code === '42501');
    await login(owner, 'satis@pracowniasluchu.pl'); await db.exec('reset role');
    const balanceBeforeL4 = await balance('hour-2026');
    await db.exec('set role authenticated');
    const writeL4 = (data, revision=null) => db.query('select satis_write_records($1,$2,$3)', [randomUUID(),
      [{table:'vacation_requests',id:data.id,data,expectedRevision:revision,delete:false}],'SATIS']);
    await writeL4(sick);
    const ownerL4 = (await one('select vacation_read_authorized() result')).result.requests.find(r => r.id === sick.id);
    assert.equal(ownerL4.data.type, 'L4'); assert.equal(ownerL4.data.hours, 0);
    assert.equal(ownerL4.data.days, 6); assert.equal(ownerL4.data.ownerLeave, false);
    await denied(writeL4({...sick,id:'l4-duplicate'}));
    await writeL4({...sick,id:'l4-weekend',dateFrom:'2026-11-07',dateTo:'2026-11-08'});
    await db.exec('reset role');
    assert.deepEqual(await balance('hour-2026'), balanceBeforeL4, 'L4 never consumes annual or carryover hours');
    await login(staff, 'gabinet@example.test');
    const redactedL4 = (await one('select vacation_read_authorized() result')).result.requests.find(r => r.id === sick.id);
    assert.equal(redactedL4.data.type, 'ZAJĘTOŚĆ'); assert.equal(redactedL4.data.redacted, true);
    assert.equal(redactedL4.data.hours, undefined); assert.equal(redactedL4.data.notes, undefined);
    await denied(writeL4({...sick,notes:'forged edit'},1));
    await login(owner, 'satis@pracowniasluchu.pl');
    await writeL4({...ownerL4.data,notes:'updated'},1);
    assert.equal((await one('select vacation_read_authorized() result')).result.requests.find(r => r.id === sick.id).revision, 2);
    await db.exec('reset role');

    await db.exec(read('supabase-vacation-attendance-l4.sql'));
    await db.exec(read('supabase-vacation-attendance-l4.sql'));
    await login(owner,'satis@pracowniasluchu.pl');
    await writeL4({...sick,id:'attendance-legacy',type:'INNY',dateFrom:'2026-11-13',dateTo:'2026-11-13',hours:8,notes:'L4'});
    await writeL4({...sick,id:'attendance-negative',type:'INNY',dateFrom:'2026-11-16',dateTo:'2026-11-16',hours:8,notes:'bez L4',attendanceSickLeave:true});
    await writeL4({...sick,id:'attendance-pending',dateFrom:'2026-11-17',dateTo:'2026-11-17',status:'OCZEKUJE'});
    await login(staff,'gabinet@example.test');
    const attendanceRead=(await one('select vacation_read_authorized() result')).result;
    for(const id of [sick.id,'attendance-legacy']){
      const row=attendanceRead.requests.find(r=>r.id===id);
      assert.equal(row.data.attendanceSickLeave,true);assert.equal(row.data.type,'ZAJĘTOŚĆ');
      assert.equal(row.data.redacted,true);assert.equal(row.data.notes,undefined);assert.equal(row.data.hours,undefined);assert.equal(row.revision,null);
    }
    assert.equal(attendanceRead.requests.find(r=>r.id==='attendance-negative').data.attendanceSickLeave,false,'marker is recomputed by the server, not trusted from saved JSON');
    assert.equal(attendanceRead.requests.some(r=>r.id==='attendance-pending'),false);
    await assert.rejects(submit({...sick,id:'attendance-forbidden-write'},randomUUID()),e=>e.code==='42501');
    assert.equal((await one("select count(*)::int n from vacation_requests where id='l4-private'")).n,0,'raw private data stays unavailable');
    await db.exec('reset role');

    await db.exec(read('supabase-vacation-attendance-private.sql'));
    await db.exec(read('supabase-vacation-attendance-private.sql'));
    await login(owner,'satis@pracowniasluchu.pl');
    const employeeBefore=(await one("select data,revision from vacation_employees where id='hour-2026'"));
    const privateSchedule={1:['09:15','13:45'],3:['10:30','14:30']};
    await db.query('select satis_write_records($1,$2,$3)',[randomUUID(),[{table:'vacation_employees',id:'hour-2026',
      data:{...employeeBefore.data,attendanceSchedule:privateSchedule,workTimeEnabled:true},expectedRevision:employeeBefore.revision,delete:false}],'SATIS']);
    await login(staff,'gabinet@example.test');
    const attendanceEmployee=(await one('select vacation_read_authorized() result')).result.employees.find(e=>e.id==='hour-2026');
    assert.deepEqual(attendanceEmployee.data.attendanceSchedule,privateSchedule);
    assert.equal(attendanceEmployee.data.redacted,true);assert.equal(attendanceEmployee.data.allowance,undefined);
    const attemptedUpdate=await db.query("update vacation_employees set data=data where id='hour-2026' returning id");
    assert.equal(attemptedUpdate.rows.length,0,'staff cannot change the private employee schedule');
    await db.exec('reset role');

    // Training adds one allowed category without changing the existing security rules or annual balance.
    const trainingGuardBefore=(await one("select pg_get_functiondef('public.vacation_guard_request()'::regprocedure) definition")).definition;
    await db.exec(read('supabase-vacation-training.sql'));
    await db.exec(read('supabase-vacation-training.sql'));
    const trainingGuardAfter=(await one("select pg_get_functiondef('public.vacation_guard_request()'::regprocedure) definition")).definition;
    assert.equal(trainingGuardAfter,trainingGuardBefore.replace("'L4','INNY')","'L4','INNY','SZKOLENIE')"));
    const trainingBalanceBefore=await balance('oliwia');
    const training={...request,id:'training-test',type:'SZKOLENIE',dateFrom:'2026-12-07',dateTo:'2026-12-08',ownerLeave:false};
    await login(staff,'gabinet@example.test');
    const trainingSaved=(await submit(training,randomUUID())).receipt[0];
    assert.equal(trainingSaved.data.type,'SZKOLENIE');assert.equal(trainingSaved.data.status,'OCZEKUJE');
    await denied(submit({...training,id:'training-duplicate'},randomUUID()));
    await login(owner,'satis@pracowniasluchu.pl');
    await writeL4({...trainingSaved.data,status:'ZATWIERDZONY'},1);
    await db.exec('reset role');
    assert.deepEqual(await balance('oliwia'),trainingBalanceBefore);
    await login(staff,'gabinet@example.test');
    assert.equal((await one('select vacation_read_authorized() result')).result.requests.find(r=>r.id===training.id).data.type,'ZAJĘTOŚĆ');
    await assert.rejects(submit({...sick,id:'training-guard-l4-denied'},randomUUID()),e=>e.code==='42501');
    await db.exec('reset role');

    await db.exec("select set_config('request.jwt.claims','{}',false); set role anon;");
    await denied(submit());
    await denied(one('select vacation_read_authorized() result'));
    console.log('PASS: shared submission, pending/approved/rejected rereads, redaction, CAS retry, duplicates, holidays and role isolation.');
  } finally { await db.close(); }
})().catch(error => { console.error(error.message, error.code || ''); process.exitCode = 1; });
