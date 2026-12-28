// ============================================================
//  plan/ui.js: small dialogs shared by the plans list and the import dialog (same look as the editor).
//  parent: the page the dialog sits on (a .pe element); the dialog covers it and closes when the dark area is tapped.
// ============================================================
import { esc } from './model.js';

export function modalIn(parent, build) {
  return new Promise(done => {
    const wrap = document.createElement('div');
    wrap.className = 'pe-modal';
    const card = document.createElement('div');
    card.className = 'pe-card';
    wrap.appendChild(card);
    parent.appendChild(wrap);
    const close = v => { wrap.remove(); done(v); };
    wrap.addEventListener('pointerdown', e => { if (e.target === wrap) close(null); });
    build(card, close);
  });
}

export const askTextIn = (parent, title, value = '', { ok = 'OK', placeholder = '', note = '' } = {}) => modalIn(parent, (card, close) => {
  card.innerHTML = `<h2>${esc(title)}</h2>${note ? `<p>${esc(note)}</p>` : ''}<input class="pe-in" style="width:100%" type="text" maxlength="120" placeholder="${esc(placeholder)}" value="${esc(value)}"><div class="pe-row" style="justify-content:flex-end"><button class="pe-btn" data-x="no">Cancel</button><button class="pe-btn on" data-x="ok">${esc(ok)}</button></div>`;
  const inp = card.querySelector('input');
  setTimeout(() => { inp.focus(); inp.select(); }, 30);
  inp.addEventListener('keydown', e => { if (e.key === 'Enter') close(inp.value); if (e.key === 'Escape') close(null); });
  card.addEventListener('click', e => { const x = e.target.closest('[data-x]'); if (x) close(x.dataset.x === 'ok' ? inp.value : null); });
});

export const confirmIn = (parent, title, text, ok = 'OK', danger = false) => modalIn(parent, (card, close) => {
  card.innerHTML = `<h2>${esc(title)}</h2><p>${esc(text)}</p><div class="pe-row" style="justify-content:flex-end"><button class="pe-btn" data-x="no">Cancel</button><button class="pe-btn ${danger ? 'danger' : 'on'}" data-x="ok">${esc(ok)}</button></div>`;
  card.addEventListener('click', e => { const x = e.target.closest('[data-x]'); if (x) close(x.dataset.x === 'ok'); });
});

export const noticeIn = (parent, title, text) => modalIn(parent, (card, close) => {
  card.innerHTML = `<h2>${esc(title)}</h2><p>${esc(text)}</p><div class="pe-row" style="justify-content:flex-end"><button class="pe-btn on" data-x="ok">OK</button></div>`;
  card.addEventListener('click', e => { if (e.target.closest('[data-x]')) close(true); });
});
