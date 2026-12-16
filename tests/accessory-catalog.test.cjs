const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const catalog=require('../accessory-catalog.js');
test('catalog row hover covers every cell, keeps the manufacturer accent and excludes detail/print rows', () => {
  const css = fs.readFileSync(require.resolve('../styles.css'), 'utf8');
  assert.match(css, /@media screen\s*\{\s*:is\(\.pricing-table, \.accessory-catalog-table, \.wsa-group-table\) > tbody > tr:not\(\.accessory-detail-row\):is\(:hover, :focus-within\) > td\s*\{\s*box-shadow: inset 0 0 0 9999px rgba\(0, 122, 122, 0\.08\)/);
  assert.match(css, /tr\.pricing-manufacturer-row:is\(:hover, :focus-within\) > td:first-child\s*\{\s*box-shadow: inset 4px 0 0 color-mix[^;]+inset 0 0 0 9999px/);
});
const find=(brand,name,price)=>catalog.rows.find(row=>row.brands.includes(brand)&&row.name===name&&(price===undefined||row.price===price));
test('source produces 58 distinct entries without duplicating repeated Beltone sections',()=>{
  assert.equal(catalog.rows.length,58);
  assert.equal(catalog.rows.filter(row=>row.kind==='charger').length,42);
  assert.equal(new Set(catalog.rows.map(row=>row.id)).size,58);
  assert.equal(catalog.rows.filter(row=>row.brands.includes('Beltone')&&row.name==='Ładowarka Standard').length,1);
  assert.ok(catalog.rows.every(row=>Array.isArray(row.notes)&&Array.isArray(row.warnings)));
});
test('discounts are the price of a single charger at one or two hearing aid purchases',()=>{
  assert.equal(find('Sonic','Charger miniRITE T R').onePrice,480);
  assert.equal(find('Sonic','Charger miniRITE T R').twoPrice,288);
  assert.equal(find('Oticon','SmartCharger miniRITE').onePrice,590);
  assert.equal(find('Oticon','SmartCharger miniRITE').twoPrice,354);
  assert.equal(find('Phonak','Charger RIC I EU EPS').onePrice,325);
  assert.equal(find('Phonak','Charger RIC I EU EPS').twoPrice,195);
  assert.equal(find('ReSound','Ładowarka Premium').onePrice,975);
  assert.equal(find('ReSound','Ładowarka Premium').twoPrice,650);
  assert.equal(catalog.discounted(1050,15),892.5);
});
test('Beltone charger prices follow the confirmed 30% and 50% discounts',()=>{
  for(const [name,regular,onePrice,twoPrice]of [['Premium',950,665,475],['Standard',750,525,375],['Desktop',700,490,350]]){
    const row=find('Beltone',`Ładowarka ${name}`);
    assert.deepEqual([row.price,row.onePrice,row.twoPrice],[regular,onePrice,twoPrice]);
    assert.equal(catalog.calculateSavings(regular,row.onePrice).percent,30);
    assert.equal(catalog.calculateSavings(regular,row.twoPrice).percent,50);
    assert.equal(row.warnings.length,0);
  }
  assert.doesNotMatch(catalog.sourceNotes.join(' '),/Beltone (?:Standard|Desktop)/);
});
test('Beltone TV Streamer uses the confirmed patient price without a warning',()=>{
  const tv=find('Beltone','TV Streamer');
  assert.deepEqual([tv.price,tv.onePrice,tv.twoPrice,tv.patientPrice],[950,665,665,807]);
  assert.equal(tv.warnings.length,0);
  assert.doesNotMatch(catalog.sourceNotes.join(' '),/Beltone TV Streamer/);
});
test('accessory notes do not advertise the unconfirmed Audéo I-R price',()=>{
  assert.doesNotMatch(catalog.sourceNotes.join(' '),/Aud[eé]o I-R/i);
  assert.equal(find('Phonak','Nadajnik CROS I-R').price,3400);
});
test('Sonic and Philips miniBTE T R distinguish standard and Plus without duplicate warnings',()=>{
  for(const brand of ['Sonic','Philips']){
    const variants=catalog.filterRows({query:'miniBTE T R',brand}).filter(row=>row.compatibility==='miniBTE T R');
    assert.deepEqual(variants.map(row=>[row.name,row.price,row.warnings.length]),[
      ['Charger miniBTE T R',960,0],['Charger Plus miniBTE T R',1180,0]
    ]);
  }
  assert.doesNotMatch(catalog.sourceNotes.join(' '),/miniBTE T R/);
});
test('savings use regular and displayed prices in cents, even for conflicting source values',()=>{
  const savings=catalog.calculateSavings;
  assert.deepEqual(savings(960,480),{amount:480,percent:50});
  assert.deepEqual(savings(960,288),{amount:672,percent:70});
  assert.deepEqual(savings(1050,892.5),{amount:157.5,percent:15});
  assert.deepEqual(savings(750,375),{amount:375,percent:50});
  assert.deepEqual(savings(700,350),{amount:350,percent:50});
  assert.deepEqual(savings(950,807),{amount:143,percent:15.05});
  assert.deepEqual(savings(950,807.5),{amount:142.5,percent:15});
  assert.deepEqual(savings(19.99,12.59),{amount:7.4,percent:37.02});
  for(const [regular,offer]of [[undefined,450],[null,250],[0,0],[700,null],[700,700],[700,750],[700,-0.01]]){
    assert.equal(savings(regular,offer),null);
  }
});
test('missing prices, VAT and guarantee terms are not fabricated',()=>{
  const silk=find('Signia','Ładowarka przenośna · Silk');
  assert.equal(silk.price,null);assert.equal(silk.vat,undefined);assert.equal(silk.warranty,36);
  const bernafon=find('Bernafon','Ładowarka do Encanta');
  assert.equal(bernafon.price,undefined);assert.equal(bernafon.specialPrice,250);assert.equal(bernafon.priceLabel,'Po rabacie');
  assert.equal(bernafon.warranty,undefined);
  assert.equal(find('Audibel','Ładowarka').price,550);assert.equal(find('Starkey','Ładowarka').vat,8);
  assert.equal(find('Phonak','Roger On iN V2').refundable,false);
  assert.equal(find('Philips','CROS 5050 / 1730').refundable,false);
  assert.equal(find('Oticon','Charger miniRITE').warranty,24);
  assert.match(catalog.warrantyGroups.find(group=>group.brands.includes('Philips')).items[1][1],/6 miesięcy/);
});
test('all CROS entries are marked without NFZ funding, including Beltone Envision',()=>{
  const cros=catalog.filterRows({kind:'cros'});
  assert.equal(cros.length,6);
  assert.ok(cros.every(row=>row.refundable===false));
  assert.equal(find('Beltone','Nadajnik CROS Envision').refundable,false);
  assert.equal(find('Beltone','TV Streamer').refundable,undefined);
});
test('Beltone CROS Envision has discounted bundle prices only with a positive regular price',()=>{
  const cros=find('Beltone','Nadajnik CROS Envision');
  assert.deepEqual([cros.price,cros.onePrice,cros.twoPrice],[3200,2240,1600]);
  for(const price of [null,undefined,0]){
    assert.deepEqual(catalog.beltoneBundlePrices(price),{price:0,onePrice:null,twoPrice:null,priceLabel:'Nie podano ceny regularnej'});
  }
});
test('search, manufacturer and product type filters combine without touching existing pricing',()=>{
  const filtered=catalog.filterRows({query:'ric i',brand:'Phonak',kind:'charger'});
  assert.ok(filtered.length);assert.ok(filtered.every(row=>row.brands.includes('Phonak')&&row.kind==='charger'));
  assert.equal(catalog.filterRows({query:'nieistniejący model',kind:''}).length,0);
  assert.equal(catalog.filterRows({brand:'Beltone',kind:'cros'})[0].price,3200);
  assert.ok(catalog.filterRows({query:'ładowarka',brand:'Signia',kind:'charger'}).length);
  const source=fs.readFileSync('accessory-catalog.js','utf8');
  assert.doesNotMatch(source,/fetch\(|localStorage|supabase|pricingRecords\s*=/);
  assert.doesNotMatch(source,/innerHTML\s*[+]=/);
  assert.match(fs.readFileSync('offline-sw.js','utf8'),/"accessory-catalog.js"/);
  assert.match(fs.readFileSync('scripts/public_assets.py','utf8'),/"accessory-catalog.js"/);
});
