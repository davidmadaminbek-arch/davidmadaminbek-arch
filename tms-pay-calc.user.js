// ==UserScript==
// @name         TMS AGR & Miles Pay Helper
// @namespace    https://github.com/davidmadaminbek-arch/davidmadaminbek-arch
// @version      0.1.0
// @description  Помощник расчёта Pay по % от AGR или по милям (EMPTY + LOADED * CPM)
// @match        https://ng01.ditat.net/itfllc
// @grant        none
// @updateURL    https://raw.githubusercontent.com/davidmadaminbek-arch/davidmadaminbek-arch/main/tms-pay-calc.user.js
// @downloadURL  https://raw.githubusercontent.com/davidmadaminbek-arch/davidmadaminbek-arch/main/tms-pay-calc.user.js
// ==/UserScript==

(function () {
  'use strict';

  function parseNum(val) {
    if (!val) return 0;
    const cleaned = String(val).replace(/[^0-9.-]+/g, '');
    const num = parseFloat(cleaned);
    return Number.isFinite(num) ? num : 0;
  }

  function createPanel() {
    if (document.getElementById('tm-tms-calc-panel')) return;

    const panel = document.createElement('div');
    panel.id = 'tm-tms-calc-panel';
    panel.style.cssText = [
      'position: fixed',
      'right: 14px',
      'bottom: 14px',
      'z-index: 999999',
      'width: 260px',
      'background: #141820',
      'color: #f3f4f6',
      'border: 1px solid #2d3548',
      'border-radius: 10px',
      'padding: 10px 12px',
      'font-family: system-ui, sans-serif',
      'font-size: 12px',
      'box-shadow: 0 8px 24px rgba(0,0,0,0.35)'
    ].join(';');

    panel.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
        <strong>TMS Pay Calc</strong>
        <button id="tm-calc-toggle" style="background:none;border:none;color:#9ca3af;cursor:pointer;font-size:14px;">—</button>
      </div>
      <div id="tm-calc-body">
        <div style="margin-bottom:8px;padding-bottom:8px;border-bottom:1px solid #262d3d;">
          <div style="color:#9ca3af;margin-bottom:4px;">1) AGR × % (например 82, 32, 42, 90)</div>
          <div style="display:flex;gap:6px;">
            <input id="tm-agr" type="text" placeholder="AGR (9850)" style="width:55%;padding:5px;border-radius:6px;border:1px solid #374151;background:#0d1017;color:#fff;">
            <input id="tm-pct" type="text" placeholder="% (82)" style="width:45%;padding:5px;border-radius:6px;border:1px solid #374151;background:#0d1017;color:#fff;">
          </div>
          <div id="tm-pct-out" style="margin-top:5px;color:#34d399;font-weight:600;">Pay: $0.00</div>
        </div>

        <div>
          <div style="color:#9ca3af;margin-bottom:4px;">2) (Empty + Loaded) × CPM</div>
          <div style="display:flex;gap:6px;margin-bottom:6px;">
            <input id="tm-empty" type="text" placeholder="Empty miles" style="width:50%;padding:5px;border-radius:6px;border:1px solid #374151;background:#0d1017;color:#fff;">
            <input id="tm-loaded" type="text" placeholder="Loaded miles" style="width:50%;padding:5px;border-radius:6px;border:1px solid #374151;background:#0d1017;color:#fff;">
          </div>
          <div style="display:flex;gap:6px;align-items:center;">
            <input id="tm-cpm" type="text" placeholder="CPM (0.75)" style="width:50%;padding:5px;border-radius:6px;border:1px solid #374151;background:#0d1017;color:#fff;">
            <span id="tm-miles-sum" style="color:#9ca3af;font-size:11px;">Miles: 0</span>
          </div>
          <div id="tm-cpm-out" style="margin-top:5px;color:#60a5fa;font-weight:600;">Pay: $0.00</div>
        </div>
      </div>
    `;

    document.body.appendChild(panel);

    const agrEl = document.getElementById('tm-agr');
    const pctEl = document.getElementById('tm-pct');
    const pctOut = document.getElementById('tm-pct-out');

    const emptyEl = document.getElementById('tm-empty');
    const loadedEl = document.getElementById('tm-loaded');
    const cpmEl = document.getElementById('tm-cpm');
    const milesSumEl = document.getElementById('tm-miles-sum');
    const cpmOut = document.getElementById('tm-cpm-out');

    function recalc() {
      const agr = parseNum(agrEl.value);
      const pct = parseNum(pctEl.value);
      const payPct = agr * (pct / 100);
      pctOut.textContent = `Pay: $${payPct.toFixed(2)}`;

      const emptyM = parseNum(emptyEl.value);
      const loadedM = parseNum(loadedEl.value);
      const totalMiles = emptyM + loadedM;
      const cpm = parseNum(cpmEl.value);
      const payCpm = totalMiles * cpm;

      milesSumEl.textContent = `Miles: ${totalMiles}`;
      cpmOut.textContent = `Pay: $${payCpm.toFixed(2)}`;
    }

    [agrEl, pctEl, emptyEl, loadedEl, cpmEl].forEach((el) => {
      el.addEventListener('input', recalc);
    });

    const toggleBtn = document.getElementById('tm-calc-toggle');
    const bodyEl = document.getElementById('tm-calc-body');
    toggleBtn.addEventListener('click', () => {
      const hidden = bodyEl.style.display === 'none';
      bodyEl.style.display = hidden ? 'block' : 'none';
      toggleBtn.textContent = hidden ? '—' : '+';
    });
  }

  const observer = new MutationObserver(() => createPanel());
  observer.observe(document.documentElement, { childList: true, subtree: true });
  createPanel();
})();
