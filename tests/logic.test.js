'use strict';

var assert = require('assert');
var L = require('../assets/logic.js');

var checks = 0;
function eq(actual, expected, label) {
  assert.strictEqual(actual, expected, label);
  checks++;
}
function ok(cond, label) {
  assert.ok(cond, label);
  checks++;
}

// --- expandField ---
eq(L.expandField('*', 0, 59).length, 60, 'star expands to full range');
eq(L.expandField('1-5', 0, 6).join(','), '1,2,3,4,5', 'mon-fri numeric range');
eq(L.expandField('mon-fri', 0, 7, { mon:1, tue:2, wed:3, thu:4, fri:5 }).join(','), '1,2,3,4,5', 'mon-fri names expand to 1-5');
eq(L.expandField('*/15', 0, 59).join(','), '0,15,30,45', 'step */15');
eq(L.expandField('0-30/10', 0, 59).join(','), '0,10,20,30', 'range with step');
eq(L.expandField('7', 0, 7).join(','), '7', 'dow 7 preserved by expandField');

// --- translateSchedule: daily 02:30 ---
var daily = L.translateSchedule(['30', '2', '*', '*', '*']);
eq(daily.onCalendar, '*-*-* 02:30:00', 'daily 02:30 zero-padded');

// --- mon-fri 09:00 ---
var weekdays = L.translateSchedule(['0', '9', '*', '*', '1-5']);
eq(weekdays.onCalendar, 'Mon..Fri *-*-* 09:00:00', 'mon-fri 09:00');

// --- Feb 29 zero-padded ---
var leap = L.translateSchedule(['0', '0', '29', '2', '*']);
eq(leap.onCalendar, '*-02-29 00:00:00', 'Feb 29 zero-padded');

// --- month-end day 31 ---
var monthEnd = L.translateSchedule(['0', '0', '31', '*', '*']);
eq(monthEnd.onCalendar, '*-*-31 00:00:00', 'day 31');

// --- step values ---
var step = L.translateSchedule(['*/15', '*', '*', '*', '*']);
eq(step.onCalendar, '*-*-* *:00/15:00', 'minute step */15');
ok(step.notes.length > 0, 'step produces a note');

// --- DOM/DOW OR semantics ---
var orCase = L.translateSchedule(['0', '0', '1', '*', '1']);
ok(orCase.notes.some(function (n) { return n.indexOf('OR semantics') !== -1; }), 'DOM/DOW OR flagged');
eq(orCase.onCalendar, '*-*-01 00:00:00', 'DOM/DOW OR falls back to DOM only');

// --- DST note presence via checklist ---
var conv = L.convertCrontab('30 2 * * * /bin/true');
ok(conv.checklist.some(function (c) { return c.indexOf('DST') !== -1; }), 'DST mentioned in checklist');

// --- @reboot ---
var reboot = L.convertCrontab('@reboot /usr/bin/warm-cache');
eq(reboot.units.length, 1, '@reboot produces one service');
eq(reboot.units[0].name, 'warm-cache-1.service', '@reboot service name');
ok(reboot.pitfalls.some(function (p) { return p.indexOf('@reboot') !== -1; }), '@reboot pitfall flagged');
ok(reboot.units[0].content.indexOf('ExecStart=/usr/bin/warm-cache') !== -1, '@reboot ExecStart');

// --- env vars copied ---
var envConv = L.convertCrontab('MAILTO=ops@example.com\n0 0 * * * /bin/true');
ok(envConv.units[0].content.indexOf('Environment="MAILTO=ops@example.com"') !== -1, 'env var copied to service');

// --- parseLine ---
eq(L.parseLine('# comment'), null, 'comment ignored');
eq(L.parseLine(''), null, 'blank ignored');
eq(L.parseLine('FOO=bar').type, 'env', 'env parsed');
eq(L.parseLine('@daily /bin/x').type, 'macro', 'macro parsed');
eq(L.parseLine('0 0 * * * /bin/x').type, 'schedule', 'schedule parsed');

// --- invalid line ---
var bad = L.convertCrontab('0 0 * *');
ok(bad.errors.length > 0, 'invalid line reported');

// --- full conversion ---
var full = L.convertCrontab('30 2 * * * /usr/local/bin/backup.sh --full');
eq(full.units.length, 2, 'one job -> service + timer');
eq(full.units[0].name, 'backup.sh-1.service', 'service name');
eq(full.units[1].name, 'backup.sh-1.timer', 'timer name');
ok(full.units[1].content.indexOf('OnCalendar=*-*-* 02:30:00') !== -1, 'timer OnCalendar');
ok(full.units[1].content.indexOf('Persistent=true') !== -1, 'timer persistent');

// --- @daily macro ---
var dailyMacro = L.convertCrontab('@daily /bin/x');
ok(dailyMacro.units[1].content.indexOf('OnCalendar=*-*-* 00:00:00') !== -1, '@daily macro');

// --- @weekly macro ---
var weeklyMacro = L.convertCrontab('@weekly /bin/x');
ok(weeklyMacro.units[1].content.indexOf('OnCalendar=Mon *-*-* 00:00:00') !== -1, '@weekly macro');

// --- dow 7 normalizes to Sunday ---
var sun7 = L.translateSchedule(['0', '0', '*', '*', '7']);
eq(sun7.onCalendar, 'Sun *-*-* 00:00:00', 'dow 7 -> Sun');

// --- dow 0 -> Sun ---
var sun0 = L.translateSchedule(['0', '0', '*', '*', '0']);
eq(sun0.onCalendar, 'Sun *-*-* 00:00:00', 'dow 0 -> Sun');

// --- range dow ---
var rangeDow = L.translateSchedule(['0', '0', '*', '*', '1-5']);
eq(rangeDow.onCalendar, 'Mon..Fri *-*-* 00:00:00', 'dow range');

// --- list dow ---
var listDow = L.translateSchedule(['0', '0', '*', '*', '1,3,5']);
eq(listDow.onCalendar, 'Mon,Wed,Fri *-*-* 00:00:00', 'dow list');

// --- hour step ---
var hourStep = L.translateSchedule(['0', '*/6', '*', '*', '*']);
eq(hourStep.onCalendar, '*-*-* 00/6:00:00', 'hour step */6');

// --- month names ---
var monthName = L.translateSchedule(['0', '0', '1', 'jan', '*']);
eq(monthName.onCalendar, '*-01-01 00:00:00', 'month name jan');

// --- invalid field throws ---
var threw = false;
try { L.translateSchedule(['60', '0', '*', '*', '*']); } catch (e) { threw = true; }
ok(threw, 'minute 60 throws');

console.log('ok - ' + checks + ' checks passed');
