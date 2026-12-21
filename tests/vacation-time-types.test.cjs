const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

const source = fs.readFileSync(path.join(__dirname, '../app.js'), 'utf8');
const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
const css = fs.readFileSync(path.join(__dirname, '../styles.css'), 'utf8');

function extract(name) {
  const start = source.indexOf(`function ${name}(`);
  assert.ok(start >= 0, name);
  const rest = source.slice(start);
  return rest.slice(0, rest.slice(1).search(/\n(?:async )?function /) + 1);
}

test('overtime and early exit are preserved as hourly, non-leave records', () => {
  const context = vm.createContext({
    titleCaseName: value => String(value || '').trim(),
    isoDateForSave: value => String(value || '').trim(),
    vacationWorkingDays: () => 1,
    makeId: () => 'id',
    normalizeLoanHistoryText: value => String(value || '').trim(),
    normalize: value => String(value || '').trim().toLocaleLowerCase('pl-PL')
  });
  for (const name of [
    'normalizeVacationEmployeeUnit',
    'vacationEmployeeUsesHours',
    'vacationTypeUsesHours',
    'vacationRequestUsesHours',
    'vacationIsSickLeave', 'vacationUsesAnnualAllowance',
    'normalizeVacationRequest'
  ]) vm.runInContext(extract(name), context);

  for (const type of ['NADGODZINY', 'WCZEŚNIEJSZE WYJŚCIE']) {
    const record = context.normalizeVacationRequest({
      employeeName: 'Jan Kowalski', dateFrom: '2026-09-07', dateTo: '2026-09-07', type, hours: 2.5
    });
    assert.equal(record.type, type);
    assert.equal(record.hours, 2.5);
    assert.equal(record.days, 0);
    assert.equal(context.vacationRequestUsesHours(record), true);
    assert.equal(context.vacationUsesAnnualAllowance(record), false);
  }
  const training = context.normalizeVacationRequest({employeeName:'Osoba Testowa',dateFrom:'2026-09-07',dateTo:'2026-09-08',type:'SZKOLENIE',hours:0});
  assert.equal(training.type, 'SZKOLENIE');
  assert.equal(training.days, 1);
  assert.equal(context.vacationUsesAnnualAllowance(training), false);
  assert.equal(context.vacationRequestUsesHours(training, {unit:'HOURS'}), true);
  assert.match(html, /data-vacation-type="SZKOLENIE">Szkolenie/);
  assert.match(css, /data-vacation-type="SZKOLENIE"/);
});

test('vacation form exposes both time types and requires their hours', () => {
  assert.match(html, /data-vacation-type="NADGODZINY">Nadgodziny/);
  assert.match(html, /data-vacation-type="WCZEŚNIEJSZE WYJŚCIE">Wcześniejsze wyjście/);
  assert.match(html, /id="vacationHoursLabel"/);
  assert.match(extract('updateVacationUnitFields'), /usesHours \|\| vacationTypeUsesHours\(type\)/);
  assert.match(extract('submitVacationRequest'), /vacationTypeUsesHours\(type\) && dateFrom !== dateTo/);
  assert.match(extract('submitVacationRequest'), /requiresHours = type !== "L4" && \(usesHours \|\| vacationTypeUsesHours\(type\)\)/);
});

test('time records stay out of leave balances and full-day occupancy', () => {
  assert.match(extract('renderVacationSummary'), /vacationAnnualBalance\(employee\)/);
  assert.match(extract('calculateVacationAnnualBalance'), /vacationUsesAnnualAllowance\(request\)/);
  assert.match(extract('calculateVacationAnnualBalance'), /pending = sum\("OCZEKUJE"\)/);
  assert.match(extract('vacationOccupiedPeopleOnDate'), /vacationRequestBlocksDay\(request\)/);
  assert.match(extract('vacationOwnLeaveOnDate'), /vacationRequestBlocksDay\(request\)/);
  assert.match(extract('currentDateUpcomingEvents'), /vacationTypeUsesHours\(request\.type\)/);
  assert.match(extract('currentDateUpcomingEvents'), /canViewDetails \? vacationTypeLabel\(request\.type\) : "Termin pracownika"/);
  assert.match(css, /data-vacation-type="NADGODZINY"/);
  assert.match(css, /data-vacation-type="WCZEŚNIEJSZE WYJŚCIE"/);
});

test('opening the vacation end picker starts near the selected start, even in a distant year', () => {
  const body = {};
  const picker = {parentElement: body, hidden: true};
  const input = value => ({value, closest: () => null});
  const from = input('27.07.2030'), to = input('');
  const context = vm.createContext({document: {body}, vacationDateFromInput: from, vacationDateToInput: to,
    activeDateInput: null, datePickerMonth: null, ensureDatePicker: () => picker, renderDatePicker() {}, positionDatePicker() {}});
  for (const name of ['isoDateFromParts','isoDateForSave','parseIsoDate','openDatePicker']) vm.runInContext(extract(name), context);
  const month = () => [context.datePickerMonth.getFullYear(), context.datePickerMonth.getMonth() + 1];
  context.openDatePicker(to);
  assert.deepEqual(month(), [2030,7]);
  to.value = '10.06.2030';
  context.openDatePicker(to);
  assert.deepEqual(month(), [2030,7], 'ignore an end date earlier than the new start');
  to.value = '03.08.2030';
  context.openDatePicker(to);
  assert.deepEqual(month(), [2030,8], 'retain an already valid end date');
  context.openDatePicker(input('17.02.2029'));
  assert.deepEqual(month(), [2029,2], 'unrelated date pickers retain their own month');
  from.value = '';to.value = '';
  context.openDatePicker(to);
  const today = new Date();
  assert.deepEqual(month(), [today.getFullYear(),today.getMonth() + 1]);
});
