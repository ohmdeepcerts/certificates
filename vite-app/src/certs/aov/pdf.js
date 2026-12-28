// ============================================================
//  aov/pdf.js: the AOV (automatic opening vent / smoke ventilation) certificates, as a page of HTML.
//  AOV.1 Installation, Commissioning & Acceptance · AOV.2 Inspection, Test & Service · AOV.3 Condition Report.
//
//  Built from the same page parts as the Fire and Emergency Lighting certificates (.cert-page, .ch-cont, .cb,
//  .cert-footer), so _core/paginate.js keeps every page strictly A4 and _core/premiumPdf.js draws real text.
//
//  Nothing about the company or the engineer is written in here: it all comes from Settings → AOV Panel
//  (lib/aov-settings.js). The colours come from palette.js. The questions and wording are in data.js.
//
//  A certificate keeps the layout it was issued with (formV). When a new layout is made, keep this one for the
//  older certificates, stamp the new ones with the next number and register it in wizard.js (NEWEST_LAYOUT).
// ============================================================
import { certFontCss } from '../../lib/cert-fonts.js';
import { aovCompany } from '../../lib/aov-settings.js';
import { planSheets } from '../../lib/plan-bridge.js';
import { C } from './palette.js';
import {
  AOV_TYPES, STD_LINE, PURPOSES, EXTENT, SERVICE_CHECKS, INSTALL_CHECKS, COMM_TESTS, HAND_DOCS, INTERFACES, SEVERITIES
} from './data.js';

const esc = s => String(s === undefined || s === null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const has = v => v !== undefined && v !== null && String(v).trim() !== '';
const NOT_RECORDED = '<span style="color:' + C.soft + ';font-weight:400">Not recorded</span>';

// ── Small helpers ───────────────────────────────────────────────────────
const pill = v => {
  const k = String(v || '').toUpperCase();
  return k === 'PASS' ? '<span class="ppill">Pass</span>' : k === 'FAIL' ? '<span class="fpill">Fail</span>' : k === 'ADVISORY' ? '<span class="apill">Advisory</span>'
    : k === 'N/A' ? '<span class="napill">N/A</span>' : '<span class="nrpill">Not recorded</span>';
};
const ifPill = v => v === 'Tested OK' ? '<span class="ppill">Tested OK</span>' : v === 'Fault Found' ? '<span class="fpill">Fault Found</span>' : v === 'Not Tested' ? '<span class="apill">Not Tested</span>'
  : v === 'None fitted' ? '<span class="napill">None fitted</span>' : esc(v || '');
const sevPill = v => v === 'Critical' ? '<span class="cpill">Critical</span>' : v === 'Major' ? '<span class="fpill">Major</span>' : v === 'Minor' ? '<span class="apill">Minor</span>'
  : v === 'Advisory' ? '<span class="napill">Advisory</span>' : '<span class="nrpill">Not recorded</span>';
// A detail the certificate needs: a blank one prints "Not recorded" (the wizard warns before it is issued)
const field = (label, val) => '<div class="f"><div class="fl">' + esc(label) + '</div><div class="fv">' + (has(val) ? esc(val) : NOT_RECORDED) + '</div></div>';
// A detail that is only printed when it was filled in
const opt = (label, val) => has(val) ? field(label, val) : '';
const longDate = s => {
  const p = String(s || '').split('/');
  if (p.length !== 3) return s || '';
  try { return new Date(+p[2], +p[1] - 1, +p[0]).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }); } catch (e) { return s; }
};
const ADDR_LINES = (r, pre) => [r[pre + 'Addr1'], r[pre + 'Addr2'], r[pre + 'Addr3'], r[pre + 'Postcode']].filter(has);
const NEXT_LABEL = { 'AOV.1': 'First Service Due', 'AOV.2': 'Next Service Due', 'AOV.3': 'Next Inspection Due' };

// ── CSS (same structure as the Fire certificate) ─────────────────────────────────
function css() {
  return `
/* AOV Certificate: ${C.name}  dark:${C.dark} mid:${C.mid} accent:${C.accent} paper:${C.paper} pale:${C.pale} */
${certFontCss()}
*{margin:0;padding:0;box-sizing:border-box}
body{font-family:Inter,"Helvetica Neue",Arial,sans-serif;font-size:13px;color:${C.ink};background:${C.paper}}
@page{size:A4;margin:0}
@media print{*{-webkit-print-color-adjust:exact;print-color-adjust:exact}body{background:${C.paper}}.cert-page{width:210mm!important;height:297mm!important;min-height:0!important;overflow:hidden!important;page-break-after:always;break-after:page}.cert-page:last-of-type{page-break-after:auto;break-after:auto}}
a{color:inherit;text-decoration:none}
.cert-page{background:${C.paper};width:794px;height:1123px;overflow:hidden;font-size:13px;color:${C.ink};line-height:1.5;display:flex;flex-direction:column;font-family:Inter,"Helvetica Neue",Arial,sans-serif}
.cert-top-strip{background:linear-gradient(90deg,${C.dark},${C.mid} 55%,${C.accent});height:7px;flex-shrink:0}
.ch-ref-bar{background:linear-gradient(90deg,${C.dark},${C.mid});border-top:1px solid ${C.accent};padding:8px 28px;display:flex;justify-content:space-between;align-items:center;flex-shrink:0}
.ch-date{font-size:11.5px;color:rgba(255,255,255,.78)}
.ch-ref{font-family:monospace;font-size:13px;font-weight:700;color:${C.pale};letter-spacing:.05em}
.ch{background:${C.paper};padding:9px 28px 0;flex-shrink:0}
.ch-top-row{display:flex;justify-content:space-between;align-items:flex-start;gap:14px;padding-bottom:9px;border-bottom:1.5px solid ${C.rule}}
.ch-logo-row{display:flex;align-items:center;gap:12px;flex:1;min-width:0}
.ch-logo{background:linear-gradient(135deg,${C.mid},${C.dark});border:1px solid ${C.accent};border-radius:4px;width:80px;height:80px;display:flex;align-items:center;justify-content:center;font-size:18px;font-weight:700;color:rgba(255,255,255,.9);letter-spacing:.05em;flex-shrink:0}
.ch-company{font-size:21px;font-weight:700;color:#1a1a1a;letter-spacing:.1em;line-height:1.2;font-family:'Segoe UI',Arial,sans-serif;display:block;border-bottom:2px solid ${C.mid};padding-bottom:3px}
.ch-company-sub{font-size:9px;color:#666;margin-top:3px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.niceic-badge{border:none;border-radius:0;padding:0;background:transparent;text-align:center;flex-shrink:0}
.nb-title{font-size:9px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;color:${C.dark}}
.nb-sub{font-size:7.5px;color:#666;margin-top:1px}
.ch-title-row{padding:7px 0 7px}
.ch-cert-eyebrow{font-size:10px;font-weight:700;letter-spacing:.14em;text-transform:uppercase;color:${C.accentText};margin-bottom:4px}
.ch-cert-title{font-family:'Cormorant Garamond','Crimson Pro',Georgia,serif;font-size:30px;font-weight:700;color:${C.mid};line-height:1.15;white-space:nowrap;font-variant-numeric:lining-nums;font-feature-settings:"lnum" 1}
.ch-cert-std{font-size:9.5px;color:#666;margin-top:5px;line-height:1.6}
.addr-panel{display:grid;grid-template-columns:1fr 1fr;border-top:3px solid ${C.accent};flex-shrink:0}
.addr-col{padding:12px 28px 14px}
.addr-col-left{border-right:1px solid ${C.rule}}
.addr-col-label{font-size:9px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;color:${C.accentText};padding-bottom:7px;border-bottom:1px solid rgba(0,0,0,.07);margin-bottom:9px}
.addr-name{font-size:15px;font-weight:700;color:${C.ink};margin-bottom:3px;line-height:1.2}
.addr-line{font-size:12px;color:#666;line-height:1.75}
.addr-sub{font-size:10.5px;color:#8a8a9a}
.addr-engineer-name{font-size:15px;font-weight:700;color:${C.ink};margin-bottom:3px}
.addr-detail-row{display:flex;gap:6px;font-size:11px;color:#666;margin-top:3px}
.addr-detail-lbl{font-weight:700;color:#444}
.addr-detail-val{color:#666}
.purp-panel{display:grid;grid-template-columns:1fr 1fr;border-top:1px solid ${C.rule};flex-shrink:0}
.purp-col{padding:10px 28px 12px}
.purp-col-left{border-right:1px solid ${C.rule}}
.purp-label{font-size:9px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;color:${C.accentText};margin-bottom:8px}
.purp-row{display:flex;align-items:flex-start;gap:8px;margin-bottom:5px}
.purp-check{width:13px;height:13px;border:2px solid ${C.accent};border-radius:2px;flex-shrink:0;margin-top:1px;position:relative;overflow:visible}
.purp-check-on{background:${C.mid};border-color:${C.mid}}
.purp-check-on>.purp-tick{position:absolute;color:white;font-size:17px;font-weight:900;line-height:1;top:-3px;left:-1px;pointer-events:none}
.purp-text{font-size:11.5px;color:${C.muted};line-height:1.55}
.purp-text-on{font-weight:600;color:${C.ink}}
.purp-extent{font-size:11.5px;color:${C.body};line-height:1.6}
.outcome-band{padding:11px 28px;text-align:center;font-weight:700;font-size:14px;letter-spacing:.12em;text-transform:uppercase;color:#fff;flex-shrink:0}
.cb{padding:16px 28px;flex:1;display:flex;flex-direction:column}
.sec-head{font-size:10px;font-weight:700;letter-spacing:.14em;text-transform:uppercase;color:${C.mid};padding-bottom:6px;border-bottom:2px solid ${C.accent};margin-bottom:12px}
.stats-bar{display:grid;grid-template-columns:repeat(auto-fit,minmax(80px,1fr));border:1px solid ${C.accent};border-radius:5px;overflow:hidden;margin-bottom:14px}
.stat-pass .stat-num{color:#1a6b40}
.stat-fail .stat-num{color:${C.redDark}}
.stat-warn .stat-num{color:${C.amber}}
.stat-cell{padding:14px 10px;text-align:center;border-right:1px solid rgba(0,0,0,.07);display:flex;flex-direction:column;align-items:center}
.stat-cell:last-child{border-right:none}
.stat-num{font-family:'Cormorant Garamond',Georgia,serif;font-size:42px;font-weight:700;line-height:1;color:${C.mid};font-variant-numeric:lining-nums;font-feature-settings:"lnum" 1}
.stat-lbl{font-size:9px;font-weight:600;letter-spacing:.08em;text-transform:uppercase;color:#8a8a9a;margin-top:4px}
.fg{display:grid;grid-template-columns:1fr 1fr;gap:0 22px;margin-bottom:12px}
.f{padding-bottom:9px;border-bottom:1px solid ${C.rule2};margin-bottom:9px}
.fl{font-size:9px;font-weight:600;letter-spacing:.1em;text-transform:uppercase;color:#8a8a9a;margin-bottom:2px}
.fv{font-size:13px;font-weight:600;color:${C.ink}}
.note-box{border:1px solid ${C.noteBd};border-radius:4px;padding:11px 14px;background:${C.noteBg};font-size:11.5px;line-height:1.6;color:${C.body}}
.nb-lbl{font-size:10px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;color:${C.mid};margin-bottom:7px}
.obs-box{border-left:4px solid ${C.red};border-radius:4px;padding:11px 14px;background:${C.redBg};font-size:11.5px;line-height:1.6;color:#4a2a2a}
.ob-lbl{font-size:10px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;color:${C.redDark};margin-bottom:7px}
.reg-box{border:1px solid ${C.rule};border-left:4px solid ${C.mid};border-radius:4px;padding:11px 14px;background:${C.label};font-size:11.5px;line-height:1.6;color:${C.body};margin-bottom:12px}
.rb-lbl{font-size:10px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;color:${C.mid};margin-bottom:6px}
.ch-cont{background:${C.paper};border-left:5px solid ${C.mid};border-bottom:2px solid ${C.accent};padding:14px 28px 12px;flex-shrink:0}
.ch-cont-eyebrow{font-size:9px;font-weight:700;letter-spacing:.16em;text-transform:uppercase;color:#8a8a9a;margin-bottom:4px}
.ch-cont-title{font-family:'Cormorant Garamond','Crimson Pro',Georgia,serif;font-size:22px;font-weight:700;color:${C.ink};font-variant-numeric:lining-nums;font-feature-settings:"lnum" 1}
.ltbl{width:100%;border-collapse:collapse;font-size:9.5px;background:${C.paper};margin-bottom:12px}
.ltbl th{background:${C.pale};color:${C.dark};font-size:7.5px;letter-spacing:.1em;text-transform:uppercase;padding:6px 8px;text-align:left}
.ltbl th:last-child{text-align:right;width:62px}
.ltbl td{padding:5.5px 8px;border-bottom:1px solid ${C.rule2};vertical-align:top}
.ltbl td:last-child{text-align:right;white-space:nowrap;width:62px}
.ltbl tr:nth-child(even) td{background:${C.stripe}}
.ltbl td.grp{background:${C.label}!important;font-weight:700;font-size:10px;padding:5px 10px;color:${C.dark};letter-spacing:.05em;text-transform:uppercase;text-align:left;white-space:normal;width:auto}
.ltbl td.wrap{white-space:normal;width:auto}
.ltbl td.wrap:last-child{text-align:left}
.ltbl .sub{display:block;font-size:8.5px;color:${C.muted};margin-top:1px}
.ppill{display:inline-block;font-size:8px;letter-spacing:.05em;padding:1px 7px;border-radius:20px;border:1px solid #166534;color:#166534;font-weight:600}
.fpill{display:inline-block;font-size:8px;letter-spacing:.05em;padding:1px 7px;border-radius:20px;border:1px solid ${C.redDark};color:${C.redDark};font-weight:600}
.cpill{display:inline-block;font-size:8px;letter-spacing:.05em;padding:1px 7px;border-radius:20px;border:1px solid ${C.redDark};background:${C.redDark};color:#fff;font-weight:700}
.apill{display:inline-block;font-size:8px;letter-spacing:.05em;padding:1px 7px;border-radius:20px;border:1px solid ${C.amber};color:${C.amber};font-weight:600}
.napill{display:inline-block;font-size:8px;letter-spacing:.05em;padding:1px 7px;border-radius:20px;border:1px solid #9ca3af;color:#6b7280;font-weight:600}
.nrpill{display:inline-block;font-size:8px;letter-spacing:.05em;color:${C.soft};font-style:italic}
.num{font-variant-numeric:tabular-nums}
.sig-row{display:grid;grid-template-columns:1fr 1fr;gap:18px;margin-top:14px}
.sig-line{border-bottom:1px solid ${C.ink};min-height:32px;display:flex;align-items:flex-end;padding-bottom:2px}
.sig-cap{font-size:7.5px;letter-spacing:.10em;text-transform:uppercase;color:${C.muted};margin-top:4px}
.cert-footer{background:${C.paper};border-top:2px solid ${C.accent};padding:11px 28px;display:flex;justify-content:space-between;align-items:center;flex-shrink:0}
.cf-left{font-size:10px;color:${C.soft}}
.cf-ref{font-family:monospace;font-size:10px;font-weight:700;color:${C.accentText}}
.kv{border:1px solid ${C.rule};border-radius:4px;overflow:hidden;font-size:11.5px;margin-bottom:14px}
.kv-row{display:flex;border-bottom:1px solid ${C.rule}}
.kv-row:last-child{border-bottom:none}
.kv-l{padding:7px 10px;background:${C.label};font-weight:700;font-size:11px;width:36%;border-right:1px solid ${C.rule};flex-shrink:0;color:${C.dark}}
.kv-v{padding:7px 10px;flex:1;color:${C.ink};line-height:1.45}`;
}

const fitScript = '<scr' + 'ipt>(function(){function f(){document.querySelectorAll(\'.ch-cert-title\').forEach(function(el){var maxW=el.parentElement?el.parentElement.offsetWidth:0;if(!maxW)return;el.style.whiteSpace=\'nowrap\';el.style.display=\'inline-block\';var fs=12;el.style.fontSize=fs+\'px\';while(fs<42&&el.offsetWidth<maxW-2){fs+=0.25;el.style.fontSize=fs+\'px\';}if(el.offsetWidth>maxW){fs-=0.25;el.style.fontSize=fs+\'px\';}el.style.display=\'block\';});}(document.fonts?document.fonts.ready:Promise.resolve()).then(f);})()<\/scr' + 'ipt>';

// ── The certificate ──────────────────────────────────────────────────────
// opts.plans: add the floor plan pages after the certificate's own (drawn first, see planPrep in lib/plan-bridge.js); opts.screen: this page is for a screen
export function aovBuildCertHTML(r, opts) {
  r = r || {};
  const type = AOV_TYPES[r.certType] ? r.certType : 'AOV.2';
  const T = AOV_TYPES[type];
  const isInstall = type === 'AOV.1', isService = type === 'AOV.2', isSurvey = type === 'AOV.3';

  // company and engineer: from Settings → AOV Panel only
  const co = aovCompany();
  const company = co.name;
  const sigData = r.enggSigData || co.signature;
  const engPost = has(r.engineerPost) ? r.engineerPost : co.position;
  const engQual = has(r.engineerQual) ? r.engineerQual : co.qual;
  const engReg = has(r.engineerRegNo) ? r.engineerRegNo : co.regNo;

  const premLines = ADDR_LINES(r, 'prem'), clientLines = ADDR_LINES(r, 'client');
  const ref = esc(r.ref || '—'), tDate = esc(r.testDate || new Date().toLocaleDateString('en-GB'));
  const eng = esc(r.engineerName || co.engineer || '—');
  const coName = esc(company), coAddr = esc(co.fullAddress), coTel = esc(co.phone), coEmail = esc(co.email);
  const premName = r.premisesName || premLines[0] || company;
  const sigName = r.engineerName || co.engineer;

  const initials = (company.match(/\b\w/g) || []).slice(0, 3).join('').toUpperCase();
  const logo = co.logo
    ? '<img src="' + co.logo + '" style="height:80px;max-width:130px;object-fit:contain;flex-shrink:0">'
    : '<div class="ch-logo">' + esc(initials) + '</div>';
  const bodyTitle = co.body === 'NICEIC' ? 'NICEIC Approved Contractor' : (co.body || 'Scheme enrolment');
  const badge = co.badge
    ? '<div class="niceic-badge"><img src="' + co.badge + '" style="height:80px;max-width:110px;object-fit:contain"></div>'
    : ((co.body || co.enrolNo) ? '<div class="niceic-badge"><div class="nb-title">' + esc(bodyTitle) + '</div>' + (co.enrolNo ? '<div class="nb-sub">Enrolment No. ' + esc(co.enrolNo) + '</div>' : '') + '</div>' : '');

  // building and result figures
  const vents = r.vents || [];
  const nPass = vents.filter(v => v.result === 'PASS').length, nFail = vents.filter(v => v.result === 'FAIL').length;
  const nAdv = vents.filter(v => v.result === 'ADVISORY').length, nTested = vents.filter(v => v.result && v.result !== 'N/A').length;
  const height = parseFloat(r.buildingHeightM) || 0, storeys = parseInt(r.storeys, 10) || 0, flats = parseInt(r.flats, 10) || 0;
  const highRise = (height >= 18 || storeys >= 7) && flats >= 2;
  const defects = r.defects || [];
  const sevCount = s => defects.filter(d => d.severity === s).length;
  const nCrit = sevCount('Critical'), nMajor = sevCount('Major'), nMinor = sevCount('Minor'), nAdvis = sevCount('Advisory');
  const fullScope = !isService || r.visitType === 'annual' || r.visitType === 'special';
  const rd = r.readings || {};

  // outcome band (the words are the Smoke Control Association's for visits; Fire's for new work)
  const out = String(r.outcome || '').toUpperCase();
  const OUT = isInstall
    ? { 'SATISFACTORY': ['linear-gradient(90deg,#093423,#1e7a4c,#093423)', '&#10003; &nbsp; SATISFACTORY &mdash; Installed, commissioned and handed over'],
        'OUTSTANDING': ['linear-gradient(90deg,#7c4a03,#b7791f,#7c4a03)', '&#9651; &nbsp; SATISFACTORY WITH OUTSTANDING WORK &mdash; Items listed'],
        'UNSATISFACTORY': ['linear-gradient(90deg,#5c0f0f,#9b1c1c,#5c0f0f)', '&#9888; &nbsp; NOT SATISFACTORY &mdash; Not accepted'] }
    : { 'PASS': ['linear-gradient(90deg,#093423,#1e7a4c,#093423)', '&#10003; &nbsp; PASS &mdash; All items tested met the requirements'],
        'PASS WITH ADVISORIES': ['linear-gradient(90deg,#7c4a03,#b7791f,#7c4a03)', '&#9651; &nbsp; PASS WITH ADVISORIES &mdash; Working, action needed within 12 months'],
        'FAIL': ['linear-gradient(90deg,#5c0f0f,#9b1c1c,#5c0f0f)', '&#9888; &nbsp; FAIL &mdash; Required performance not met, fail notice issued'] };
  // No result chosen yet (the live preview while filling in): a plain grey band, never a Pass
  const band = OUT[out] || ['linear-gradient(90deg,#475569,#64748b,#475569)', 'RESULT NOT YET CHOSEN'];
  const isGood = out === 'PASS' || out === 'SATISFACTORY';
  const isFail = out === 'FAIL' || out === 'UNSATISFACTORY';

  // page numbering: paginate.js renumbers "Page x of y" after it splits long pages
  let pageNo = 0, totalPages = 6;
  const footer = () => '<div class="cert-footer"><div class="cf-left">' + esc(premName) + '</div><div class="cf-ref">' + ref + ' &nbsp;&middot;&nbsp; Page ' + pageNo + ' of ' + totalPages + '</div></div>';
  const contHead = title => '<div class="ch-cont"><div class="ch-cont-eyebrow">' + esc(type) + ' &nbsp;&middot;&nbsp; Page ' + pageNo + ' of ' + totalPages + '</div><div class="ch-cont-title">' + esc(title) + '</div></div>';   // title is plain text: write & not &amp;
  const page = (title, body) => { pageNo++; return '<div class="cert-page">' + contHead(title) + '<div class="cb">' + body + '</div>' + footer() + '</div>'; };

  const table = (heads, rows) => '<table class="ltbl"><thead><tr>' + heads.map(h => '<th' + (h[1] ? ' style="' + h[1] + '"' : '') + '>' + h[0] + '</th>').join('') + '</tr></thead><tbody>' + rows.join('') + '</tbody></table>';
  const sec = (t, first) => '<div class="sec-head"' + (first ? '' : ' style="margin-top:14px"') + '>' + t + '</div>';
  const none = t => '<div class="note-box" style="margin-bottom:12px">' + t + '</div>';

  // Checklist: two items side by side, as the Fire schedule does. A heading band opens each group; paginate.js repeats it
  // ("continued") if the group runs onto the next page.
  const sPill = v => {
    const k = String(v || '').toUpperCase();
    const mk = (bg, fg, t) => '<span style="display:inline-block;padding:2px 9px;border-radius:10px;background:' + bg + ';color:' + fg + ';font-size:9px;font-weight:700;letter-spacing:.05em;white-space:nowrap">' + t + '</span>';
    return k === 'PASS' ? mk('#dcfce7', '#166534', 'PASS') : k === 'FAIL' ? mk('#fee2e2', '#991b1b', 'FAIL') : k === 'ADVISORY' ? mk('#fef3c7', '#92400e', 'ADVISORY')
      : k === 'N/A' ? mk('#f1f5f9', '#64748b', 'N/A') : '<span style="display:inline-block;width:14px;height:14px;border:1.5px solid ' + C.rule + ';border-radius:50%;vertical-align:middle"></span>';
  };
  const checkTable = (defs, results, notes) => {
    const cell = (it, bg) => {
      if (!it) return '<td colspan="2" style="background:' + bg + '"></td>';
      const na = it[2] === 'annual' && !fullScope;
      const v = na ? 'N/A' : (results || {})[it[0]];
      const n = (notes || {})[it[0]];
      return '<td style="width:36.5%;padding:6px 10px;font-size:11px;color:' + C.ink + ';line-height:1.4;background:' + bg + '">' + esc(it[1])
        + (na ? '<div style="font-size:8.5px;color:' + C.muted + ';margin-top:1px">Annual visit only</div>' : '')
        + (has(n) ? '<div style="font-size:8.5px;color:' + C.muted + ';margin-top:1px">' + esc(n) + '</div>' : '') + '</td>'
        + '<td style="width:13.5%;padding:6px 8px;text-align:right;white-space:nowrap;background:' + bg + '">' + sPill(v) + '</td>';
    };
    let html = '<table style="width:100%;border-collapse:collapse;border:1px solid ' + C.rule + ';font-size:11px;margin-bottom:12px">';
    defs.forEach(g => {
      html += '<tr><td colspan="5" style="padding:6px 12px;font-size:9px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;color:' + C.pale + ';background:linear-gradient(90deg,' + C.dark + ',' + C.mid + ' 60%,' + C.accent + ');border-top:2px solid ' + C.accent + '">' + esc(g[0]) + '</td></tr>';
      for (let i = 0; i < g[1].length; i += 2) {
        const bg = (Math.floor(i / 2) % 2 === 0) ? C.paper : C.stripe;
        html += '<tr style="border-bottom:1px solid ' + C.rule2 + '">' + cell(g[1][i], bg) + '<td style="width:5px;padding:0;background:' + C.rule + ';border-left:1px solid ' + C.noteBd + ';border-right:1px solid ' + C.noteBd + '"></td>' + cell(g[1][i + 1], bg) + '</tr>';
      }
    });
    return html + '</table>';
  };
  // label and value, one row each (a table's narrow last column squeezes long values). Blank values are left out.
  const kvRows = rows => {
    const filled = rows.filter(x => has(x[1]));
    return filled.length ? '<div class="kv">' + filled.map(x => '<div class="kv-row"><div class="kv-l">' + esc(x[0]) + '</div><div class="kv-v">' + esc(x[1]) + '</div></div>').join('') + '</div>' : none('Not recorded.');
  };
  const u = (v, unit) => has(v) ? String(v).trim() + ' ' + unit : '';

  // ── Page 1: cover ──────────────────────────────────────────────────────
  const picked = p => r.visitType === p[0];
  const purposes = (PURPOSES[type] || []).map(p => '<div class="purp-row"><div class="purp-check' + (picked(p) ? ' purp-check-on' : '') + '">' + (picked(p) ? '<span class="purp-tick">&#10003;</span>' : '') + '</div><div class="purp-text' + (picked(p) ? ' purp-text-on' : '') + '">' + esc(p[1]) + '</div></div>').join('');
  const nextTxt = longDate(r.nextServiceDate);
  const summaryCells = isInstall
    ? [['Vents', vents.length, ''], ['Tested', nTested, ''], ['Passed', nPass, 'stat-pass'], ['Failed', nFail, 'stat-fail'], ['Smoke zones', has(r.zones) ? r.zones : '—', '']]
    : [['Vents', vents.length, ''], ['Tested', nTested, ''], ['Passed', nPass, 'stat-pass'], ['Advisory', nAdv, 'stat-warn'], ['Failed', nFail, 'stat-fail']];
  const sevChips = (nCrit ? '<span style="background:' + C.redDark + ';color:#fff;font-size:10px;font-weight:700;padding:2px 10px;border-radius:99px">' + nCrit + ' &times; CRITICAL</span>' : '')
    + (nMajor ? '<span style="background:' + C.red + ';color:#fff;font-size:10px;font-weight:700;padding:2px 10px;border-radius:99px">' + nMajor + ' &times; MAJOR</span>' : '')
    + (nMinor ? '<span style="background:' + C.amber + ';color:#fff;font-size:10px;font-weight:700;padding:2px 10px;border-radius:99px">' + nMinor + ' &times; MINOR</span>' : '')
    + (nAdvis ? '<span style="background:#6b7280;color:#fff;font-size:10px;font-weight:700;padding:2px 10px;border-radius:99px">' + nAdvis + ' &times; ADVISORY</span>' : '');
  const actionBox = (isGood || !OUT[out]) ? '' : (isInstall
    ? (isFail
      ? '<div class="obs-box" style="margin-top:12px"><div class="ob-lbl">&#9888; Not accepted</div>The system did not meet the design and has not been accepted. The reasons are on the Cause &amp; Effect, Readings &amp; Outstanding Work page of this certificate.' + (sevChips ? '<div style="display:flex;flex-wrap:wrap;gap:7px;margin-top:8px">' + sevChips + '</div>' : '') + '</div>'
      : '<div class="note-box" style="margin-top:12px;border-color:#e3c98a;background:#fdf7e6"><div class="nb-lbl" style="color:' + C.amber + '">&#9651; Work still to be completed</div>The system works, but the work listed on the Cause &amp; Effect, Readings &amp; Outstanding Work page is not finished. The installation is not complete until that work is done.' + (sevChips ? '<div style="display:flex;flex-wrap:wrap;gap:7px;margin-top:8px">' + sevChips + '</div>' : '') + '</div>')
    : isFail
    ? '<div class="obs-box" style="margin-top:12px"><div class="ob-lbl">&#9888; Action required: fail notice issued</div><div style="display:flex;flex-wrap:wrap;gap:7px;margin-bottom:8px">' + sevChips + '</div>'
        + esc(defects.length) + ' item' + (defects.length === 1 ? '' : 's') + ' recorded. The full list, with the action needed for each, is on the Defects pages of this certificate. A fail notice was given to the person named there before the engineer left site.</div>'
    : '<div class="note-box" style="margin-top:12px;border-color:#e3c98a;background:#fdf7e6"><div class="nb-lbl" style="color:' + C.amber + '">&#9651; Advisory notice</div>' + esc(defects.length) + ' item' + (defects.length === 1 ? '' : 's') + ' found that may affect performance within the next 12 months. Details and recommended action are on the Defects pages of this certificate.</div>');
  const operational = has(r.sysOperational)
    ? '<div style="margin-top:10px;padding:8px 12px;border-radius:4px;font-size:11.5px;display:flex;align-items:center;gap:10px;' + (r.sysOperational === 'Yes' ? 'background:#f0faf4;border:1.5px solid #4ade80;' : 'background:#fff0ee;border:1.5px solid #9b1c1c;') + '"><span style="font-weight:700;color:' + (r.sysOperational === 'Yes' ? '#166534' : C.redDark) + ';font-size:13px">' + (r.sysOperational === 'Yes' ? '&#10003;' : '&#9888;') + ' System left operational:</span> <span style="color:' + C.ink + ';font-weight:600">' + esc(r.sysOperational) + (has(r.sysOperationalNote) ? ' &mdash; ' + esc(r.sysOperationalNote) : '') + '</span></div>'
    : '';
  const p1Fields = field('System type', r.sysType) + field('Smoke zones', r.zones) + field('Control panel', [r.panelMake, r.panelModel].filter(has).join(' '));
  const nextBox = nextTxt
    ? '<div style="display:flex;align-items:center;justify-content:space-between;background:' + C.label + ';border:1.5px solid ' + C.mid + ';border-radius:4px;padding:11px 16px;margin-bottom:14px"><div><div style="font-size:9px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;color:' + C.dark + ';margin-bottom:2px">' + NEXT_LABEL[type] + '</div><div style="font-size:11px;color:' + C.muted + '">'
      + esc(r.nextServiceNote || (isInstall ? 'Servicing is counted from the date of acceptance. A 6-monthly visit is recommended.' : (has(r.prevServiceDate) ? 'Last service ' + r.prevServiceDate + '. ' : '') + 'Service every 6 months, with a full commissioning check every 12 months.'))
      + '</div></div><div style="text-align:right;flex-shrink:0;margin-left:20px"><div style="font-size:18px;font-weight:800;color:' + C.mid + ';white-space:nowrap">' + esc(nextTxt) + '</div>' + (has(r.nextServiceType) ? '<div style="font-size:10px;color:' + C.dark + ';font-weight:600;margin-top:2px">' + esc(r.nextServiceType) + '</div>' : '') + '</div></div>'
    : '';
  const page1 = (() => {
    pageNo++;
    return '<div class="cert-page">'
      + '<div class="cert-top-strip"></div>'
      + '<div class="ch-ref-bar"><div class="ch-date">Date of Issue: ' + tDate + '</div><div class="ch-ref">Cert Ref No. ' + ref + '</div></div>'
      + '<div class="ch"><div class="ch-top-row"><div class="ch-logo-row">' + logo + '<div style="flex:1;min-width:0"><div class="ch-company">' + coName + '</div>'
        + '<div class="ch-company-sub">' + (has(co.sub) ? esc(co.sub) + (co.fullAddress || co.phone || co.email ? '&nbsp;&bull;&nbsp;' : '') : '') + (co.fullAddress ? coAddr : '') + (co.fullAddress && (co.phone || co.email) ? '&nbsp;&bull;&nbsp;' : '') + (co.phone ? coTel : '') + (co.phone && co.email ? '&nbsp;&bull;&nbsp;' : '') + (co.email ? coEmail : '') + '</div></div></div>' + badge + '</div>'
        + '<div class="ch-title-row"><div class="ch-cert-eyebrow">' + esc(T.kicker) + '</div><div class="ch-cert-title">' + esc(T.title) + '</div><div class="ch-cert-std">' + esc(STD_LINE) + '</div></div></div>'
      + '<div class="addr-panel"><div class="addr-col addr-col-left" style="padding:0"><div style="display:flex;height:100%">'
        + '<div style="flex:1;padding:12px 14px 16px 28px;border-right:1px solid ' + C.rule + '"><div class="addr-col-label">Client</div>'
          + (has(r.clientName) ? '<div class="addr-name">' + esc(r.clientName) + '</div>' : '') + (clientLines.length ? '<div class="addr-line">' + clientLines.map(esc).join('<br>') + '</div>' : '')
          + (has(r.responsiblePerson) ? '<div class="addr-sub" style="margin-top:5px">Responsible Person: ' + esc(r.responsiblePerson) + (has(r.responsiblePersonTel) ? ' &middot; ' + esc(r.responsiblePersonTel) : '') + '</div>' : '') + '</div>'
        + '<div style="flex:1;padding:12px 24px 16px 14px"><div class="addr-col-label">Property</div>'
          + (has(r.premisesName) ? '<div class="addr-name">' + esc(r.premisesName) + '</div>' : '') + (premLines.length ? '<div class="addr-line">' + premLines.map(esc).join('<br>') + '</div>' : '')
          + (has(r.premisesType) ? '<div class="addr-sub" style="margin-top:5px">' + esc(r.premisesType) + '</div>' : '') + '</div>'
      + '</div></div>'
      + '<div class="addr-col"><div class="addr-col-label">Issued By</div><div style="margin-bottom:6px"><div class="addr-engineer-name">' + eng + '</div><div class="addr-line">' + (has(engPost) ? esc(engPost) + '<br>' : '') + coName + '</div></div>'
        + (has(engQual) ? '<div class="addr-detail-row"><span class="addr-detail-lbl">Qualified:</span><span class="addr-detail-val">' + esc(engQual) + '</span></div>' : '')
        + (co.phone ? '<div class="addr-detail-row"><span class="addr-detail-lbl">Tel:</span><span class="addr-detail-val">' + coTel + '</span></div>' : '')
        + (co.email ? '<div class="addr-detail-row"><span class="addr-detail-lbl">Email:</span><span class="addr-detail-val">' + coEmail + '</span></div>' : '') + '</div></div>'
      + '<div class="purp-panel"><div class="purp-col purp-col-left"><div class="purp-label">Purpose of Certificate</div>' + purposes + '</div>'
        + '<div class="purp-col"><div class="purp-label">Extent of System Covered by this Certificate</div><div class="purp-extent">' + esc(r.extent || EXTENT[type]) + '</div>'
        + (has(r.notCovered) ? '<div class="purp-label" style="margin-top:9px">Not Covered</div><div class="purp-extent">' + esc(r.notCovered) + '</div>' : '') + '</div></div>'
      + (isInstall ? '<div style="border-top:1px solid ' + C.rule + ';padding:9px 28px 10px"><div class="purp-label" style="margin-bottom:4px">Variations from BS 7346-8:2013</div><div class="purp-extent">' + esc(has(r.variations) ? r.variations : 'None') + '</div></div>' : '')
      + '<div class="outcome-band" style="background:' + band[0] + ';border-top:1px solid ' + C.accent + ';border-bottom:1px solid ' + C.accent + '">' + band[1] + '</div>'
      + '<div class="cb"><div class="sec-head">System Summary</div>'
        + '<div class="stats-bar">' + summaryCells.map(c => '<div class="stat-cell ' + c[2] + '"><span class="stat-num">' + esc(c[1]) + '</span><span class="stat-lbl">' + c[0] + '</span></div>').join('') + '</div>'
        + nextBox
        + (isInstall ? '' : '<div class="fg" style="grid-template-columns:1fr 1fr 1fr">' + p1Fields + '</div>')
        + (has(r.outcomeReason) ? '<div class="note-box" style="margin-bottom:12px"><div class="nb-lbl">Reason for this result</div>' + esc(r.outcomeReason) + '</div>' : '')
        + actionBox + operational
      + '</div>' + footer() + '</div>';
  })();

  // ── Page 2: building, system, power, interfaces ───────────────────────────
  const regBox = highRise
    ? '<div class="reg-box"><div class="rb-lbl">High-rise residential building (England)</div>This building is 18 m or more in height, or has 7 or more storeys, and contains two or more sets of domestic premises. Regulation 7 of the Fire Safety (England) Regulations 2022 applies: the Responsible Person must check smoke control equipment monthly, and must report a fault that is not fixed within 24 hours to the fire and rescue service. '
      + (has(r.reg7Told) ? 'Responsible Person told of this duty on this visit: <b>' + esc(r.reg7Told) + '</b>.' : '') + '</div>'
    : '';
  const ifRows = INTERFACES.filter(i => has((r.interfaces || {})[i[0]])).map(i => '<tr><td class="wrap">' + esc(i[1]) + '</td><td class="wrap">' + esc(((r.interfaces || {})[i[0] + '_notes']) || '') + '</td><td>' + ifPill((r.interfaces || {})[i[0]]) + '</td></tr>');
  const instrRows = (r.instruments || []).filter(x => has(x.name) || has(x.make) || has(x.model)).map(x => '<tr><td class="wrap">' + esc(x.name) + '</td><td class="wrap">' + esc(x.make) + '</td><td class="wrap">' + esc(x.model) + '</td><td class="wrap">' + esc(x.serial) + '</td><td>' + esc(x.calDue || '') + '</td></tr>');
  const stds = (r.standards || []).filter(has).join(', ');
  // The instruments sit with the readings they took (on the tests page), not on the system page, which is already full
  const instrTable = instrRows.length ? sec('Test Instruments Used') + table([['Instrument'], ['Make'], ['Model'], ['Serial no.'], ['Calibration due']], instrRows) : '';
  const page2 = page(isInstall ? 'System, Design & Documents' : 'System & Building Details',
      sec('Building &amp; Responsible Person', true)
    + '<div class="fg">' + field('Building height', has(r.buildingHeightM) ? r.buildingHeightM + ' m' : '') + field('Storeys', r.storeys) + opt('Flats or units', r.flats) + opt('Staircases served', r.stairs)
      + field('Responsible Person', [r.responsiblePerson, r.responsiblePersonTitle].filter(has).join(', ')) + opt('Nominated person (daily checks)', r.nominatedPerson)
      + opt('Site contact on the day', [r.siteContact, r.siteContactTel].filter(has).join(' · ')) + field('Logbook kept at', r.logbookLocation)
      + opt('Smoke control strategy reference', r.strategyRef) + opt('Fire strategy or design reference', r.designRef)
      + opt('Linked fire alarm certificate', r.faCertRef) + opt('Job or order reference', r.jobRef)
      + (isInstall ? opt('Designed by', r.designedBy) + opt('Contract reference', r.contractRef) : opt('Cause and effect reference', r.ceRef) + opt('Contract reference', r.contractRef))
      + opt(isInstall ? 'Date brought into service' : 'Date first brought into service', r.inServiceDate) + '</div>'
    + regBox
    + sec('AOV System')
    + '<div class="fg">' + field('System type', r.sysType) + field('Smoke zones', r.zones) + field('Control panel', [r.panelMake, r.panelModel].filter(has).join(' ')) + opt('Panel serial number', r.panelSerial)
      + opt('Panel location', r.panelLocation) + opt('Number of panels', r.panelCount) + opt('Smoke detectors', r.detectorCount) + opt('Firefighter\'s switches', r.ffSwitches)
      + opt('Comfort or environmental ventilation', r.comfortFunctions) + field('Vents covered', vents.length ? vents.length + ' (see the schedule)' : '')
      + '<div class="f" style="grid-column:1/-1"><div class="fl">Standards followed</div><div class="fv" style="font-weight:500;line-height:1.5">' + (has(stds) ? esc(stds) + (has(r.standardsOther) ? ', ' + esc(r.standardsOther) : '') : (has(r.standardsOther) ? esc(r.standardsOther) : NOT_RECORDED)) + '</div></div></div>'
    + sec('Power Supplies')
    + '<div class="fg">' + field('Primary supply', r.powerPrimary) + field('Secondary supply (batteries)', r.powerSecondary) + opt('UPS, ATS or generator', r.powerOther) + opt('Earth-leakage (RCD) device on AOV circuits', r.rcdOnCircuits) + '</div>'
    + (ifRows.length ? sec('Interfaces &amp; Linked Equipment') + table([['Interface'], ['Notes'], ['Status']], ifRows) + '<div style="font-size:10px;color:' + C.muted + ';margin:-4px 0 10px;line-height:1.5">Linked equipment is tested only where it is marked Tested OK. It is not covered by this certificate unless the extent says so.</div>' : ''));

  // ── Schedule of vents ─────────────────────────────────────────────────────
  const ventRows = vents.map((v, i) => {
    const t = [has(v.designTime) ? v.designTime : '—', has(v.openTime) ? v.openTime : '—'];
    return '<tr><td>' + (i + 1) + '</td><td class="wrap">' + esc(v.location) + (has(v.note) ? '<span class="sub">' + esc(v.note) + '</span>' : '') + '</td><td class="wrap">' + esc(v.type) + '</td><td class="wrap">' + esc(v.model || '—') + (has(v.serial) ? '<span class="sub">S/N ' + esc(v.serial) + '</span>' : '') + '</td><td>' + esc(v.zone || '—') + '</td><td class="num">' + esc(has(v.freeArea) ? v.freeArea : '—') + '</td><td class="num" style="white-space:nowrap">' + esc(t[1]) + ' / ' + esc(t[0]) + '</td><td>' + pill(v.result) + '</td></tr>';
  });
  const ventHeads = [['#', 'width:22px'], ['Location'], ['Type', 'width:108px'], ['Make / Model', 'width:128px'], ['Zone', 'width:34px'], ['Free area m&sup2;', 'width:46px'], ['Opening time, s / design max', 'width:82px;text-align:left'], ['Result']];
  const ventTable = ventRows.length ? sec(isInstall ? 'Commissioning Record: Vents' : 'Schedule of Vents', true) + table(ventHeads, ventRows) : sec(isInstall ? 'Commissioning Record: Vents' : 'Schedule of Vents', true) + none('No vents recorded.');

  // ── Cause and effect, readings ────────────────────────────────────────────
  const ceRows = (r.ceTests || []).filter(c => has(c.input) || has(c.expected) || has(c.actual)).map((c, i) => '<tr><td>' + (i + 1) + '</td><td class="wrap">' + esc(c.input) + '</td><td class="wrap">' + esc(c.expected) + '</td><td class="wrap">' + esc(has(c.actual) ? c.actual : '—') + (has(c.note) ? '<span class="sub">' + esc(c.note) + '</span>' : '') + '</td><td>' + pill(c.result) + '</td></tr>');
  const ceTable = ceRows.length
    ? table([['#', 'width:20px'], ['Input or event'], ['Expected response'], ['Actual response'], ['Result']], ceRows)
    : none('No cause and effect tests recorded.');
  const readingRows = [
    ['Mains voltage at the panel', u(rd.mainsV, 'V')],
    ['Battery make, type and capacity', rd.batteryType],
    ['Battery date code (age)', rd.batteryDate],
    ['Battery nominal voltage', u(rd.batteryV, 'V')],
    ['Battery capacity', u(rd.batteryAh, 'Ah')],
    ['Charger voltage (float charge)', u(rd.floatV, 'V')],
    ['Battery voltage on load with mains removed', u(rd.loadV, 'V')],
    ['Alarm duration used in the calculation', u(rd.alarmMin, 'minutes')],
    ['Standby time calculated', u(rd.standbyHrs, 'hours')],
    ['Design standby time (from the design, not a compliance claim)', rd.standbyDesign],
    ['Battery test method', rd.batteryTest],
    ['Overall battery result', has(rd.batteryResult) ? String(rd.batteryResult).toUpperCase() === 'FAIL' ? 'FAIL' : 'PASS' : ''],
    ['Longest vent opening time measured', has(rd.longestOpen) ? rd.longestOpen + ' s' + (has(rd.designMax) ? ' (design maximum ' + rd.designMax + ' s)' : '') : ''],
    ['UPS or ATS service report dated', rd.upsReport],
    ['Electrical installation certificate for the supply', rd.eicRef]
  ];

  // ── Defects, outstanding work, notices ────────────────────────────────────
  const defRows = defects.map((d, i) => '<tr><td>' + (i + 1) + '</td><td class="wrap">' + esc(d.location) + '</td><td class="wrap">' + esc(d.description) + '</td><td>' + sevPill(d.severity) + '</td><td class="wrap">' + esc(d.action) + '</td><td class="wrap">' + esc(d.status || '') + '</td><td class="wrap" style="width:62px">' + esc([d.responsible, d.target].filter(has).join(' · ')) + '</td></tr>');
  const defTable = defRows.length
    ? table([['#', 'width:20px'], ['Location'], ['Defect or observation'], ['Severity', 'text-align:left'], ['Action needed'], ['Status'], ['Who and by when', 'text-align:right']], defRows)
      + '<div style="font-size:9.5px;color:' + C.muted + ';line-height:1.6;margin:-4px 0 10px;padding:5px 9px;background:' + C.label + ';border:1px solid ' + C.rule + ';border-radius:3px">'
        + SEVERITIES.map(s => '<div><b style="color:' + (s[0] === 'Critical' || s[0] === 'Major' ? C.redDark : s[0] === 'Minor' ? C.amber : '#6b7280') + '">' + s[0].toUpperCase() + '</b>: ' + esc(s[1]) + '.</div>').join('') + '</div>'
    : none('None recorded at the date of this certificate.');
  const outRows = (r.outstandingItems || []).filter(o => has(o.description) || has(o.notes)).map((o, i) => '<tr><td>' + (i + 1) + '</td><td class="wrap">' + esc(o.description) + '</td><td class="wrap">' + esc(o.status || '') + '</td><td class="wrap">' + esc(o.notes || '') + '</td></tr>');
  const outTable = outRows.length ? table([['#', 'width:20px'], ['Work still to be completed'], ['Status', 'width:90px'], ['Notes']], outRows) : none('None. The system is complete.');

  const noticeRows = [
    ['Work and faults entered in the system logbook', r.logbookEntered],
    ['Fail notice issued', r.failNotice],
    ['Advisory notice issued', r.advisoryNotice],
    ['Responsible Person told of the 24-hour fire and rescue service reporting duty (high-rise residential only)', highRise ? r.reg7Told : 'Not applicable']
  ];
  const clause9 = (r.clause9Advisories || []).filter(has);
  const ventNotesBox = has(r.ventNotes) ? '<div class="obs-box" style="margin-top:2px"><b>Notes on the vents:</b> ' + esc(r.ventNotes) + '</div>' : '';
  const clause9Block = sec('Advisories not compliant with BS 7346-8:2013 clause 9')
    + (clause9.length ? '<div class="obs-box" style="margin-bottom:12px">' + clause9.map(x => '<div style="padding-left:14px;text-indent:-14px;margin-bottom:3px">&#9656;&nbsp; ' + esc(x) + '</div>').join('') + '</div>' : none('None recorded.'));

  // declaration blocks
  const declText = isService
    ? 'I, the undersigned, being the competent person responsible for the servicing described in this certificate, declare that the work has been carried out in line with BS 7346-8:2013 (clause 9) and the maker\'s recommendations, except for the variations stated on page 1, and that the result shown is my professional judgement of the system on the date of this certificate. This certificate covers only the equipment and extent described. Linked equipment is not covered unless it says so.'
    : 'I, the undersigned, being the competent person who carried out the inspection and testing described in this certificate, declare that the existing smoke ventilation system was inspected and tested in line with BS 7346-8:2013, except for the variations stated on page 1, and that the result shown is my professional judgement of the system on the date of this certificate. No service work is covered unless it is stated.';
  const sigImg = sigData ? '<img src="' + esc(sigData) + '" style="max-height:36px;max-width:120px;object-fit:contain;display:block;margin-top:4px">' : '';
  const lblStyle = 'padding:7px 10px;background:' + C.label + ';font-weight:700;font-size:11.5px;width:38%;border-right:1px solid ' + C.rule + ';flex-shrink:0;color:' + C.dark;
  const drow = (l, v, big) => '<div style="display:flex;border-bottom:1px solid ' + C.rule + '"><div style="' + lblStyle + '">' + l + '</div><div style="padding:' + (big ? '10px' : '7px') + ' 10px;flex:1;' + (big ? 'font-size:14px;font-weight:700;' : '') + 'color:' + C.ink + '">' + v + '</div></div>';
  const declaration = '<div style="border:1px solid ' + C.rule + ';border-radius:4px;overflow:hidden;font-size:11.5px;margin-bottom:14px">'
    + drow('Trading Title', '<b>' + coName + '</b>') + (co.fullAddress ? drow('Contractor Address', coAddr) : '')
    + '<div style="padding:9px 10px;border-bottom:1px solid ' + C.rule + ';color:' + C.body + ';line-height:1.6;font-size:11px">' + esc(declText) + '</div>'
    + '<div style="display:flex"><div style="flex:1;border-right:1px solid ' + C.rule + '">'
      + drow('Name', eng, true) + (has(engPost) ? drow('Post', esc(engPost)) : '') + (has(engQual) ? drow('Qualification', esc(engQual)) : '')
      + ((co.body || co.enrolNo) ? drow('Scheme enrolment', esc([co.body, co.enrolNo].filter(has).join(' · '))) : '')
      + (has(engReg) ? drow('Reg. / Ref. No.', esc(engReg)) : '')
      + '<div style="display:flex"><div style="' + lblStyle + '">Date</div><div style="padding:7px 10px;flex:1">' + tDate + '</div></div></div>'
    + '<div style="flex:1;padding:10px;display:flex;flex-direction:column;justify-content:flex-end"><div style="font-size:9px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;color:' + C.muted + ';margin-bottom:4px">Signature</div>' + sigImg + '<div style="border-bottom:1px solid ' + C.ink + ';margin-top:4px;min-height:30px"></div><div style="font-size:9px;color:' + C.muted + ';margin-top:3px">For ' + coName + '</div></div></div></div>';
  const ack = has(r.ackName)
    ? sec('Responsible Person Acknowledgement') + '<div class="note-box" style="margin-bottom:10px">I confirm that the result and recommendations in this certificate have been explained to me.</div><div class="sig-row"><div><div class="sig-line"></div><div class="sig-cap">Responsible Person: ' + esc(r.ackName) + (has(r.ackPosition) ? ', ' + esc(r.ackPosition) : '') + (has(r.ackDate) ? ' &middot; ' + esc(r.ackDate) : '') + '</div></div><div></div></div>'
    : '';
  const about = '<div class="note-box" style="margin-top:14px"><div class="nb-lbl">About this certificate</div>'
    + 'It records the state of the equipment named in it on the date shown. It does not replace the checks the building\'s own competent person makes: a daily look at the panel, a weekly test of part of the system, and a monthly inspection (for a high-rise residential building the monthly check is a legal duty). Keep it with the system logbook. '
    + (has(co.liability) ? esc(co.liability) + ' ' : '')
    + 'This certificate may be relied on as evidence by the Responsible Person and by an authority that enforces fire safety law, so it must only be issued by a competent person who has done the work it describes.</div>';

  let pages = page1 + page2;
  if (isService || isSurvey) {
    pages += page('Schedule of Vents & Results', ventTable + ventNotesBox);
    pages += page('Inspection & Test Checklist', sec('Checklist: ' + (fullScope ? 'full scope' : '6-monthly scope'), true)
      + '<div style="font-size:10.5px;color:' + C.muted + ';margin-bottom:10px;line-height:1.5">Result for each item: Pass, Fail, Advisory or N/A (not fitted, or not part of this visit).</div>'
      + checkTable(SERVICE_CHECKS, r.checks, r.checkNotes));
    pages += page('Cause & Effect Tests and Readings', sec('Cause &amp; Effect Tests', true) + ceTable + sec('Power Supply &amp; Battery Readings') + kvRows(readingRows) + instrTable);
    pages += page('Defects, Advisories & Notices', sec('Defects, Advisories &amp; Recommendations', true) + defTable
      + (has(r.prevDefectsNote) ? '<div class="note-box" style="margin-bottom:12px"><div class="nb-lbl">Previous defects</div>' + esc(r.prevDefectsNote) + '</div>' : '')
      + sec('Logbook &amp; Notices') + kvRows(noticeRows)
      + clause9Block);
    pages += page('Declaration & Sign-off', sec('Competent Person Declaration', true) + declaration + ack + about);
  } else {
    // AOV.1: equipment, installation, commissioning, cause and effect, outstanding work, certificates
    const eqRows = (r.equipment || []).map((e, i) => '<tr><td>' + (i + 1) + '</td><td class="wrap">' + esc(e.type) + '</td><td class="wrap">' + esc(e.location) + (has(e.note) ? '<span class="sub">' + esc(e.note) + '</span>' : '') + '</td><td class="wrap">' + esc(e.model) + '</td><td class="wrap">' + esc(e.serial || '—') + '</td><td>' + esc(e.zone || '—') + '</td><td class="wrap" style="text-align:left;width:96px">' + esc(e.mark || '—') + '</td><td>' + pill(e.result) + '</td></tr>');
    const docRows = HAND_DOCS.map(d => { const v = (r.handDocs || {})[d[0]]; return '<tr><td class="wrap">' + esc(d[1]) + '</td><td>' + (v === 'Supplied' ? '<span class="ppill">Supplied</span>' : v === 'To follow' ? '<span class="apill">To follow</span>' : v === 'N/A' ? '<span class="napill">N/A</span>' : '<span class="nrpill">Not recorded</span>') + '</td></tr>'; });
    pages += page('Equipment Schedule', sec('Equipment Installed', true) + (eqRows.length ? table([['#', 'width:20px'], ['Item'], ['Location'], ['Make / Model'], ['Serial / batch'], ['Zone', 'width:34px'], ['Marking / standard', 'text-align:left;width:96px'], ['Result']], eqRows) : none('No equipment recorded.')) + sec('Handover Documents') + table([['Document'], ['Status']], docRows));
    pages += page('Installation Checks', sec('Installation Checklist', true) + '<div style="font-size:10.5px;color:' + C.muted + ';margin-bottom:10px;line-height:1.5">Result for each item: Pass, Fail, Advisory or N/A (not fitted).</div>' + checkTable(INSTALL_CHECKS, r.installChecks, r.checkNotes));
    pages += page('Commissioning Tests', ventTable + ventNotesBox + sec('System Tests') + checkTable(COMM_TESTS, r.commChecks, r.checkNotes));
    pages += page('Cause & Effect Tests and Readings', sec('Cause &amp; Effect Tests', true) + ceTable + sec('Power Supply &amp; Battery Readings') + kvRows(readingRows) + instrTable);
    pages += page('Outstanding Work, Defects & Notices', sec('Work Still to Be Completed', true) + outTable
      + sec('Defects, Advisories &amp; Recommendations') + defTable
      + sec('Logbook &amp; Notices') + kvRows([['Commissioning entry made in the system logbook', r.logbookEntered], ['Responsible Person told of the 24-hour reporting duty (high-rise residential only)', highRise ? r.reg7Told : 'Not applicable']])
      + clause9Block);
    // the certificates, each one a bordered block
    const box = (n, title, statement, rows, signHtml) => '<div style="border:1.5px solid ' + C.noteBd + ';border-radius:5px;overflow:hidden;margin-bottom:16px"><div style="background:linear-gradient(90deg,' + C.dark + ',' + C.mid + ' 60%,' + C.accent + ');color:' + C.pale + ';padding:8px 12px;font-size:10px;font-weight:700;letter-spacing:.12em;text-transform:uppercase">Certificate ' + n + ' of 3 &mdash; ' + esc(title) + '</div><div style="padding:9px 12px;border-bottom:1px solid ' + C.rule + ';color:' + C.body + ';line-height:1.6;font-size:11px;background:' + C.paper + '">' + esc(statement) + '</div>' + rows + signHtml + '</div>';
    const crow = (l, v) => has(v) ? '<div style="display:flex;border-bottom:1px solid ' + C.rule + '"><div style="' + lblStyle.replace('font-size:11.5px', 'font-size:11px') + '">' + esc(l) + '</div><div style="padding:6px 10px;flex:1;font-size:11px;color:' + C.ink + ';line-height:1.45">' + esc(v) + '</div></div>' : '';
    const sign = (name, post, date, img, forLine) => '<div style="display:flex"><div style="flex:1;border-right:1px solid ' + C.rule + '">'
      + '<div style="display:flex;border-bottom:1px solid ' + C.rule + '"><div style="' + lblStyle.replace('font-size:11.5px', 'font-size:11px') + '">Name</div><div style="padding:8px 10px;flex:1;font-size:13px;font-weight:700;min-height:30px">' + esc(name || '') + '</div></div>'
      + '<div style="display:flex;border-bottom:1px solid ' + C.rule + '"><div style="' + lblStyle.replace('font-size:11.5px', 'font-size:11px') + '">Post</div><div style="padding:6px 10px;flex:1;font-size:11px;min-height:26px">' + esc(post || '') + '</div></div>'
      + '<div style="display:flex"><div style="' + lblStyle.replace('font-size:11.5px', 'font-size:11px') + '">Date</div><div style="padding:6px 10px;flex:1;font-size:11px;min-height:26px">' + esc(date || '') + '</div></div></div>'
      + '<div style="flex:1;padding:10px;display:flex;flex-direction:column;justify-content:flex-end"><div style="font-size:9px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;color:' + C.muted + ';margin-bottom:4px">Signature</div>' + (img ? sigImg : '') + '<div style="border-bottom:1px solid ' + C.ink + ';margin-top:4px;min-height:30px"></div>' + (forLine ? '<div style="font-size:9px;color:' + C.muted + ';margin-top:3px">' + esc(forLine) + '</div>' : '') + '</div></div>';
    const vars = has(r.variations) ? r.variations : 'None';
    const certInst = box(1, 'Installation', 'I, the undersigned, being the person responsible for the installation of the smoke ventilation (AOV) system described in this certificate, certify that the installation work for which I am responsible has been carried out in line with the design and BS 7346-8:2013, except for the variations stated below.',
      crow('Installed by', company) + crow('Date installation completed', r.installDate) + crow('Control panel', [r.panelMake, r.panelModel].filter(has).join(' ')) + crow('Vents installed', vents.length ? String(vents.length) : '') + crow('Variations from BS 7346-8:2013', vars),
      sign(sigName, engPost, r.testDate, true, 'For ' + company));
    const certComm = box(2, 'Commissioning', 'I, the undersigned, being the person responsible for the commissioning of the smoke ventilation (AOV) system described in this certificate, certify that the system has been inspected, tested and commissioned in line with BS 7346-8:2013 (clause 8.1) and, on the date shown, performs as its design and specification require, except for the variations and outstanding work stated in this certificate. The results of the tests are recorded in it.',
      crow('Commissioned by', company) + crow('Date of commissioning', r.testDate) + crow('Vents tested', vents.length ? nTested + ' of ' + vents.length + ': ' + nPass + ' passed, ' + nFail + ' failed' : '') + crow('Outstanding work', outRows.length ? outRows.length + ' item' + (outRows.length === 1 ? '' : 's') + ' (listed under Work Still to Be Completed)' : 'None') + crow('Variations from BS 7346-8:2013', vars),
      sign(sigName, engPost, r.testDate, true, 'For ' + company));
    const certAcc = box(3, 'Acceptance', 'I, the undersigned, being the person authorised to accept the smoke ventilation (AOV) system on behalf of the client, confirm that the work described in this certificate has been completed and the system, with the documents listed on the Equipment Schedule page, has been handed over to me. I accept it on the date shown, subject to the notes below.',
      crow('Accepted on behalf of', r.clientName) + crow('Premises', [r.premisesName, premLines.join(', ')].filter(has).join(', ')) + crow('Notes', r.acceptNotes),
      sign(r.acceptName, r.acceptPosition, r.acceptDate, false, 'For ' + (r.clientName || 'the client')));
    pages += page('Installation & Commissioning Certificates', certInst + certComm);
    pages += page('Acceptance Certificate', certAcc + about);
  }
  totalPages = pageNo;
  // The footers were written before the total was known
  pages = pages.replace(/Page (\d+) of \d+/g, 'Page $1 of ' + totalPages);

  // Floor plans, when the certificate has them: extra pages after the certificate's own, so its own pages are the same with or without them
  const planPages = (opts && opts.plans) ? planSheets(r, { ref: r.ref || '', date: r.testDate || new Date().toLocaleDateString('en-GB'), client: r.clientName || '',
    address: [r.premisesName, premLines.join(', ')].filter(has).join(', '), engineer: r.engineerName || co.engineer || '', company, logo: co.logo || '',
    status: isInstall ? 'As installed' : 'As found', system: 'aov', palette: C, screen: !!opts.screen }) : '';
  return '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>' + esc(type) + ' Certificate ' + ref + '</title><style>' + css() + '</style></head><body>' + pages + planPages + fitScript + '</body></html>';
}
