const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const app = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

function patientSaveContext() {
  const functionSource = name => {
    const start = app.search(new RegExp(`^(?:async )?function ${name}\\(`, 'm'));
    const rest = app.slice(start);
    return rest.slice(0, rest.slice(1).search(/\n(?:async )?function /) + 1);
  };
  const writes = [], alerts = [];
  const scope = vm.createContext({
    CAPD_PERFORMED_EXAM_LABELS: {}, CAPD_HISTORY_STATUS_LABELS: {PRZED_BADANIEM: 'Przed badaniem', OPIS: 'Opis', DO_ODBIORU: 'Do odbioru', ODEBRANO: 'Odebrano'},
    normalizeLoanHistoryText: value => String(value || ''), titleCaseName: value => String(value || '').trim(),
    normalize: value => String(value || '').toLowerCase(), isoDateForSave: value => String(value || ''),
    documentLocationKey: value => String(value || ''), normalizeCapdPractitioner: () => ({}),
    capdRichTextPlainText: value => String(value || ''), capdPlainTextToHtml: value => String(value || ''), sanitizeCapdRichText: value => String(value || ''),
    makeId: () => 'test-id', capdHistory: [], activeCapdHistoryId: '', currentSupabaseUser: {id: 'test-user'},
    capdPatientInput: {focus() {}}, capdParentPhoneInput: {value: ''}, validatePersonalFormPhone: () => true,
    capdPeselInput: {value: '', focus() {}}, capdPractitionerShortcutButtons: [],
    saveCapdHistoryBtn: {textContent: 'Zapisz', disabled: false}, linkCapdExaminerToProfile() {},
    parseCapdPesel: value => value === 'VALID' ? {birthDate: '2020-01-01'} : null,
    isFullPersonName: value => String(value).trim().split(/\s+/).length >= 2,
    saveLocalCapdHistory() {}, renderCapdHistory() {}, renderCapdPractitionerProfiles() {},
    restoreCapdHistoryEntry: entry => {scope.restored = entry;},
    confirm: () => true, alert: message => alerts.push(message),
    currentCapdSnapshot: () => structuredClone(scope.raw),
    persistCapdHistoryEntry: async entry => writes.push(structuredClone(entry)),
    raw: {id: 'patient-1', patient: 'Jan Testowy', pesel: '', testDate: '', results: [], examiner: '', location: ''}
  });
  for (const name of ['normalizeCapdHistoryEntry', 'normalizeCapdHistory', 'saveCurrentCapdToHistory', 'changeCapdHistoryStatus']) vm.runInContext(functionSource(name), scope);
  return {scope, writes, alerts};
}

test('APD saves only patient name without PESEL, date, examiner or results and retains it on reload', async () => {
  const {scope, writes} = patientSaveContext();
  await scope.saveCurrentCapdToHistory();
  assert.equal(writes.length, 1);
  const patient = writes[0];
  assert.equal(patient.registrationOnly, true);
  assert.equal(patient.status, 'PRZED_BADANIEM');
  assert.equal(patient.testDate, '');
  assert.equal(patient.pesel, '');
  assert.equal(patient.examiner, '');
  const reloaded = scope.normalizeCapdHistory([patient]);
  assert.equal(reloaded.length, 1);
  assert.equal(reloaded[0].patient, 'Jan Testowy');
});

test('APD retains an optional parent through registration, editing and history reload without inferring one', async () => {
  const {scope, writes} = patientSaveContext();
  assert.equal(scope.normalizeCapdHistoryEntry({...scope.raw, registrationOnly:true}).parent, '');
  scope.raw.parent = 'Anna Testowa';
  scope.raw.parentPhone = '500 600 700';
  await scope.saveCurrentCapdToHistory();
  assert.equal(writes[0].parent, 'Anna Testowa');
  assert.equal(writes[0].parentPhone, '500 600 700');
  assert.equal(scope.normalizeCapdHistory(writes)[0].parentPhone, '500 600 700');
  assert.equal(scope.normalizeCapdHistory(writes)[0].parent, 'Anna Testowa');
  scope.raw.parent = '';
  await scope.saveCurrentCapdToHistory();
  assert.equal(writes[1].parent, '');
  assert.equal(scope.normalizeCapdHistoryEntry({...scope.raw, registrationOnly:true, parent:'A'.repeat(200)}).parent.length, 160);
  assert.match(html, /id="capdParentInput"[^>]*maxlength="160"[^>]*autocomplete="off"/);
  assert.match(html, /id="capdReportParentRow"[^>]*hidden/);
  assert.match(app, /capdParentInput\.value = historyEntry\.parent/);
  assert.match(app, /parent: titleCaseName\(capdParentInput\?\.value \|\| ""\)\.slice\(0, 160\)/);
  assert.match(app, /capdReportParent\.textContent = parent/);
  assert.match(app, /capdReportParentRow\.hidden = !parent && !parentPhone/);
  assert.match(html, /id="capdParentPhoneInput" type="tel" data-person-format="phone"/);
  assert.match(app, /capdParentPhoneInput\.value = historyEntry\.parentPhone/);
  assert.equal(scope.normalizeCapdHistoryEntry({...scope.raw, registrationOnly:true, parentPhone:''}).parentPhone, '');
});

test('patient registration preserves planned date separately and turns into study on same ID', async () => {
  const {scope, writes} = patientSaveContext();
  scope.raw.testDate = '2026-11-01';
  await scope.saveCurrentCapdToHistory();
  assert.equal(writes[0].plannedTestDate, '2026-11-01');
  assert.equal(writes[0].testDate, '');
  scope.raw.results = [{code: 'TRW', value: '450', unit: 'ms'}];
  await scope.saveCurrentCapdToHistory();
  assert.equal(writes.length, 1, 'actual results still require valid identity');
  scope.capdPeselInput.value = 'VALID'; scope.raw.pesel = '12345678901';
  scope.raw.examiner = 'Osoba Testowa'; scope.raw.location = 'P63';
  await scope.saveCurrentCapdToHistory();
  assert.equal(writes.length, 2);
  assert.equal(writes[1].id, writes[0].id);
  assert.equal(writes[1].registrationOnly, false);
  assert.equal(writes[1].status, 'OPIS');
  assert.equal(writes[1].testDate, '2026-11-01');
  assert.equal(scope.capdHistory.length, 1);
});

test('APD refuses saving an entered invalid parent phone without making the optional field mandatory', async () => {
  const {scope,writes}=patientSaveContext();scope.validatePersonalFormPhone=()=>false;
  await scope.saveCurrentCapdToHistory();assert.equal(writes.length,0);
  scope.validatePersonalFormPhone=()=>true;await scope.saveCurrentCapdToHistory();assert.equal(writes.length,1);
});

test('incomplete name, invalid optional PESEL and premature ready stage are rejected', async () => {
  const {scope, writes} = patientSaveContext();
  scope.raw.patient = 'Jan'; await scope.saveCurrentCapdToHistory(); assert.equal(writes.length, 0);
  scope.raw.patient = 'Jan Testowy'; scope.raw.pesel = '123'; scope.capdPeselInput.value = '123';
  await scope.saveCurrentCapdToHistory(); assert.equal(writes.length, 0);
  scope.raw.pesel = ''; scope.capdPeselInput.value = '';
  await scope.saveCurrentCapdToHistory(); assert.equal(writes.length, 1);
  const control = {value: 'DO_ODBIORU'};
  await scope.changeCapdHistoryStatus('patient-1', 'DO_ODBIORU', control);
  assert.equal(writes.length, 1);
  assert.equal(control.value, 'PRZED_BADANIEM');
});

test('APD double click cannot send a second save while first is pending', async () => {
  const {scope} = patientSaveContext(); let release, count = 0;
  scope.persistCapdHistoryEntry = () => {count++; return new Promise(resolve => {release = resolve;});};
  const first = scope.saveCurrentCapdToHistory();
  await scope.saveCurrentCapdToHistory();
  assert.equal(count, 1);
  release(); await first;
  assert.equal(scope.saveCurrentCapdToHistory.pending, false);
});
const values = app.slice(app.indexOf('const CAPD_NORMATIVE_VALUES ='), app.indexOf('const CAPD_NORM_CODES ='));
const lookup = app.slice(app.indexOf('function capdNormSourceAge('), app.indexOf('function capdNumberValues('));
const evaluation = app.slice(app.indexOf('function capdNumberValues('), app.indexOf('function ensureCapdNormEditors('));
const context = vm.createContext({ normalize: value => String(value || '').toLowerCase() });
const titleContext = vm.createContext({});
vm.runInContext(app.slice(app.indexOf('function capdPractitionerTitle('), app.indexOf('function renderCapdReport(')), titleContext);
test('APD footer assigns the combined profession only to Justyna', () => {
  assert.equal(titleContext.capdPractitionerTitle('Justyna Testowa'), 'Protetyk słuchu/logopeda:');
  assert.equal(titleContext.capdPractitionerTitle(' JUSTYNA Testowa '), 'Protetyk słuchu/logopeda:');
  assert.equal(titleContext.capdPractitionerTitle('Dorota Testowa'), 'Protetyk słuchu:');
  assert.equal(titleContext.capdPractitionerTitle(''), 'Protetyk słuchu:');
});
vm.runInContext(`${values}\n${lookup}\n${evaluation}\nglobalThis.normFor = capdNormDefinition; globalThis.evaluate = capdResultEvaluation; globalThis.conclusion = capdAbnormalConclusionText;`, context);

test('APD uses only published Neuroflow norms for new results', () => {
  assert.equal(context.normFor('TRW', 6).value, '≤ 585,20');
  assert.equal(context.normFor('ASPN-S', 4).value, '≤ 4,66');
  assert.equal(context.normFor('GDT', 8).value, '≤ 10,00');
  assert.equal(context.normFor('ASPN-Z', 6), null);
  assert.equal(context.normFor('TRW', 13), null);
  assert.doesNotMatch(app, /CAPD_LEGACY_NORMATIVE_VALUES|capdNormVersionSelect|Stare normy/);
  assert.doesNotMatch(html, /capdNormVersionSelect|Stara – orientacyjna/);
});

test('the supplied PDF is a separate norm set, with empty cells and the 11-plus group preserved', () => {
  assert.equal(context.normFor('TRW', 5, 'table-pdf').value, '≤ 650');
  assert.equal(context.normFor('TRS', 6, 'table-pdf').value, '≤ 575');
  assert.equal(context.normFor('ASPN-S', 7, 'table-pdf').value, '≤ -1');
  assert.equal(context.normFor('ASPN-Z', 6, 'table-pdf').value, '≤ 1');
  assert.equal(context.normFor('DDT', 6, 'table-pdf').value, 'P ≥ 65; L ≥ 45');
  assert.equal(context.normFor('FPT', 7, 'table-pdf').value, '≥ 50');
  assert.equal(context.normFor('GDT', 8, 'table-pdf').value, '≤ 8');
  assert.equal(context.normFor('DLF', 10, 'table-pdf').value, '≤ 25');
  assert.match(context.normFor('DLF', 8, 'table-pdf').note, /1000 Hz/);
  assert.equal(context.normFor('ASPN-S', 17, 'table-pdf').value, '≤ -3');
  assert.equal(context.normFor('DDT', 17, 'table-pdf').value, 'P ≥ 80; L ≥ 70');
  assert.equal(context.normFor('TRW', 4, 'table-pdf'), null);
  assert.equal(context.normFor('ASPN-Z', 5, 'table-pdf'), null);
  assert.equal(context.normFor('GDT', 7, 'table-pdf'), null);
  assert.equal(context.normFor('TRW', 6).value, '≤ 585,20');
  assert.match(html, /id="capdNormSourceSelect"/);
  assert.match(app, /normSource: entry\.normSource === "table-pdf"/);
  assert.match(app, /capdNormSourceSelect\.value = historyEntry\.normSource/);
});

test('The adult reference has no child thresholds or automatic pediatric conclusions', () => {
  for (const source of ['neuroflow', 'table-pdf']) {
    for (const age of [18, 34, 75]) {
      for (const code of ['TRW', 'TRS', 'ASPN-S', 'ASPN-Z', 'DDT', 'FPT', 'GDT', 'DLF']) {
        assert.equal(context.normFor(code, age, source), null, `${source} / ${age} / ${code}`);
      }
    }
  }
  const results = [{code: 'TRW', value: '420', norm: '≤ 400', unit: 'ms'}];
  assert.equal(context.evaluate('TRW', '420', ''), '');
  assert.equal(context.evaluate('TRW', '420', '≤ 400'), 'bad', 'verified thresholds can still be entered manually');
  const adult = context.capdSuggestedConclusionText(18, 'features', results, true);
  assert.match(adult, /Opis wyników – osoba dorosła/);
  assert.match(adult, /TRW: 420 ms; wpisana norma: ≤ 400 ms \(poza wpisaną normą\)/);
  assert.doesNotMatch(adult, /dzieck|szkol|MTR|cechy centralnych/i);
  assert.notEqual(context.capdSuggestedConclusionText(17, 'features', results), '');
  assert.match(html, /<option value="18">Dorośli \(18\+\)<\/option>/);
});

test('Adult description reports only recorded tests and leaves missing norms unassessed', () => {
  const propose = results => context.capdSuggestedConclusionText(42, '', results);
  assert.equal(propose([{code: 'TRS', value: ' ', norm: '≤ 400'}]), '');
  const report = propose([
    {code: 'TRW', value: '420', norm: '', unit: 'ms'},
    {code: 'TRS', value: '400', norm: '≤ 400', unit: 'ms'},
    {code: 'ASPN-S', value: '-3', norm: '≤ -2', unit: 'dB SNR'},
    {code: 'GDT', value: '', norm: '≤ 8', unit: 'ms'}
  ]);
  assert.match(report, /TRW: 420 ms \(bez porównania z normą\)/);
  assert.match(report, /TRS: .*na granicy wpisanej normy/);
  assert.match(report, /ASPN-S: .*w granicach wpisanej normy/);
  assert.doesNotMatch(report, /GDT:/);
  assert.match(report, /nie przesądza o rozpoznaniu APD/);
});

test('Adult DDT lists the two ears independently, including any result without comparison', () => {
  const report = context.capdSuggestedConclusionText(42, '', [
    {code: 'DDT', value: 'P: 85; L: 79', norm: 'P ≥ 85; L ≥ 80', unit: '%'}
  ]);
  assert.match(report, /P: na granicy wpisanej normy; L: poza wpisaną normą/);
  assert.equal(context.capdEvaluationForAge(42, 'DDT', 'L: 90', 'P ≥ 85; L ≥ 80'), '');
  assert.equal(context.capdEvaluationForAge(42, 'TRW', '400', '300–500'), '');
});

test('Switching from 17 to 18 clears prior norms, but keeps manual norms within the adult group', () => {
  const calls = [];
  const c = vm.createContext({
    capdScopePanel: {dataset: {}}, capdScopeTitle: {}, capdScopeDescription: {},
    capdNormAgeSelect: {}, capdAgeInput: {value: '17'}, capdForm: {dataset: {normAge: '13'}},
    document: {querySelector: () => null}, capdNormSourceAge: context.capdNormSourceAge,
    syncCapdNormsForAge: options => calls.push(options.force), renderCapdNormReference() {}, renderCapdReport() {}
  });
  vm.runInContext(app.slice(app.indexOf('function updateCapdScope('), app.indexOf('function capdAgeValue(')), c);
  c.updateCapdScope();
  assert.equal(c.capdNormAgeSelect.value, '13');
  c.capdAgeInput.value = '18'; c.updateCapdScope();
  assert.equal(c.capdNormAgeSelect.value, '18');
  assert.match(c.capdScopeDescription.textContent, /Progi dla dzieci nie zostaną podstawione/);
  c.capdAgeInput.value = '42'; c.updateCapdScope();
  assert.deepEqual(calls, [false, true, false]);
});

test('APD proposes text only for results outside an entered norm', () => {
  const results = [
    { code: 'TRW', value: '730', norm: '≤ 721,85', unit: 'ms' },
    { code: 'TRS', value: '450', norm: '≤ 550', unit: 'ms' },
    { code: 'ASPN-S', value: '4', norm: '', unit: 'dB SNR' }
  ];
  const text = context.conclusion(5, '', results);
  assert.match(text, /TRW \(wynik 730 ms; norma ≤ 721,85 ms\)/);
  assert.doesNotMatch(text, /TRS \(wynik/);
  assert.doesNotMatch(text, /ASPN-S \(wynik/);
  assert.doesNotMatch(text, /cechy centralnych|ryzyko centralnych/);
  assert.equal(context.conclusion(5, '', results.slice(1)), '');
});

test('APD diagnostic wording remains an age-limited manual choice', () => {
  const results = [{ code: 'FPT', value: '20', norm: '≥ 40', unit: '%' }];
  assert.match(context.conclusion(5, 'risk', results), /ryzyko centralnych/);
  assert.doesNotMatch(context.conclusion(5, 'features', results), /cechy centralnych/);
  assert.match(context.conclusion(8, 'features', results), /cechy centralnych/);
  assert.doesNotMatch(context.conclusion(8, 'risk', results), /ryzyko centralnych/);
  assert.match(html, /id="capdConclusionType"/);
  assert.match(html, /id="capdInsertConclusionBtn"/);
});

test('new APD descriptions select impaired functions and recommendations from the supplied document', () => {
  const results = [{code: 'ASPN-S', value: '8', norm: '≤ 4', unit: 'dB SNR'}];
  const text = context.capdSuggestedConclusionText(8, '', results);
  assert.match(text, /rozumienia słów w hałasie/);
  assert.match(text, /Zalecenia/);
  assert.match(text, /502 605 663/);
  assert.doesNotMatch(text, /tu można wymienić|Muzyczny Trening Ruchowy/);
  assert.match(context.capdSuggestedConclusionText(8, '', results, true), /Muzyczny Trening Ruchowy/);
});

test('normal APD wording requires all supplied results to be evaluated and within norms', () => {
  const good = [{code: 'TRS', value: '450', norm: '≤ 550', unit: 'ms'}];
  assert.match(context.capdSuggestedConclusionText(8, '', good), /Uzyskane wyniki mieszczą się w normach wiekowych/);
  assert.match(context.capdSuggestedConclusionText(8, '', good, true), /Muzyczny Trening Ruchowy/);
  assert.equal(context.capdSuggestedConclusionText(null, '', good), '');
  assert.equal(context.capdNormalConclusionText([]), '');
  assert.equal(context.capdNormalConclusionText([...good, {code: 'FPT', value: '', norm: '≥ 50'}]), '');
  assert.equal(context.capdNormalConclusionText([...good, {code: 'FPT', value: '60', norm: ''}]), '');
  assert.equal(context.capdNormalConclusionText([{code: 'DDT', value: 'P: 80', norm: 'P ≥ 60; L ≥ 35'}]), '');
  assert.match(html, /capd-report-interpretation/);
  assert.ok(html.indexOf('capd-report-interpretation') < html.indexOf('<h3>Opis badania i wnioski</h3>'));
});

test('DDT names only the ear with an abnormal entered result', () => {
  const result = { code: 'DDT', value: 'L: 20', norm: 'P ≥ 60; L ≥ 35', unit: '%' };
  assert.equal(context.evaluate('DDT', result.value, result.norm), 'bad');
  const text = context.conclusion(8, '', [result]);
  assert.match(text, /ucha lewego/);
  assert.doesNotMatch(text, /obu uszu|ucha prawego/);
});

test('APD marks equality with the entered limit, never an arbitrary near-limit margin', () => {
  for (const code of ['TRW', 'TRS', 'ASPN-S', 'ASPN-Z', 'GDT', 'DLF']) {
    assert.equal(context.evaluate(code, '10', '≤ 10'), 'borderline', code);
    assert.equal(context.evaluate(code, '9,99', '≤ 10'), 'good', code);
    assert.equal(context.evaluate(code, '10,01', '≤ 10'), 'bad', code);
  }
  assert.equal(context.evaluate('FPT', '50', '≥ 50'), 'borderline');
  assert.equal(context.evaluate('FPT', '50,01', '≥ 50'), 'good');
  assert.equal(context.evaluate('FPT', '49,99', '≥ 50'), 'bad');
  assert.equal(context.evaluate('TRW', '585.20', '≤ 585,20'), 'borderline');
  assert.equal(context.evaluate('ASPN-S', '-3', '≤ -3'), 'borderline');
  assert.equal(context.evaluate('ASPN-S', '-3,01', '≤ -3'), 'good');
  assert.equal(context.evaluate('ASPN-S', '-2,99', '≤ -3'), 'bad');
  assert.equal(context.evaluate('ASPN-Z', '0', '≤ 0'), 'borderline');
  for (const [value, norm] of [['', '≤ 10'], ['10', ''], ['10', '≤'], ['opis', '≤ 10'], ['10', 'Ocena jakościowa']]) {
    assert.equal(context.evaluate('TRW', value, norm), '');
  }
  assert.equal(context.capdEvaluationLabel('borderline'), 'Na granicy normy');
});

test('DDT outside either ear always overrides a boundary value in the other ear', () => {
  const norm = 'P ≥ 65; L ≥ 45';
  assert.equal(context.evaluate('DDT', 'P: 65; L: 50', norm), 'borderline');
  assert.equal(context.evaluate('DDT', 'P: 70; L: 45', norm), 'borderline');
  assert.equal(context.evaluate('DDT', 'P: 65; L: 45', norm), 'borderline');
  assert.equal(context.evaluate('DDT', 'P: 65; L: 44', norm), 'bad');
  assert.equal(context.evaluate('DDT', 'P: 64; L: 45', norm), 'bad');
  assert.equal(context.evaluate('DDT', 'P: 70; L: 50', norm), 'good');
  assert.equal(context.capdNormalConclusionText([{code: 'DDT', value: 'P: 65', norm}]), '', 'partial DDT cannot produce a complete normal/boundary conclusion');
});

test('boundary conclusions name the tests and do not reuse unqualified normal or abnormal conclusions', () => {
  const results = [{code: 'TRW', value: '585,20', norm: '≤ 585,20', unit: 'ms'},
    {code: 'TRS', value: '450', norm: '≤ 550', unit: 'ms'}];
  const text = context.capdSuggestedConclusionText(6, '', results);
  assert.match(text, /Wyniki na granicy normy: TRW/);
  assert.match(text, /nie oznacza przekroczenia normy/);
  assert.doesNotMatch(text, /prawidłowe funkcjonowanie|Nie ma obecnie wskazań|Wyniki poza normą/);
  assert.equal(context.capdAbnormalResults(results).length, 0);
  assert.equal(context.capdNormalConclusionText([...results, {code: 'FPT', value: '', norm: '≥ 50'}]), '');
  const mixed = context.capdSuggestedConclusionText(6, '', [...results, {code: 'FPT', value: '20', norm: '≥ 50', unit: '%'}]);
  assert.match(mixed, /Wyniki poza normą: FPT/);
  assert.match(mixed, /Wyniki na granicy normy: TRW/);
});

test('printed boundary values have an explicit text label as well as their color', () => {
  const start = app.indexOf('function appendCapdReportResultCell('), rest = app.slice(start);
  const fn = rest.slice(0, rest.indexOf('\nfunction ', 1));
  const scope = vm.createContext({capdEvaluationLabel: value => context.capdEvaluationLabel(value),
    document: {createElement: () => ({children: [], append(...items) {this.children.push(...items);}})}});
  vm.runInContext(fn, scope);
  const row = {children: [], append(item) {this.children.push(item);}};
  scope.appendCapdReportResultCell(row, '10', 'ms', 'borderline');
  assert.equal(row.children[0].className, 'capd-report-result borderline');
  assert.equal(row.children[0].children[2].textContent, 'Na granicy normy');
  scope.appendCapdReportResultCell(row, '9', 'ms', 'good');
  assert.equal(row.children[1].children.length, 2);
  const css = fs.readFileSync(path.join(root, 'styles.css'), 'utf8');
  assert.match(css, /\.capd-evaluation-badge\[data-evaluation="borderline"\]/);
  assert.match(css, /\.capd-report-result\.borderline strong/);
});

test('APD keeps examination location and examiner in the form, history, and report', () => {
  assert.match(html, /<input id="capdLocationInput" type="hidden" value="P63">/);
  assert.doesNotMatch(html, /class="capd-location-field|<span>Miejsce<\/span>\s*<select id="capdLocationInput"/);
  assert.match(html, /<input id="capdExaminerInput" type="hidden">/);
  assert.doesNotMatch(html, /id="capdExaminerSelect"|Osoba wykonująca badanie \*/);
  assert.doesNotMatch(html, /id="capdPractitionerProfileSelect"|Wybierz z zapisanych profili/);
  assert.ok(html.indexOf('class="capd-practitioner-shortcuts"') > html.indexOf('aria-label="Opis badania i wnioski"'));
  assert.match(html, /<fieldset class="capd-performed-exams private-form-wide">[\s\S]*?<\/fieldset>\s*<section class="capd-rich-text-field private-form-wide"/);
  assert.match(html, /id="capdExaminerBadgeName">Nie wybrano/);
  assert.match(app, /capdExaminerBadgeName\.textContent = titleCaseName\(capdExaminerInput\?\.value \|\| ""\)/);
  assert.doesNotMatch(html, /id="capdReportLocation"|id="capdReportExaminer"/);
  assert.match(html, /id="capdReportPractitionerName"/);
  assert.match(html, /id="capdReportPractitionerAddress"/);
  assert.match(app, /location: documentLocationKey\(capdLocationInput\?\.value\)/);
  assert.match(app, /examiner: titleCaseName\(capdExaminerInput\?\.value \|\| ""\)/);
  assert.match(app, /location: documentLocationKey\(entry\.location\)/);
  assert.match(app, /examiner: titleCaseName\(entry\.examiner \|\| ""\)/);
  assert.match(app, /capdLocationInput\.value = historyEntry\.location \|\| "P63"/);
  assert.match(app, /if \(!registrationOnly && !snapshot\.location\)/);
  assert.match(app, /if \(!registrationOnly && !snapshot\.examiner\)/);
});

test('APD records only confirmed preliminary examinations', () => {
  for (const code of ['OTOSKOPIA', 'AUDIOMETRIA_TONALNA', 'TYMPANOMETRIA', 'UCL']) {
    assert.match(html, new RegExp(`data-capd-performed-exam="${code}"`));
    assert.match(html, new RegExp(`data-capd-performed-exam-note="${code}"`));
  }
  assert.match(html, /id="capdReportPerformedExams"[^>]*hidden/);
  const labels = app.slice(app.indexOf('const CAPD_PERFORMED_EXAM_LABELS ='), app.indexOf('const SUPABASE_APP_ACCESS_TABLE'));
  const practitioner = app.slice(app.indexOf('function normalizeCapdPractitioner('), app.indexOf('function currentCapdPractitioner('));
  const normalizer = app.slice(app.indexOf('function normalizeCapdHistoryEntry('), app.indexOf('function normalizeCapdHistory('));
  const history = vm.createContext({
    normalizeLoanHistoryText: value => String(value || ''),
    titleCaseName: value => String(value || ''),
    isoDateForSave: value => String(value || ''),
    documentLocationKey: value => String(value || ''),
    capdRichTextPlainText: value => String(value || ''),
    capdPlainTextToHtml: value => String(value || ''),
    sanitizeCapdRichText: value => String(value || ''),
    CAPD_HISTORY_STATUS_LABELS: {},
    makeId: () => 'test-id'
  });
  vm.runInContext(`${labels}\n${practitioner}\n${normalizer}\nglobalThis.normalizeEntry = normalizeCapdHistoryEntry;`, history);
  const base = { patient: 'Test', pesel: '12345678901', testDate: '2026-10-01' };
  assert.deepEqual(Array.from(history.normalizeEntry(base).performedExams), []);
  assert.deepEqual(Object.keys(history.normalizeEntry(base).performedExamNotes), []);
  assert.deepEqual(
    Array.from(history.normalizeEntry({ ...base, performedExams: ['OTOSKOPIA', 'UCL', 'UCL', 'NIEZNANE', 'TYMPANOMETRIA'] }).performedExams),
    ['OTOSKOPIA', 'UCL', 'TYMPANOMETRIA']
  );
  const saved = history.normalizeEntry({
    ...base,
    performedExams: ['AUDIOMETRIA_TONALNA'],
    performedExamNotes: { AUDIOMETRIA_TONALNA: '  Wynik po weryfikacji  ', TYMPANOMETRIA: 'Niepotwierdzone' }
  });
  assert.equal(saved.performedExamNotes.AUDIOMETRIA_TONALNA, 'Wynik po weryfikacji');
  assert.equal(saved.performedExamNotes.TYMPANOMETRIA, undefined);
  assert.deepEqual(Object.keys(history.normalizeEntry({ ...base, performedExams: ['AUDIOMETRIA_TONALNA'] }).performedExamNotes), []);
  assert.match(app, /Wstaw opis wyniku w normie|Próg słyszenia w normie/);
});

test('APD stage filter includes registration before testing', () => {
  const filter = html.slice(html.indexOf('id="capdHistoryStatusFilter"'), html.indexOf('id="capdHistoryList"'));
  assert.equal((filter.match(/data-stage=/g) || []).length, 5);
  for (const value of ['', 'PRZED_BADANIEM', 'OPIS', 'DO_ODBIORU', 'ODEBRANO']) assert.ok(filter.includes(`data-stage="${value}"`));
  assert.match(filter, /aria-pressed="true">Wszystkie/);
  assert.match(app, /capdHistoryStatusFilter\?\.dataset.value/);
});

test('APD records pickup time and clears it when reopening the study', async () => {
  const source = app.slice(app.indexOf('async function changeCapdHistoryStatus('), app.indexOf('function capdPhoneNotifiedForPickup('));
  const scope = vm.createContext({
    CAPD_HISTORY_STATUS_LABELS: { OPIS: 'Opis', ODEBRANO: 'Odebrano' },
    capdHistory: [{ id: 'study', status: 'OPIS', results: [{code: 'TRW', value: '400'}] }],
    currentSupabaseUser: { email: 'test' }, currentWorkstationName: () => 'P63',
    normalizeCapdHistoryEntry: entry => entry, normalizeCapdHistory: entries => entries,
    persistCapdHistoryEntry: async () => {}, saveLocalCapdHistory() {}, renderCapdHistory() {}, alert() {}
  });
  vm.runInContext(source, scope);
  await scope.changeCapdHistoryStatus('study', 'ODEBRANO', {});
  assert.equal(scope.capdHistory[0].pickedUpAt, scope.capdHistory[0].statusUpdatedAt);
  assert.ok(Number.isFinite(Date.parse(scope.capdHistory[0].pickedUpAt)));
  await scope.changeCapdHistoryStatus('study', 'OPIS', {});
  assert.equal(scope.capdHistory[0].pickedUpAt, '');
  assert.match(app, /pickedUpAt: status === "ODEBRANO" \? existing\?\.pickedUpAt \|\| "" : ""/);
  assert.match(app, /stage\.append\(pickup\)/);
  assert.match(app, /const pickedUpAt = entry\.pickedUpAt \|\| entry\.statusUpdatedAt/);
  assert.match(app, /Data badania: \$\{formatDate\(entry\.testDate\)\}/);
});

test('APD phone notification applies only to the current ready-for-pickup stage', async () => {
  const source = app.slice(app.indexOf('function capdPhoneNotifiedForPickup('), app.indexOf('function maskSensitiveIdentifier('));
  const saved = [];
  const scope = vm.createContext({
    capdHistory: [{ id: 'study-1', status: 'DO_ODBIORU', statusUpdatedAt: '2026-10-01T10:00:00.000Z' }],
    currentSupabaseUser: { email: 'satis@pracowniasluchu.pl' },
    currentWorkstationName: () => 'P63',
    normalizeCapdHistoryEntry: entry => entry,
    persistCapdHistoryEntry: async entry => { saved.push(entry); },
    normalizeCapdHistory: entries => entries,
    saveLocalCapdHistory() {}, renderCapdHistory() {}, alert() {}
  });
  vm.runInContext(`${source}\nglobalThis.notified = capdPhoneNotifiedForPickup; globalThis.changeNotification = changeCapdPhoneNotified;`, scope);
  assert.equal(scope.notified(scope.capdHistory[0]), false);
  await scope.changeNotification('study-1', true, { disabled: false, checked: true });
  assert.equal(saved.length, 1);
  assert.equal(saved[0].phoneNotifiedBy, 'satis@pracowniasluchu.pl');
  assert.equal(scope.notified(saved[0]), true);
  assert.equal(scope.notified({ ...saved[0], status: 'ODEBRANO' }), false);
  assert.equal(scope.notified({ ...saved[0], statusUpdatedAt: '2099-01-01T00:00:00.000Z' }), false);
  assert.match(app, /phoneNotifiedAt: registrationOnly \? "" : existing\?\.phoneNotifiedAt \|\| ""/);
  assert.match(app, /if \(entry\.status === "DO_ODBIORU"\) \{\s*const notifiedControl/);
  assert.match(app, /if \(notifiedInput\.checked\) \{\s*const notifiedDate = document\.createElement\("time"\)/);
  assert.match(app, /notifiedDate\.textContent = formatAuditDateTime\(entry\.phoneNotifiedAt\)/);
  assert.match(app, /actions\.append\(notifiedControl\)/);
  assert.doesNotMatch(app, /main\.append\(notifiedLabel\)/);
});

test('APD keeps practitioner details in history and at the end of the report', () => {
  for (const id of ['capdPractitionerLicenseInput',
    'capdPractitionerFacilityInput', 'capdPractitionerAddressInput', 'capdReportPractitioner']) {
    assert.match(html, new RegExp(`id="${id}"`));
  }
  const report = html.slice(html.indexOf('id="capdReport"'), html.indexOf('id="capdHistoryList"'));
  assert.ok(report.indexOf('id="capdReportPractitioner"') > report.indexOf('id="capdReportDescription"'));
  for (const id of ['capdReportPractitionerName', 'capdReportPractitionerLicense',
    'capdReportPractitionerFacility', 'capdReportPractitionerAddress']) {
    assert.match(report, new RegExp(`id="${id}"`));
  }
  assert.match(app, /practitioner: currentCapdPractitioner\(\)/);
  assert.match(app, /practitioner: normalizeCapdPractitioner\(entry\.practitioner, entry\.examiner\)/);
  assert.match(app, /async function saveCurrentCapdToHistory\(\) \{\s*linkCapdExaminerToProfile\(\)/);
  const practitioner = app.slice(app.indexOf('function normalizeCapdPractitioner('), app.indexOf('function currentCapdPractitioner('));
  const normalized = vm.createContext({
    titleCaseName: value => String(value || ''),
    normalizeLoanHistoryText: value => String(value || '').trim()
  });
  vm.runInContext(`${practitioner}\nglobalThis.normalizePractitioner = normalizeCapdPractitioner;`, normalized);
  const legacy = normalized.normalizePractitioner(undefined, 'Anna Testowa');
  assert.equal(legacy.name, 'Anna Testowa');
  assert.equal(legacy.licenseCode, '');
  const saved = normalized.normalizePractitioner({ name: 'Anna Testowa', licenseCode: ' ab12 ', facility: ' SATIS ', address: ' ul. Testowa 1 ' });
  assert.equal(saved.licenseCode, 'AB12');
  assert.equal(saved.facility, 'SATIS');
  assert.equal(saved.address, 'ul. Testowa 1');
  assert.deepEqual(Array.from(saved.addresses), ['ul. Testowa 1']);
  const several = normalized.normalizePractitioner({
    name: 'Anna Testowa', addresses: ['ul. Pierwsza 1', 'ul. Druga 2', 'ul. Pierwsza 1'], address: 'ul. Druga 2'
  });
  assert.deepEqual(Array.from(several.addresses), ['ul. Pierwsza 1', 'ul. Druga 2']);
  assert.equal(several.address, 'ul. Druga 2');
  normalized.normalize = value => String(value || '').toLowerCase();
  normalized.capdHistory = [
    { savedAt: '2026-09-01', examiner: 'Anna Testowa', practitioner: { name: 'Anna Testowa', licenseCode: 'AB12', facility: 'Stara placówka' } },
    { savedAt: '2026-10-01', examiner: 'Anna Testowa', practitioner: { name: 'Anna Testowa', licenseCode: 'AB12', facility: 'SATIS' } },
    { savedAt: '2026-10-01', examiner: 'Ewa Testowa', practitioner: { name: 'Ewa Testowa', licenseCode: 'CD34', facility: 'Gabinet' } },
    { savedAt: '2026-10-01', examiner: 'Iwona Testowa' }
  ];
  normalized.capdSavedPractitionerProfiles = [];
  const profiles = app.slice(app.indexOf('function capdPractitionerProfileKey('), app.indexOf('function renderCapdPractitionerProfiles('));
  vm.runInContext(`${profiles}\nglobalThis.profiles = capdPractitionerProfiles;`, normalized);
  const available = normalized.profiles();
  assert.equal(available.length, 3);
  assert.equal(available.find(([, profile]) => profile.name === 'Anna Testowa')[1].facility, 'SATIS');
  assert.ok(available.some(([, profile]) => profile.name === 'Iwona Testowa'));
});

test('APD selects a named practitioner without a separate profile-save control', () => {
  assert.doesNotMatch(html, /id="saveCapdPractitionerProfileBtn"|Zapisz profil|id="capdPractitionerProfileStatus"/);
  assert.match(html, /id="capdPractitionerAddressInput"/);
  assert.match(html, /data-capd-practitioner-shortcut="dorota" data-capd-practitioner-location="P63"[^>]*><strong>Wybierz profil<\/strong>/);
  assert.match(html, /data-capd-practitioner-shortcut="dorota" data-capd-practitioner-location="P50"[^>]*><strong>Wybierz profil<\/strong>/);
  assert.match(html, /data-capd-practitioner-shortcut="justyna" data-capd-practitioner-location="P63"[^>]*><strong>Wybierz profil<\/strong>/);
  assert.doesNotMatch(html, /id="addCapdPractitionerAddressBtn"|id="removeCapdPractitionerAddressBtn"/);
  assert.match(app, /await upsertSupabaseRecord\(SUPABASE_CAPD_HISTORY_TABLE, entry\)/);
  assert.match(app, /entries\.filter\(\(entry\) => !entry\.id\.startsWith\(CAPD_PROFILE_ID_PREFIX\)\)/);

  const normalizeProfile = app.slice(app.indexOf('function normalizeCapdPractitioner('), app.indexOf('function currentCapdPractitioner('));
  const savedProfiles = app.slice(app.indexOf('function normalizeCapdSavedPractitionerProfiles('), app.indexOf('function capdPractitionerProfiles('));
  const scope = vm.createContext({
    titleCaseName: value => String(value || '').trim(),
    normalizeLoanHistoryText: value => String(value || '').trim(),
    CAPD_PROFILE_ID_PREFIX: 'apd-profile-'
  });
  vm.runInContext(`${normalizeProfile}\n${savedProfiles}\nglobalThis.normalizeProfiles = normalizeCapdSavedPractitionerProfiles;`, scope);
  const result = scope.normalizeProfiles([
    { id: 'apd-profile-1', recordType: 'practitioner_profile', profile: { name: 'Anna Testowa', licenseCode: ' ab12 ', facility: 'SATIS' } },
    { id: 'study-1', patient: 'Pacjent', pesel: '12345678901' }
  ]);
  assert.equal(result.length, 1);
  assert.equal(result[0].profile.licenseCode, 'AB12');
});

test('APD no longer runs a separate profile save', () => {
  assert.doesNotMatch(app, /async function saveCapdPractitionerProfile\(|saveCapdPractitionerProfileBtn|capdPractitionerProfileStatus/);
});

test('APD clinic shortcut preserves a matching saved full address', () => {
  const source = app.slice(app.indexOf('const CAPD_CLINIC_ADDRESSES ='), app.indexOf('function currentCapdPractitioner('));
  const scope = vm.createContext({
    normalize: value => String(value || '').toLocaleLowerCase('pl-PL')
  });
  vm.runInContext(`${source}\nglobalThis.address = capdAddressForLocation;`, scope);
  assert.equal(scope.address('P50', { addresses: ['ul. Partyzantów 63, Bielsko-Biała', 'al. Piłsudskiego 50, 34-300 Żywiec'] }),
    'al. Piłsudskiego 50, 34-300 Żywiec');
  assert.equal(scope.address('P63'), 'ul. Partyzantów 63, 43-300 Bielsko-Biała');
  assert.equal(scope.address('T12'), 'ul. Traugutta 12, 43-300 Bielsko-Biała');
});

test('APD practitioner shortcut fills the saved person and selected clinic address', () => {
  const source = app.slice(app.indexOf('function capdProfileForShortcut('), app.indexOf('function linkCapdExaminerToProfile('));
  const examiner = { value: '' };
  const license = { value: '' };
  const facility = { value: '' };
  const address = { value: '' };
  const location = { value: 'P63' };
  const profile = { name: 'Dorota Testowa', licenseCode: 'AB12', facility: 'SATIS', address: 'ul. Partyzantów 63, 43-300 Bielsko-Biała', addresses: ['ul. Partyzantów 63, 43-300 Bielsko-Biała', 'al. Piłsudskiego 50, 34-300 Żywiec'] };
  const scope = vm.createContext({
    normalize: value => String(value || '').toLocaleLowerCase('pl-PL'),
    capdSavedPractitionerProfiles: [{ id: 'apd-profile-dorota', savedAt: '2026-10-01', profile }],
    capdPractitionerProfiles: () => [],
    capdPractitionerProfileKey: value => `${value.name}|${value.licenseCode}`,
    activeCapdPractitionerProfileId: '',
    capdExaminerInput: examiner,
    capdPractitionerLicenseInput: license,
    capdPractitionerFacilityInput: facility,
    capdPractitionerAddressInput: address,
    capdLocationInput: location,
    CAPD_CLINIC_ADDRESSES: {
      P63: { marker: 'partyzantów 63' },
      P50: { marker: 'piłsudskiego 50' }
    },
    capdAddressForLocation: () => 'al. Piłsudskiego 50, 34-300 Żywiec',
    documentLocationKey: value => value,
    updateCapdPractitionerShortcuts: () => {},
    updateDocumentLocationAccent: () => {},
    renderCapdReport: () => {}
  });
  vm.runInContext(`${source}\nglobalThis.findShortcut = capdProfileForShortcut; globalThis.applyShortcut = applyCapdPractitionerProfile;`, scope);
  scope.applyShortcut(scope.findShortcut('dorota'), 'P50');
  assert.equal(examiner.value, 'Dorota Testowa');
  assert.equal(license.value, 'AB12');
  assert.equal(facility.value, 'SATIS');
  assert.equal(location.value, 'P50');
  assert.equal(address.value, 'al. Piłsudskiego 50, 34-300 Żywiec');
  assert.equal(scope.activeCapdPractitionerProfileId, 'apd-profile-dorota');
  location.value = 'P63';
  scope.applyShortcut(profile);
  assert.equal(location.value, 'P63');
  scope.capdSavedPractitionerProfiles = [];
  assert.equal(scope.findShortcut('dorota').name, '');
  assert.equal(scope.findShortcut('justyna').name, '');
});

test('gabinet has only the 2026 norm set; SATIS retains both choices after an account switch',()=>{
  function extract(name){const start=app.indexOf(`function ${name}(`);const rest=app.slice(start);return rest.slice(0,rest.slice(1).search(/\n(?:async )?function /)+1);}
  const select={value:'neuroflow',dataset:{},options:[],querySelector(){return this.options.find(o=>o.value==='neuroflow')||null;},prepend(o){o.remove=()=>{this.options=this.options.filter(item=>item!==o);};this.options.unshift(o);}};
  select.prepend({value:'table-pdf'});select.prepend({value:'neuroflow'});
  const note={hidden:true};
  const ctx=vm.createContext({owner:false,capdNormSourceSelect:select,canViewPrivateModules:()=>ctx.owner,
    document:{createElement:()=>({}),querySelector:()=>note}});
  for(const name of ['updateCapdHistoricalNormNote','updateCapdNormSourceAccess'])vm.runInContext(extract(name),ctx);
  ctx.updateCapdNormSourceAccess();ctx.updateCapdNormSourceAccess();
  assert.deepEqual(select.options.map(o=>o.value),['table-pdf']);assert.equal(select.value,'table-pdf');
  assert.equal(select.dataset.previous,'table-pdf');
  ctx.owner=true;ctx.updateCapdNormSourceAccess();ctx.updateCapdNormSourceAccess();
  assert.deepEqual(select.options.map(o=>o.value),['neuroflow','table-pdf']);
  select.value='neuroflow';ctx.owner=false;ctx.updateCapdNormSourceAccess();
  assert.equal(select.value,'table-pdf');assert.deepEqual(select.options.map(o=>o.value),['table-pdf']);
  select.dataset.savedNormSource='neuroflow';ctx.updateCapdHistoricalNormNote();assert.equal(note.hidden,false);
  assert.match(extract('currentCapdSnapshot'),/normSource: capdNormSourceSelect\?\.dataset.savedNormSource/);
  const restore=app.slice(app.indexOf('function restoreCapdHistoryEntry('),app.indexOf('async function deleteCapdHistoryEntry('));
  assert.ok(restore.indexOf('normInput.value = savedResult.norm')<restore.indexOf('dataset.savedNormSource = historyEntry.normSource'));
  assert.match(extract('resetCapdForm'),/delete capdNormSourceSelect.dataset.savedNormSource/);
  assert.match(extract('syncCapdNormsForAge'),/if \(force && capdNormSourceSelect\)/);
  assert.match(extract('updatePrivateModulesVisibility'),/updateCapdNormSourceAccess\(\)/);
});

test('APD print retains the less-or-equal placeholder in empty norm cells without inventing a threshold',()=>{
  const start=app.indexOf('function appendCapdReportNormCell(');
  const rest=app.slice(start);const code=rest.slice(0,rest.slice(1).search(/\n(?:async )?function /)+1);
  const node=()=>({children:[],append(...items){this.children.push(...items);}});
  const scope=vm.createContext({document:{createElement:node}});vm.runInContext(code,scope);
  for(const value of ['',null,undefined,'   ']){
    const row=node();scope.appendCapdReportNormCell(row,value,'ms');
    assert.equal(row.children[0].className,'capd-report-norm');
    assert.equal(row.children[0].children[0].textContent,'≤');
    assert.equal(row.children[0].children[1].textContent,'');
  }
  for(const value of ['≤ 650','≥ 50','P ≥ 65; L ≥ 45','≤']){
    const row=node();scope.appendCapdReportNormCell(row,value,'%');
    assert.equal(row.children[0].children[0].textContent,value);
  }
  const row=node();scope.appendCapdReportNormCell(row,'','ms');scope.appendCapdReportNormCell(row,'','ms');
  assert.ok(row.children.every(cell=>cell.children[0].textContent==='≤'),'rebuilding the print preview never drops the symbol');
  for(const testCode of ['TRW','TRS','ASPN-S','ASPN-Z','GDT','DLF','DDT','FPT']){
    const expected=['DDT','FPT'].includes(testCode)?'≥':'≤';
    for(const value of ['',null,undefined,'   ']){
      const output=node();scope.appendCapdReportNormCell(output,value,'',testCode);
      assert.equal(output.children[0].children[0].textContent,expected,testCode);
    }
    const saved=node();scope.appendCapdReportNormCell(saved,'P ≥ 65; L ≥ 45','%',testCode);
    assert.equal(saved.children[0].children[0].textContent,'P ≥ 65; L ≥ 45','entered norms are not rewritten');
    assert.equal(context.evaluate(testCode,'50',expected),'','a sign without a threshold is not a norm');
  }
  assert.match(app,/appendCapdReportNormCell\(row, normValue, item\.dataset\.capdUnit \|\| "", item\.dataset\.capdCode \|\| ""\)/);
  assert.equal(context.evaluate('TRW','500',''),'');assert.equal(context.evaluate('TRW','500','≤'),'');
});

test('APD ready for pickup highlights the study date from 60 calendar days, not other stages or planned studies',()=>{
  const extract=name=>{const start=app.indexOf(`function ${name}(`);assert.ok(start>=0,name);const rest=app.slice(start);return rest.slice(0,rest.slice(1).search(/\n(?:async )?function /)+1);};
  const scope=vm.createContext({todayInputValue:()=> '2026-11-04'});
  for(const name of ['isoDateFromParts','isoDateForSave','parseIsoDate','isoDateDistanceDays','capdHistoryPickupOverdue'])vm.runInContext(extract(name),scope);
  const entry={status:'DO_ODBIORU',testDate:'2026-09-05'};
  assert.equal(scope.capdHistoryPickupOverdue(entry),true,'exactly 60 days');
  assert.equal(scope.capdHistoryPickupOverdue({...entry,testDate:'2026-09-06'}),false,'59 days');
  assert.equal(scope.capdHistoryPickupOverdue({...entry,testDate:'2026-09-04'}),true,'61 days');
  assert.equal(scope.capdHistoryPickupOverdue({...entry,testDate:'05.09.26'}),true);
  for(const status of ['OPIS','ODEBRANO','PRZED_BADANIEM',''])assert.equal(scope.capdHistoryPickupOverdue({...entry,status}),false,status);
  for(const testDate of ['',null,'bad date','2026-02-30','2026-11-05'])assert.equal(scope.capdHistoryPickupOverdue({...entry,testDate}),false,String(testDate));
  assert.equal(scope.capdHistoryPickupOverdue({...entry,registrationOnly:true}),false);
  assert.equal(scope.capdHistoryPickupOverdue({...entry,testDate:'2026-10-01'},'2026-11-30'),true,'autumn DST boundary');
  assert.equal(scope.capdHistoryPickupOverdue({...entry,testDate:'2026-03-01'},'2026-04-30'),true,'spring DST boundary');
  const render=extract('renderCapdHistory');
  assert.match(render,/testDate\.dataset.overdue = String\(capdHistoryPickupOverdue\(entry\)\)/);
  assert.match(render,/meta\.append\(testDate,/);
  const css=fs.readFileSync(path.join(root,'styles.css'),'utf8');
  assert.match(css,/\.capd-history-test-date\[data-overdue="true"\] \{[^}]*color: #b13246;[^}]*font-weight: 700;/);
});
