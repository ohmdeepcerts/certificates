// ============================================================
//  Settings → Floor Plans: the plan library and what this device keeps. Loaded only when the tab is used.
// ============================================================
import { toast } from './utils.js';
import { openPlanManager } from './plan-bridge.js';

const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export async function planSettingsShow() {
  const box = document.getElementById('plan-device-info');
  if (!box) return;
  try {
    const { deviceInfo } = await import('./plan/store.js');
    const i = await deviceInfo();
    const mb = i.bytes / 1048576;
    const size = i.bytes < 1024 ? 'less than 1 KB' : mb < 1 ? 'about ' + Math.max(1, Math.round(i.bytes / 1024)) + ' KB' : 'about ' + (Math.round(mb * 10) / 10) + ' MB';
    const n = (k, one, many) => k + ' ' + (k === 1 ? one : many);
    box.innerHTML = i.plans || i.pictures
      ? `${esc(n(i.plans, 'plan', 'plans'))}, ${esc(n(i.pictures, 'drawing picture', 'drawing pictures'))}, using ${esc(size)}. ` +
        (i.waiting ? `<strong style="color:var(--text)">${esc(n(i.waiting, 'change is', 'changes are'))} waiting to upload.</strong>` : 'Everything is uploaded.')
      : 'No floor plans are kept on this device yet.';
  } catch (e) { box.textContent = 'This could not be read: ' + (e && e.message || e); }
}

export async function planSettingsLibrary() {
  await openPlanManager({ library: true });
  planSettingsShow();
}

export async function planSettingsUpload() {
  const { anyWaiting, uploadNow } = await import('./plan/store.js');
  if (!(await anyWaiting())) { toast('Nothing is waiting to upload', 'success'); return planSettingsShow(); }
  if (navigator.onLine === false) { toast('There is no signal. The plans are kept and go up when it is back.', 'warn'); return planSettingsShow(); }
  await uploadNow();
  await planSettingsShow();
  toast((await anyWaiting()) ? 'Some changes are still waiting. Tap the upload badge to see why.' : 'Floor plans uploaded', (await anyWaiting()) ? 'warn' : 'success');
}
