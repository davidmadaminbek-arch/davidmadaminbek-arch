// ==UserScript==
// @name         TMS AGR & Miles Pay Helper (Auto)
// @namespace    https://github.com/davidmadaminbek-arch/davidmadaminbek-arch
// @version      0.2.0
// @description  Авточтение AGR, Payee (pct/CPM) и миль (Empty/Loaded) с авторасчётом без кнопок
// @match        https://ng01.ditat.net/itfllc
// @grant        none
// @updateURL    https://raw.githubusercontent.com/davidmadaminbek-arch/davidmadaminbek-arch/main/tms-pay-calc.user.js
// @downloadURL  https://raw.githubusercontent.com/davidmadaminbek-arch/davidmadaminbek-arch/main/tms-pay-calc.user.js
// ==/UserScript==

(function () {
  'use strict';

  function parseNum(text) {
    if (!text) return null;
    const cleaned = String(text).replace(/,/g, '').match(/-?\d+(?:\.\d+)?/);
    if (!cleaned) return null;
    const val = parseFloat(cleaned[0]);
    return Number.isFinite(val) ? val : null;
  }

  function formatMoney(num) {
    if (num === null || !Number.isFinite(num)) return '—';
    return '$' + num.toFixed(2);
  }

  function formatMiles(num) {
    if (!Number.isFinite(num)) return '0';
    return Number.isInteger(num) ? String(num) : num.toFixed(2).replace(/\.?0+$/, '');
  }

  // 1. Авточтение AGR и текущего Pay из блока Totals
  function readTotals() {
    let agr = null;
    let tmsPay = null;

    const candidates = Array.from(document.querySelectorAll('tr, div, li, p, span, td, th'));

    for (const el of candidates) {
      if (el.closest('#tm-tms-calc-panel')) continue;
      const directText = (el.innerText || '').trim();
      if (!directText || directText.length > 120) continue;

      if (agr === null && /\bAGR\b/i.test(directText) && /\$[\d,]+(?:\.\d+)?/.test(directText)) {
        const m = directText.match(/\bAGR\b[\s:$-]*([\d,]+(?:\.\d+)?)/i);
        if (m) agr = parseNum(m[1]);
      }

      if (tmsPay === null && /\bPay\b/i.test(directText) && !/\bPercent pay\b/i.test(directText) && /\$[\d,]+(?:\.\d+)?/.test(directText)) {
        const m = directText.match(/\bPay\b[\s:$-]*([\d,]+(?:\.\d+)?)/i);
        if (m) tmsPay = parseNum(m[1]);
      }
    }

    // Резервный поиск по соседним ячейкам/элементам (если label и значение в разных узлах)
    if (agr === null || tmsPay === null) {
      const leafEls = Array.from(document.querySelectorAll('span, div, td, th, label, strong'));
      for (const el of leafEls) {
        if (el.closest('#tm-tms-calc-panel')) continue;
        const txt = (el.innerText || '').trim();
        if (agr === null && /^AGR$/i.test(txt)) {
          const parentTxt = (el.parentElement?.innerText || '').replace(/\bAGR\b/i, '');
          const n = parseNum(parentTxt);
          if (n !== null) agr = n;
        }
        if (tmsPay === null && /^Pay$/i.test(txt)) {
          const parentTxt = (el.parentElement?.innerText || '').replace(/\bPay\b/i, '');
          const n = parseNum(parentTxt);
          if (n !== null) tmsPay = n;
        }
      }
    }

    return { agr, tmsPay };
  }

  // 2. Автосбор Empty и Loaded миль из таблицы Trips
  function readMilesFromTrips() {
    let emptySum = 0;
    let loadedSum = 0;

    // Ищем строки/блоки, где рядом встречаются Empty / Loaded и числа
    const rows = Array.from(document.querySelectorAll('tr, [role="row"], .trip-row, div'));
    const seenTexts = new Set();

    for (const row of rows) {
      if (row.closest('#tm-tms-calc-panel')) continue;
      const text = (row.innerText || '').trim();
      if (!text || text.length > 500 || seenTexts.has(text)) continue;

      const hasEmpty = /\bEmpty\b/i.test(text);
      const hasLoaded = /\bLoaded\b/i.test(text);
      if (!hasEmpty && !hasLoaded) continue;

      // Чтобы не считать один и тот же текст повторно на вложенных div
      const lines = text.split('\n').map((s) => s.trim()).filter(Boolean);
      const isCompactBlock = lines.length <= 12;
      if (!isCompactBlock) continue;

      for (let i = 0; i < lines.length; i++) {
        if (/^Empty$/i.test(lines[i])) {
          const nextNum = parseNum(lines[i + 1]) ?? parseNum(lines[i - 1]);
          if (nextNum !== null && nextNum > 0 && nextNum < 100000) {
            emptySum += nextNum;
            seenTexts.add(text);
          }
        }
        if (/^Loaded$/i.test(lines[i])) {
          const nextNum = parseNum(lines[i + 1]) ?? parseNum(lines[i - 1]);
          if (nextNum !== null && nextNum > 0 && nextNum < 100000) {
            loadedSum += nextNum;
            seenTexts.add(text);
          }
        }
      }
    }

    return {
      emptyMiles: emptySum,
      loadedMiles: loadedSum,
      totalMiles: emptySum + loadedSum
    };
  }

  // 3. Автоопределение процента (pct) или ставки CPM из Payee
  function readPayeePlan() {
    let pct = null;
    let cpm = null;

    const els = Array.from(document.querySelectorAll('td, div, span, p, tr'));
    for (const el of els) {
      if (el.closest('#tm-tms-calc-panel')) continue;
      const txt = (el.innerText || '').trim();
      if (!txt || txt.length > 200) continue;

      if (pct === null) {
        const pctMatch = txt.match(/\b(\d+(?:\.\d+)?)\s*(?:pct|%)\b/i);
        if (pctMatch) {
          pct = parseFloat(pctMatch[1]);
        }
      }

      if (cpm === null) {
        const cpmMatch = txt.match(/\b(\d+(?:\.\d+)?)\s*CPM\b/i);
        if (cpmMatch) {
          // Например 75CPM -> $0.75 за милю
          cpm = parseFloat(cpmMatch[1]) / 100;
        }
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
      'width: 280px',
      'background: #141820',
      'color: #f3f4f6',
      'border: 1px solid #2d3548',
      'border-radius: 10px',
      'padding: 10px 12px',
      'font-family: system-ui, sans-serif',
      'font-size: 12px',
      'line-height: 1.4',
      'box-shadow: 0 8px 24px rgba(0,0,0,0.4)'
    ].join(';');

    panel.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
        <strong>TMS Auto Pay Monitor</strong>
        <span style="font-size:10px;color:#9ca3af;">AUTO</span>
      </div>
      <div id="tm-auto-content">Загрузка данных...</div>
    `;

    document.body.appendChild(panel);
    return panel;
  }

  let lastSignature = '';

  function updateAutoCalc() {
    const panel = ensurePanel();
    const contentEl = panel.querySelector('#tm-auto-content');
    if (!contentEl) return;

    const { agr, tmsPay } = readTotals();
    const { emptyMiles, loadedMiles, totalMiles } = readMilesFromTrips();
    const { pct, cpm } = readPayeePlan();

    let calcPay = null;
    let modeLabel = 'Не определён';

    if (agr !== null && pct !== null) {
      calcPay = agr * (pct / 100);
      modeLabel = `AGR × ${pct}%`;
    } else if (totalMiles > 0 && cpm !== null) {
      calcPay = totalMiles * cpm;
      modeLabel = `Miles × $${cpm.toFixed(2)}`;
    }

    const diff = calcPay !== null && tmsPay !== null ? calcPay - tmsPay : null;
    const signature = JSON.stringify({ agr, tmsPay, emptyMiles, loadedMiles, pct, cpm, calcPay });
    if (signature === lastSignature) return;
    lastSignature = signature;

    const diffColor =
      diff === null ? '#9ca3af' : Math.abs(diff) < 0.02 ? '#34d399' : '#f87171';

    contentEl.innerHTML = `
      <div style="margin-bottom:6px;padding-bottom:6px;border-bottom:1px solid #262d3d;">
        <div>AGR: <b>${formatMoney(agr)}</b> | TMS Pay: <b>${formatMoney(tmsPay)}</b></div>
        <div>План: <b>${pct !== null ? pct + '%' : cpm !== null ? (cpm * 100) + ' CPM' : '—'}</b> (${modeLabel})</div>
      </div>
      <div style="margin-bottom:6px;padding-bottom:6px;border-bottom:1px solid #262d3d;">
        <div>Empty: <b>${formatMiles(emptyMiles)}</b> | Loaded: <b>${formatMiles(loadedMiles)}</b></div>
        <div>Total Miles: <b>${formatMiles(totalMiles)}</b></div>
      </div>
      <div>
        <div>Расчёт: <b style="color:#60a5fa;">${formatMoney(calcPay)}</b></div>
        <div>Разница с TMS: <b style="color:${diffColor};">${diff === null ? '—' : (diff >= 0 ? '+' : '-') + formatMoney(Math.abs(diff))}</b></div>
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
