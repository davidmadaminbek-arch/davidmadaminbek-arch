// ==UserScript==
// @name         TMS AGR & Miles Pay Helper (Auto)
// @namespace    https://github.com/davidmadaminbek-arch/davidmadaminbek-arch
// @version      0.4.0
// @description  Авторасчёт AGR*pct - Miles*CPM, точный сбор Miles без дублей и красный флаг несовпадения
// @match        https://ng01.ditat.net/itfllc
// @grant        none
// @updateURL    https://raw.githubusercontent.com/davidmadaminbek-arch/davidmadaminbek-arch/main/tms-pay-calc.user.js
// @downloadURL  https://raw.githubusercontent.com/davidmadaminbek-arch/davidmadaminbek-arch/main/tms-pay-calc.user.js
// ==/UserScript==

(function () {
  'use strict';

  function parseNum(str) {
    if (str === null || str === undefined) return null;
    const m = String(str).trim().replace(/,/g, '').match(/^-?\d+(?:\.\d+)?$/);
    if (!m) return null;
    const val = parseFloat(m[0]);
    return Number.isFinite(val) ? val : null;
  }

  function parseMoney(str) {
    if (!str) return null;
    const m = String(str).match(/\$?\s*(-?\d[\d,]*(?:\.\d+)?)/);
    if (!m) return null;
    const val = parseFloat(m[1].replace(/,/g, ''));
    return Number.isFinite(val) ? val : null;
  }

  function fmtMoney(num) {
    if (num === null || !Number.isFinite(num)) return '—';
    const sign = num < 0 ? '-' : '';
    return `${sign}$${Math.abs(num).toFixed(2)}`;
  }

  function fmtMiles(num) {
    if (num === null || !Number.isFinite(num)) return '0';
    return Number.isInteger(num) ? String(num) : num.toFixed(1).replace(/\.0$/, '');
  }

  // 1. Чтение AGR и Pay из блока Totals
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

      if (lines.length < 2 || lines.length > 10) continue;

      for (let i = 0; i < lines.length - 1; i++) {
        const label = lines[i];
        const next = lines[i + 1];

        if (agr === null && /^AGR$/i.test(label) && /^\$?\s*-?[\d,]+(?:\.\d+)?$/.test(next)) {
          agr = parseMoney(next);
        }
        if (
          tmsPay === null &&
          /^Pay$/i.test(label) &&
          !/Payee/i.test(label) &&
          /^\$?\s*-?[\d,]+(?:\.\d+)?$/.test(next)
        ) {
          tmsPay = parseMoney(next);
        }
      }

      if (agr !== null && tmsPay !== null) break;
    }

    return { agr, tmsPay };
  }

  // 2. Точный сбор Empty и Loaded миль по каждому трипу без дублей
  function readMilesFromTrips() {
    let emptySum = 0;
    let loadedSum = 0;

    // Ищем конечные/компактные блоки, содержащие метки Empty / Loaded
    const allEls = Array.from(document.querySelectorAll('td, div, span, tr'));
    const tripMileBlocks = [];

    for (const el of allEls) {
      if (el.closest('#tm-tms-calc-panel')) continue;

      const lines = (el.innerText || '')
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean);

      if (lines.length < 2 || lines.length > 8) continue;
      const joined = lines.join(' ');
      if (/\$/.test(joined)) continue;

      let emptyVal = null;
      let loadedVal = null;

      for (let i = 0; i < lines.length - 1; i++) {
        if (/^Empty$/i.test(lines[i])) {
          const v = parseNum(lines[i + 1]);
          if (v !== null && v >= 0 && v < 20000) emptyVal = v;
        }
        if (/^Loaded$/i.test(lines[i])) {
          const v = parseNum(lines[i + 1]);
          if (v !== null && v >= 0 && v < 20000) loadedVal = v;
        }
      }

      if (emptyVal !== null || loadedVal !== null) {
        const rect = el.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) continue;

        // Отбрасываем крупные родительские контейнеры, если внутри уже есть дочерний блок с теми же цифрами
        const hasSmallerChild = Array.from(el.querySelectorAll('*')).some((child) => {
          const cLines = (child.innerText || '')
            .split('\n')
            .map((s) => s.trim())
            .filter(Boolean);
          const cJoined = cLines.join(' ');
          if (!/\b(Empty|Loaded)\b/i.test(cJoined) || /\$/.test(cJoined)) return false;
          const cRect = child.getBoundingClientRect();
          return cRect.width > 0 && cRect.height > 0 && child !== el && el.contains(child);
        });

        if (!hasSmallerChild) {
          tripMileBlocks.push({
            top: Math.round(rect.top),
            left: Math.round(rect.left),
            emptyVal: emptyVal ?? 0,
            loadedVal: loadedVal ?? 0
          });
        }
      }
    }

    // Дедупликация по вертикальной полосе строки (с допуском 8px на рендер)
    const uniqueByRow = [];
    for (const item of tripMileBlocks) {
      const duplicate = uniqueByRow.some(
        (existing) =>
          Math.abs(existing.top - item.top) <= 8 &&
          Math.abs(existing.left - item.left) <= 25 &&
          existing.emptyVal === item.emptyVal &&
          existing.loadedVal === item.loadedVal
      );
      if (!duplicate) {
        uniqueByRow.push(item);
      }
    }

    for (const b of uniqueByRow) {
      emptySum += b.emptyVal;
      loadedSum += b.loadedVal;
    }

    return {
      emptyMiles: emptySum,
      loadedMiles: loadedSum,
      totalMiles: emptySum + loadedSum,
      tripsCount: uniqueByRow.length
    };
  }

  // 3. Чтение плана оплаты: pct и/или "minus X CPM" / "CPM"
  function readPayeePlan() {
    let pct = null;
    let minusCpm = null;
    let standaloneCpm = null;

    const nodes = Array.from(document.querySelectorAll('td, div, span, p'));
    for (const el of nodes) {
      if (el.closest('#tm-tms-calc-panel')) continue;
      const txt = (el.innerText || '').trim();
      if (!txt || txt.length > 180) continue;

      if (pct === null) {
        const mPct = txt.match(/\b(\d+(?:\.\d+)?)\s*(?:PCT|%)\b/i);
        if (mPct) pct = parseFloat(mPct[1]);
      }

      if (minusCpm === null) {
        const mMinus = txt.match(/\b(?:minus|-)\s*(\d+(?:\.\d+)?)\s*CPM\b/i);
        if (mMinus) minusCpm = parseFloat(mMinus[1]) / 100;
      }

      if (standaloneCpm === null) {
        const mCpm = txt.match(/\b(\d+(?:\.\d+)?)\s*CPM\b/i);
        if (mCpm) standaloneCpm = parseFloat(mCpm[1]) / 100;
      }
    }

    return {
      pct,
      minusCpm,
      cpm: minusCpm !== null ? minusCpm : standaloneCpm
    };
  }

  function ensurePanel() {
    let panel = document.getElementById('tm-tms-calc-panel');
    if (panel) return panel;

    panel = document.createElement('div');
    panel.id = 'tm-tms-calc-panel';
    panel.style.cssText = [
      'position: fixed',
      'right: 16px',
      'bottom: 16px',
      'z-index: 999999',
      'width: 304px',
      'background: linear-gradient(180deg, #161b26 0%, #10141d 100%)',
      'color: #f8fafc',
      'border: 1px solid #2c3549',
      'border-radius: 14px',
      'padding: 12px 14px',
      'font-family: Inter, system-ui, -apple-system, sans-serif',
      'font-size: 12px',
      'line-height: 1.45',
      'box-shadow: 0 14px 34px rgba(0, 0, 0, 0.5)',
      'transition: all 0.2s ease',
      'backdrop-filter: blur(8px)'
    ].join(';');

    panel.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
        <div style="display:flex;align-items:center;gap:8px;">
          <span id="tm-status-dot" style="width:10px;height:10px;border-radius:50%;background:#64748b;box-shadow:0 0 8px rgba(100,116,139,0.5);"></span>
          <span style="font-weight:700;font-size:13px;letter-spacing:0.2px;">TMS Pay Monitor</span>
        </div>
        <span id="tm-status-badge" style="font-size:10px;font-weight:800;letter-spacing:0.4px;padding:3px 8px;border-radius:999px;background:#242c3d;color:#cbd5e1;">AUTO</span>
      </div>
      <div id="tm-auto-body">Ожидание данных...</div>
    `;

    document.body.appendChild(panel);
    return panel;
  }

  let lastSig = '';

  function updateAutoCalc() {
    const panel = ensurePanel();
    const bodyEl = panel.querySelector('#tm-auto-body');
    const dotEl = panel.querySelector('#tm-status-dot');
    const badgeEl = panel.querySelector('#tm-status-badge');
    if (!bodyEl || !dotEl || !badgeEl) return;

    const { agr, tmsPay } = readTotals();
    const { emptyMiles, loadedMiles, totalMiles, tripsCount } = readMilesFromTrips();
    const { pct, minusCpm, cpm } = readPayeePlan();

    let calcPay = null;
    let formulaText = 'Недостаточно данных';
    let pctPart = null;
    let milesPart = null;

    if (agr !== null && pct !== null && minusCpm !== null) {
      // Формула: (AGR * pct%) - (Total Miles * minusCpm)
      pctPart = agr * (pct / 100);
      milesPart = totalMiles * minusCpm;
      calcPay = pctPart - milesPart;
      formulaText = `${fmtMoney(pctPart)} − ${fmtMoney(milesPart)} (${(minusCpm * 100).toFixed(0)} CPM)`;
    } else if (agr !== null && pct !== null) {
      pctPart = agr * (pct / 100);
      calcPay = pctPart;
      formulaText = `AGR × ${pct}%`;
    } else if (totalMiles > 0 && cpm !== null) {
      milesPart = totalMiles * cpm;
      calcPay = milesPart;
      formulaText = `${fmtMiles(totalMiles)} mi × $${cpm.toFixed(2)}`;
    }

    const diff = calcPay !== null && tmsPay !== null ? calcPay - tmsPay : null;
    const hasMismatch = diff !== null && Math.abs(diff) > 0.01;
    const isMatched = diff !== null && Math.abs(diff) <= 0.01;

    const sig = JSON.stringify({
      agr,
      tmsPay,
      emptyMiles,
      loadedMiles,
      totalMiles,
      tripsCount,
      pct,
      minusCpm,
      cpm,
      calcPay,
      hasMismatch
    });
    if (sig === lastSig) return;
    lastSig = sig;

    if (hasMismatch) {
      panel.style.borderColor = '#ef4444';
      panel.style.boxShadow = '0 0 0 1px rgba(239, 68, 68, 0.75), 0 14px 36px rgba(153, 27, 27, 0.6)';
      dotEl.style.background = '#ef4444';
      dotEl.style.boxShadow = '0 0 10px #ef4444';
      badgeEl.style.background = '#dc2626';
      badgeEl.style.color = '#ffffff';
      badgeEl.textContent = 'НЕ СОВПАДАЕТ';
    } else if (isMatched) {
      panel.style.borderColor = '#10b981';
      panel.style.boxShadow = '0 0 0 1px rgba(16, 185, 129, 0.35), 0 14px 32px rgba(0, 0, 0, 0.5)';
      dotEl.style.background = '#10b981';
      dotEl.style.boxShadow = '0 0 10px rgba(16, 185, 129, 0.7)';
      badgeEl.style.background = 'rgba(16, 185, 129, 0.2)';
      badgeEl.style.color = '#6ee7b7';
      badgeEl.textContent = 'СОВПАДАЕТ';
    } else {
      panel.style.borderColor = '#2c3549';
      panel.style.boxShadow = '0 14px 34px rgba(0, 0, 0, 0.5)';
      dotEl.style.background = '#64748b';
      dotEl.style.boxShadow = 'none';
      badgeEl.style.background = '#242c3d';
      badgeEl.style.color = '#cbd5e1';
      badgeEl.textContent = 'AUTO';
    }

    const planSummary =
      pct !== null && minusCpm !== null
        ? `${pct}% − ${(minusCpm * 100).toFixed(0)} CPM`
        : pct !== null
        ? `${pct}%`
        : cpm !== null
        ? `${(cpm * 100).toFixed(0)} CPM`
        : '—';

    const resultBoxBg = hasMismatch
      ? 'rgba(239, 68, 68, 0.16)'
      : isMatched
      ? 'rgba(16, 185, 129, 0.12)'
      : 'rgba(30, 41, 59, 0.65)';
    const resultBoxBorder = hasMismatch
      ? 'rgba(239, 68, 68, 0.55)'
      : isMatched
      ? 'rgba(16, 185, 129, 0.35)'
      : 'rgba(71, 85, 105, 0.35)';

    bodyEl.innerHTML = `
      <div style="background:rgba(15,23,42,0.75);border:1px solid rgba(51,65,85,0.5);border-radius:9px;padding:8px 10px;margin-bottom:8px;">
        <div style="display:flex;justify-content:space-between;margin-bottom:3px;">
          <span style="color:#94a3b8;">AGR</span>
          <b style="color:#f8fafc;">${fmtMoney(agr)}</b>
        </div>
        <div style="display:flex;justify-content:space-between;margin-bottom:3px;">
          <span style="color:#94a3b8;">Settlement Pay</span>
          <b style="color:#f8fafc;">${fmtMoney(tmsPay)}</b>
        </div>
        <div style="display:flex;justify-content:space-between;">
          <span style="color:#94a3b8;">Pay Plan</span>
          <b style="color:#e2e8f0;">${planSummary}</b>
        </div>
      </div>

      <div style="background:rgba(15,23,42,0.75);border:1px solid rgba(51,65,85,0.5);border-radius:9px;padding:8px 10px;margin-bottom:8px;">
        <div style="display:flex;justify-content:space-between;margin-bottom:3px;">
          <span style="color:#94a3b8;">Empty / Loaded</span>
          <span><b>${fmtMiles(emptyMiles)}</b> / <b>${fmtMiles(loadedMiles)}</b></span>
        </div>
        <div style="display:flex;justify-content:space-between;">
          <span style="color:#94a3b8;">Total Miles (${tripsCount} строк)</span>
          <b style="color:#38bdf8;">${fmtMiles(totalMiles)}</b>
        </div>
      </div>

      <div style="background:${resultBoxBg};border:1px solid ${resultBoxBorder};border-radius:9px;padding:8px 10px;">
        <div style="font-size:10px;color:#94a3b8;margin-bottom:4px;">${formulaText}</div>
        <div style="display:flex;justify-content:space-between;align-items:baseline;margin-bottom:2px;">
          <span style="color:#cbd5e1;">Расчёт Pay</span>
          <b style="font-size:14px;color:${hasMismatch ? '#fca5a5' : '#6ee7b7'};">${fmtMoney(calcPay)}</b>
        </div>
        <div style="display:flex;justify-content:space-between;align-items:baseline;">
          <span style="color:#cbd5e1;">Разница</span>
          <b style="color:${hasMismatch ? '#f87171' : isMatched ? '#34d399' : '#94a3b8'};">${diff === null ? '—' : fmtMoney(diff)}</b>
        </div>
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
