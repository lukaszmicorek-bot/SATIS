const assert = require('node:assert/strict');
const {test} = require('node:test');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync('app.js', 'utf8');
function extract(name) {
  const start = source.indexOf(`function ${name}(`);
  const rest = source.slice(start);
  return rest.slice(0, rest.slice(1).search(/\n(?:async )?function /) + 1);
}
function setup() {
  const node = () => ({children: [], value: '', textContent: '', hidden: false, dataset: {},
    classList: {toggle() {}}, append(...nodes) {this.children.push(...nodes);},
    replaceChildren(...nodes) {this.children = nodes;}, setAttribute() {}, addEventListener() {}});
  const employees = ['T12','P50','P63'].map((workstation, i) => ({id: String(i), name: `Test ${i}`, year: 2026,
    workstation, redacted: true, remaining: 10 + i, allowance: 26, unit: 'DAYS'}));
  const ctx = vm.createContext({
    owner: false, station: 'P50_gabinet', year: 2026, personalId: '', currentSupabaseUser: {id: 'shared'},
    activeVacationRequestId: '', submitVacationRequest: {pending: false},
    canViewPrivateModules: () => ctx.owner, currentWorkstationName: () => ctx.station,
    normalizeWorkstationName: value => String(value || ''), normalize: value => String(value || '').toLowerCase(),
    loadVacationData: {access: {userId: 'shared', employeeIds: []}},
    vacationEmployeesForYear: (year = ctx.year) => employees.filter(employee => employee.year === year), vacationMyEmployeeId: () => ctx.personalId,
    vacationEmployees: employees,
    vacationEmployeeInput: node(), vacationEmployeeList: node(), vacationSaturdayMarkersDisabled: () => false,
    vacationNewEmployeeInput: node(), vacationAllowanceInput: node(),
    vacationEmployeeUsesHours: employee => employee?.unit === 'HOURS', formatVacationAmount: String,
    vacationEmployeeUsagePercent: () => 0, vacationSickLeaveDays: () => 0, selectedVacationEmployee: () => employees.find(e => e.id === ctx.vacationEmployeeInput.value),
    selectedVacationYear: () => ctx.year, vacationRequests: [], vacationUsesAnnualAllowance: () => true,
    vacationExpectedUsage: () => 10, carryoverInfo: node(), document: {createElement: node,querySelector: () => ctx.carryoverInfo}
  });
  for (const name of ['vacationAllowanceTotal','vacationUsedTotal','vacationRemainingTotal','vacationRemainingCard',
    'vacationPendingTotal','vacationAllowanceUnitLabel','vacationExpectedTotal','vacationPlanLabel','vacationPlanCard']) ctx[name] = node();
  for (const name of ['vacationAnnualRequestAmount','allocateVacationRequestFromPools','vacationEmployeeBalanceKey','calculateVacationAnnualBalance','vacationAnnualBalance','vacationPreviousYearRemaining','normalizeVacationEmployeeWorkstation','vacationWorkstationKey','vacationCanViewBalance','defaultVacationEmployeeId','renderVacationEmployees','renderVacationSummary']) {
    vm.runInContext(extract(name), ctx);
  }
  return {ctx, employees};
}
test('gabinet tiles expose balance only for assigned workplace; selecting another hides and clears summary', () => {
  const {ctx} = setup();
  ctx.renderVacationEmployees();
  assert.equal(ctx.vacationEmployeeInput.value, '1');
  const buttons = ctx.vacationEmployeeList.children.map(entry => entry.children[0]);
  assert.ok(!buttons[0].children.some(child => child.className === 'vacation-employee-allowance'));
  assert.ok(buttons[1].children.some(child => child.textContent === 'Pozostało: 11 dni'));
  assert.ok(!buttons[2].children.some(child => child.className === 'vacation-employee-allowance'));
  ctx.renderVacationSummary();
  assert.equal(ctx.vacationRemainingCard.hidden, false);
  assert.equal(ctx.vacationRemainingTotal.textContent, '11');
  ctx.vacationEmployeeInput.value = '2';
  ctx.renderVacationSummary();
  assert.equal(ctx.vacationRemainingCard.hidden, true);
  assert.equal(ctx.vacationRemainingTotal.textContent, '-');
  assert.equal(ctx.vacationAllowanceTotal.textContent, '-');
  assert.equal(ctx.carryoverInfo.hidden, true);
  assert.equal(ctx.carryoverInfo.textContent, '');
});
test('SATIS keeps all balances; personal mapping overrides workplace; unknown, ambiguous and stale access fail closed', () => {
  const {ctx, employees} = setup();
  ctx.owner = true;
  assert.ok(employees.every(ctx.vacationCanViewBalance));
  ctx.owner = false;
  ctx.loadVacationData.access.employeeIds = ['2'];
  assert.equal(ctx.vacationCanViewBalance(employees[1]), false);
  assert.equal(ctx.vacationCanViewBalance(employees[2]), true);
  ctx.loadVacationData.access.employeeIds = [];
  for (const station of ['', 'Nie ustawiono', 'P50-P63']) {
    ctx.station = station;
    assert.ok(employees.every(e => !ctx.vacationCanViewBalance(e)));
  }
  ctx.station = 'T12_gabinet';
  assert.equal(ctx.vacationCanViewBalance(employees[0]), true);
  ctx.currentSupabaseUser = {id: 'another'};
  assert.equal(ctx.vacationCanViewBalance(employees[0]), false);
  ctx.currentSupabaseUser = null;
  assert.equal(ctx.vacationCanViewBalance(employees[0]), false);
});

test('SATIS defaults to the assigned workstation employee for the selected year and keeps a manual choice on refresh', () => {
  const {ctx, employees} = setup();
  ctx.owner = true;
  ctx.renderVacationEmployees();
  assert.equal(ctx.vacationEmployeeInput.value, '1');

  ctx.vacationEmployeeInput.value = '2';
  ctx.renderVacationEmployees();
  assert.equal(ctx.vacationEmployeeInput.value, '2');

  ctx.station = 'T12_badania';
  ctx.renderVacationEmployees();
  assert.equal(ctx.vacationEmployeeInput.value, '0');
  ctx.activeVacationRequestId = 'in-edit';
  ctx.station = 'P63_gabinet';
  ctx.renderVacationEmployees();
  assert.equal(ctx.vacationEmployeeInput.value, '0');
  ctx.activeVacationRequestId = '';

  employees.push({...employees[1], id: 'later', year: 2027});
  ctx.station = 'P50';
  ctx.year = 2027;
  ctx.renderVacationEmployees();
  assert.equal(ctx.vacationEmployeeInput.value, 'later');
});

test('Default selection respects a personal account and never guesses when a workstation is unresolved', () => {
  const {ctx, employees} = setup();
  ctx.personalId = '2';
  ctx.renderVacationEmployees();
  assert.equal(ctx.vacationEmployeeInput.value, '2');

  ctx.personalId = '';
  ctx.vacationEmployeeInput.value = '';
  for (const workstation of ['', 'P50-P63', 'ML']) {
    ctx.station = workstation;
    ctx.renderVacationEmployees();
    assert.equal(ctx.vacationEmployeeInput.value, '');
  }
  ctx.station = 'P50_gabinet';
  employees.push({...employees[1], id: 'second-at-p50'});
  ctx.renderVacationEmployees();
  assert.equal(ctx.vacationEmployeeInput.value, '');
});

test('L4 does not use annual allowance, including legacy annual-leave entries', () => {
  const {ctx} = setup();
  for (const name of ['vacationIsSickLeave', 'vacationShowSickLeave', 'vacationUsesAnnualAllowance']) {
    vm.runInContext(extract(name), ctx);
  }
  for (const notes of ['L4', 'l-4 od lekarza', 'Zwolnienie lekarskie', 'chorobowe', 'L 4']) {
    for (const type of ['WYPOCZYNKOWY', 'NA ŻĄDANIE', 'INNY']) {
      const request = {type, notes};
      assert.equal(ctx.vacationUsesAnnualAllowance(request), false, `${type}: ${notes}`);
      ctx.owner = true;
      assert.equal(ctx.vacationShowSickLeave(request), true);
      ctx.owner = false;
      assert.equal(ctx.vacationShowSickLeave(request), false);
    }
  }
  for (const notes of ['', 'Urlop rodzinny', 'bez L4', 'brak L4', 'nie L4', 'XL4A']) {
    assert.equal(ctx.vacationUsesAnnualAllowance({type: 'WYPOCZYNKOWY', notes}), true, notes);
  }
  ctx.owner = true;
  assert.equal(ctx.vacationShowSickLeave({type: 'INNY', notes: 'L4', redacted: true}), false);
  assert.equal(ctx.vacationUsesAnnualAllowance({type: 'INNY', notes: ''}), false);
  assert.match(extract('submitVacationRequest'), /vacationIsSickLeave\(\{ notes: vacationNotesInput\?\.value \}\) \? "INNY"/);
  assert.match(fs.readFileSync('supabase-vacation-read-submitted.sql', 'utf8'), /and not \([\s\S]*?CHOROBOWE/);
});

test('only SATIS sees L4 badges, and only for employees with approved days in the selected year', () => {
  const {ctx} = setup();
  for (const name of ['vacationIsSickLeave', 'vacationSickLeaveDays']) vm.runInContext(extract(name), ctx);
  ctx.owner = true;
  ctx.vacationRequests = [
    {employeeId: '0', type: 'L4', status: 'OCZEKUJE', dateFrom: '2026-11-05', dateTo: '2026-11-06'},
    {employeeId: '1', type: 'L4', status: 'ZATWIERDZONY', dateFrom: '2026-11-05', dateTo: '2026-11-06'},
    {employeeId: '2', type: 'L4', status: 'ZATWIERDZONY', dateFrom: '2025-11-05', dateTo: '2025-11-06'}
  ];
  ctx.renderVacationEmployees();
  const counters = () => employeeBadges(ctx, 'vacation-employee-sick-days');
  assert.deepEqual(counters().map(item => item?.textContent ?? null), [null, 'L4: 2 dni', null]);
  ctx.owner = false;
  ctx.renderVacationEmployees();
  assert.ok(counters().every(item => !item));
});

function employeeBadges(ctx, className) {
  return ctx.vacationEmployeeList.children.map(entry => entry.children[0].children
    .find(child => child.className === 'vacation-employee-badges')?.children.find(child => child.className === className));
}

test('carryover badges show only the previous year, respect balance access, and use the current unit', () => {
  const {ctx, employees} = setup();
  const annualBalance = (remaining, carryoverRemaining) => ({ready: true, remaining, carryoverRemaining, carryover: carryoverRemaining, carryoverUsed: 0});
  const prior = employees.map((employee, i) => ({...employee, id: `prior-${i}`, year: 2025,
    annualBalance: annualBalance(i === 2 ? 3 : 5, 3)}));
  employees.push(...prior);
  employees[1].unit = 'HOURS';
  for (const employee of employees.slice(0, 3)) employee.annualBalance = annualBalance(40, 4);
  const badges = () => employeeBadges(ctx, 'vacation-employee-carryover').map(badge => badge?.textContent ?? null);
  ctx.renderVacationEmployees();
  assert.deepEqual(badges(), [null, 'Zaległy 2025: 4 godz.', null]);
  ctx.owner = true;
  ctx.renderVacationEmployees();
  assert.deepEqual(badges(), ['Zaległy 2025: 2 dni', 'Zaległy 2025: 4 godz.', null]);
  employees[0].annualBalance = annualBalance(26, 0);
  ctx.renderVacationEmployees();
  assert.equal(badges()[0], null);
  assert.equal(ctx.vacationPreviousYearRemaining({...employees[1], year: new Date().getFullYear() + 1}, employees[1].annualBalance), 0);
});

test('L4 stays out of used and pending totals for days and hours', () => {
  const {ctx, employees} = setup();
  vm.runInContext(extract('vacationIsSickLeave'), ctx);
  vm.runInContext(extract('vacationUsesAnnualAllowance'), ctx);
  ctx.owner = true;
  employees[0].redacted = false;
  ctx.vacationEmployeeInput.value = '0';
  ctx.vacationRequests = [
    {employeeId: '0', year: 2026, type: 'WYPOCZYNKOWY', status: 'ZATWIERDZONY', days: 3, hours: 24},
    {employeeId: '0', year: 2026, type: 'WYPOCZYNKOWY', notes: 'L4', status: 'ZATWIERDZONY', days: 5, hours: 40},
    {employeeId: '0', year: 2026, type: 'NA ŻĄDANIE', notes: 'L4', status: 'OCZEKUJE', days: 2, hours: 16}
  ];
  ctx.renderVacationSummary();
  assert.equal(String(ctx.vacationUsedTotal.textContent), '3');
  assert.equal(String(ctx.vacationRemainingTotal.textContent), '23');
  assert.equal(String(ctx.vacationPendingTotal.textContent), '0');
  employees[0].unit = 'HOURS';
  employees[0].allowance = 40;
  ctx.renderVacationSummary();
  assert.equal(String(ctx.vacationUsedTotal.textContent), '24');
  assert.equal(String(ctx.vacationRemainingTotal.textContent), '16');
});

test('daily staff overview distinguishes schedule, approved absences, pending leave and days off', () => {
  const ctx = vm.createContext({
    parseIsoDate: value => new Date(`${value}T12:00:00`),
    polishPublicHolidayOnDate: value => value === '2026-12-24' ? {name:'Wigilia'} : null,
    SatisVacationAttendance: require('../vacation-attendance.js'),
    vacationTypeLabel: value => value, formatVacationAmount: String
  });
  for (const name of ['workTimeIntervalMinutes','vacationTypeUsesHours','vacationRequestBlocksDay','vacationIsSickLeave','vacationTodayStatus']) vm.runInContext(extract(name),ctx);
  const employee = {id:'a', attendanceSchedule:{1:['11:00','17:00'],4:['08:00','16:00']}};
  const date = '2026-12-21';
  const approved = {employeeId:'a',dateFrom:date,dateTo:date,type:'WYPOCZYNKOWY',status:'ZATWIERDZONY',hours:0};
  const status = (requests=[],day=date,person=employee)=>ctx.vacationTodayStatus(person,requests,day);
  assert.equal(status().tone,'work');
  assert.equal(status().detail,'11:00–17:00');
  assert.equal(status([{...approved,status:'OCZEKUJE'}]).tone,'work');
  assert.equal(status([{...approved,status:'OCZEKUJE'}]).pending,true);
  assert.equal(status([{...approved,status:'ODRZUCONY'}]).tone,'work');
  assert.equal(status([approved]).tone,'leave');
  assert.equal(status([{...approved,hours:2}]).label,'Urlop godzinowy');
  assert.equal(status([{...approved,hours:6}]).tone,'leave');
  assert.equal(status([{...approved,type:'L4'}]).tone,'sick');
  assert.equal(status([{...approved,type:'SZKOLENIE'}]).tone,'training');
  assert.equal(status([{...approved,type:'WCZEŚNIEJSZE WYJŚCIE',hours:1}]).tone,'partial');
  assert.equal(status([], '2026-12-22').tone,'off');
  assert.equal(status([], '2026-12-24').detail,'Wigilia');
  assert.equal(status([], '2026-12-26').tone,'off');
  assert.equal(status([], date, {id:'a'}).label,'Brak urlopu');
  assert.equal(status([], date, {...employee,workSchedules:[{from:'2026-12-01',days:{1:{start:'08:00',end:'16:00'}}}]}).detail,'08:00–16:00');
});

test('daily staff overview is cleared for gabinet and only uses the current year with authorized data', () => {
  const node = () => ({children:[],textContent:'',hidden:true,dataset:{},append(...nodes){this.children.push(...nodes)},replaceChildren(...nodes){this.children=nodes},removeAttribute(){}});
  const panel=node(),list=node(),date=node();
  let year;
  const ctx=vm.createContext({owner:true,hasSupabaseConfig:true,currentSupabaseUser:{id:'satis'},
    loadVacationData:{access:{userId:'satis'}},vacationEmployeesSupabaseAvailable:true,vacationRequestsSupabaseAvailable:true,
    canViewPrivateModules:()=>ctx.owner,formatVacationWeekday:()=> 'poniedziałek',formatDate:value=>value,
    vacationEmployeesForYear:value=>{year=value;return [{id:'a',name:'Test Osoba',workstation:'P50'}]},
    vacationRequests:[],vacationTodayStatus:()=>({tone:'work',label:'W pracy',detail:'08:00–15:00'}),createLocationPill:node,
    document:{querySelector:selector=>({'#vacationTodayOverview':panel,'#vacationTodayList':list,'#vacationTodayDate':date}[selector]),createElement:node}});
  vm.runInContext(extract('renderVacationToday'),ctx);
  ctx.renderVacationToday('2026-12-21');
  assert.equal(year,2026);assert.equal(panel.hidden,false);assert.equal(list.children[0].children[0].textContent,'Test Osoba');
  ctx.owner=false;ctx.renderVacationToday('2026-12-21');
  assert.equal(panel.hidden,true);assert.equal(list.children.length,0);assert.equal(date.textContent,'');
  ctx.owner=true;ctx.loadVacationData.access={userId:'other'};ctx.renderVacationToday('2026-12-21');
  assert.doesNotMatch(JSON.stringify(list.children),/Test Osoba/);
});
