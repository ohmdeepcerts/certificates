// ============================================================
//  aov/email.js: emailing an AOV certificate, by hand (Email button) or automatically when it is issued.
//  Same rules as Fire: the PDF is the one the Save as PDF button makes, the address is the client's or the fallback
//  address from Settings → Email, copies go to the CC and BCC addresses in Settings → Email.
//  Automatic sending can be switched off in Settings → AOV Panel (the Email button always works).
//  Company details come from Settings → AOV Panel only.
// ============================================================
import { sb } from '../../lib/supabase.js';
import { state } from '../../lib/state.js';
import { toast, showOverlay, hideOverlay, showEmailProgress, finishEmailProgress, prompt2 } from '../../lib/utils.js';
import { getSetting } from '../../lib/settings.js';
import { aovAutoEmailOn, aovCompany } from '../../lib/aov-settings.js';
import { sendBrevoEmail, buildEmailSubject, getGlobalCC } from '../../lib/brevo.js';
import { _aovGeneratePDF } from './history.js';
import { C } from './palette.js';

const _EMAIL_STEPS = [
  { label: 'Loading certificate' },
  { label: 'Generating PDF' },
  { label: 'Sending email' },
];

const _TITLE = { 'AOV.1': 'Smoke Ventilation (AOV) Certificates', 'AOV.2': 'Smoke Ventilation (AOV) Service Certificate', 'AOV.3': 'Smoke Ventilation (AOV) Condition Report' };

function _aovRecipient(rec) {
  return (rec.clientEmail || '').trim() || getSetting('email_fallback', '');
}

export async function aovEmailCert(rec) {
  var cc = getGlobalCC(), bcc = getSetting('email_bcc', '');
  var copies = [cc && 'CC: ' + cc, bcc && 'BCC: ' + bcc].filter(Boolean).join('  ·  ');
  var toEmail = await prompt2('Send certificate to email address:', 'client@example.com', _aovRecipient(rec), copies);
  if (!toEmail) return;
  await _sendAovEmail(rec, toEmail, false);
}

export async function aovAutoEmail(rec) {
  if (!aovAutoEmailOn()) {
    toast('Certificate issued. Automatic email is switched off for AOV (Settings → AOV Panel): use the Email button to send it', 'info', 6000);
    return;
  }
  var toEmail = _aovRecipient(rec);
  if (!toEmail) { toast('Certificate not emailed — add the client email, or a Fallback Email in Settings → Email Defaults', 'warn'); return; }
  toast('Auto-email being sent to ' + toEmail, 'info', 4000);
  await _sendAovEmail(rec, toEmail, true);
}

async function _sendAovEmail(rec, toEmail, auto) {
  if (!auto) showEmailProgress(_EMAIL_STEPS, 0);
  else showOverlay('Sending certificate…');

  try {
    if (!auto) showEmailProgress(_EMAIL_STEPS, 1);
    var b64 = await _aovGeneratePDF(rec, true);

    var rawRef = rec.ref || rec.refNumber || rec.ref_number || '';
    var pdfName = 'AOV_' + (rawRef || 'cert').replace(/[^\w-]/g, '_') + '.pdf';
    var client  = rec.clientName || 'Client';
    var subj    = buildEmailSubject('AOV Smoke Ventilation', rawRef, rec.premAddr1 || '');
    var bcc     = getSetting('email_bcc', '');
    var cc      = getGlobalCC();
    var html    = _buildAovEmailHTML(rec);

    if (!auto) showEmailProgress(_EMAIL_STEPS, 2);
    var result = await sendBrevoEmail(toEmail, client, subj, html, b64, pdfName, bcc || undefined, cc || undefined);
    if (!result) return;

    if (!auto) { finishEmailProgress(); await new Promise(res => setTimeout(res, 600)); }

    sb.from('email_sends').insert({
      cert_type: 'aov', cert_ref: rawRef,
      to_email: toEmail, to_name: client, subject: subj,
      brevo_message_id: result.messageId || null,
      sent_by: state.currentUser?.id, sent_by_email: state.currentUser?.email,
    }).then(({ error }) => { if (error) console.warn('email_sends insert:', error.message); });
    toast('Certificate sent to ' + toEmail, 'success', 5000);
  } catch (e) {
    toast('Email failed: ' + e.message, 'error');
  } finally {
    hideOverlay();
  }
}

export function _buildAovEmailHTML(rec) {
  var e = function(s) { return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); };
  var co        = aovCompany();
  var addrParts = [rec.premisesName, rec.premAddr1, rec.premAddr2, rec.premAddr3, rec.premPostcode].filter(Boolean);
  var addrHtml  = addrParts.map(e).join('<br>');
  var oc        = (rec.outcome || '').toUpperCase();
  var good      = oc === 'SATISFACTORY' || oc === 'PASS';
  var warn      = oc === 'PASS WITH ADVISORIES' || oc === 'OUTSTANDING';
  var firstSvc  = rec.certType === 'AOV.1';
  var nextWord  = firstSvc ? 'First Service Due' : rec.certType === 'AOV.3' ? 'Next Inspection Due' : 'Next Service Due';
  var contactParts = [];
  if (co.phone)   contactParts.push(e(co.phone));
  if (co.website) contactParts.push('<a href="' + e(co.website) + '" style="color:' + C.accentText + ';text-decoration:none">' + e(co.website.replace(/^https?:\/\//, '')) + '</a>');
  var contactLine = contactParts.join('&ensp;&middot;&ensp;');
  var calUrl = rec.nextServiceDate ? (function() {
    var parts = (rec.nextServiceDate || '').split('/');
    if (parts.length !== 3) return '';
    var yyyymmdd = parts[2] + parts[1] + parts[0];
    var _d = new Date(+parts[2], +parts[1] - 1, +parts[0] + 1);
    var nextDay = '' + _d.getFullYear() + String(_d.getMonth() + 1).padStart(2, '0') + String(_d.getDate()).padStart(2, '0');
    return 'https://calendar.google.com/calendar/render?action=TEMPLATE&text='
      + encodeURIComponent('AOV Smoke Ventilation ' + (firstSvc ? 'First Service' : 'Service') + ' Due — ' + (addrParts[1] || addrParts[0] || ''))
      + '&dates=' + yyyymmdd + '/' + nextDay
      + '&details=' + encodeURIComponent('Smoke ventilation (AOV) system service due.\nCertificate ref: ' + (rec.ref || ''))
      + '&location=' + encodeURIComponent(addrParts.join(', '));
  })() : '';
  var calBtn = calUrl
    ? '<table cellpadding="0" cellspacing="0" style="margin:0 0 24px">'
      + '<tr><td style="background:' + C.dark + ';border:1px solid ' + C.accent + ';border-radius:5px;padding:0">'
      + '<a href="' + calUrl + '" style="display:inline-block;padding:11px 22px;color:#ffffff;font-size:13px;font-weight:700;text-decoration:none;letter-spacing:.02em;font-family:Arial,sans-serif">&#128197;&ensp;Add ' + (firstSvc ? 'First Service' : nextWord.replace(' Due', '')) + ' to Calendar</a>'
      + '</td></tr></table>'
    : '';
  var lbl = function(t) { return '<td style="padding:9px 16px;background:' + C.label + ';font-size:10px;font-weight:700;color:' + C.dark + ';width:36%;border-bottom:1px solid ' + C.rule + ';text-transform:uppercase;letter-spacing:.5px;vertical-align:top">' + t + '</td>'; };
  var val = function(v) { return '<td style="padding:9px 16px;font-size:13px;color:#182420;border-bottom:1px solid ' + C.rule + ';vertical-align:top">' + v + '</td>'; };
  var title = _TITLE[rec.certType] || 'Smoke Ventilation (AOV) Certificate';
  var coName = co.name || 'Your contractor';

  return '<!DOCTYPE html><html><head><meta charset="utf-8"></head>'
    + '<body style="margin:0;padding:0;background:' + C.label + ';font-family:Arial,Helvetica,sans-serif">'
    + '<table width="100%" cellpadding="0" cellspacing="0" style="background:' + C.label + '"><tr><td align="center" style="padding:28px 16px">'
    + '<table width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:' + C.paper + ';border-radius:6px;overflow:hidden;border:1px solid ' + C.rule + ';box-shadow:0 4px 24px rgba(13,37,64,.12)">'

    + '<tr><td height="6" style="background:linear-gradient(90deg,' + C.dark + ',' + C.mid + ' 60%,' + C.accent + ');font-size:0;line-height:0">&nbsp;</td></tr>'

    + '<tr><td style="background:' + C.paper + ';padding:20px 28px 0">'
    + '<table width="100%" cellpadding="0" cellspacing="0"><tr>'
    + '<td style="vertical-align:top"><div style="font-size:19px;font-weight:900;color:' + C.dark + ';letter-spacing:-.02em;line-height:1.1">' + e(coName) + '</div>'
    + '<div style="font-size:10px;color:' + C.muted + ';margin-top:3px">' + contactLine + '</div></td>'
    + '<td style="text-align:right;vertical-align:middle"><div style="font-size:9px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;color:' + C.accentText + '">' + e(rec.certType || 'AOV') + '</div></td>'
    + '</tr></table>'
    + '<div style="height:8px;border-bottom:1.5px solid ' + C.rule + ';margin:10px 0 0"></div>'
    + '</td></tr>'

    + '<tr><td style="background:' + C.paper + ';padding:14px 28px 0">'
    + '<div style="font-size:9px;font-weight:700;letter-spacing:.18em;text-transform:uppercase;color:' + C.accentText + ';margin-bottom:4px">Smoke Ventilation</div>'
    + '<div style="font-size:24px;font-weight:700;color:' + C.mid + ';line-height:1.2;font-family:Georgia,serif">' + e(title) + '</div>'
    + '</td></tr>'

    + '<tr><td style="background:linear-gradient(90deg,' + C.dark + ',' + C.mid + ');border-top:1px solid ' + C.accent + ';padding:10px 28px">'
    + '<table width="100%" cellpadding="0" cellspacing="0"><tr>'
    + '<td><div style="font-size:10px;color:rgba(255,255,255,.7);letter-spacing:.08em;text-transform:uppercase;margin-bottom:2px">Certificate Reference</div>'
    + '<div style="font-family:monospace;font-size:17px;font-weight:700;color:' + C.pale + ';letter-spacing:.06em">' + e(rec.ref || '—') + '</div></td>'
    + '<td style="text-align:right;vertical-align:bottom"><div style="font-size:11px;color:rgba(255,255,255,.75)">' + e(rec.testDate || '') + '</div></td>'
    + '</tr></table>'
    + '</td></tr>'

    + '<tr><td style="padding:24px 28px">'
    + '<p style="margin:0 0 16px;font-size:15px;color:#182420">Dear ' + e(rec.clientName || 'Client') + ',</p>'
    + '<p style="margin:0 0 22px;font-size:13px;color:' + C.body + ';line-height:1.7">Please find attached your ' + e(title) + ' for the premises listed below. Please keep this document with the smoke ventilation system logbook and for your compliance records.</p>'

    + '<table width="100%" cellpadding="0" cellspacing="0" style="border:1px solid ' + C.rule + ';border-radius:5px;overflow:hidden;margin:0 0 24px;border-collapse:collapse">'
    + '<tr>' + lbl('Premises') + val(addrHtml || '—') + '</tr>'
    + '<tr>' + lbl(firstSvc ? 'Date' : 'Visit Date') + val(e(rec.testDate || '—')) + '</tr>'
    + '<tr>' + lbl('Result')
    + (good
      ? '<td style="padding:9px 16px;font-size:13px;font-weight:700;color:#15803d;border-bottom:1px solid ' + C.rule + ';vertical-align:top;background:linear-gradient(90deg,rgba(21,128,61,.06),transparent)">&#10003;&ensp;' + e(oc) + '</td>'
      : '<td style="padding:9px 16px;font-size:13px;font-weight:700;color:' + (warn ? '#a16207' : '#991b1b') + ';border-bottom:1px solid ' + C.rule + ';vertical-align:top">&#9888;&ensp;' + e(rec.outcome || 'SEE REPORT') + '</td>')
    + '</tr>'
    + (rec.nextServiceDate
      ? '<tr><td style="padding:9px 16px;background:' + C.label + ';font-size:10px;font-weight:700;color:' + C.dark + ';width:36%;text-transform:uppercase;letter-spacing:.5px;vertical-align:top">' + nextWord + '</td>'
        + '<td style="padding:9px 16px;font-size:13px;font-weight:700;color:#182420;vertical-align:top">' + e(rec.nextServiceDate) + '</td></tr>'
      : '')
    + '</table>'

    + (good ? '' : '<p style="margin:0 0 22px;font-size:13px;color:#7a1010;line-height:1.7"><strong>Please read the Defects pages of the certificate.</strong> They list what needs attention and by when.</p>')

    + calBtn

    + '<p style="margin:0;font-size:12px;color:#8b968f;line-height:1.7">If you have any queries regarding this certificate, please do not hesitate to contact us.</p>'
    + '</td></tr>'

    + '<tr><td style="background:' + C.label + ';border-top:2px solid ' + C.accent + ';padding:14px 28px;text-align:center">'
    + '<div style="font-size:12px;font-weight:700;color:' + C.dark + '">' + e(coName) + '</div>'
    + (contactLine ? '<div style="font-size:11px;color:' + C.muted + ';margin-top:3px">' + contactLine + '</div>' : '')
    + '</td></tr>'

    + '<tr><td height="5" style="background:linear-gradient(90deg,' + C.dark + ',' + C.mid + ' 60%,' + C.accent + ');font-size:0;line-height:0">&nbsp;</td></tr>'

    + '</table>'
    + '</td></tr></table>'
    + '</body></html>';
}
