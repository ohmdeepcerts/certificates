import { sb } from '../../lib/supabase.js';
import { getSetting } from '../../lib/settings.js';
import { aovRefSettings } from '../../lib/aov-settings.js';

export function _pcScore(pc) {
  let s = 0;
  for (const ch of (pc ?? '').replace(/\s/g, '').toUpperCase()) {
    if (ch >= 'A' && ch <= 'Z') s += ch.charCodeAt(0) - 64;
    else if (ch >= '0' && ch <= '9') s += parseInt(ch);
  }
  return s;
}

export function _extractPC(addr) {
  const m = (addr ?? '').match(/\b([A-Z]{1,2}\d{1,2}[A-Z]?\s*\d[A-Z]{2})\b/i);
  return m ? m[1].replace(/\s/g, '').toUpperCase() : '';
}

export function _refAddrPart(addr) {
  let a = (addr ?? '')
    .replace(/\b[A-Z]{1,2}\d{1,2}[A-Z]?\s*\d[A-Z]{2}\b/gi, '')
    .replace(/,?\s*$/, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
  const tokens = a.split(/[\s,]+/).filter(Boolean);
  if (!tokens.length) return '';
  if (/^\d/.test(tokens[0])) return tokens.slice(0, 3).join(' ');
  const doorIdx = tokens.findIndex(t => /^\d/.test(t));
  if (doorIdx === -1) return tokens.slice(0, 3).join(' ');
  return tokens.slice(0, doorIdx + 3).join(' ');
}

export function _refSettings(type) {
  if (type === 'pat') {
    return {
      prefix: (getSetting('pat_ref_prefix', 'PAT') || 'PAT').toUpperCase(),
      startN: parseInt(getSetting('pat_ref_start', '1')) || 1,
    };
  }
  if (type === 'el') {
    return {
      prefix: (getSetting('el_ref_prefix', 'EL') || 'EL').toUpperCase(),
      startN: parseInt(getSetting('el_ref_start', '1001')) || 1001,
    };
  }
  if (type === 'fire') {
    return {
      prefix: (getSetting('fa_ref_prefix', 'FA') || 'FA').toUpperCase(),
      startN: parseInt(getSetting('fa_ref_start', '1001')) || 1001,
    };
  }
  if (type === 'aov') return aovRefSettings();
  return {
    prefix: (getSetting('gas_ref_prefix', getSetting('ref_prefix', 'OHM')) || 'OHM').toUpperCase(),
    startN: parseInt(getSetting('gas_ref_start', getSetting('ref_start', '210'))) || 210,
  };
}

export function buildCertRef(fullAddress, postcode, type = 'gas') {
  const { prefix, startN } = _refSettings(type);
  const yy = String(new Date().getFullYear()).slice(-2);
  const pc = postcode || _extractPC(fullAddress);
  const score = _pcScore(pc);
  const addrPart = _refAddrPart(fullAddress);
  return `${prefix}${startN}${yy}${score} / ${addrPart}`;
}

export const NO_NUMBER = 'Could not check the next certificate number. Check your signal and try again.';

// The next free number. Throws if the numbers already used cannot be read: a guess would repeat one.
// ownId: the record being numbered, so that retrying its upload gives it the same number again.
export async function buildCertRefSeq(addr, postcode, type = 'gas', ownId = null) {
  const { prefix, startN } = _refSettings(type);
  const yy = String(new Date().getFullYear()).slice(-2);
  const pc = postcode || _extractPC(addr);
  const score = _pcScore(pc);
  const addrPart = _refAddrPart(addr ?? '');
  const table = type === 'pat' ? 'pat_reports' : type === 'el' ? 'el_certs' : type === 'fire' ? 'fire_certs' : type === 'aov' ? 'aov_certs' : 'gas_certs';
  const columns = type === 'el' ? 'id, base:data->>baseRef' : 'id, base:base_ref';

  const rows = [];
  for (let from = 0; ; from += 1000) {   // the server returns at most 1000 rows at a time
    const { data, error } = await sb.from(table).select(columns).order('id').range(from, from + 999);
    if (error) throw error;
    rows.push(...data);
    if (data.length < 1000) break;
  }
  const limit = type === 'el' ? 99999 : 9999;
  const numberOf = r => {
    const n = parseInt((r?.base ?? '').trim().match(/^[A-Za-z]+(\d+)$/)?.[1] ?? 0);
    return n <= limit ? n : 0;
  };
  const others = rows.filter(r => r.id !== ownId).map(numberOf);
  const own = numberOf(rows.find(r => r.id === ownId));
  const nextN = own && !others.includes(own) ? own : Math.max(startN - 1, ...others) + 1;
  return { ref: `${prefix}${nextN}${yy}${score} / ${addrPart}`, baseRef: `${prefix}${nextN}` };
}
