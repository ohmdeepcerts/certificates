// Which template to edit a certificate with, when it was issued on an earlier one.
//
// Every certificate keeps the template it was issued on, so an old one still prints exactly as it was issued. When the app has a
// newer template, Edit asks: move this certificate to the new template, or keep the same one (only for correcting a clerical error,
// for example years later when the rules have changed but the landlord just needs a typing mistake put right).
// Fire asks it today (FA.3 has a new layout). Gas, EL and PAT use the same box when one of them gets a new template.
import { esc } from '../../lib/utils.js';

// opts.ref        the certificate's number, shown in the box
// opts.newDetail  what is different on the new template, in a few plain words (optional)
// Gives back 'new' (move it to the new template), 'keep' (same template) or null (cancelled).
export function askTemplateChoice(opts) {
  opts = opts || {};
  return new Promise(function (resolve) {
    var id = 'tpl-choice-overlay';
    var old = document.getElementById(id);
    if (old) { if (old._finish) old._finish(null); else old.remove(); }   // a second tap on Edit: the first box is cancelled, not left behind
    var from = document.activeElement;
    var el = document.createElement('div');
    el.id = id;
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-labelledby', id + '-t');
    el.setAttribute('aria-describedby', id + '-d');
    el.style.cssText = 'position:fixed;inset:0;z-index:10000;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.55);padding:16px;overflow-y:auto';
    var optStyle = 'display:block;width:100%;box-sizing:border-box;text-align:left;padding:12px 14px;margin-bottom:10px;border:2px solid var(--border);border-radius:10px;background:var(--surface2);color:var(--text);cursor:pointer;font:inherit;min-height:56px';
    el.innerHTML =
      '<style>#' + id + ' button[data-pick]:hover,#' + id + ' button[data-pick]:focus-visible{border-color:var(--accent)!important;outline:none}' +
      '#' + id + ' button[data-pick="cancel"]:focus-visible{outline:2px solid var(--accent)}</style>' +
      '<div id="' + id + '-card" tabindex="-1" style="background:var(--surface);color:var(--text);border:1px solid var(--border);border-radius:12px;padding:20px 20px 16px;width:100%;max-width:460px;box-shadow:0 8px 40px rgba(0,0,0,.35);outline:none">' +
        '<div id="' + id + '-t" style="font-size:16px;font-weight:700;margin-bottom:8px">How do you want to edit this?</div>' +
        '<div id="' + id + '-d" style="font-size:13px;color:var(--muted);line-height:1.5;margin-bottom:14px;overflow-wrap:anywhere">' +
          (opts.ref ? '<strong style="color:var(--text)">' + esc(opts.ref) + '</strong> was ' : 'This certificate was ') +
          'issued on an earlier template. The app now has a newer one' + (opts.newDetail ? ' — ' + esc(opts.newDetail) : '') + '.' +
        '</div>' +
        '<button type="button" data-pick="new" style="' + optStyle + '">' +
          '<span style="display:block;font-size:14px;font-weight:700">Edit on the new template</span>' +
          '<span style="display:block;font-size:12px;color:var(--muted);margin-top:3px;line-height:1.45">The certificate moves to the new layout. You will be asked the new questions, and it prints in the new layout from then on.</span>' +
        '</button>' +
        '<button type="button" data-pick="keep" style="' + optStyle + '">' +
          '<span style="display:block;font-size:14px;font-weight:700">Edit on the same template</span>' +
          '<span style="display:block;font-size:12px;color:var(--muted);margin-top:3px;line-height:1.45">For clerical corrections only (a typing mistake, a wrong date). It keeps the layout it was issued with and prints as before.</span>' +
        '</button>' +
        '<div style="text-align:right;margin-top:2px"><button type="button" data-pick="cancel" style="padding:8px 16px;border-radius:7px;border:1px solid var(--border);background:transparent;color:var(--muted);font:inherit;font-size:13px;font-weight:600;cursor:pointer">Cancel</button></div>' +
      '</div>';
    document.body.appendChild(el);

    var done = false;
    function finish(choice) {
      if (done) return;
      done = true;
      document.removeEventListener('keydown', onKey, true);
      el.remove();
      try { if (from && from.isConnected && from.focus) from.focus(); } catch (e) {}
      resolve(choice);
    }
    function onKey(e) {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(null); return; }
      if (e.key !== 'Tab') return;
      // keep Tab inside the box
      var btns = Array.prototype.slice.call(el.querySelectorAll('button[data-pick]'));
      var first = btns[0], last = btns[btns.length - 1], now = document.activeElement;
      if (e.shiftKey && (now === first || now === el.querySelector('#' + id + '-card'))) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && now === last) { e.preventDefault(); first.focus(); }
    }
    // The box opens under the finger or pointer that pressed Edit, so a double tap would pick an option by accident. Clicks wait a moment.
    var armed = false;
    setTimeout(function () { armed = true; el.setAttribute('data-ready', '1'); }, 600);
    el.addEventListener('click', function (e) {
      if (!armed) return;
      var b = e.target.closest ? e.target.closest('button[data-pick]') : null;
      if (b) finish(b.getAttribute('data-pick') === 'cancel' ? null : b.getAttribute('data-pick'));
      else if (e.target === el) finish(null);   // a tap outside the box cancels
    });
    el._finish = finish;
    document.addEventListener('keydown', onKey, true);
    var card = document.getElementById(id + '-card');
    if (card) card.focus();
  });
}
