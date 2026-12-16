const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const js = fs.readFileSync(path.join(__dirname, '../app.js'), 'utf8');
const css = fs.readFileSync(path.join(__dirname, '../styles.css'), 'utf8');
function extract(name) {
  const start = js.indexOf(`function ${name}(`);
  assert(start >= 0);
  return js.slice(start, js.indexOf('\nfunction ', start + 1));
}
function element() {
  const classes = new Set();
  return { children: [], dataset: {}, style: {}, events: {}, classes,
    classList: {
      add: (...names) => names.forEach((name) => classes.add(name)),
      toggle: (name, active) => active ? classes.add(name) : classes.delete(name)
    },
    append(...children) { this.children.push(...children); },
    replaceChildren(...children) { this.children = children; },
    setAttribute(name, value) { this[name] = value; },
    addEventListener(name, handler) { this.events[name] = handler; },
    getBoundingClientRect() { return { width: 250, height: 260 }; }
  };
}
function setup() {
  let popup;
  const ctx = vm.createContext({
    document: { createElement: element, querySelector: () => popup, body: { append(node) { popup = node; } } },
    window: { clearTimeout() {}, setTimeout() {}, innerWidth: 320, innerHeight: 480 },
    parseIsoDate: (value) => /^\d{4}-\d{2}-\d{2}$/.test(value || '') ? new Date(value + 'T00:00:00') : null,
    isoDateFromParts: (year, month, day) => `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
    polishPublicHolidays: (year) => [{ date: `${year}-08-15`, name: 'Święto' }],
    todayInputValue: () => '2026-08-31', formatDate: (value) => value,
    vacationRequests: [], vacationEmployees: [],
    normalizeRepairLocation: (value) => String(value || '').trim().toUpperCase(),
    isVacationCalendarInput: () => false, selectedVacationEmployee: () => null,
    vacationSaturdayMarkersDisabled: () => false, vacationMyEmployeeId: () => 'employee-one',
    polishPublicHolidayOnDate: (date) => date === '2026-08-15' ? { name: 'Święto' } : null,
    currentSupabaseUser: { email: 'gabinet@example.test' }, canViewPrivateModules: () => false
  });
  vm.runInContext('let vacationPeriodPreviewTimer = 0;', ctx);
  for (const name of ['vacationTypeUsesHours', 'vacationRequestBlocksDay', 'vacationIsSickLeave', 'vacationShowSickLeave', 'vacationSaturdayLinksOnDate', 'vacationPeriodPreviewMonths', 'vacationPeriodTone', 'vacationOtherApprovedPeriods', 'createVacationPeriodMonth', 'hideVacationPeriodPreview', 'showVacationPeriodPreview', 'attachVacationPeriodPreview']) vm.runInContext(extract(name), ctx);
  return { ctx, popup: () => popup };
}

test('month range supports single days, year boundaries and invalid ranges', () => {
  const { ctx } = setup();
  assert.equal(ctx.vacationPeriodPreviewMonths('2026-08-15', '2026-08-15').length, 1);
  const months = ctx.vacationPeriodPreviewMonths('2026-12-28', '2027-01-04');
  assert.equal(months.length, 2);
  assert.equal(months[1].getFullYear(), 2027);
  assert.equal(months[1].getMonth(), 0);
  assert.equal(ctx.vacationPeriodPreviewMonths('2026-08-20', '2026-08-10').length, 0);
  assert.equal(ctx.vacationPeriodPreviewMonths('', '').length, 0);
});

test('calendar marks inclusive range, weekends, holidays and today without editable date controls', () => {
  const { ctx } = setup();
  const month = ctx.createVacationPeriodMonth(new Date(2026, 7, 1), '2026-08-15', '2026-08-31');
  const days = month.children[1].children.filter((item) => item.dataset.date);
  assert.equal(days.length, 31);
  assert.equal(days.filter((item) => item.classes.has('in-period')).length, 17);
  assert.equal(days[14].classes.has('weekend'), true);
  assert.equal(days[14].classes.has('public-holiday'), true);
  assert.match(days[14].title, /Święto/);
  assert.equal(days[30].classes.has('today'), true);
  assert.equal(days.filter((item) => item.classes.has('period-edge')).length, 2);
  assert.ok(days.every((day) => !day.events.click));
  const leap = ctx.createVacationPeriodMonth(new Date(2028, 1, 1), '2028-02-29', '2028-02-29');
  assert.equal(leap.children[1].children.filter((item) => item.dataset.date).length, 29);
});

test('owner leave uses a separate lavender period in the history calendar', () => {
  const { ctx } = setup();
  const request = { ownerLeave: true };
  const month = ctx.createVacationPeriodMonth(new Date(2026, 7, 1), '2026-08-10', '2026-08-12', request);
  const days = month.children[1].children.filter((item) => item.dataset.date);
  const ownerDays = days.filter((item) => item.classes.has('period-owner'));
  assert.equal(ownerDays.length, 3);
  assert.ok(ownerDays.every((item) => item.classes.has('in-period')));
  assert.match(css, /\.vacation-preview-day\.in-period\.period-owner\s*\{[^}]*#f1eafa/s);
  assert.match(css, /\.vacation-preview-day\.period-edge\.period-owner\s*\{[^}]*#ddcbed/s);
});

test('vacation period follows the lavender P63 employee color', () => {
  const { ctx } = setup();
  ctx.vacationEmployees = [{ id: 'employee-p63', workstation: 'P63' }];
  const month = ctx.createVacationPeriodMonth(
    new Date(2026, 8, 1),
    '2026-09-10',
    '2026-09-11',
    { employeeId: 'employee-p63' }
  );
  const days = month.children[1].children.filter((item) => item.dataset.date);
  assert.equal(days.filter((item) => item.classes.has('period-p63')).length, 2);
  assert.match(css, /\.vacation-preview-day\.in-period\.period-p63\s*\{[^}]*#f1eafa/s);
});

test('preview stays in viewport, exposes dates only, and clears on dismissal', () => {
  const { ctx, popup } = setup();
  const request = { id: 'one', dateFrom: '2026-08-10', dateTo: '2026-08-15', notes: 'private notes', type: 'private type' };
  ctx.vacationRequests = [request];
  const anchor = { getBoundingClientRect: () => ({ left: 280, top: 450, bottom: 475 }) };
  ctx.showVacationPeriodPreview(anchor, request.id);
  assert.equal(popup().style.left, '62px');
  assert.equal(popup().style.top, '184px');
  assert.equal(popup().hidden, false);
  assert.equal(popup().children[0].textContent, '2026-08-10 – 2026-08-15');
  assert.equal(request.notes, 'private notes');
  ctx.hideVacationPeriodPreview();
  assert.equal(popup().hidden, true);
  assert.equal(popup().children.length, 0);
  request.ownerLeave = true;
  ctx.showVacationPeriodPreview(anchor, request.id);
  assert.equal(popup().hidden, true, 'gabinet must not see an owner-only record');
  assert.match(extract('clearSensitiveApplicationState'), /hideVacationPeriodPreview/);
  assert.match(extract('switchNotebook'), /hideVacationPeriodPreview/);
});

test('calendar marks all other approved terms in the month and distinguishes past and future without exposing reasons', () => {
  const { ctx, popup } = setup();
  ctx.todayInputValue = () => '2026-08-20';
  ctx.polishPublicHolidays = () => [{date: '2026-08-17', name: 'Test Holiday'}];
  const approved = (id, from, to = from, details = {}) => ({id, employeeId: 'employee-one', dateFrom: `2026-08-${from}`,
    dateTo: `2026-08-${to}`, status: 'ZATWIERDZONY', type: 'WYPOCZYNKOWY', ...details});
  ctx.vacationRequests = [
    approved('selected', '19', '21', { status: 'OCZEKUJE' }),
    approved('prior', '14', '19', {type: 'ZA WEEKEND', notes: 'Internal reason'}),
    approved('single-date', '04', '04', {dateTo: ''}),
    approved('future', '25'), approved('later', '27', '28'), approved('pending', '10', '10', {status: 'OCZEKUJE'}),
    approved('rejected', '11', '11', {status: 'ODRZUCONY'}),
    approved('private', '13', '13', {ownerLeave: true}),
    approved('other employee', '12', '12', {employeeId: 'employee-two'}),
    approved('overtime', '07', '07', {type: 'NADGODZINY'}),
    approved('medical', '06', '06', {type: 'L4'}),
    approved('redacted', '05', '05', {redacted: true, type: 'ZAJĘTOŚĆ'})
  ];
  ctx.showVacationPeriodPreview({getBoundingClientRect: () => ({left: 10, top: 20, bottom: 40})}, 'selected');
  const days = popup().children[1].children[0].children[1].children;
  const otherDays = days.filter(day => day.classes.has('other-used-day'));
  assert.deepEqual(otherDays.map(day => day.dataset.date), ['2026-08-04', '2026-08-05', '2026-08-14', '2026-08-18']);
  assert.deepEqual(days.filter(day => day.classes.has('other-planned-day')).map(day => day.dataset.date),
    ['2026-08-25', '2026-08-27', '2026-08-28']);
  assert.ok(otherDays.every(day => !day.classes.has('in-period')));
  assert.match(otherDays[2].title, /Wykorzystany dzień wolny/);
  assert.doesNotMatch(otherDays[2].title, /Internal reason|ZA WEEKEND/);
  assert.match(popup().children[2].textContent, /Inne wykorzystane dni wolne/);
  assert.match(popup().children[3].textContent, /Inne zatwierdzone terminy/);
});

test('term uses plain text styling and preview supports hover, focus and click', () => {
  const { ctx } = setup();
  const term = element();
  ctx.attachVacationPeriodPreview(term, { id: 'one' });
  assert.ok(['mouseenter', 'mouseleave', 'focus', 'blur', 'click'].every((name) => term.events[name]));
  const block = css.slice(css.indexOf('.vacation-history-term .vacation-history-date {')).split('}')[0];
  assert.match(block, /background: transparent/);
  assert.match(block, /box-shadow: none/);
  assert.match(block, /border: 0/);
});

test('history preview shows both linked months and arrows without an active date input', () => {
  const { ctx, popup } = setup();
  const request = { id: 'saturday', employeeId: 'employee-one', employeeName: 'Test', type: 'ZA SOBOTĘ',
    status: 'ZATWIERDZONY', saturdayDate: '2026-08-15', dateFrom: '2026-09-04', dateTo: '2026-09-04' };
  ctx.vacationRequests = [request];
  const anchor = { getBoundingClientRect: () => ({ left: 10, top: 30, bottom: 50 }) };
  ctx.showVacationPeriodPreview(anchor, request.id);
  const calendar = popup().children[1];
  assert.equal(calendar.children.length, 2, 'include the Saturday month even when leave was taken in a different month');
  assert.equal(calendar.dataset.single, 'false');
  const days = calendar.children.flatMap(month => month.children[1].children).filter(day => day.dataset.date);
  const holiday = days.find(day => day.dataset.date === '2026-08-15');
  const leave = days.find(day => day.dataset.date === '2026-09-04');
  assert.equal(holiday.children[0].textContent, '\u2192');
  assert.equal(leave.children[0].textContent, '\u21a9');
  assert.match(holiday.title, /2026-09-04/);
  assert.match(leave.title, /2026-08-15/);
  assert.equal(leave.tabIndex, 0);
  assert.match(popup().children[2].textContent, /2026-09-04.*2026-08-15/);
  assert.equal(days.filter(day => day.classes.has('in-period')).length, 1);
  ctx.vacationMyEmployeeId = () => 'other-employee';
  ctx.showVacationPeriodPreview(anchor, request.id);
  assert.equal(popup().children.length, 2, 'do not reveal another employee leave type');
  assert.equal(popup().children[1].children.length, 1, 'do not reveal the compensated Saturday either');
  ctx.canViewPrivateModules = () => true;
  for (const status of ['OCZEKUJE', 'ODRZUCONY']) {
    request.status = status;
    ctx.showVacationPeriodPreview(anchor, request.id);
    assert.equal(popup().children.length, 2, 'only approved leave receives a taken-day arrow');
  }
});

test('the history date itself carries the arrow and explanation on hover and keyboard focus', () => {
  const { ctx, popup } = setup();
  const request = { id: 'taken', employeeId: 'employee-one', type: 'ZA SOBOTĘ', status: 'ZATWIERDZONY',
    saturdayDate: '2026-08-15', dateFrom: '2026-09-04', dateTo: '2026-09-04' };
  ctx.vacationRequests = [request];
  const term = element();
  term.textContent = '04.09.26';
  term.getBoundingClientRect = () => ({ left: 10, top: 20, bottom: 40 });
  ctx.attachVacationPeriodPreview(term, request);
  assert.equal(term.children[0].className, 'vacation-history-saturday-arrow');
  assert.equal(term.children[0].textContent, '\u21a9');
  assert.match(term.title, /2026-08-15/);
  assert.match(term['aria-label'], /04\.09\.26.*2026-08-15/);
  term.events.mouseenter();
  assert.equal(popup().hidden, false);
  assert.match(popup().children[2].textContent, /2026-08-15/);
  ctx.hideVacationPeriodPreview();
  term.events.focus();
  assert.equal(popup().hidden, false);
  ctx.vacationMyEmployeeId = () => 'someone-else';
  const privateTerm = element();
  ctx.attachVacationPeriodPreview(privateTerm, request);
  assert.equal(privateTerm.children.length, 0);
  assert.equal(privateTerm.title, undefined);
});
