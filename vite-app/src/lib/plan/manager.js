// ============================================================
//  plan/manager.js: the list of floor plans: of one property (to choose the plans of a certificate, or to look after them),
//  or of every property (the Settings library). Add, open and mark up, rename, delete (to the Recycle Bin).
//
//  openPlanManager({ addr1, postcode, address, system, rec, attached, pick, defaults, library })
//    resolves { attached, changed } when the engineer is done. attached: the certificate's plan references (see index.js).
// ============================================================
import { listPlans, listAllPlans, createPlan, draftFor, renamePlan, trashPlan, getRevision, getRevisionOf, propKey } from './store.js';
import { cleanDoc, mmPerM, esc } from './model.js';
import { addEditorCss } from './editor-css.js';
import { importDialog, docFromImport } from './import.js';
import { askTextIn, confirmIn, noticeIn } from './ui.js';
import { openEditor } from './editor.js';
import { scheduleOf, PRESETS } from './index.js';
import { isPartialList } from '../plan-bridge.js';

export async function openPlanManager(opts = {}) {
  addEditorCss();
  const { addr1 = '', postcode = '', address = '', system = null, rec = null, pick = false, defaults = {}, library = false } = opts;
  const attached = (opts.attached || []).map(a => ({ ...a, layers: a.layers ? a.layers.slice() : a.layers }));
  let changed = false, items = [], asked = true, resolveFn;
  const result = new Promise(r => { resolveFn = r; });

  const root = document.createElement('div');
  root.className = 'pe';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-label', 'Floor plans');
  root.innerHTML = `
    <div class="pe-top">
      <button class="pe-btn" data-act="done">\u2039 Done</button>
      <div class="pe-title"><div style="font:700 16px/1.2 Inter,sans-serif">Floor plans</div><div class="pe-sub">${esc(library ? 'All properties' : address || addr1)}</div></div>
      ${library ? '' : '<button class="pe-btn" data-act="add">+ Add a floor plan</button>'}
    </div>
    <div class="pe-listpage" data-role="list"></div>`;
  document.body.appendChild(root);
  const prevOverflow = document.body.style.overflow;
  document.body.style.overflow = 'hidden';
  const listEl = root.querySelector('[data-role="list"]');

  async function reload() {
    listEl.innerHTML = '<div class="pe-empty">Loading\u2026</div>';
    try {
      if (library) {
        const { plans, asked: a } = await listAllPlans();
        asked = a; items = [];
        for (const plan of plans) items.push({ plan, head: await getRevisionOf(plan.id, plan.head_rev) });
      } else {
        const got = await listPlans(propKey(addr1, postcode));
        items = got.items; asked = got.asked;
      }
    } catch (e) { console.warn('Plans: list failed', e); items = []; asked = false; }
    paint();
  }

  const hasZones = doc => doc.objs.some(o => o.t === 'zone');
  function attach(plan, head) {
    if (attached.some(a => a.pid === plan.id)) return;
    const doc = cleanDoc(head.doc);
    attached.push({ pid: plan.id, title: plan.title, rid: head.id, rev: head.rev, sheet: true, zone: hasZones(doc), layers: (PRESETS[system] || PRESETS.fire).slice(), cov: !!defaults.cov });
    changed = true;
  }
  const detach = pid => { const i = attached.findIndex(a => a.pid === pid); if (i >= 0) { attached.splice(i, 1); changed = true; } };

  function paint() {
    const note = !asked ? '<div class="pe-note">There is no signal, so this shows the plans on this device. Plans made on another device may be missing until you are online.</div>' : '';
    const rows = items.map(({ plan, head }) => {
      const doc = head ? cleanDoc(head.doc) : null, att = attached.find(a => a.pid === plan.id);
      const state = !head ? 'not on this device' : head.status === 'issued' ? 'issued, frozen' : 'draft';
      const facts = doc ? ` \u00b7 ${doc.objs.length} mark${doc.objs.length === 1 ? '' : 's'} \u00b7 ${mmPerM(doc) ? 'scale set' : 'no scale yet'}` : '';
      return `<div class="pe-plan" data-id="${esc(plan.id)}">
        ${pick && head ? `<label class="pe-use"><input type="checkbox" data-act="use" ${att ? 'checked' : ''}> Use on this certificate</label>` : ''}
        <div class="pe-plan-t">${esc(plan.title)}</div>
        <div class="pe-plan-s">${library ? esc(plan.address || '') + ' \u00b7 ' : ''}Revision ${plan.head_rev} (${state})${facts}</div>
        ${head ? '' : '<div class="pe-note pe-warn">This plan is not on this device and there is no signal. Connect once to get it.</div>'}
        <div class="pe-row"><button class="pe-btn small on" data-act="edit" ${head ? '' : 'disabled'}>Open and mark up</button><button class="pe-btn small" data-act="rename">Rename</button><button class="pe-btn small danger" data-act="trash">Delete</button></div>
      </div>`;
    }).join('');
    const empty = !items.length ? `<div class="pe-empty">${library ? 'No floor plans yet.' : 'No floor plan for this property yet.<br>Add one from a PDF, a photo, or start with a blank sheet.'}</div>` : '';
    const help = pick && items.length ? '<p style="margin:0 0 8px;color:#5a4a4a">Tick the plans that go with this certificate. A property can have several: one for each floor, area or part.</p>' : '';
    listEl.innerHTML = note + help + rows + empty;
  }

  async function ctxFor(pid) {
    const otherDocs = [];
    for (const a of attached) if (a.pid !== pid) { try { const r = await getRevision(a.rid); if (r) otherDocs.push(cleanDoc(r.doc)); } catch (_) { /* not on this device */ } }
    return { system, schedule: rec ? scheduleOf(rec, system) : [], partial: isPartialList(rec), otherDocs, subtitle: address || addr1 };
  }

  async function edit(plan) {
    let got;
    try { got = await draftFor(plan); }
    catch (e) { await noticeIn(root, 'Cannot open this plan', (e && e.message) || 'The plan could not be opened.'); return; }
    const res = await openEditor({ plan: got.plan, rev: got.rev, ctx: await ctxFor(plan.id) });
    if (res.changed || got.fresh) changed = true;
    if (res.trashed) detach(plan.id);
    else {
      const att = attached.find(a => a.pid === plan.id);
      if (att) { att.rid = res.rev.id; att.rev = res.rev.rev; att.title = (res.plan && res.plan.title) || att.title; if (!att.zoneSet && hasZones(cleanDoc(res.doc))) att.zone = true; }
    }
    await reload();
  }

  async function add() {
    const r = await importDialog(root, {});
    if (!r) return;
    let made;
    try { made = await createPlan({ addr1, postcode, address: address || addr1, title: r.title, doc: docFromImport(r), image: r.image }); }
    catch (e) { await noticeIn(root, 'Could not add the plan', (e && e.message) || 'The plan could not be saved on this device.'); return; }
    changed = true;
    if (pick) attach(made.plan, made.rev);
    await reload();
    await edit(made.plan);
  }

  async function onAct(act, id, target) {
    const it = items.find(x => x.plan.id === id);
    if (act === 'done') { finish(); return; }
    if (act === 'add') { await add(); return; }
    if (!it) return;
    if (act === 'use') { if (target.checked) attach(it.plan, it.head); else detach(it.plan.id); paint(); }
    else if (act === 'edit') await edit(it.plan);
    else if (act === 'rename') {
      const t = await askTextIn(root, 'Name of this plan', it.plan.title, { ok: 'Rename', placeholder: 'e.g. Ground floor' });
      if (t && t.trim()) { await renamePlan(it.plan.id, t.trim()); const a = attached.find(x => x.pid === it.plan.id); if (a) a.title = t.trim().slice(0, 120); changed = true; await reload(); }
    } else if (act === 'trash') {
      if (await confirmIn(root, 'Delete this plan?', 'It goes to the Recycle Bin. Certificates already issued with it keep their own copy.', 'Delete the plan', true)) {
        await trashPlan(it.plan.id); detach(it.plan.id); changed = true; await reload();
      }
    }
  }

  function finish() {
    root.remove();
    document.body.style.overflow = prevOverflow;
    resolveFn({ attached, changed });
  }

  root.addEventListener('click', e => {
    const b = e.target.closest('[data-act]');
    if (!b || b.disabled || b.type === 'checkbox') return;
    const card = b.closest('[data-id]');
    onAct(b.dataset.act, card && card.dataset.id, b);
  });
  root.addEventListener('change', e => {
    const b = e.target.closest('[data-act="use"]');
    if (b) { const card = b.closest('[data-id]'); onAct('use', card && card.dataset.id, b); }
  });
  await reload();
  return result;
}
