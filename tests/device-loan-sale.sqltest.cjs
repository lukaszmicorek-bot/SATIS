// Isolated PostgreSQL instance; no production connection.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {PGlite} = require(process.env.PGLITE_MODULE || '@electric-sql/pglite');

(async () => {
  const db = new PGlite();
  const put = (id, data) => db.query('insert into device_records values ($1,$2)', [id, data]);
  const edit = (id, data) => db.query('update device_records set data=data || $2::jsonb where id=$1', [id, data]);
  const loan = (id, data) => db.query('insert into loan_contracts values ($1,$2)', [id, data]);
  const denied = (promise, pattern) => assert.rejects(promise, error => error.code === '23514' && pattern.test(error.message));
  const sale = {type:'SPRZEDANY', salesInvoice:'FS 001/TEST', customerName:'Inna Osoba'};
  try {
    await db.exec(`create role anon; create role authenticated;
      create table public.device_records (id text primary key, data jsonb not null);
      create table public.loan_contracts (id text primary key, data jsonb not null);
      grant select,insert,update on public.device_records to authenticated;
      alter table public.loan_contracts enable row level security;`);
    const migration = fs.readFileSync(path.join(__dirname, '../supabase-device-loan-sale-guard.sql'), 'utf8');
    await db.exec(migration);
    await db.exec(migration);
    const active = {customer:'Łucja Żółć', periodFrom:'2020-01-01', periodTo:'2020-01-15', rightDevice:{serial:'AB-123'}};
    await loan('active', active);
    await loan('closed', {...active, rightDevice:{serial:'CLOSED'}, returnDate:'15.01.2020'});
    await loan('future', {...active, rightDevice:{serial:'FUTURE'}, periodFrom:'2099-12-01'});
    await loan('legacy', {...active, rightDevice:null, devices:[{serial:'LEGACY',side:'prawe'}]});
    await loan('charger', {...active, rightDevice:null, chargerSerial:'CH001'});
    const fm={...active,rightDevice:null,fmSystem:{model:'System testowy FM',serial:'FM001'}};
    await loan('fm',fm);
    await denied(loan('fm-repeat',{...fm,customer:'Inna Osoba'}),/systemu FM ma już wypożyczenie/);
    await denied(loan('fm-as-device',{...active,rightDevice:{serial:'FM001'}}),/systemu FM ma już wypożyczenie/);
    await denied(loan('fm-as-existing-device',{...fm,fmSystem:{model:'System testowy FM',serial:'AB123'}}),/systemu FM ma już wypożyczenie/);
    await denied(loan('fm-internal',{...fm,rightDevice:{serial:'FM001'}}),/kilku pozycjach/);
    await denied(loan('fm-no-serial',{...fm,fmSystem:{model:'System testowy FM'}}),/wymaga modelu i numeru/);
    await denied(put('fm-sale',{serialNumber:'FM001',...sale}),/tylko dla osoby/);
    await db.query("update loan_contracts set data=data || '{\"returnDate\":\"2020-01-15\"}'::jsonb where id='fm'");
    await loan('fm-after-return',{...fm,customer:'Inna Osoba',periodFrom:'2020-01-15'});
    await put('prior-sale', {serialNumber:'AB123', ...sale}).then(
      () => assert.fail('guard must reject explicit wrong sale even from an admin'),
      error => assert.equal(error.code,'23514')
    );
    await db.exec('set role authenticated');
    await assert.rejects(db.query('select data from loan_contracts'), error => error.code === '42501');
    await put('device', {serialNumber:'21AB123',type:'NA STANIE'});
    await edit('device', {notes:'Neutralna edycja'});
    for (const change of [sale, {salesInvoice:'FS 1',customerName:''}, {pickupDate:'2020-03-01',customerName:'Inna Osoba'}]) {
      await denied(edit('device', change), /tylko dla osoby/);
    }
    await denied(edit('device', {serialNumber:'AB124'}), /numeru seryjnego/);
    await denied(edit('device', {...sale,customerName:'Lucja Zolc'}), /tylko dla osoby/);
    await edit('device', {...sale,customerName:' ŁUCJA  ŻÓŁĆ '});
    await edit('device', {notes:'Dalsza edycja bez zmiany sprzedaży'});
    await denied(edit('device', {customerName:'Inna Osoba'}), /tylko dla osoby/);
    await denied(put('legacy-sale', {serialNumber:'LEGACY',...sale}), /tylko dla osoby/);
    await denied(put('charger-sale', {serialNumber:'CH001',...sale}), /tylko dla osoby/);
    await put('closed-sale', {serialNumber:'CLOSED',...sale});
    await put('future-sale', {serialNumber:'FUTURE',...sale});
    await put('demo-fixture', {serialNumber:'AB123',...sale});
    await db.exec('reset role');
    await loan('conflict', active);
    await denied(edit('device', {salesInvoice:'FS 002/TEST'}), /kilka aktywnych umów/);
    await db.query("update loan_contracts set data=data || '{\"returnDate\":\"2020-01-15\"}'::jsonb where id in ('active','conflict')");
    await edit('device', sale);
    console.log('PASS: active and overdue loans, original serial, same borrower, returned loans, conflicts, legacy and charger serials.');
  } finally { await db.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
