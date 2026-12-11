const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { test } = require('node:test');
const source = fs.readFileSync('app.js', 'utf8');
const html = fs.readFileSync('index.html', 'utf8');
function extract(name) {
  const match = new RegExp(`^(?:async )?function ${name}\\(`, 'm').exec(source);
  assert.ok(match, name);
  return source.slice(match.index, source.indexOf('\n}', match.index) + 2);
}

test('complaint per-product requests and defects survive normalization and change snapshot identity', () => {
  const ctx = vm.createContext({normalizeLoanHistoryText: value => String(value || '').trim(),
    normalizePricingComplaintProductType: value => value || 'APARAT SŁUCHOWY',
    normalizePricingComplaintRequest: value => value || 'NAPRAWA GWARANCYJNA',
    isoDateForSave: value => value || '', normalize: value => String(value || '').toLowerCase()});
  for (const name of ['normalizePricingComplaintItem', 'pricingComplaintSnapshotKey', 'pricingComplaintSemanticKey']) vm.runInContext(extract(name), ctx);
  const legacy = ctx.normalizePricingComplaintItem({productName: 'Model A', serial: 'abc'});
  assert.equal(legacy.serial, 'ABC');
  assert.equal(Object.hasOwn(legacy, 'request'), false, 'old documents do not gain unsolicited per-item overrides');
  const item = ctx.normalizePricingComplaintItem({...legacy, request: 'NAPRAWA POGWARANCYJNA', defect: 'Brak dźwięku'});
  assert.equal(item.request, 'NAPRAWA POGWARANCYJNA');
  assert.equal(item.defect, 'Brak dźwięku');
  const before = {customer: 'Test Klient', items: [legacy]};
  const after = {...before, items: [item]};
  assert.notEqual(ctx.pricingComplaintSnapshotKey(before), ctx.pricingComplaintSnapshotKey(after));
  assert.notEqual(ctx.pricingComplaintSemanticKey(before), ctx.pricingComplaintSemanticKey(after));
  assert.match(extract('pricingComplaintRepairItemLine'), /normalizedItem\.defect/);
  assert.match(extract('renderPricingComplaintProducts'), /complaint-product-detail/);
});

test('structured addresses preserve old values, manual typing and canonical history/print data', () => {
  const fields = Object.fromEntries(['street', 'postalCode', 'city'].map(key => [key, {value: '', validity: '', setCustomValidity(value) {this.validity = value;}}]));
  const input = {value: 'ul. Testowa 7, 43-300 Bielsko-Biała', dataset: {}, dispatchEvent() {}};
  const hint = {hidden: true, textContent: ''};
  const root = {dataset: {addressInput: 'loanAddressInput'}, querySelector(selector) {
    return selector === '.structured-address-hint' ? hint : fields[selector.match(/="(.+)"/)[1]];
  }};
  const ctx = vm.createContext({document: {getElementById: () => input}, Event,
    normalizeLoanHistoryText: value => String(value || '').trim().replace(/\s+/g, ' '),
    normalizePcprCity: value => value.trim(), formatLoanStreet: value => value.startsWith('ul.') ? value : `ul. ${value}`,
    knownPostalAddresses: () => [], suggestPostalCode: () => ({code: '', codes: []})});
  for (const name of ['formatPcprPostalCode', 'postalAddressParts', 'structuredAddressValue', 'structuredAddressNodes', 'syncStructuredAddress', 'commitStructuredAddress']) vm.runInContext(extract(name), ctx);
  ctx.syncStructuredAddress(root);
  assert.equal(fields.street.value, 'ul. Testowa 7');
  assert.equal(fields.postalCode.value, '43-300');
  assert.equal(fields.city.value, 'Bielsko-Biała');
  fields.street.value = 'Nowa ';
  ctx.commitStructuredAddress(root);
  ctx.syncStructuredAddress(root);
  assert.equal(fields.street.value, 'Nowa ', 'live typing must not reparse or move the cursor');
  assert.equal(input.value, 'Nowa, 43-300 Bielsko-Biała');
  fields.street.value = 'Nowa 2';
  fields.city.value = 'Bielsko';
  fields.postalCode.value = '43300';
  ctx.commitStructuredAddress(root, true);
  assert.equal(input.value, 'ul. Nowa 2, 43-300 Bielsko-Biała');
  input.value = 'nietypowy adres ???';
  ctx.syncStructuredAddress(root);
  assert.equal(fields.street.value, input.value, 'unrecognized legacy address is never discarded');
  assert.equal(hint.hidden, false);
  input.value = '';
  ctx.syncStructuredAddress(root);
  assert.equal(fields.street.value, '');
  assert.equal(fields.city.value, '');
  assert.equal(fields.postalCode.value, '');
  Object.values(fields).forEach(field => {
    field.listeners = {};
    field.addEventListener = (name, listener) => { field.listeners[name] = listener; };
  });
  input.addEventListener = () => {};
  ctx.document.querySelectorAll = () => [root];
  ctx.pcprStreetInput = null;
  ctx.pcprStreetNameInput = null;
  vm.runInContext(extract('setupStructuredAddresses'), ctx);
  ctx.setupStructuredAddresses();
  let prevented = false;
  fields.street.listeners.paste({clipboardData: {getData: () => 'ul. Testowa 9, 43-300 Bielsko-Biała'}, preventDefault() {prevented = true;}});
  assert.equal(prevented, true);
  assert.equal(input.value, 'ul. Testowa 9, 43-300 Bielsko-Biała');
  assert.equal(fields.postalCode.value, '43-300');
  prevented = false;
  fields.street.listeners.paste({clipboardData: {getData: () => 'Nietypowy tekst ???'}, preventDefault() {prevented = true;}});
  assert.equal(prevented, false, 'ambiguous paste is not intercepted or silently discarded');
});

test('every customer-address form uses the same field order and unambiguous paste keeps all parts', () => {
  for (const prefix of ['loan', 'receipt', 'rodo']) {
    const positions = ['Street', 'Postal', 'City'].map(part => html.indexOf(`id="${prefix}Address${part}Input"`));
    assert.ok(positions.every((position, i) => position >= 0 && (!i || position > positions[i - 1])));
    assert.match(html, new RegExp(`id="${prefix}AddressInput"[^>]*hidden`));
  }
  const code = extract('setupStructuredAddresses');
  assert.match(code, /if \(!parts.street \|\| !parts.city\) return/);
  assert.match(code, /event.preventDefault\(\)/);
  assert.match(code, /field.value = parts\[key\] \|\| ""/);
});
function setup() {
  const fields = new Map();
  for (const id of ['receiptCustomerInput', 'receiptDateInput', 'receiptAddressInput', 'receiptNfzInput',
    'receiptModelP', 'receiptSerialP', 'receiptModelL', 'receiptSerialL', 'receiptInstructions', 'receiptWarranty', 'receiptBattery', 'receiptStatus',
    'receiptPurchaseChoice', 'receiptPurchaseField', 'receiptTestedYes', 'receiptTestedNo', 'receiptTestedField']) {
    const classes = new Set(), attributes = {};
    fields.set(id, { value: '', checked: false, textContent: '', validity: '', dataset: {},
      classes, attributes, classList: {
        toggle(name, enabled) { enabled ? classes.add(name) : classes.delete(name); },
        remove(name) { classes.delete(name); }
      },
      setAttribute(name, value) { attributes[name] = value; }, removeAttribute(name) { delete attributes[name]; },
      closest() { return null; }, scrollIntoView() {}, focus() { this.focused = true; },
      replaceChildren(...children) { this.children = children; this.value = ''; },
      setCustomValidity(value) { this.validity = value; },
      checkValidity() { return !this.validity && !(id === 'receiptNfzInput' && this.value !== '' && (!Number.isFinite(Number(this.value)) || Number(this.value) < 0)); },
      reportValidity() { return this.checkValidity(); } });
  }
  fields.get('receiptTestedYes').value = 'yes';
  fields.get('receiptTestedNo').value = 'no';
  const ctx = vm.createContext({
    document: { getElementById: id => fields.get(id) },
    pricingReceiptView: { dataset: {}, querySelector: () => ['receiptTestedYes', 'receiptTestedNo'].map(id => fields.get(id)).find(input => input.checked) || null,
      querySelectorAll: () => [...fields.values()].filter(input => input.dataset.receiptAuto !== undefined) },
    Option: function (text, value) { this.text = text; this.value = value; },
    records: [], customerHistoryContactEntries: () => [], renderPricingReceipt() {}, formatDate: value => value,
    titleCaseName: value => value, normalizeSerialNumber: value => String(value || '').trim().toUpperCase(),
    normalize: value => String(value || '').toLowerCase(),
    customerNameLookupKey: value => String(value || '').toLowerCase(),
    isoDateForSave: value => /^2026-\d{2}-\d{2}$/.test(value) ? value : '',
    isFullPersonName: value => value.trim().split(/\s+/).length > 1
  });
  ctx.normalizeDeviceSearchText = value => String(value || '').toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/ł/g, 'l').trim();
  for (const name of ['pricingOfferAccessoryKind', 'recentReceiptCustomers', 'receiptSnapshot', 'validatePricingReceipt', 'receiptDeviceForSerial', 'receiptCustomerPurchases',
    'receiptAutofillField', 'applyReceiptPurchase', 'completeReceiptCustomer', 'completeReceiptSerial', 'transferReceiptSides']) vm.runInContext(extract(name), ctx);
  return { ctx, fields, set(id, value) { fields.get(id).value = value; } };
}
test('receipt needs a customer, date, complete device and explicit confirmations; duplicate serials block printing', () => {
  const t = setup();
  assert.equal(t.ctx.validatePricingReceipt(), false);
  t.set('receiptCustomerInput', 'Jan Testowy');
  assert.equal(t.ctx.validatePricingReceipt(), false);
  t.set('receiptDateInput', '2026-10-21');
  assert.equal(t.ctx.validatePricingReceipt(), false);
  t.set('receiptModelP', 'Model P');
  assert.equal(t.ctx.validatePricingReceipt(), false);
  t.set('receiptSerialP', 'ABC123');
  assert.equal(t.ctx.receiptSnapshot().tested, '', 'testing is never confirmed automatically');
  assert.equal(t.ctx.receiptSnapshot().warranty, false);
  assert.equal(t.ctx.validatePricingReceipt(), false);
  t.fields.get('receiptTestedNo').checked = true;
  t.fields.get('receiptInstructions').checked = true;
  assert.equal(t.ctx.validatePricingReceipt(), false, 'warranty must be confirmed separately');
  t.fields.get('receiptWarranty').checked = true;
  assert.equal(t.ctx.validatePricingReceipt(), true);
  t.set('receiptSerialL', 'abc123');
  assert.equal(t.ctx.validatePricingReceipt(), false);
  t.set('receiptModelL', 'Model L');
  t.set('receiptSerialP', 'ABC123');
  assert.equal(t.ctx.validatePricingReceipt(), false);
  assert.match(t.fields.get('receiptStatus').textContent, /ten sam numer/);
  t.set('receiptSerialL', 'DEF456');
  assert.equal(t.ctx.validatePricingReceipt(), true);
  assert.equal(t.ctx.receiptSnapshot().items.length, 2);
  assert.equal(t.ctx.receiptSnapshot().tested, 'no');
  assert.equal(t.ctx.receiptSnapshot().warranty, true);
});

test('receipt reports all gaps together and clears reminders as fields are completed without moving focus', () => {
  const t = setup(), status = t.fields.get('receiptStatus');
  assert.equal(t.ctx.validatePricingReceipt(), false);
  for (const text of ['imię i nazwisko', 'datę odbioru', 'model aparatu P', 'numer seryjny aparatu P', 'Tak lub Nie', 'instrukcji', 'karty gwarancyjnej']) {
    assert.ok(status.textContent.includes(text), text);
  }
  assert.equal((status.textContent.match(/Testowanie w domu/g) || []).length, 1);
  assert.equal(t.fields.get('receiptCustomerInput').attributes['aria-invalid'], 'true');
  assert.equal(t.fields.get('receiptCustomerInput').focused, true);
  assert.equal(t.fields.get('receiptTestedField').classes.has('receipt-field-invalid'), true);
  t.set('receiptCustomerInput', 'Jan Testowy');t.set('receiptDateInput', '2026-10-30');
  t.set('receiptModelL', 'Model L');t.set('receiptSerialL', 'L123');
  t.fields.get('receiptTestedYes').checked = true;
  t.fields.get('receiptInstructions').checked = true;t.fields.get('receiptWarranty').checked = true;
  t.fields.get('receiptCustomerInput').focused = false;
  assert.equal(t.ctx.validatePricingReceipt({report: false}), true, 'one left device is sufficient');
  assert.equal(t.fields.get('receiptCustomerInput').focused, false);
  assert.equal(t.fields.get('receiptCustomerInput').attributes['aria-invalid'], 'false');
  assert.equal(t.fields.get('receiptTestedField').classes.has('receipt-field-invalid'), false);
  assert.equal(status.textContent, '');assert.equal(status.dataset.validation, undefined);
  assert.equal(t.fields.get('receiptBattery').checked, false, 'battery protection remains optional');
  t.set('receiptNfzInput', '-1');
  assert.equal(t.ctx.validatePricingReceipt({report: false}), false);
  assert.match(status.textContent, /nieujemną/);
  t.set('receiptNfzInput', '0');
  assert.equal(t.ctx.validatePricingReceipt({report: false}), true);
  t.set('receiptModelP', 'Drugi model');
  assert.equal(t.ctx.validatePricingReceipt({report: false}), false);
  assert.match(status.textContent, /numer seryjny aparatu P/);
  t.set('receiptModelP', '');
  assert.equal(t.ctx.validatePricingReceipt({report: false}), true);
});

test('receipt blocks online and offline printing until every mandatory confirmation is complete', async () => {
  const t = setup();let prints = 0, offlinePrints = 0, mode = false;
  Object.assign(t.ctx, {document: {...t.ctx.document, body: {classList: {add() {}, remove() {}}}},
    window: {addEventListener() {}}, printWithReadyFonts: async () => { prints++; },
    offlineForms: {active: () => mode, print: async kind => {assert.equal(kind, 'receipt');offlinePrints++;}}});
  vm.runInContext(extract('printPricingReceipt'), t.ctx);
  await t.ctx.printPricingReceipt();assert.equal(prints, 0);
  mode = true;await t.ctx.printPricingReceipt();assert.equal(offlinePrints, 0);
  t.set('receiptCustomerInput', 'Jan Testowy');t.set('receiptDateInput', '2026-10-30');
  t.set('receiptModelP', 'Model P');t.set('receiptSerialP', 'P123');
  t.fields.get('receiptTestedNo').checked = true;
  t.fields.get('receiptInstructions').checked = true;t.fields.get('receiptWarranty').checked = true;
  await t.ctx.printPricingReceipt();assert.equal(offlinePrints, 1);
  mode = false;await t.ctx.printPricingReceipt();assert.equal(prints, 1);
  for (const id of ['receiptInstructions', 'receiptWarranty', 'receiptTestedNo']) {
    t.fields.get(id).checked = false;
    await t.ctx.printPricingReceipt();assert.equal(prints, 1, id);
    t.fields.get(id).checked = true;
  }
  assert.match(extract('renderPricingReceipt'), /validatePricingReceipt\(\{ report: false \}\)/);
  assert.match(extract('resetPricingReceipt'), /delete pricingReceiptView\.dataset\.receiptValidationRequested/);
  assert.match(html, /id="receiptInstructions" type="checkbox" required/);
  assert.match(html, /id="receiptWarranty" type="checkbox" required/);
});
test('serial completion requires an unambiguous customer and model, even in historical records', () => {
  const { ctx } = setup();
  const record = { serialNumber: 'ABC123', customerName: 'Jan Testowy', deviceName: 'Model' };
  assert.equal(ctx.receiptDeviceForSerial('abc123', [record]), record);
  assert.equal(ctx.receiptDeviceForSerial('ABC123', [record, { ...record }]), record);
  assert.equal(ctx.receiptDeviceForSerial('ABC123', [record, { ...record, customerName: 'Inna Osoba' }]), null);
  assert.equal(ctx.receiptDeviceForSerial('', [record]), null);
  assert.equal(ctx.receiptDeviceForSerial('unknown', [record]), null);
});

test('customer completion fills a unique purchase and address without assuming consents or refund', () => {
  const t = setup();
  t.ctx.records = [
    { id: 'a', serialNumber: 'AAA', deviceName: 'Model A', customerName: 'Jan Testowy', salesInvoice: 'FS 1', pickupDate: '2026-10-21' },
    { id: 'b', serialNumber: 'BBB', deviceName: 'Model B', customerName: 'Jan Testowy', salesInvoice: 'FS 1', pickupDate: '2026-10-21' },
    { id: 'charger', serialNumber: 'CH001', deviceName: 'Charger', customerName: 'Jan Testowy', salesInvoice: 'FS 1', pickupDate: '2026-10-21' }
  ];
  t.ctx.customerHistoryContactEntries = () => [{ address: 'ul. Testowa 1' }];
  t.set('receiptCustomerInput', 'Jan Testowy');
  t.ctx.completeReceiptCustomer();
  assert.equal(t.fields.get('receiptModelP').value, 'Model A');
  assert.equal(t.fields.get('receiptSerialL').value, 'BBB');
  assert.equal(t.fields.get('receiptAddressInput').value, 'ul. Testowa 1');
  assert.equal(t.fields.get('receiptNfzInput').value, '');
  assert.equal(t.fields.get('receiptWarranty').checked, false);
  t.set('receiptAddressInput', 'Adres poprawiony ręcznie');
  t.ctx.completeReceiptCustomer();
  assert.equal(t.fields.get('receiptAddressInput').value, 'Adres poprawiony ręcznie');
  t.ctx.records.push({ id: 'c', serialNumber: 'CCC', deviceName: 'Inny model', customerName: 'Jan Testowy', salesInvoice: 'FS 2' });
  t.fields.get('receiptPurchaseChoice').value = '';
  t.ctx.completeReceiptCustomer();
  assert.equal(t.fields.get('receiptPurchaseField').hidden, false);
  assert.match(t.fields.get('receiptStatus').textContent, /kilka zakupów/);
  t.ctx.completeReceiptCustomer({ selectedIndex: 1 });
  assert.equal(t.fields.get('receiptSerialP').value, 'CCC');
  assert.equal(t.fields.get('receiptSerialL').value, '', 'switching to a single device clears an old automatic second device');
});

test('pasted serial fills the customer, model and paired device, preserving the chosen side', () => {
  const t = setup();
  t.ctx.records = [
    { id: 'a', serialNumber: 'AAA', deviceName: 'Model A', customerName: 'Jan Testowy', salesInvoice: 'FS 1' },
    { id: 'b', serialNumber: 'BBB', deviceName: 'Model B', customerName: 'Jan Testowy', salesInvoice: 'FS 1' }
  ];
  t.set('receiptSerialL', 'aaa');
  t.ctx.completeReceiptSerial('L');
  assert.equal(t.fields.get('receiptCustomerInput').value, 'Jan Testowy');
  assert.equal(t.fields.get('receiptModelL').value, 'Model A');
  assert.equal(t.fields.get('receiptSerialP').value, 'BBB');
  t.set('receiptCustomerInput', 'Inna Osoba');
  t.ctx.completeReceiptSerial('L');
  assert.equal(t.fields.get('receiptCustomerInput').value, 'Inna Osoba');
  assert.match(t.fields.get('receiptStatus').textContent, /innej osoby/);
});

test('ambiguous historical addresses stay blank and different purchases are not silently combined', () => {
  const t = setup();
  t.ctx.customerHistoryContactEntries = () => [{ address: 'Adres A' }, { address: 'Adres B' }];
  t.ctx.records = [
    { id: 'a', serialNumber: 'AAA', deviceName: 'Model A', customerName: 'Jan Testowy', salesInvoice: 'FS 1' },
    { id: 'b', serialNumber: 'BBB', deviceName: 'Model B', customerName: 'Jan Testowy', salesInvoice: 'FS 2' }
  ];
  t.set('receiptCustomerInput', 'Jan Testowy');
  t.ctx.completeReceiptCustomer();
  assert.equal(t.fields.get('receiptModelP').value, '');
  assert.equal(t.fields.get('receiptAddressInput').value, '');
  assert.match(t.fields.get('receiptStatus').textContent, /różne adresy/);
});

test('receipt has two explicit pages, matching side colors and screen-only copy controls', () => {
  const receipt = html.slice(html.indexOf('id="pricingReceiptPrint"'), html.indexOf('</article>', html.indexOf('id="pricingReceiptPrint"')));
  assert.equal((receipt.match(/class="receipt-page"/g) || []).length, 2);
  assert.match(receipt, /1 \/ 2/);
  assert.match(receipt, /2 \/ 2/);
  const css = fs.readFileSync('styles.css', 'utf8');
  assert.match(css, /\.receipt-side-P \{ color: var\(--ear-p-color\)/);
  assert.match(css, /\.receipt-side-L \{ color: var\(--ear-l-color\)/);
  assert.match(css, /\.receipt-page \+ \.receipt-page \{[^}]*break-before: page/);
  assert.match(css, /\.document-serial-copy \{ display: none/);
  assert.match(extract('renderPricingReceipt'), /renderDocumentSerial\(cell, value/);
});

test('receipt serial paste lives inside the input wrapper; copy and paste appear on hover or keyboard focus', () => {
  for (const side of ['P', 'L']) {
    assert.match(html, new RegExp(`<span class="receipt-serial-control"><input id="receiptSerial${side}"[^>]*>[\\s\\S]*?data-paste-target="receiptSerial${side}" data-paste-format="serial" data-receipt-paste="${side}"[^>]*>Wklej</button></span>`));
  }
  const css = fs.readFileSync('styles.css', 'utf8');
  assert.match(css, /\.receipt-serial-control button \{[^}]*position: absolute; right: 6px;[^}]*opacity: 0; pointer-events: none/);
  assert.match(css, /\.receipt-serial-control:focus-within button \{ opacity: 1; pointer-events: auto/);
  assert.match(css, /#receiptModelP, #receiptSerialP\):focus,[^{]*\{[^}]*border-color: var\(--ear-p-accent\)/);
  assert.match(css, /#receiptModelL, #receiptSerialL\):focus,[^{]*\{[^}]*border-color: var\(--ear-l-accent\)/);
  assert.match(extract('renderPricingReceipt'), /button.hidden = button.disabled/);
  assert.match(extract('renderPricingReceipt'), /data-receipt-paste/);
});

test('all P/L form markers use the shared offer palette', () => {
  const css = fs.readFileSync('styles.css', 'utf8');
  assert.match(css, /--ear-p-color: #a33d35/);
  assert.match(css, /--ear-l-color: #24698c/);
  for (const [side, selectors] of [
    ['p', ['.offer-device-right > span', '.loan-side-badge.loan-side-right', '.order-side-btn.order-side-p', '.order-side-badge.order-side-p', '.pcpr-ear-P', '.receipt-side-P']],
    ['l', ['.offer-device-left > span', '.loan-side-badge.loan-side-left', '.order-side-btn.order-side-l', '.order-side-badge.order-side-l', '.pcpr-ear-L', '.receipt-side-L']]
  ]) {
    for (const selector of selectors) {
      const block = css.slice(css.indexOf(`${selector} {`)).split('}')[0];
      assert.ok(block.includes(`color: var(--ear-${side}-color)`), selector);
    }
  }
});

test('offer, loan and receipt editors use stacked P then L blocks with serial beneath model', () => {
  const html = fs.readFileSync('index.html', 'utf8');
  const css = fs.readFileSync('styles.css', 'utf8');
  for (const [startId, endId] of [['pricingOfferView', 'pricingOfferPrint'], ['pricingLoanView', 'pricingLoanPrint'], ['pricingReceiptView', 'pricingReceiptPrint']]) {
    const start = html.indexOf(`id="${startId}"`);
    const end = html.indexOf(`id="${endId}"`, start);
    assert.ok(start >= 0 && end > start, startId);
    const form = html.slice(start, end);
    assert.equal((form.match(/data-ear="P"/g) || []).length, 1, startId);
    assert.equal((form.match(/data-ear="L"/g) || []).length, 1, startId);
    assert.ok(form.indexOf('data-ear="P"') < form.indexOf('data-ear="L"'), startId);
  }
  for (const id of ['offerDeviceInput1', 'offerDeviceInput2', 'loanRightDeviceInput', 'loanRightSerialInput',
    'loanRightValueInput', 'loanLeftDeviceInput', 'loanLeftSerialInput', 'loanLeftValueInput',
    'receiptModelP', 'receiptSerialP', 'receiptModelL', 'receiptSerialL']) {
    assert.equal((html.match(new RegExp(`id="${id}"`, 'g')) || []).length, 1, `${id} is reused, never cloned`);
  }
  assert.match(css, /\.offer-side-devices\s*\{[^}]*grid-template-columns: minmax\(0, 1fr\);/);
  assert.match(css, /grid-template-areas: "side model value" "side serial maker"/);
  assert.match(css, /grid-template-areas: "side model" "side serial";/);
  assert.match(css, /grid-template-areas: "side model" "side serial" "side value" "side maker" "side purpose";/);
  assert.match(css, /\.document-device-block\[data-ear="P"\] \{[^}]*var\(--ear-p-color\)/);
  assert.match(css, /\.document-device-block\[data-ear="L"\] \{[^}]*var\(--ear-l-color\)/);
});

test('offer per-side prices follow selected slots and clear after removal', () => {
  const nodes = {offerDevicePrice1: {textContent: ''}, offerDevicePrice2: {textContent: ''}};
  const ctx = vm.createContext({document: {getElementById: id => nodes[id]},
    normalizePricingPrice: value => value === '' || value == null ? '' : Number(value),
    formatPricingAmount: value => String(value)});
  vm.runInContext(extract('updateOfferDevicePriceLabels'), ctx);
  ctx.updateOfferDevicePriceLabels([{slot: 2, record: {grossPrice: 6500}}]);
  assert.equal(nodes.offerDevicePrice1.textContent, '');
  assert.equal(nodes.offerDevicePrice2.textContent, '6500 zł');
  ctx.updateOfferDevicePriceLabels([{slot: 1, record: {grossPrice: 4200}}, {slot: 2, record: {grossPrice: 0}}]);
  assert.equal(nodes.offerDevicePrice1.textContent, '4200 zł');
  assert.equal(nodes.offerDevicePrice2.textContent, '0 zł');
  ctx.updateOfferDevicePriceLabels([]);
  assert.equal(nodes.offerDevicePrice1.textContent, '');
  assert.equal(nodes.offerDevicePrice2.textContent, '');
});

test('receipt side transfer moves a single device and swaps both model/serial pairs with autofill metadata', () => {
  const t = setup();
  t.set('receiptModelP', 'Model P'); t.set('receiptSerialP', 'P123');
  t.fields.get('receiptSerialP').dataset.receiptAuto = 'P123';
  t.ctx.transferReceiptSides();
  assert.equal(t.fields.get('receiptModelP').value, '');
  assert.equal(t.fields.get('receiptSerialP').value, '');
  assert.equal(t.fields.get('receiptModelL').value, 'Model P');
  assert.equal(t.fields.get('receiptSerialL').value, 'P123');
  assert.equal(t.fields.get('receiptSerialL').dataset.receiptAuto, 'P123');
  t.ctx.transferReceiptSides();
  assert.equal(t.fields.get('receiptSerialP').value, 'P123');
  t.set('receiptModelL', 'Model L'); t.set('receiptSerialL', 'L456');
  t.ctx.transferReceiptSides();
  assert.equal(t.fields.get('receiptModelP').value, 'Model L');
  assert.equal(t.fields.get('receiptSerialP').value, 'L456');
  assert.equal(t.fields.get('receiptModelL').value, 'Model P');
  assert.equal(t.fields.get('receiptSerialL').value, 'P123');
  assert.equal(t.ctx.pricingReceiptView.dataset.receiptManualSides, '1');
  assert.match(html, /id="receiptTransferSidesBtn"[^>]*type="button"/);
});

test('customer completion does not undo a deliberate side swap', () => {
  const t = setup();
  t.ctx.records = [
    { id: 'a', serialNumber: 'AAA', deviceName: 'Model A', customerName: 'Jan Testowy', salesInvoice: 'FS 1' },
    { id: 'b', serialNumber: 'BBB', deviceName: 'Model B', customerName: 'Jan Testowy', salesInvoice: 'FS 1' }
  ];
  t.set('receiptCustomerInput', 'Jan Testowy');
  t.ctx.completeReceiptCustomer();
  t.ctx.transferReceiptSides();
  t.ctx.completeReceiptCustomer();
  assert.equal(t.fields.get('receiptSerialP').value, 'BBB');
  assert.equal(t.fields.get('receiptSerialL').value, 'AAA');
});

test('receipt suggestions contain ten unique recipients ordered by actual pickup date, not entry date', () => {
  const { ctx } = setup();
  const rows = Array.from({ length: 12 }, (_, index) => ({ customerName: `Jan Testowy${index}`,
    pickupDate: `2026-10-${String(index + 1).padStart(2, '0')}`, deviceName: 'Model' }));
  rows.push({ customerName: 'Jan Testowy0', pickupDate: '2026-10-20', deviceName: 'Model' });
  rows.push({ customerName: 'Nie Odebrał', pickupDate: '', receivedDate: '2026-10-21' });
  rows.push({ customerName: 'Przyszły Odbiór', pickupDate: '2026-10-22' });
  rows.push({ customerName: 'Klient Zwrot', pickupDate: '2026-10-21', type: 'ZWROT' });
  rows.push({ customerName: 'Klient Ładowarka', pickupDate: '2026-10-21', deviceName: 'Charger' });
  const result = ctx.recentReceiptCustomers(rows, '', '2026-10-21');
  assert.equal(result.length, 10);
  assert.equal(result[0].customer, 'Jan Testowy0');
  assert.equal(result[1].customer, 'Jan Testowy11');
  assert.equal(new Set(result.map(entry => entry.customer)).size, 10);
  assert.equal(ctx.recentReceiptCustomers(rows, 'nieznany', '2026-10-21').length, 0);
  assert.equal(ctx.recentReceiptCustomers(rows, 'testowy1', '2026-10-21').length, 3);
  assert.match(html, /id="receiptCustomerInput"[^>]*aria-controls="receiptRecentCustomers"/);
  assert.match(extract('renderReceiptRecentCustomers'), /completeReceiptCustomer\(\)/);
  assert.match(extract('resetPricingReceipt'), /hideReceiptRecentCustomers\(\)/);
});
test('receipt is available online and offline, clears personal data, and never writes business records', () => {
  assert.match(html, /id="receiptTab"[^>]+data-view="receipt"/);
  assert.match(source, /resetPricingReceipt\(\);/);
  assert.doesNotMatch(extract('printPricingReceipt'), /upsert|persist|saveCurrent/);
  assert.match(extract('printPricingReceipt'), /validatePricingReceipt\(\)/);
  assert.match(extract('renderPricingReceipt'), /cell.textContent = value/);
  assert.match(extract('renderPricingReceipt'), /snapshot.items.length === 2/);
  const offline = fs.readFileSync('offline-forms.js', 'utf8');
  assert.match(offline, /const printOnly = kind => kind === "rodo" \|\| kind === "receipt"/);
  assert.match(offline, /if \(printOnly\(kind\)\) return null/);
  assert.match(offline, /api.validate && !api.validate\(kind\)/);
  assert.match(offline, /api.reset\("receipt"\)/);
});

test('all personal form inputs format names, phones and address parts live without touching models, emails or invalid phones',()=>{
  const ctx=vm.createContext({Event});
  for(const name of ['titleCaseName','titleCaseNameInput','pcprPhoneDigits','pcprDigitGroups','formatPcprPhone','formatPcprPostalCode','formatPersonalFormInput'])vm.runInContext(extract(name),ctx);
  function field(id,value,dataset={}){return {id,value,dataset,type:'text',selectionStart:2,selectionEnd:2,selectionDirection:'none',setSelectionRange(a,b){this.selectionStart=a;this.selectionEnd=b;},dispatchEvent(){}};}
  for(const id of ['offerCustomerInput','loanCustomerInput','orderCustomerInput','complaintCustomerInput','receiptCustomerInput','rodoNameInput','capdPatientInput','thiCustomerInput','trqCustomerInput','clientName','customerName','repairCustomerName','demoCurrentUser']){
    const input=field(id,'jan kowalski-mikosz ');ctx.formatPersonalFormInput({target:input,type:'input'});
    assert.equal(input.value,'Jan Kowalski-Mikosz ',id);assert.equal(input.selectionStart,2);
  }
  for(const id of ['loanPhoneInput','orderPhoneInput','complaintPhoneInput','rodoPhoneInput','clientPhone','repairPhone']){
    const input=field(id,'500600800');input.selectionStart=input.selectionEnd=9;
    ctx.formatPersonalFormInput({target:input,type:'input'});assert.equal(input.value,'500 600 800',id);assert.equal(input.selectionStart,11);
  }
  for(const value of ['jan@example.test','500600800123','+44 123 456 789']){
    const input=field('loanPhoneInput',value);ctx.formatPersonalFormInput({target:input,type:'input'});assert.equal(input.value,value);
  }
  for(const [kind,value,expected]of [['street','ul. kościuszki','ul. Kościuszki'],['city','żywiec','Żywiec'],['houseNumber','12a','12A'],['flatNumber','3b','3B'],['postalCode','43300','43-300']]){
    const input=field('part',value,{addressPart:kind});ctx.formatPersonalFormInput({target:input,type:'input'});assert.equal(input.value,expected);
  }
  const model=field('deviceName','audeo i90');ctx.formatPersonalFormInput({target:model,type:'input'});assert.equal(model.value,'audeo i90');
  const composing=field('clientName','jan');ctx.formatPersonalFormInput({target:composing,type:'input',isComposing:true});assert.equal(composing.value,'jan');
});

test('five-part shared addresses retain canonical strings, history completion, manual typing and legacy data',()=>{
  const fields=Object.fromEntries(['street','houseNumber','flatNumber','postalCode','city'].map(key=>[key,{value:'',setCustomValidity(){},addEventListener(){}}]));
  const input={value:'ul. Testowa 12A/3, 43-300 Bielsko-Biała',dataset:{},dispatchEvent(){}};
  const hint={hidden:true,textContent:''};
  const root={dataset:{addressInput:'loanAddressInput'},querySelector:selector=>selector==='.structured-address-hint'?hint:fields[selector.match(/="(.+)"/)[1]]};
  const ctx=vm.createContext({Event,document:{getElementById:()=>input},normalizeLoanHistoryText:value=>String(value||'').trim().replace(/\s+/gu,' '),
    formatLoanStreet:value=>value.startsWith('ul.')?value:`ul. ${value}`,normalizePcprCity:value=>value,knownPostalAddresses:()=>[],suggestPostalCode:()=>({code:''})});
  for(const name of ['titleCaseName','pcprStreetAddressParts','formatPcprPostalCode','postalAddressParts','structuredAddressNodes','structuredAddressValue','syncStructuredAddress','commitStructuredAddress'])vm.runInContext(extract(name),ctx);
  ctx.syncStructuredAddress(root);assert.equal(fields.street.value,'ul. Testowa');assert.equal(fields.houseNumber.value,'12A');assert.equal(fields.flatNumber.value,'3');
  fields.street.value='Nowa ';ctx.commitStructuredAddress(root);ctx.syncStructuredAddress(root);assert.equal(fields.street.value,'Nowa ');
  fields.street.value='Nowa';fields.houseNumber.value='9b';fields.flatNumber.value='4a';ctx.commitStructuredAddress(root,true);
  assert.equal(input.value,'ul. Nowa 9B/4A, 43-300 Bielsko-Biała');
  input.value='nietypowy adres ???';ctx.syncStructuredAddress(root);assert.equal(fields.street.value,input.value);assert.equal(hint.hidden,false);
  input.value='';ctx.syncStructuredAddress(root);assert.ok(Object.values(fields).every(field=>field.value===''));
  for(const prefix of ['loan','receipt','rodo','capd'])assert.ok(html.includes(`id="${prefix}AddressHouseInput"`)&&html.includes(`id="${prefix}AddressFlatInput"`));
  assert.match(html,/id="clientStreet" type="hidden"/);assert.match(html,/id="clientHouseNumber"/);assert.match(html,/id="clientFlatNumber"/);
});

test('personal form phones require nine Polish digits, preserve prefixes, landlines and the loan email option',()=>{
  const ctx=vm.createContext({});vm.runInContext(extract('personalFormPhoneMessage'),ctx);
  for(const phone of ['', '500600800','500 600 800','33 815 33 55','+48 500600800','0048500600800','48500600800','+44 7700 900123'])assert.equal(ctx.personalFormPhoneMessage(phone),'',phone);
  for(const phone of ['50060080','5006008000','500600800123','+48 50060080','+48 5006008000','123abc456789','500+600800','++48500600800','+48500+600800','---'])assert.match(ctx.personalFormPhoneMessage(phone),/9 cyfr/,phone);
  assert.equal(ctx.personalFormPhoneMessage('jan@example.test',true),'');
  assert.match(ctx.personalFormPhoneMessage('jan@example.test'),/9 cyfr/);
  assert.match(ctx.personalFormPhoneMessage('jan@',true),/e-mail/);
});

test('form phone validation blocks save and print without truncating the number and recovers after correction',()=>{
  let reports=0,focuses=0;
  const input={id:'orderPhoneInput',type:'text',value:'500600800123',classList:{toggle(){}},setCustomValidity(message){this.message=message;},setAttribute(){},removeAttribute(){},focus(){focuses++;},reportValidity(){reports++;}};
  const ctx=vm.createContext({document:{getElementById:()=>input}});
  for(const name of ['personalFormPhoneMessage','validatePersonalFormPhone','guardPersonalFormPhoneAction'])vm.runInContext(extract(name),ctx);
  for(const id of ['savePricingLoanBtn','printPricingLoanBtn','savePricingOrderBtn','printPricingOrderBtn','savePricingComplaintBtn','printPricingComplaintBtn','printRodoBtn','saveRepairBtn','savePcprBtn']){
    let prevented=false,stopped=false;
    ctx.guardPersonalFormPhoneAction({type:'click',target:{closest:()=>({id})},preventDefault(){prevented=true;},stopImmediatePropagation(){stopped=true;}});
    assert.equal(prevented,true,id);assert.equal(stopped,true,id);assert.equal(input.value,'500600800123');
  }
  for(const id of ['repairForm','pcprForm','clientsForm']){
    let prevented=false;
    ctx.guardPersonalFormPhoneAction({type:'submit',target:{id},preventDefault(){prevented=true;},stopImmediatePropagation(){}});
    assert.equal(prevented,true,id);
  }
  assert.ok(reports>0);assert.equal(reports,focuses);
  input.value='500 600 800';assert.equal(ctx.validatePersonalFormPhone(input,true),true);assert.equal(input.message,'');
  input.value='';assert.equal(ctx.validatePersonalFormPhone(input,true),true);
  input.value='jan@example.test';input.id='loanPhoneInput';assert.equal(ctx.validatePersonalFormPhone(input,true),true);
  const offline=source.slice(source.indexOf('validate: kind => {'),source.indexOf('renderApp: () => render()',source.indexOf('validate: kind => {')));
  assert.match(offline,/validatePersonalFormPhone/);
});
