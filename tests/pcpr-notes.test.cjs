const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {test} = require('node:test');
const source = fs.readFileSync(path.join(__dirname, '../app.js'), 'utf8');
const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
function extract(name) {
  const rest = source.slice(source.indexOf(`function ${name}(`));
  return rest.slice(0, rest.slice(1).search(/\n(?:async )?function /) + 1);
}
const text = value => String(value || '').trim();
const context = vm.createContext({
  normalizeLoanHistoryText: text, findPricingOfferRecord: () => null,
  parsePcprAddress: () => ({}), formatPcprPostalCode: text,
  normalizePcprCity: text, normalizePcprStreet: text,
  pcprCityForPostalCode: () => '', normalizeBooleanFlag: Boolean,
  normalizePricingPcprOffice: text, normalizePcprPlace: text,
  pcprPlaceForOffice: () => '', titleCaseName: text, formatPcprPhone: text,
  normalizePricingPcprEar: text, pcprAddressLabel: () => '', makeId: () => 'test-id'
});
vm.runInContext(extract('pcprStreetAddressParts'), context);
vm.runInContext(extract('currentPcprYear'), context);
vm.runInContext(extract('pcprYearFromData'), context);
vm.runInContext(extract('normalizeBooleanFlag'), context);
vm.runInContext(extract('isoDateFromParts'), context);
vm.runInContext(extract('isoDateForSave'), context);
vm.runInContext(extract('normalizePricingPcprItem'), context);
const input = { customer: 'Jan Testowy', notes: '  Pierwsza linia\nDruga linia <script>  ' };
const record = context.normalizePricingPcprItem(input);
assert.equal(record.notes, 'Pierwsza linia\nDruga linia <script>');
assert.equal(context.normalizePricingPcprItem(JSON.parse(JSON.stringify(record))).notes, record.notes);
assert.equal(context.normalizePricingPcprItem({ customer: 'Jan Testowy' }).notes, '');
assert.equal(context.normalizePricingPcprItem({ ...record, notes: '' }).notes, '');
assert.equal(context.normalizePricingPcprItem({ ...record, year: undefined, createdAt: '2025-12-31T23:05:00Z' }).year, 2026);
assert.equal(context.normalizePricingPcprItem({ ...record, year: 2025, createdAt: '2026-03-01T10:00:00Z' }).year, 2025);
assert.match(extract('currentPricingPcprItemSnapshot'), /notes: pcprNotesInput\?\.value/);
assert.match(extract('editPricingPcprItem'), /pcprNotesInput\.value = entry\.notes \|\| ""/);
assert.match(extract('resetPricingPcprForm'), /pcprNotesInput\]\.forEach/);
const render = extract('createPricingPcprItem');
assert.match(render, /if \(entry\.notes\)/);
assert.match(render, /notes\.textContent = entry\.notes/);
assert.ok(render.indexOf('content.append(model)') < render.indexOf('content.append(notes)'));
assert.match(html, /<textarea id="pcprNotesInput" rows="2"><\/textarea>/);
console.log('OK: optional PCPR notes survive normalization and JSON storage, support edit/reset, and render as safe multiline text');

const permissions=vm.createContext({hasSupabaseConfig:true,PRIVATE_PAYMENT_EMAIL:'satis@pracowniasluchu.pl',currentSupabaseUser:null});
vm.runInContext(extract('canManagePricingPcprList'),permissions);
for(const [email,allowed]of [['satis@pracowniasluchu.pl',true],['gabinet@pracowniasluchu.pl',true],[' GABINET@pracowniasluchu.pl ',true],['inny@example.test',false],['',false]]){
  permissions.currentSupabaseUser=email?{email}:null;assert.equal(permissions.canManagePricingPcprList(),allowed);
}
assert.match(render,/if \(canManagePricingPcprList\(\)\) \{[\s\S]*removeButton\.textContent = "Usuń"/);
assert.match(extract('deletePricingPcprItem'),/if \(!confirm\(/);
assert.match(extract('deletePricingPcprItem'),/await deleteSupabaseRecord\(SUPABASE_PCPR_LIST_TABLE, id\)/);
const policy=fs.readFileSync(path.join(__dirname,'../supabase-pcpr-gabinet-delete.sql'),'utf8');
assert.match(policy,/on public\.pcpr_list for delete/);assert.match(policy,/public\.is_satis_app_user\(\) is true/);
assert.match(policy,/lower\(auth\.jwt\(\) ->> 'email'\) = 'gabinet@pracowniasluchu.pl'/);
assert.doesNotMatch(policy,/delete from|drop table|disable row level security/i);
console.log('OK: PCPR deletion available only to SATIS/gabinet, confirmed by user and restricted to authorized accounts by SQL.');

test('copy to a different PCPR year persists a fresh unchecked entry and keeps the original', async () => {
  const original = {...record,id:'original',year:2025,done:true,devicePurchased:'1',patientTransfer:'1',submittedDate:'2025-02-01',model:'Model X'};
  let written;
  const ctx=vm.createContext({currentSupabaseUser:{email:'test@example.invalid'},canManagePricingPcprList:()=>true,
    pricingPcprList:[original],pcprYearFilter:{value:'2025'},choosePcprCopyYear:async year=>{assert.equal(year,2025);return 2027;},
    makeId:()=> 'fresh-copy',currentWorkstationName:()=> 'P50',normalizePricingPcprItem:entry=>entry,
    persistPricingPcprItem:async entry=>{written=entry;return true;},saveLocalPricingPcprList(){},renderPricingPcprList(){},alert:assert.fail});
  vm.runInContext(`async ${extract('copyPricingPcprItem')}`,ctx);
  await ctx.copyPricingPcprItem(original);
  assert.equal(written.id,'fresh-copy');assert.equal(written.year,2027);assert.equal(written.done,false);
  assert.equal(written.devicePurchased,false);assert.equal(written.patientTransfer,false);
  assert.equal(written.submittedDate,'');assert.equal(original.submittedDate,'2025-02-01');
  assert.equal(original.devicePurchased,'1');assert.equal(original.patientTransfer,'1');
  assert.equal(written.model,original.model);assert.equal(original.done,true);assert.equal(ctx.pricingPcprList.length,2);
  assert.equal(ctx.pcprYearFilter.value,'2027');
});

test('PCPR purchase and MOPS submission are independent and historical transfer information is preserved', async () => {
  const legacy = context.normalizePricingPcprItem({...input,id:'legacy',done:'1'});
  assert.equal(legacy.devicePurchased,'');
  assert.equal(legacy.patientTransfer,'');
  const writes = [];
  const ctx = vm.createContext({currentSupabaseUser:{email:'test@example.invalid'},canManagePricingPcprList:()=>true,
    pricingPcprList:[legacy],pcprForm:null,activePricingPcprEditId:'',currentWorkstationName:()=> 'P50',
    normalizePricingPcprItem:context.normalizePricingPcprItem,todayInputValue:()=> '2026-12-29',
    pricingPcprOfficeTone:office=>office==='MOPS Bielsko-Biała'?'mops-bielsko-biala':'pcpr-zywiec',
    persistPricingPcprItem:async entry=>{writes.push(entry);return true;},saveLocalPricingPcprList(){},renderPricingPcprList(){},alert:assert.fail});
  vm.runInContext(`async ${extract('togglePricingPcprOutcome')}`,ctx);
  await ctx.togglePricingPcprOutcome('legacy','devicePurchased',true);
  await ctx.togglePricingPcprOutcome('legacy','submittedDate',true);
  assert.equal(ctx.pricingPcprList[0].submittedDate,'');
  ctx.pricingPcprList[0].office='MOPS Bielsko-Biała';
  await ctx.togglePricingPcprOutcome('legacy','submittedDate',true);
  assert.equal(ctx.pricingPcprList[0].submittedDate,'2026-12-29');
  assert.equal(context.normalizePricingPcprItem(JSON.parse(JSON.stringify(writes[1]))).submittedDate,'2026-12-29');
  assert.equal(ctx.pricingPcprList[0].devicePurchased,'1');
  assert.equal(ctx.pricingPcprList[0].patientTransfer,'');
  await ctx.togglePricingPcprOutcome('legacy','patientTransfer',true);
  assert.equal(ctx.pricingPcprList[0].patientTransfer,'');
  ctx.pricingPcprList[0].patientTransfer = '1';
  assert.equal(ctx.pricingPcprList[0].devicePurchased,'1');
  assert.equal(ctx.pricingPcprList[0].patientTransfer,'1');
  await ctx.togglePricingPcprOutcome('legacy','devicePurchased',false);
  assert.equal(ctx.pricingPcprList[0].devicePurchased,'');
  assert.equal(ctx.pricingPcprList[0].patientTransfer,'1');
  assert.equal(context.normalizePricingPcprItem(JSON.parse(JSON.stringify(writes[2]))).patientTransfer,'1');
  assert.equal(ctx.pricingPcprList[0].submittedDate,'2026-12-29');
  await ctx.togglePricingPcprOutcome('legacy','submittedDate',false);
  assert.equal(ctx.pricingPcprList[0].submittedDate,'');
  assert.match(extract('currentPricingPcprItemSnapshot'), /devicePurchased: existingEntry\?\.devicePurchased/);
  assert.match(extract('currentPricingPcprItemSnapshot'), /patientTransfer: existingEntry\?\.patientTransfer/);
  assert.match(render, /Aparat zakupiony/);
  assert.match(render, /Przelew na konto pacjenta/);
  assert.match(render, /label\.dataset\.customerTooltip = `Przelew na konto pacjenta/);
  assert.match(render, /if \(entry\.devicePurchased\) item\.classList\.add\("done"\)/);
  assert.match(render, /if \(item\.dataset\.officeTone\.startsWith\("mops-"\)\)/);
  assert.match(render, /submission\.append\(submitted, "Złożono"\)/);
  assert.match(render, /displayDateForInput\(entry\.submittedDate\)/);
  assert.match(extract('currentPricingPcprItemSnapshot'), /existingEntry\?\.submittedDate/);
});
