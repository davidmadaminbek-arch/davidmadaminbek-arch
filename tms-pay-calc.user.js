// ==UserScript==
// @name         TMS AGR & Miles Pay Helper (Auto)
// @namespace    https://github.com/davidmadaminbek-arch/davidmadaminbek-arch
// @version      0.8.0
// @description  Иконка калькулятора по клику + авторасчёт AGR*%, CPM, X PCT minus Y CPM (с Total Miles) и красный флаг расхождения
// @match        https://ng01.ditat.net/itfllc
// @grant        none
// @updateURL    https://raw.githubusercontent.com/davidmadaminbek-arch/davidmadaminbek-arch/main/tms-pay-calc.user.js
// @downloadURL  https://raw.githubusercontent.com/davidmadaminbek-arch/davidmadaminbek-arch/main/tms-pay-calc.user.js
// ==/UserScript==

(function () {
  'use strict';

  let isOpen = false;

  function parseStrictNumber(str) {
    if (str === null || str === undefined) return null;
    const cleaned = String(str).trim().replace(/,/g, '');
    if (!/^-?\d+(?:\.\d+)?$/.test(cleaned)) return null;
    const val = parseFloat(cleaned);
    return Number.isFinite(val) ? val : null;
  }

  function parseMoney(str) {
    if (!str) return null;
    const m = String(str).match(/\$?\s*(-?\d[\d,]*(?:\.\d+)?)/);
    if (!m) return null;
    const val = parseFloat(m[1].replace(/,/g, ''));
    return Number.isFinite(val) ? val : null;
  }

  function round2(n) {
    return Math.round((n + Number.EPSILON) * 100) / 100;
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
      if (row.closest('#tm-tms-calc-root')) continue;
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
          /^\$?\s*-?[\d,]+(?:\.\d+)?$/.test(next)
        ) {
          tmsPay = parseMoney(next);
        }
      }

      if (agr !== null && tmsPay !== null) break;
    }

    return { agr, tmsPay };
  }

  // 2. Сбор Empty / Loaded / Total миль по строкам трипов (колонка Miles)
  const MILE_LABEL = /^(Empty|Loaded|Total)$/i;

  // Понимает 3 раскладки ячейки Miles:
  //  A) "Empty" / "100" / "Loaded" / "804.4" ...  (подпись и число рядом)
  //  B) "Empty" / "Loaded" / "Total" / "100" / "804.4" / "904.4"  (подписи отдельно от чисел)
  //  C) "Empty 100" в одной строке
  function parseMileCell(lines) {
    const res = { emptyVal: null, loadedVal: null, totalVal: null };
    const set = (key, num) => {
      if (num === null || num < 0 || num > 50000) return;
      const k = String(key).toLowerCase();
      if (k === 'empty') res.emptyVal = num;
      else if (k === 'loaded') res.loadedVal = num;
      else if (k === 'total') res.totalVal = num;
    };

    const labelIdx = [];
    const numIdx = [];
    lines.forEach((l, i) => {
      if (MILE_LABEL.test(l)) labelIdx.push(i);
      else if (parseStrictNumber(l) !== null) numIdx.push(i);
    });

    // B: все подписи идут до всех чисел
    if (
      labelIdx.length >= 2 &&
      labelIdx.length === numIdx.length &&
      labelIdx[labelIdx.length - 1] < numIdx[0]
    ) {
      labelIdx.forEach((li, k) => set(lines[li], parseStrictNumber(lines[numIdx[k]])));
      return res;
    }

    // A и C
    for (let i = 0; i < lines.length; i++) {
      const one = lines[i].match(/^(Empty|Loaded|Total)\s*[:\s]\s*(-?[\d,]+(?:\.\d+)?)$/i);
      if (one) {
        set(one[1], parseStrictNumber(one[2]));
        continue;
      }
      if (MILE_LABEL.test(lines[i]) && i + 1 < lines.length) {
        const n = parseStrictNumber(lines[i + 1]);
        if (n !== null) set(lines[i], n);
      }
    }
    return res;
  }

  function readMilesFromTrips() {
    let emptySum = 0;
    let loadedSum = 0;
    let totalSum = 0;

    const candidates = Array.from(document.querySelectorAll('td, div, span, tr, li'));
    const found = [];

    for (const el of candidates) {
      if (el.closest('#tm-tms-calc-root')) continue;

      const lines = (el.innerText || '')
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean);

      if (lines.length < 2 || lines.length > 8) continue;
      const joined = lines.join(' ');
      if (/\$/.test(joined)) continue;
      if (!/\b(Empty|Loaded|Total)\b/i.test(joined)) continue;

      const parsed = parseMileCell(lines);
      if (parsed.emptyVal === null && parsed.loadedVal === null && parsed.totalVal === null) continue;

      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) continue;

      found.push({ el, top: Math.round(rect.top), left: Math.round(rect.left), ...parsed });
    }

    // оставляем самый внешний элемент, который полностью разобрался (ячейку Miles целиком)
    const outer = found.filter((a) => !found.some((b) => b !== a && b.el.contains(a.el)));

    const uniqueTrips = [];
    for (const item of outer) {
      const exists = uniqueTrips.some(
        (u) =>
          Math.abs(u.top - item.top) <= 10 &&
          Math.abs(u.left - item.left) <= 30 &&
          u.emptyVal === item.emptyVal &&
          u.loadedVal === item.loadedVal &&
          u.totalVal === item.totalVal
      );
      if (!exists) uniqueTrips.push(item);
    }

    for (const trip of uniqueTrips) {
      if (trip.emptyVal !== null) emptySum += trip.emptyVal;
      if (trip.loadedVal !== null) loadedSum += trip.loadedVal;

      // Total Miles трипа: явный Total приоритетнее, иначе Empty + Loaded
      if (trip.totalVal !== null) {
        totalSum += trip.totalVal;
      } else {
        totalSum += (trip.emptyVal || 0) + (trip.loadedVal || 0);
      }
    }

    return {
      emptyMiles: round2(emptySum),
      loadedMiles: round2(loadedSum),
      totalMiles: round2(totalSum),
      tripsCount: uniqueTrips.length
    };
  }

  // 3. Pay Plan из Payee: "90 PCT minus 24 CPM", "82pct", "75CPM"
  const RE_COMBO = /(\d+(?:\.\d+)?)\s*(?:PCT|%)\s*(?:minus|-|−)\s*(\d+(?:\.\d+)?)\s*CPM/i;
  const RE_PCT = /(\d+(?:\.\d+)?)\s*(?:PCT\b|%)/i;
  const RE_CPM = /(\d+(?:\.\d+)?)\s*CPM\b/i;

  function readPayeePlan() {
    const nodes = Array.from(document.querySelectorAll('td, div, span, p, input'));
    const texts = [];
    for (const el of nodes) {
      if (el.closest('#tm-tms-calc-root')) continue;
      const raw = el.tagName === 'INPUT' ? el.value : el.innerText;
      const txt = (raw || '').replace(/\s+/g, ' ').trim();
      if (!txt || txt.length > 200) continue;
      texts.push(txt);
    }

    // Приоритет 1: комбинированный план (X PCT minus Y CPM)
    for (const txt of texts) {
      const m = txt.match(RE_COMBO);
      if (m) {
        return {
          pct: parseFloat(m[1]),
          minusCpm: parseFloat(m[2]) / 100,
          cpm: parseFloat(m[2]) / 100
        };
      }
    }

    // Приоритет 2: только процент
    for (const txt of texts) {
      if (RE_CPM.test(txt)) continue;
      const m = txt.match(RE_PCT);
      if (m) return { pct: parseFloat(m[1]), minusCpm: null, cpm: null };
    }

    // Приоритет 3: только CPM
    for (const txt of texts) {
      const m = txt.match(RE_CPM);
      if (m) return { pct: null, minusCpm: null, cpm: parseFloat(m[1]) / 100 };
    }

    return { pct: null, minusCpm: null, cpm: null };
  }

  function ensureWidget() {
    let root = document.getElementById('tm-tms-calc-root');
    if (root) return root;

    root = document.createElement('div');
    root.id = 'tm-tms-calc-root';
    root.style.cssText = [
      'position: fixed',
      'right: 16px',
      'bottom: 16px',
      'z-index: 999999',
      'display: flex',
      'flex-direction: column',
      'align-items: flex-end',
      'gap: 8px',
      'font-family: Inter, system-ui, -apple-system, sans-serif'
    ].join(';');

    root.innerHTML = `
      <div id="tm-calc-popover" style="
        display: none;
        width: 304px;
        background: #11151f;
        color: #f8fafc;
        border: 1px solid #2b354b;
        border-radius: 12px;
        padding: 12px;
        font-size: 12px;
        line-height: 1.45;
        box-shadow: 0 14px 34px rgba(0, 0, 0, 0.55);
      ">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
          <span style="font-weight:700;font-size:13px;">Расчёт Settlement</span>
          <span id="tm-status-badge" style="font-size:10px;font-weight:800;padding:2px 7px;border-radius:999px;background:#232b3d;color:#cbd5e1;">AUTO</span>
        </div>
        <div id="tm-auto-body">Загрузка...</div>
      </div>

      <button id="tm-calc-icon-btn" type="button" title="Открыть расчёт" style="
        width: 44px;
        height: 44px;
        border-radius: 12px;
        border: 1px solid #2e384f;
        background: #141925;
        color: #f8fafc;
        display: flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        box-shadow: 0 10px 24px rgba(0, 0, 0, 0.45);
        transition: transform 0.15s ease, border-color 0.2s ease, background 0.2s ease;
        position: relative;
      ">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <rect x="4" y="2" width="16" height="20" rx="2"></rect>
          <line x1="8" y1="6" x2="16" y2="6"></line>
          <line x1="8" y1="10" x2="10" y2="10"></line>
          <line x1="14" y1="10" x2="16" y2="10"></line>
          <line x1="8" y1="14" x2="10" y2="14"></line>
          <line x1="14" y1="14" x2="16" y2="14"></line>
          <line x1="8" y1="18" x2="10" y2="18"></line>
          <line x1="14" y1="18" x2="16" y2="18"></line>
        </svg>
        <span id="tm-alert-dot" style="
          display: none;
          position: absolute;
          top: -3px;
          right: -3px;
          width: 11px;
          height: 11px;
          border-radius: 50%;
          background: #ef4444;
          border: 2px solid #11151f;
        "></span>
      </button>
    `;

    document.body.appendChild(root);

    const btn = root.querySelector('#tm-calc-icon-btn');
    const popover = root.querySelector('#tm-calc-popover');

    btn.addEventListener('click', () => {
      isOpen = !isOpen;
      popover.style.display = isOpen ? 'block' : 'none';
      btn.style.transform = isOpen ? 'scale(0.97)' : 'scale(1)';
    });

    return root;
  }

  let lastSignature = '';

  function updateAutoCalc() {
    if (!document.body) return;
    const root = ensureWidget();
    const bodyEl = root.querySelector('#tm-auto-body');
    const badgeEl = root.querySelector('#tm-status-badge');
    const popoverEl = root.querySelector('#tm-calc-popover');
    const btnEl = root.querySelector('#tm-calc-icon-btn');
    const alertDotEl = root.querySelector('#tm-alert-dot');
    if (!bodyEl || !badgeEl || !popoverEl || !btnEl || !alertDotEl) return;

    const { agr, tmsPay } = readTotals();
    const { emptyMiles, loadedMiles, totalMiles, tripsCount } = readMilesFromTrips();
    const { pct, minusCpm, cpm } = readPayeePlan();

    let calcPay = null;
    let formulaText = 'Недостаточно данных';

    if (pct !== null && minusCpm !== null) {
      // X PCT minus Y CPM: AGR*pct% − TotalMiles*(Y/100)
      if (agr !== null && totalMiles > 0) {
        const part1 = round2(agr * (pct / 100));
        const part2 = round2(totalMiles * minusCpm);
        calcPay = round2(part1 - part2);
        formulaText = `${fmtMoney(agr)} × ${pct}% = ${fmtMoney(part1)}; ${fmtMiles(totalMiles)} mi × $${minusCpm.toFixed(2)} = ${fmtMoney(part2)}`;
      } else if (agr === null) {
        formulaText = `${pct}% − ${(minusCpm * 100).toFixed(0)} CPM: нет AGR`;
      } else {
        formulaText = `${pct}% − ${(minusCpm * 100).toFixed(0)} CPM: нет Total Miles`;
      }
    } else if (agr !== null && pct !== null) {
      calcPay = round2(agr * (pct / 100));
      formulaText = `AGR × ${pct}%`;
    } else if (totalMiles > 0 && cpm !== null) {
      calcPay = round2(totalMiles * cpm);
      formulaText = `${fmtMiles(totalMiles)} mi × $${cpm.toFixed(2)}`;
    }

    const diff = calcPay !== null && tmsPay !== null ? round2(calcPay - tmsPay) : null;
    const hasMismatch = diff !== null && Math.abs(diff) > 0.01;
    const isMatched = diff !== null && Math.abs(diff) <= 0.01;

    const sig = JSON.stringify({
      agr, tmsPay, emptyMiles, loadedMiles, totalMiles, tripsCount,
      pct, minusCpm, cpm, calcPay, hasMismatch
    });
    if (sig === lastSignature) return;
    lastSignature = sig;

    if (hasMismatch) {
      alertDotEl.style.display = 'block';
      btnEl.style.borderColor = '#ef4444';
      btnEl.style.background = '#2a1215';
      btnEl.style.color = '#fca5a5';
      popoverEl.style.borderColor = '#ef4444';
      badgeEl.style.background = '#dc2626';
      badgeEl.style.color = '#ffffff';
      badgeEl.textContent = 'НЕ СОВПАДАЕТ';
    } else if (isMatched) {
      alertDotEl.style.display = 'none';
      btnEl.style.borderColor = '#10b981';
      btnEl.style.background = '#10241d';
      btnEl.style.color = '#6ee7b7';
      popoverEl.style.borderColor = '#10b981';
      badgeEl.style.background = 'rgba(16, 185, 129, 0.2)';
      badgeEl.style.color = '#6ee7b7';
      badgeEl.textContent = 'СОВПАДАЕТ';
    } else {
      alertDotEl.style.display = 'none';
      btnEl.style.borderColor = '#2e384f';
      btnEl.style.background = '#141925';
      btnEl.style.color = '#f8fafc';
      popoverEl.style.borderColor = '#2b354b';
      badgeEl.style.background = '#232b3d';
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

    bodyEl.innerHTML = `
      <div style="background:#181e2c;border-radius:8px;padding:7px 9px;margin-bottom:7px;">
        <div style="display:flex;justify-content:space-between;">
          <span style="color:#94a3b8;">AGR / Pay</span>
          <b>${fmtMoney(agr)} / ${fmtMoney(tmsPay)}</b>
        </div>
        <div style="display:flex;justify-content:space-between;margin-top:2px;">
          <span style="color:#94a3b8;">План</span>
          <b>${planSummary}</b>
        </div>
      </div>

      <div style="background:#181e2c;border-radius:8px;padding:7px 9px;margin-bottom:7px;">
        <div style="display:flex;justify-content:space-between;">
          <span style="color:#94a3b8;">Empty / Loaded</span>
          <span><b>${fmtMiles(emptyMiles)}</b> / <b>${fmtMiles(loadedMiles)}</b></span>
        </div>
        <div style="display:flex;justify-content:space-between;margin-top:2px;">
          <span style="color:#94a3b8;">Total Miles (${tripsCount})</span>
          <b style="color:#38bdf8;">${fmtMiles(totalMiles)}</b>
        </div>
      </div>

      <div style="background:${hasMismatch ? 'rgba(239,68,68,0.16)' : '#181e2c'};border:1px solid ${hasMismatch ? 'rgba(239,68,68,0.5)' : 'transparent'};border-radius:8px;padding:7px 9px;">
        <div style="font-size:10px;color:#94a3b8;margin-bottom:3px;">${formulaText}</div>
        <div style="display:flex;justify-content:space-between;align-items:baseline;">
          <span>Расчёт</span>
          <b style="font-size:13px;color:${hasMismatch ? '#fca5a5' : '#6ee7b7'};">${fmtMoney(calcPay)}</b>
        </div>
        <div style="display:flex;justify-content:space-between;align-items:baseline;margin-top:2px;">
          <span>Разница</span>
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

  const observer = new MutationObserver((muts) => {
    // игнорируем изменения внутри самого виджета, чтобы не зациклиться
    if (muts.every((m) => m.target.closest && m.target.closest('#tm-tms-calc-root'))) return;
    scheduleUpdate();
  });
  observer.observe(document.documentElement, { childList: true, subtree: true, characterData: true });
  setInterval(updateAutoCalc, 1500);
  updateAutoCalc();
})();
