/* UI glue. No arithmetic — all translation lives in logic.js. */
(function () {
  'use strict';

  var L = window.CronSystemdLogic;

  var crontabEl = document.getElementById('crontab');
  var convertBtn = document.getElementById('convert');
  var exampleBtn = document.getElementById('example');
  var clearBtn = document.getElementById('clear');
  var outputPanel = document.getElementById('output-panel');
  var errorPanel = document.getElementById('error-panel');
  var unitsEl = document.getElementById('units');
  var pitfallsEl = document.getElementById('pitfalls');
  var checklistEl = document.getElementById('checklist');
  var errorsEl = document.getElementById('errors');

  var EXAMPLE = [
    '# nightly backup',
    '30 2 * * * /usr/local/bin/backup.sh --full',
    '',
    '# every 15 minutes',
    '*/15 * * * * /usr/bin/collect-metrics',
    '',
    '# weekdays at 09:00',
    '0 9 * * 1-5 /usr/bin/report',
    '',
    '# monthly on the 1st at midnight',
    '0 0 1 * * /usr/bin/rotate-logs',
    '',
    '# reboot',
    '@reboot /usr/bin/warm-cache'
  ].join('\n');

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }

  function copyText(text, btn) {
    function done() {
      var old = btn.textContent;
      btn.textContent = 'Copied';
      setTimeout(function () { btn.textContent = old; }, 1200);
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, function () { fallback(text, done); });
    } else {
      fallback(text, done);
    }
  }

  function fallback(text, done) {
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); done(); } catch (e) { /* ignore */ }
    document.body.removeChild(ta);
  }

  function renderUnit(unit) {
    var wrap = el('div', 'unit');
    var head = el('div', 'unit-head');
    head.appendChild(el('span', 'name', unit.name));
    var btn = el('button', '', 'Copy');
    btn.type = 'button';
    btn.addEventListener('click', function () { copyText(unit.content, btn); });
    head.appendChild(btn);
    wrap.appendChild(head);
    var pre = el('pre');
    pre.textContent = unit.content;
    wrap.appendChild(pre);
    return wrap;
  }

  function render(result) {
    unitsEl.innerHTML = '';
    pitfallsEl.innerHTML = '';
    checklistEl.innerHTML = '';
    errorsEl.innerHTML = '';

    if (result.units.length === 0 && result.errors.length === 0) {
      outputPanel.hidden = true;
      errorPanel.hidden = true;
      return;
    }

    for (var i = 0; i < result.units.length; i++) unitsEl.appendChild(renderUnit(result.units[i]));
    for (var p = 0; p < result.pitfalls.length; p++) pitfallsEl.appendChild(el('li', '', result.pitfalls[p]));
    for (var c = 0; c < result.checklist.length; c++) checklistEl.appendChild(el('li', '', result.checklist[c]));

    outputPanel.hidden = result.units.length === 0;

    if (result.errors.length > 0) {
      for (var e = 0; e < result.errors.length; e++) errorsEl.appendChild(el('li', '', result.errors[e]));
      errorPanel.hidden = false;
    } else {
      errorPanel.hidden = true;
    }
  }

  function run() {
    var text = crontabEl.value;
    var result;
    try {
      result = L.convertCrontab(text);
    } catch (e) {
      result = { units: [], pitfalls: [], errors: ['Unexpected error: ' + e.message], checklist: [] };
    }
    render(result);
  }

  convertBtn.addEventListener('click', run);
  exampleBtn.addEventListener('click', function () { crontabEl.value = EXAMPLE; run(); });
  clearBtn.addEventListener('click', function () {
    crontabEl.value = '';
    outputPanel.hidden = true;
    errorPanel.hidden = true;
  });

  // Initial render.
  run();
})();
