// ==UserScript==
// @name         TMS AGR & Miles Pay Helper (Auto)
// @namespace    https://github.com/davidmadaminbek-arch/davidmadaminbek-arch
// @version      0.3.0
// @description  Авторасчёт Pay по AGR/% или милям, точный сбор Miles и красный флаг при несовпадении с Pay
// @match        https://ng01.ditat.net/itfllc
// @grant        none
// @updateURL    https://raw.githubusercontent.com/davidmadaminbek-arch/davidmadaminbek-arch/main/tms-pay-calc.user.js
// @downloadURL  https://raw.githubusercontent.com/davidmadaminbek-arch/davidmadaminbek-arch/main/tms-pay-calc.user.js
// ==/UserScript==

(function () {
  'use strict';

  function parseNumberToken(str) {
    if (!str) return null;
    const m = String(str).trim().match(/^-?\d[\d,]*(?:\.\d+)?$/);
    if (!m) return null;
    const val = parseFloat(m[0].replace(/,/g, ''));
    return Number.isFinite(val) ? val : null;
  }

  function parseMoney(str) {
    if (!str) return null;
    const m = String(str).match(/\$?\s*(-?\d[\d,]*(?:\.\d+)?)/);
    if (!m) return null;
    const val = parseFloat(m[1].replace(/,/g, ''));
    return Number.isFinite(val) ? val : null;
  }

  function formatMoney(num) {
    if (num === null || !Number.isFinite(num)) return '—';
    return '$' + num.toFixed(2);
  }

  function formatMiles(num) {
    if (num === null || !Number.isFinite(num)) return '0';
    return Number.isInteger(num) ? String(num) : num.toFixed(1).replace(/\.0$/, '');
  }

  // 1. Точное чтение AGR и Pay из блока Totals
  function readTotals() {
    let agr = null;
    let tmsPay = null;

    const rows = Array.from(document.querySelectorAll('tr, .x-grid-row, div, li'));
    for (const row of rows) {
      if (row.closest('#tm-tms-calc-panel')) continue;
      const lines = (row.innerText || '')
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean);

      if (lines.length < 2 || lines.length > 8) continue;

      for (let i = 0; i < lines.length - 1; i++) {
        const label = lines[i];
        const next = lines[i + 1];

        if (agr === null && /^AGR$/i.test(label) && /^\$?\s*[\d,]+(?:\.\d+)?$/.test(next)) {
          agr = parseMoney(next);
        }

        if (
          tmsPay === null &&
          /^Pay$/i.test(label) &&
          !/Payee/i.test(label) &&
          /^\$?\s*[\d,]+(?:\.\d+)?$/.test(next)
        ) {
          tmsPay = parseMoney(next);
        }
      }

      if (agr !== null && tmsPay !== null) break;
    }

    return { agr, tmsPay };
  }

  // 2. Точный сбор Empty / Loaded / Total миль только из строк/ячеек с меткой Empty/Loaded/Total
  function readMilesFromTrips() {
    let emptySum = 0;
    let loadedSum = 0;
    let totalColumnSum = 0;
    const countedKeys = new Set();

    // Ищем компактные элементы/ячейки, где есть слово Empty, Loaded или Total и рядом число миль
    const nodes = Array.from(document.querySelectorAll('td, div, span, tr'));

    for (const el of nodes) {
      if (el.closest('#tm-tms-calc-panel')) continue;
      if (el.children.length > 8) continue;

      const lines = (el.innerText || '')
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean);

      if (lines.length < 2 || lines.length > 10) continue;

      // Проверяем, относится ли блок к колонке/блоку миль (не должно быть знака $)
      const joined = lines.join(' ');
      if (/\$/.test(joined)) continue;
      if (!/\b(Empty|Loaded|Total)\b/i.test(joined)) continue;

      for (let i = 0; i < lines.length - 1; i++) {
        const key = lines[i];
        const val = parseNumberToken(lines[i + 1]);
        if (val === null || val < 0 || val > 20000) continue;

        // Уникальный ключ по координатам + типу миль, чтобы не считать один элемент дважды
        const rect = el.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) continue;
        const coordKey = `${key.toLowerCase()}_${Math.round(rect.top / 10)}_${Math.round(rect.left / 10)}_${val}`;
        if (countedKeys.has(coordKey)) continue;

        if (/^Empty$/i.test(key)) {
          countedKeys.add(coordKey);
          emptySum += val;
        } else if (/^Loaded$/i.test(key)) {
          countedKeys.add(coordKey);
          loadedSum += val;
        } else if (/^Total$/i.test(key) && /\b(Empty|Loaded)\b/i.test(joined)) {
          countedKeys.add(coordKey);
          totalColumnSum += val;
        }
      }
    }

    const combinedEmptyLoaded = emptySum + loadedSum;
    const totalMiles = combinedEmptyLoaded > 0 ? combinedEmptyLoaded : totalColumnSum;

    return {
      emptyMiles: emptySum,
      loadedMiles: loadedSum,
      totalMiles
    };
  }

  // 3. Определение плана оплаты (pct или CPM) из Payee
  function readPayeePlan() {
    let pct = null;
    let cpm = null;

    const nodes = Array.from(document.querySelectorAll('td, div, span, p'));
    for (const el of nodes) {
      if (el.closest('#tm-tms-calc-panel')) continue;
      const txt = (el.innerText || '').trim();
      if (!txt || txt.length > 160) continue;

      if (pct === null) {
        const mPct = txt.match(/\b(\d+(?:\.\d+)?)\s*(?:pct|%)\b/i);
        if (mPct) pct = parseFloat(mPct[1]);
      }

      if (cpm === null) {
        const mCpm = txt.match(/\b(\d+(?:\.\d+)?)\s*CPM\b/i);
        if (mCpm) cpm = parseFloat(mCpm[1]) / 100;
      }

      if (pct !== null && cpm !== null) break;
    }

    return { pct, cpm };
  }

  function ensurePanel() {
    let panel = document.getElementById('tm-tms-calc-panel');
    if (panel) return panel;

    panel = document.createElement('div');
    panel.id = 'tm-tms-calc-panel';
    panel.style.cssText = [
      'position: fixed',
      'right: 14px',
      'bottom: 14px',
      'z-index: 999999',
      'width: 275px',
      'background: #141820',
      'color: #f3f4f6',
      'border: 1px solid #2d3548',
      'border-radius: 10px',
      'padding: 10px 12px',
      'font-family: system-ui, sans-serif',
      'font-size: 12px',
      'line-height: 1.45',
      'box-shadow: 0 8px 24px rgba(0,0,0,0.45)',
      'transition: border-color 0.2s ease, box-shadow 0.2s ease'
    ].join(';');

    panel.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
        <div style="display:flex;align-items:center;gap:6px;">
          <span id="tm-status-flag" style="display:inline-block;width:9px;height:9px;border-radius:50%;background:#6b7280;"></span>
          <strong>TMS Auto Pay</strong>
        </div>
        <span id="tm-flag-badge" style="font-size:10px;font-weight:700;padding:2px 6px;border-radius:5px;background:#262d3d;color:#d1d5db;">AUTO</span>
      </div>
      <div id="tm-auto-content">Загрузка...</div>
    `;

    document.body.appendChild(panel);
    return panel;
  }

  let lastSig = '';

  function updateAutoCalc() {
    const panel = ensurePanel();
    const contentEl = panel.querySelector('#tm-auto-content');
    const dotEl = panel.querySelector('#tm-status-flag');
    const badgeEl = panel.querySelector('#tm-flag-badge');
    if (!contentEl || !dotEl || !badgeEl) return;

    const { agr, tmsPay } = readTotals();
    const { emptyMiles, loadedMiles, totalMiles } = readMilesFromTrips();
    const { pct, cpm } = readPayeePlan();

    let calcPay = null;
    let planLabel = '—';

    if (agr !== null && pct !== null) {
      calcPay = agr * (pct / 100);
      planLabel = `${pct}% (AGR × ${pct}%)`;
    } else if (totalMiles > 0 && cpm !== null) {
      calcPay = totalMiles * cpm;
      planLabel = `${(cpm * 100).toFixed(0)} CPM (Miles × $${cpm.toFixed(2)})`;
    }

    const hasMismatch =
      calcPay !== null && tmsPay !== null && Math.abs(calcPay - tmsPay) > 0.01;
    const isMatched =
      calcPay !== null && tmsPay !== null && Math.abs(calcPay - tmsPay) <= 0.01;

    const diff = calcPay !== null && tmsPay !== null ? calcPay - tmsPay : null;
    const sig = JSON.stringify({ agr, tmsPay, emptyMiles, loadedMiles, totalMiles, pct, cpm, calcPay, hasMismatch });
    if (sig === lastSig) return;
    lastSig = sig;

    if (hasMismatch) {
      panel.style.borderColor = '#ef4444';
      panel.style.boxShadow = '0 0 0 1px rgba(239,68,68,0.6), 0 8px 24px rgba(127,29,29,0.55)';
      dotEl.style.background = '#ef4444';
      badgeEl.style.background = '#dc2626';
      badgeEl.style.color = '#ffffff';
      badgeEl.textContent = 'НЕ СОВПАДАЕТ';
    } else if (isMatched) {
      panel.style.borderColor = '#10b981';
      panel.style.boxShadow = '0 8px 24px rgba(0,0,0,0.45)';
      dotEl.style.background = '#10b981';
      badgeEl.style.background = '#065f46';
      badgeEl.style.color = '#a7f3d0';
      badgeEl.textContent = 'OK';
    } else {
      panel.style.borderColor = '#2d3548';
      panel.style.boxShadow = '0 8px 24px rgba(0,0,0,0.45)';
      dotEl.style.background = '#6b7280';
      badgeEl.style.background = '#262d3d';
      badgeEl.style.color = '#d1d5db';
      badgeEl.textContent = 'AUTO';
    }

    const diffText =
      diff === null ? '—' : `${diff >= 0 ? '+' : '-'}${formatMoney(Math.abs(diff))}`;

    contentEl.innerHTML = `
      <div style="margin-bottom:6px;padding-bottom:6px;border-bottom:1px solid #262d3d;">
        <div>AGR: <b>${formatMoney(agr)}</b> | Pay: <b>${formatMoney(tmsPay)}</b></div>
        <div>План: <b>${planLabel}</b></div>
      </div>
      <div style="margin-bottom:6px;padding-bottom:6px;border-bottom:1px solid #262d3d;">
        <div>Empty: <b>${formatMiles(emptyMiles)}</b> | Loaded: <b>${formatMiles(loadedMiles)}</b></div>
        <div>Total Miles: <b>${formatMiles(totalMiles)}</b></div>
      </div>
      <div style="${hasMismatch ? 'background:rgba(239,68,68,0.16);border:1px solid rgba(239,68,68,0.5);border-radius:6px;padding:6px;' : ''}">
        <div>Расчёт: <b style="color:#60a5fa;">${formatMoney(calcPay)}</b></div>
        <div>Разница: <b style="color:${hasMismatch ? '#f87171' : isMatched ? '#34d399' : '#9ca3af'};">${diffText}</b></div>
      </div>
    `;
  }

  let timer = null;
  function scheduleUpdate() {
    clearTimeout(timer);
    timer = setTimeout(updateAutoCalc, 250);
  }

  const observer = new MutationObserver(() => scheduleUpdate());
  observer.observe(document.documentElement, { childList: true, subtree: true, characterData: true });
  setInterval(updateAutoCalc, 1500);
  updateAutoCalc();
})();
