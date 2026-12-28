// ============================================================
//  Directory → a property → Floor plans. Loaded only when a property is opened.
// ============================================================
import { openPlanManager } from './plan-bridge.js';

const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const card = 'padding:11px 13px;border:1px solid var(--border);border-radius:8px;margin-bottom:8px;background:var(--bg)';
const note = t => `<div style="padding:14px;background:var(--bg);border-radius:8px;font-size:13px;color:var(--muted);text-align:center">${t}</div>`;

export async function dirPlansOpen() {
  const box = document.getElementById('dir-plans');
  if (!box) return;
  const addr1 = box.dataset.a1 || '', postcode = box.dataset.pc || '', address = box.dataset.addr || addr1;
  await openPlanManager({ addr1, postcode, address });
  dirPlansFill();
}

export async function dirPlansFill() {
  const box = document.getElementById('dir-plans');
  if (!box) return;
  window.dirPlansOpen = dirPlansOpen;
  const addr1 = box.dataset.a1 || '', postcode = box.dataset.pc || '';
  if (!addr1.trim() && !postcode.trim()) { box.innerHTML = note('Add the address of this property to give it floor plans.'); return; }
  try {
    const { listPlans, propKey } = await import('./plan/store.js');
    const { items, asked } = await listPlans(propKey(addr1, postcode));
    const rows = items.map(({ plan, head }) => {
      const marks = head && head.doc && Array.isArray(head.doc.objs) ? head.doc.objs.length : 0;
      const state = head ? (head.status === 'issued' ? 'issued' : 'draft') : 'not on this device';
      return `<div style="${card}"><div style="font-size:13px;font-weight:700;color:var(--text)">${esc(plan.title)}</div><div style="font-size:11px;color:var(--muted);margin-top:3px">Revision ${esc(plan.head_rev)} (${esc(state)})${marks ? ' · ' + marks + (marks === 1 ? ' mark' : ' marks') : ''}</div></div>`;
    }).join('');
    box.innerHTML = (rows || note('No floor plans for this property yet.'))
      + (asked ? '' : '<div style="font-size:11px;color:var(--muted);margin:0 0 8px">There is no signal, so this shows the plans kept on this device.</div>')
      + '<button class="btn btn-secondary btn-sm" onclick="dirPlansOpen()">📐 ' + (items.length ? 'Open floor plans' : 'Add a floor plan') + '</button>';
  } catch (e) {
    box.innerHTML = note('Floor plans could not be read. Check your signal, then open this property again.');
    console.warn('Directory floor plans:', e);
  }
}
