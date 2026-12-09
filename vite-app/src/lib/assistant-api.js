// Talks to the secure "assistant" server function (supabase/functions/assistant).
// The Gemini key lives in the database vault and never reaches this page.
import { sb } from './supabase.js';

// Always resolves: { ok: true, ... } or { ok: false, error, code?, offline? }
export async function callAssistant(body) {
  if (!navigator.onLine) return { ok: false, offline: true, error: 'You are offline. The assistant needs a signal.' };
  try {
    const { data, error } = await sb.functions.invoke('assistant', { body });
    if (error) {
      let msg = '';
      try { const j = await error.context.json(); msg = (j && (j.error || j.message)) || ''; } catch (e) { /* no body */ }
      return { ok: false, error: msg || 'The assistant could not be reached. Please try again.' };
    }
    return data || { ok: false, error: 'The assistant sent back nothing. Please try again.' };
  } catch (e) {
    return { ok: false, error: 'The assistant could not be reached. Please try again.' };
  }
}

// A phone photo can be several megabytes. Shrink it to a clear, smaller JPEG before it is sent.
export function shrinkImage(dataUrl, maxSide = 1600, quality = 0.85) {
  return new Promise(resolve => {
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, maxSide / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
      const w = Math.max(1, Math.round((img.naturalWidth || 1) * k)), h = Math.max(1, Math.round((img.naturalHeight || 1) * k));
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); g.drawImage(img, 0, 0, w, h);
      try { resolve(c.toDataURL('image/jpeg', quality)); } catch (e) { resolve(dataUrl); }
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

// Handwriting scan. Returns { ok, items, small } or { ok:false, off, error, small }.
// "off" means an admin has not yet confirmed the paid plan, so the caller should use its fallback quietly.
export async function aiScan(dataUrl) {
  const small = await shrinkImage(dataUrl);
  const r = await callAssistant({ action: 'scan', image: String(small).split(',')[1] || '', mime: 'image/jpeg' });
  if (r.ok) return { ok: true, items: Array.isArray(r.items) ? r.items : [], small };
  return { ok: false, off: r.code === 'off', error: r.error, small };
}

// "AI Rewrite" for the fire alarm limitations text.
export async function aiRewrite(text) {
  const r = await callAssistant({ action: 'rewrite', text });
  return r.ok ? { ok: true, text: r.text } : { ok: false, off: r.code === 'off', error: r.error };
}
