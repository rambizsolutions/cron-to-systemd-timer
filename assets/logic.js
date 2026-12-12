/* Pure cron -> systemd translation logic. No DOM, no I/O. */
(function (root) {
  'use strict';

  var MONTH_NAMES = { jan:1, feb:2, mar:3, apr:4, may:5, jun:6, jul:7, aug:8, sep:9, oct:10, nov:11, dec:12 };
  var DOW_NAMES = { sun:0, mon:1, tue:2, wed:3, thu:4, fri:5, sat:6 };

  function pad2(n) { return (n < 10 ? '0' : '') + n; }

  function parseNumber(token, names) {
    var t = String(token).trim().toLowerCase();
    if (names && Object.prototype.hasOwnProperty.call(names, t)) return names[t];
    if (!/^\d+$/.test(t)) return NaN;
    return parseInt(t, 10);
  }

  // Expand a cron field into a sorted array of integers.
  // Supports: *, lists, ranges, steps, names (month/dow).
  function expandField(field, min, max, names) {
    var out = {};
    var parts = String(field).split(',');
    for (var i = 0; i < parts.length; i++) {
      var part = parts[i].trim();
      if (part === '') throw new Error('empty list element in field "' + field + '"');
      var step = 1;
      var rangePart = part;
      var slash = part.indexOf('/');
      if (slash !== -1) {
        rangePart = part.slice(0, slash);
        var stepStr = part.slice(slash + 1);
        if (!/^\d+$/.test(stepStr)) throw new Error('bad step in "' + part + '"');
        step = parseInt(stepStr, 10);
        if (step < 1) throw new Error('step must be >= 1 in "' + part + '"');
      }
      var lo, hi;
      if (rangePart === '*') {
        lo = min; hi = max;
      } else if (rangePart.indexOf('-') !== -1) {
        var seg = rangePart.split('-');
        if (seg.length !== 2) throw new Error('bad range in "' + part + '"');
        lo = parseNumber(seg[0], names);
        hi = parseNumber(seg[1], names);
        if (isNaN(lo) || isNaN(hi)) throw new Error('bad range value in "' + part + '"');
      } else {
        lo = parseNumber(rangePart, names);
        if (isNaN(lo)) throw new Error('bad value in "' + part + '"');
        hi = (slash !== -1) ? max : lo;
      }
      if (lo < min || hi > max || lo > hi) throw new Error('value out of range in "' + part + '" (' + min + '-' + max + ')');
      for (var v = lo; v <= hi; v += step) out[v] = true;
    }
    return Object.keys(out).map(Number).sort(function (a, b) { return a - b; });
  }

  function isContiguous(arr) {
    if (arr.length === 0) return false;
    for (var i = 1; i < arr.length; i++) if (arr[i] !== arr[i - 1] + 1) return false;
    return true;
  }

  function isFullRange(arr, min, max) {
    return arr.length === (max - min + 1) && arr[0] === min && arr[arr.length - 1] === max;
  }

  // Format a set of values as a systemd calendar component.
  // Returns { text, kind } where kind is 'any' | 'list' | 'range' | 'step'.
  function formatComponent(arr, min, max, width) {
    if (isFullRange(arr, min, max)) return { text: '*', kind: 'any' };
    if (arr.length === 1) return { text: padWidth(arr[0], width), kind: 'list' };
    if (isContiguous(arr)) {
      return { text: padWidth(arr[0], width) + '..' + padWidth(arr[arr.length - 1], width), kind: 'range' };
    }
    // Detect a regular step from min.
    if (arr.length >= 2) {
      var step = arr[1] - arr[0];
      var regular = arr[0] === min;
      for (var i = 2; i < arr.length && regular; i++) if (arr[i] - arr[i - 1] !== step) regular = false;
      if (regular && step > 1) {
        return { text: padWidth(min, width) + '/' + step, kind: 'step' };
      }
    }
    var list = arr.map(function (v) { return padWidth(v, width); }).join(',');
    return { text: list, kind: 'list' };
  }

  function padWidth(n, width) {
    var s = String(n);
    while (s.length < width) s = '0' + s;
    return s;
  }

  // Translate a 5-field cron schedule to a systemd OnCalendar expression.
  // Returns { onCalendar, notes: [] }.
  function translateSchedule(fields) {
    var notes = [];
    var minute = expandField(fields[0], 0, 59);
    var hour = expandField(fields[1], 0, 23);
    var dom = expandField(fields[2], 1, 31);
    var month = expandField(fields[3], 1, 12, MONTH_NAMES);
    var dow = expandField(fields[4], 0, 7, DOW_NAMES);

    // Normalize day-of-week 7 -> 0 (Sunday).
    var dowSet = {};
    for (var i = 0; i < dow.length; i++) dowSet[dow[i] % 7] = true;
    var dowNorm = Object.keys(dowSet).map(Number).sort(function (a, b) { return a - b; });

    var domAny = isFullRange(dom, 1, 31);
    var dowAny = isFullRange(dowNorm, 0, 6);

    // Cron OR semantics: if BOTH dom and dow are restricted, cron fires on
    // (dom match) OR (dow match). systemd cannot express OR, so we must flag it.
    if (!domAny && !dowAny) {
      notes.push('DOM/DOW OR semantics: cron fires when EITHER day-of-month OR day-of-week matches. systemd OnCalendar cannot express OR — this translation uses day-of-month only. Split into two timers if you need both.');
      dowNorm = [0,1,2,3,4,5,6];
      dowAny = true;
    }

    var m = formatComponent(minute, 0, 59, 2);
    var h = formatComponent(hour, 0, 23, 2);
    var d = formatComponent(dom, 1, 31, 2);
    var mo = formatComponent(month, 1, 12, 2);

    // systemd weekday names: Mon..Sun. Cron 0=Sun..6=Sat.
    var WD = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
    var dowText;
    if (dowAny) {
      dowText = '*';
    } else if (dowNorm.length === 1) {
      dowText = WD[dowNorm[0]];
    } else if (isContiguous(dowNorm)) {
      dowText = WD[dowNorm[0]] + '..' + WD[dowNorm[dowNorm.length - 1]];
    } else {
      dowText = dowNorm.map(function (v) { return WD[v]; }).join(',');
    }

    // Build date part: [weekday] [year-]month-day
    var datePart;
    if (!dowAny) {
      datePart = dowText + ' *-' + mo.text + '-' + d.text;
    } else {
      datePart = '*-' + mo.text + '-' + d.text;
    }

    var timePart = h.text + ':' + m.text + ':00';
    var onCalendar = datePart + ' ' + timePart;

    // Notes for step values.
    if (m.kind === 'step') notes.push('Minute step "' + fields[0] + '" translated to systemd step syntax "' + m.text + '" (fires at minute ' + minute.join(', ') + ').');
    if (h.kind === 'step') notes.push('Hour step "' + fields[1] + '" translated to systemd step syntax "' + h.text + '".');
    if (d.kind === 'step') notes.push('Day-of-month step "' + fields[2] + '" translated to systemd step syntax "' + d.text + '".');
    if (mo.kind === 'step') notes.push('Month step "' + fields[3] + '" translated to systemd step syntax "' + mo.text + '".');

    return { onCalendar: onCalendar, notes: notes, minute: minute, hour: hour, dom: dom, month: month, dow: dowNorm };
  }

  // Parse a single crontab line. Returns null for blank/comment/env lines.
  function parseLine(line) {
    var trimmed = line.trim();
    if (trimmed === '' || trimmed.charAt(0) === '#') return null;
    // Environment variable assignment: NAME=value
    if (/^[A-Za-z_][A-Za-z0-9_]*\s*=/.test(trimmed)) {
      return { type: 'env', raw: trimmed };
    }
    // @-macro
    if (trimmed.charAt(0) === '@') {
      var sp = trimmed.indexOf(' ');
      var macro = sp === -1 ? trimmed : trimmed.slice(0, sp);
      var cmd = sp === -1 ? '' : trimmed.slice(sp + 1).trim();
      return { type: 'macro', macro: macro, command: cmd, raw: trimmed };
    }
    // 5 fields + command
    var tokens = trimmed.split(/\s+/);
    if (tokens.length < 6) return { type: 'invalid', raw: trimmed, reason: 'expected 5 schedule fields followed by a command' };
    var fields = tokens.slice(0, 5);
    var command = tokens.slice(5).join(' ');
    return { type: 'schedule', fields: fields, command: command, raw: trimmed };
  }

  function sanitizeName(cmd, index) {
    var base = String(cmd).split(/\s+/)[0] || 'job';
    base = base.replace(/^.*\//, '').replace(/[^A-Za-z0-9_.-]/g, '-').replace(/^-+|-+$/g, '');
    if (!base) base = 'job';
    return base + '-' + (index + 1);
  }

  function makeService(name, command, envLines) {
    var lines = ['[Unit]', 'Description=Cron job: ' + command, '', '[Service]', 'Type=oneshot'];
    for (var i = 0; i < envLines.length; i++) lines.push('Environment="' + envLines[i] + '"');
    lines.push('ExecStart=' + command);
    return lines.join('\n') + '\n';
  }

  function makeTimer(name, onCalendar, extra) {
    var lines = ['[Unit]', 'Description=Timer for ' + name, '', '[Timer]', 'OnCalendar=' + onCalendar];
    if (extra && extra.persistent) lines.push('Persistent=true');
    lines.push('Unit=' + name + '.service', '', '[Install]', 'WantedBy=timers.target');
    return lines.join('\n') + '\n';
  }

  // Main entry: parse a whole crontab and produce units + pitfalls + checklist.
  function convertCrontab(text) {
    var rawLines = String(text).split(/\r?\n/);
    var units = [];
    var pitfalls = [];
    var errors = [];
    var envLines = [];
    var jobIndex = 0;

    for (var i = 0; i < rawLines.length; i++) {
      var parsed = parseLine(rawLines[i]);
      if (!parsed) continue;
      if (parsed.type === 'env') {
        envLines.push(parsed.raw);
        continue;
      }
      if (parsed.type === 'invalid') {
        errors.push('Line ' + (i + 1) + ': ' + parsed.reason + ' — "' + parsed.raw + '"');
        continue;
      }
      if (parsed.type === 'macro') {
        if (parsed.macro === '@reboot') {
          var rname = sanitizeName(parsed.command, jobIndex++);
          var rsvc = makeService(rname, parsed.command, envLines);
          units.push({ name: rname + '.service', content: rsvc });
          pitfalls.push('@reboot has no direct systemd timer equivalent. Use a oneshot service with WantedBy=multi-user.target (or a .service enabled at boot) instead of a timer. A .service unit was generated for "' + parsed.command + '".');
          continue;
        }
        var macroMap = {
          '@yearly': '*-01-01 00:00:00', '@annually': '*-01-01 00:00:00',
          '@monthly': '*-*-01 00:00:00', '@weekly': 'Mon *-*-* 00:00:00',
          '@daily': '*-*-* 00:00:00', '@midnight': '*-*-* 00:00:00',
          '@hourly': '*-*-* *:00:00'
        };
        if (Object.prototype.hasOwnProperty.call(macroMap, parsed.macro)) {
          var mname = sanitizeName(parsed.command, jobIndex++);
          units.push({ name: mname + '.service', content: makeService(mname, parsed.command, envLines) });
          units.push({ name: mname + '.timer', content: makeTimer(mname, macroMap[parsed.macro], { persistent: true }) });
          pitfalls.push('Macro ' + parsed.macro + ' expanded to OnCalendar=' + macroMap[parsed.macro] + '.');
          continue;
        }
        errors.push('Line ' + (i + 1) + ': unknown macro "' + parsed.macro + '"');
        continue;
      }
      // schedule
      try {
        var tr = translateSchedule(parsed.fields);
        var name = sanitizeName(parsed.command, jobIndex++);
        units.push({ name: name + '.service', content: makeService(name, parsed.command, envLines) });
        units.push({ name: name + '.timer', content: makeTimer(name, tr.onCalendar, { persistent: true }) });
        for (var n = 0; n < tr.notes.length; n++) pitfalls.push(tr.notes[n]);
        // Feb 29 note
        if (tr.month.length === 1 && tr.month[0] === 2 && tr.dom.length === 1 && tr.dom[0] === 29) {
          pitfalls.push('Feb 29 schedule: systemd OnCalendar "*-02-29" only fires in leap years. Cron behaves the same, but verify this is intended.');
        }
        // Month-end note
        if (tr.dom.length === 1 && tr.dom[0] === 31) {
          pitfalls.push('Day 31 does not exist in all months; both cron and systemd simply skip those months.');
        }
      } catch (e) {
        errors.push('Line ' + (i + 1) + ': ' + e.message + ' — "' + parsed.raw + '"');
      }
    }

    if (envLines.length > 0) {
      pitfalls.push('Environment variables from the crontab were copied into each generated .service as Environment= lines. Verify quoting and that secrets are not committed.');
    }

    var checklist = [
      'Review each generated .service ExecStart path and arguments.',
      'Copy .service and .timer files to /etc/systemd/system/ (or ~/.config/systemd/user/ for user timers).',
      'Run: sudo systemctl daemon-reload',
      'Enable and start each timer: sudo systemctl enable --now <name>.timer',
      'Verify with: systemctl list-timers --all',
      'Check logs with: journalctl -u <name>.service',
      'Remove the old crontab entries only after the timers fire successfully.',
      'Confirm timezone: systemd uses the system timezone; cron may have used CRON_TZ or a different TZ.',
      'Review DST behavior: systemd skips nonexistent local times and may run twice on fall-back; cron behavior varies by implementation.',
      'If DOM/DOW OR semantics were flagged, split into two timers or use a wrapper script.'
    ];

    return { units: units, pitfalls: pitfalls, errors: errors, checklist: checklist };
  }

  var api = {
    expandField: expandField,
    translateSchedule: translateSchedule,
    parseLine: parseLine,
    convertCrontab: convertCrontab,
    pad2: pad2
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.CronSystemdLogic = api;
  }
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
