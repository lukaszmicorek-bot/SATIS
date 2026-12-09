const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync('app.js', 'utf8');
function extract(name) {
  const re = new RegExp(`(?:async )?function ${name}\\(`);
  const start = source.search(re);
  const rest = source.slice(start);
  return rest.slice(0, rest.slice(1).search(/\n(?:async )?function /) + 1);
}
async function main() {
  const writes = [];
  const marked = [];
  const alerts = [];
  let opened;
  const ctx = vm.createContext({
    currentSupabaseUser: { id: 'owner', email: 'satis@pracowniasluchu.pl' },
    PRIVATE_PAYMENT_EMAIL: 'satis@pracowniasluchu.pl', canManagePricing: () => true,
    pricingMutationInProgress: false, hasSupabaseConfig: true,
    requireInitialDataReady: () => true,
    pricingNfzFilter: { value: 'P.01.01.00' }, makeId: () => 'new-product-id',
    normalizePricingRecordForUse: record => ({ ...record }),
    openPricingRecordDialog: (...args) => { opened = args; },
    pricingRecords: [{ id: 'source', tradeName: 'Existing' }],
    SUPABASE_PRICING_TABLE: 'pricing_records',
    upsertSupabaseRecord: async (table, record) => { writes.push({ table, record }); },
    setPricingMutationBusy: value => { ctx.pricingMutationInProgress = value; },
    pricingRecordKey: row => row.idProduct || row.id, isLatestPricingProduct: () => false,
    savePricingRecords() {}, markPricingUpdatedNow(options) { marked.push(options); }, pricingMetaRecordForSupabase: () => ({ id: 'meta' }),
    rebuildDemoFormSuggestions() {}, renderPricingRecords() {}, renderPricingOfferDeviceList() {}, renderPricingOffer() {}, setCurrentYearTitle() {},
    alert: message => alerts.push(message), console
  });
  for (const name of ['canCreatePricingRecord', 'openNewPricingProduct', 'commitNewPricingRecord']) vm.runInContext(extract(name), ctx);
  assert.equal(ctx.canCreatePricingRecord(), true);
  ctx.currentSupabaseUser.email = 'gabinet@pracowniasluchu.pl';
  ctx.openNewPricingProduct(); assert.equal(opened, undefined);
  assert.equal(await ctx.commitNewPricingRecord({ id: 'blocked' }), false);
  assert.equal(writes.length, 0);
  ctx.currentSupabaseUser.email = 'satis@pracowniasluchu.pl';
  const sourceRecord = { id: 'source', idProduct: 'OLD', orderIndex: 'INDEX', swdCode: 'SWD', tradeName: 'New model', manufacturer: 'Sonic', grossPrice: '1500' };
  ctx.openNewPricingProduct(sourceRecord);
  assert.equal(opened[0].id, 'new-product-id'); assert.equal(opened[0].idProduct, '');
  assert.equal(opened[0].orderIndex, ''); assert.equal(opened[0].swdCode, '');
  assert.equal(sourceRecord.id, 'source'); assert.equal(sourceRecord.idProduct, 'OLD');
  assert.equal(opened[0].nfzCode, 'P.01.01.00'); assert.equal(opened[2].create, true);
  assert.equal(await ctx.commitNewPricingRecord(opened[0]), true);
  assert.equal(ctx.pricingRecords.length, 2); assert.equal(ctx.pricingRecords[0].id, 'source');
  assert.equal(writes[0].record.id, 'new-product-id');
  assert.deepEqual([...marked[0].latestProductKeys], ['new-product-id']);
  ctx.upsertSupabaseRecord = async () => { throw new Error('test unavailable'); };
  assert.equal(await ctx.commitNewPricingRecord({ id: 'failed' }), false);
  assert.equal(ctx.pricingRecords.length, 2, 'failed write never becomes a saved catalog row');
  assert.equal(ctx.pricingMutationInProgress, false);
  assert.match(extract('savePricingRecordEditor'), /pricingCreatingRecord.*nameKey|pricingCreatingRecord && nameKey/s);
  assert.match(source, /if \(pricingCreatingRecord && !canCreatePricingRecord\(\)\) return;/);
  const node = () => ({
    children: [], dataset: {}, style: { setProperty() {} }, classList: { add() {}, toggle() {} },
    handlers: {}, append(...children) { this.children.push(...children); },
    setAttribute() {}, addEventListener(name, handler) { this.handlers[name] = handler; }
  });
  Object.assign(ctx, {
    document: { createElement: node }, isPricingModelUnavailable: () => false,
    pricingManufacturerTone: () => ({}), formatPricingPrice: value => String(value),
    createPricingPriceElement: value => String(value), pricingChargerWarrantyTooltip: () => '',
    normalizePricingPrice: value => Number(value), pricingOfferPatientGroup: () => '',
    openPricingRecordDialog: record => { opened = record; }, pricingMutationInProgress: false
  });
  vm.runInContext(extract('createPricingRow'), ctx);
  vm.runInContext(extract('pricingChargerBundlePrices'), ctx);
  const row = ctx.createPricingRow(sourceRecord, 0);
  assert.equal(row.children[3].children.length, 0, 'name cell has no edit button');
  const edit = row.children.at(-1).children[1];
  assert.equal(edit.className, 'pricing-record-edit-btn');
  assert.equal(edit.disabled, false, 'editing independent of patient group required for offer');
  edit.handlers.click(); assert.equal(opened, sourceRecord);
  ctx.canManagePricing = () => false;
  assert.equal(ctx.createPricingRow(sourceRecord, 0).children[3].children.length, 0, 'staff receives no product edit button');
  assert.equal(ctx.createPricingRow(sourceRecord, 0).children.at(-1).children.length, 1, 'staff action cell only allows adding to offer');
  const catalogs=['main','repairs','accessories','warranty'];
  const catalogButtons=catalogs.map(key=>({dataset:{pricingCatalog:key},attributes:{},setAttribute(name,value){this.attributes[name]=value;}}));
  const panels=catalogs.map(key=>({dataset:{pricingCatalogPanel:key},draft:key,hidden:true}));
  ctx.document.querySelectorAll=selector=>selector==='[data-pricing-catalog]'?catalogButtons:panels;
  vm.runInContext(extract('switchPricingCatalog'),ctx);
  for(const selected of catalogs){
    ctx.switchPricingCatalog(selected);
    assert.deepEqual(panels.map(panel=>panel.hidden),catalogs.map(key=>key!==selected));
    assert.deepEqual(catalogButtons.map(button=>button.attributes['aria-selected']),catalogs.map(key=>String(key===selected)));
    assert.deepEqual(catalogButtons.map(button=>button.tabIndex),catalogs.map(key=>key===selected?0:-1));
  }
  ctx.switchPricingCatalog('invalid');assert.equal(panels[0].hidden,false);
  assert.deepEqual(panels.map(panel=>panel.draft),catalogs,'switching preserves existing catalog and filter DOM');
  assert.doesNotMatch(extract('switchPricingCatalog'),/fetch\(|supabase|renderPricingRecords|savePricingRecords/,'no database requests on switching');
  const html=fs.readFileSync('index.html','utf8');
  for(const label of ['Cennik aparatów','Cennik napraw','Cennik akcesoriów','Gwarancja Plus'])assert.ok(html.includes(label));
  const warrantyTable=html.match(/<table class="warranty-catalog-table">([\s\S]*?)<\/table>/)[1];
  const tiers=['premium','advanced','regular','essential','basic'];
  assert.deepEqual([...warrantyTable.matchAll(/<th scope="rowgroup" rowspan="2" data-warranty-tier="([^"]+)">/g)].map(match=>match[1]),tiers);
  assert.deepEqual([...html.matchAll(/<dt data-warranty-tier="([^"]+)">/g)].map(match=>match[1]),tiers);
  const css=fs.readFileSync('styles.css','utf8');
  for(const tier of tiers) assert.ok(css.includes(`.warranty-catalog [data-warranty-tier="${tier}"] { --tier-bg:`));
  assert.deepEqual([...warrantyTable.matchAll(/<th scope="col">([^<]+)<\/th>/g)].map(match=>match[1]),
    ['Grupa','Pozycja na fakturze','VAT','Cena netto','Cena brutto']);
  const rows=[...warrantyTable.matchAll(/<strong>(\d+)<\/strong>[^<]+<\/td><td>8%<\/td><td>([^<]+)<\/td><td>([^<]+)<\/td>/g)]
    .map(match=>match.slice(1));
  assert.deepEqual(rows,[
    ['90082602','475,00 zł','513,00 zł'],['90082582','555,00 zł','599,40 zł'],
    ['90082585','390,00 zł','421,20 zł'],['90082586','485,00 zł','523,80 zł'],
    ['90082589','340,00 zł','367,20 zł'],['90082590','450,00 zł','486,00 zł'],
    ['90082594','200,00 zł','216,00 zł'],['90082595','300,00 zł','324,00 zł'],
    ['90082598','125,00 zł','135,00 zł'],['90082599','190,00 zł','205,20 zł']
  ]);
  assert.deepEqual([...html.matchAll(/<h3>§ (\d+)<\/h3>/g)].map(match=>Number(match[1])),Array.from({length:14},(_,index)=>index+1));
  const deadlines=[...html.matchAll(/class="warranty-term-deadline">([^<]+)<\/strong>/g)].map(match=>match[1]);
  for(const period of ['36 miesięcy','14 dni roboczych','31 dni roboczych','terminie 10 dni','raz na 3 miesiące','7 dni od sprzedaży','2 miesiące od zakupu']){
    assert.ok(deadlines.some(text=>text.includes(period)),period);
  }
  const benefits=[...html.matchAll(/class="warranty-term-benefit">([^<]+)<\/strong>/g)].map(match=>match[1]);
  assert.ok(benefits.some(text=>text.startsWith('dwukrotnego nieodpłatnego usunięcia')));
  assert.ok(benefits.some(text=>text.startsWith('termin gwarancji ulega przedłużeniu')));
  assert.ok(html.includes('aria-label="Rodzaj cennika"'));
  console.log('OK: owner-only pricing creation, fresh identity, source preserved, confirmed insert and failed-save recovery.');
}
main().catch(error => { console.error(error); process.exitCode = 1; });
