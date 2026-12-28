// ============================================================
//  plan/pdfjoin.js: puts the pages of one or more small PDFs on the end of a certificate's PDF.
//
//  Why: the PDF engine lays a whole document out as one long column and cuts it into pages. When the pages are not all
//  exactly the height it expects (a certificate's pages and landscape plan sheets mixed), it loses a pixel or so on every page
//  and the words of the later pages slip down. A plan sheet made on its own is always exact, so each plan sheet is made as a
//  one-page PDF and joined here. The certificate's own pages are made first, by the same steps as for a certificate with no
//  plans, and are not touched.
//
//  It reads only what the engine writes (a plain cross-reference table, no packed objects, plain /Length numbers) and
//  gives up with an error for anything else; the caller then makes the picture version of the certificate instead.
// ============================================================

const text = (bytes, from, to) => {
  let s = '';
  for (let i = from; i < to; i += 8192) s += String.fromCharCode.apply(null, bytes.subarray(i, Math.min(to, i + 8192)));
  return s;
};
const bytesOf = s => { const b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i) & 255; return b; };
const fail = why => { throw new Error('PDF join: ' + why); };

// Applies fn to every "N G R" reference that is not inside a (string) or <hex string>
function mapRefs(src, fn) {
  let out = '', i = 0, from = 0;
  const flush = to => { out += src.slice(from, to).replace(/(\d+) (\d+) R(?![A-Za-z0-9])/g, (m, n, g) => fn(+n, +g)); };
  while (i < src.length) {
    const c = src[i];
    if (c === '(') {
      flush(i);
      let depth = 1, j = i + 1;
      while (j < src.length && depth) { const d = src[j]; if (d === '\\') j++; else if (d === '(') depth++; else if (d === ')') depth--; j++; }
      out += src.slice(i, j); i = from = j;
    } else if (c === '<' && src[i + 1] === '<') i += 2;
    else if (c === '<') {
      flush(i);
      const j = src.indexOf('>', i) + 1 || src.length;
      out += src.slice(i, j); i = from = j;
    } else i++;
  }
  flush(src.length);
  return out;
}
const refsIn = src => { const found = []; mapRefs(src, (n, g) => { found.push(n); return n + ' ' + g + ' R'; }); return found; };

// The file as { objects: Map(id -> { head, data, tail }), trailer, size }: head is the object's text up to its stream (or all of it),
// data the stream's bytes (null when there is none) and tail what follows them.
function read(bytes) {
  const tail = text(bytes, Math.max(0, bytes.length - 80), bytes.length);
  const sx = /startxref\s+(\d+)\s+%%EOF\s*$/.exec(tail);
  if (!sx) fail('no startxref');
  const at = +sx[1];
  if (text(bytes, at, at + 4) !== 'xref') fail('the cross-reference is not a plain table');
  const end = bytes.length;
  const body = text(bytes, at, Math.min(end, at + 40 + 20 * 100000));
  const lines = body.split('\n');
  let li = 1;
  const offsets = new Map();
  while (li < lines.length && !lines[li].startsWith('trailer')) {
    const m = /^(\d+) (\d+)$/.exec(lines[li++]);
    if (!m) fail('cross-reference section');
    for (let k = 0, first = +m[1]; k < +m[2]; k++, li++) {
      const e = /^(\d{10}) (\d{5}) ([nf])/.exec(lines[li] || '');
      if (!e) fail('cross-reference entry');
      if (e[3] === 'n') offsets.set(first + k, +e[1]);
    }
  }
  const trailer = lines.slice(li + 1).join('\n').replace(/\s*startxref[\s\S]*$/, '').trim();
  if (/\/Prev|\/XRefStm|\/Encrypt/.test(trailer)) fail('an updated or protected file');
  const size = +(/\/Size\s+(\d+)/.exec(trailer) || fail('no /Size'))[1];
  const order = [...offsets.entries()].sort((a, b) => a[1] - b[1]);
  const objects = new Map();
  order.forEach(([id, start], k) => {
    const stop = k + 1 < order.length ? order[k + 1][1] : at;
    const probe = text(bytes, start, Math.min(stop, start + 65536));
    const open = new RegExp('^' + id + ' 0 obj\\s*').exec(probe);
    if (!open) fail('object ' + id + ' is not where the table says');
    // the dictionary or array that starts the object, then (maybe) a stream
    let depth = 0, i = open[0].length, str = 0;
    for (; i < probe.length; i++) {
      const c = probe[i];
      if (str) { if (c === '\\') i++; else if (c === '(') str++; else if (c === ')') str--; continue; }
      if (c === '(') str = 1;
      else if (c === '<' && probe[i + 1] === '<') { depth++; i++; }
      else if (c === '>' && probe[i + 1] === '>') { depth--; i++; if (!depth) { i++; break; } }
      else if (c === '[' && !depth) { /* an array object: runs to endobj */ i = probe.length; break; }
    }
    const rest = /^\s*stream\r?\n/.exec(probe.slice(i));
    if (depth || !rest) {
      objects.set(id, { head: text(bytes, start, stop), data: null, tail: '' });
      return;
    }
    const length = /\/Length\s+(\d+)(?!\s+\d+\s+R)/.exec(probe.slice(0, i));
    if (!length) fail('object ' + id + ' has no plain /Length');
    const dataFrom = start + i + rest[0].length, dataTo = dataFrom + +length[1];
    if (text(bytes, dataTo, Math.min(stop, dataTo + 24)).replace(/^\s+/, '').indexOf('endstream') !== 0) fail('object ' + id + ' stream does not end where /Length says');
    objects.set(id, { head: text(bytes, start, dataFrom), data: bytes.subarray(dataFrom, dataTo), tail: text(bytes, dataTo, stop) });
  });
  return { objects, trailer, size };
}

const dictOf = obj => obj.head.replace(/^\d+ 0 obj\s*/, '');
const catalogOf = pdf => { const root = /\/Root\s+(\d+) 0 R/.exec(pdf.trailer); return root ? +root[1] : fail('no /Root'); };
const pagesNodeOf = pdf => {
  const cat = pdf.objects.get(catalogOf(pdf));
  const p = cat && /\/Pages\s+(\d+) 0 R/.exec(dictOf(cat));
  return p ? +p[1] : fail('no page tree');
};
function pageIds(pdf) {
  const node = pdf.objects.get(pagesNodeOf(pdf));
  const kids = /\/Kids\s*\[([^\]]*)\]/.exec(dictOf(node));
  if (!kids) fail('no /Kids');
  const ids = [...kids[1].matchAll(/(\d+) 0 R/g)].map(m => +m[1]);
  ids.forEach(id => { const o = pdf.objects.get(id); if (!o || !/\/Type\s*\/Page(?![A-Za-z])/.test(dictOf(o))) fail('the page tree is not flat'); });
  return ids;
}

// bytes of a certificate PDF + an array of bytes of one-or-more-page PDFs -> the bytes of one PDF with their pages after its own
export function appendPdfPages(mainBytes, extras) {
  const main = read(mainBytes);
  const mainPages = pagesNodeOf(main), kidsMain = pageIds(main);
  const out = new Map(main.objects);   // id -> { head, data, tail }
  let next = main.size, added = 0;
  const newKids = [];
  extras.forEach(bytes => {
    const extra = read(bytes);
    const pagesNode = pagesNodeOf(extra), pages = pageIds(extra);
    // the pages and everything they use (not the other file's catalog, page tree, details and colour profile)
    const keep = new Set(), todo = [...pages];
    while (todo.length) {
      const id = todo.pop();
      if (keep.has(id)) continue;
      const obj = extra.objects.get(id) || fail('a missing object ' + id);
      keep.add(id);
      refsIn(dictOf(obj)).forEach(r => { if (r !== pagesNode) todo.push(r); });
    }
    const renamed = new Map([...keep].sort((a, b) => a - b).map(id => [id, next++]));
    const swap = (n, g) => n === pagesNode ? mainPages + ' 0 R' : renamed.has(n) ? renamed.get(n) + ' ' + g + ' R' : fail('a reference to ' + n + ' that was left out');
    renamed.forEach((to, id) => {
      const o = extra.objects.get(id);
      out.set(to, { head: mapRefs(o.head.replace(/^\d+ 0 obj/, to + ' 0 obj'), swap), data: o.data, tail: o.tail });
    });
    pages.forEach(id => newKids.push(renamed.get(id)));
    added += pages.length;
  });
  // the certificate's page list gets the new pages
  const node = out.get(mainPages);
  node.head = node.head
    .replace(/(\/Kids\s*\[)([^\]]*)\]/, (m, a, list) => a + list.trimEnd() + ' ' + newKids.map(id => id + ' 0 R').join(' ') + ' ]')
    .replace(/\/Count\s+(\d+)/, (m, n) => '/Count ' + (+n + added));
  if (kidsMain.length + added !== +(/\/Count\s+(\d+)/.exec(node.head) || [])[1]) fail('page count');

  // write it all out again, in the same order the certificate's file had them, with a new table
  const chunks = [];
  let pos = 0;
  const push = b => { chunks.push(b); pos += b.length; };
  // the first line(s) of the file: everything before the first object
  const first = text(mainBytes, 0, Math.min(mainBytes.length, 64));
  const hdr = /^%PDF-[\d.]+\r?\n(?:%[^\r\n]*\r?\n)?/.exec(first);
  if (!hdr) fail('the file does not start as expected');
  push(mainBytes.subarray(0, hdr[0].length));
  const ids = [...out.keys()];
  const mainOrder = [...main.objects.keys()];   // keeps the engine's own order for its objects
  const sequence = mainOrder.concat(ids.filter(id => !main.objects.has(id)).sort((a, b) => a - b));
  const where = new Map();
  sequence.forEach(id => {
    const o = out.get(id);
    where.set(id, pos);
    push(bytesOf(o.head));
    if (o.data) { push(o.data); push(bytesOf(o.tail)); }
  });
  const size = next;
  const table = ['xref', '0 ' + size, '0000000000 65535 f '];
  for (let id = 1; id < size; id++) table.push(where.has(id) ? String(where.get(id)).padStart(10, '0') + ' 00000 n ' : '0000000000 65535 f ');
  const xrefAt = pos;
  push(bytesOf(table.join('\n') + '\ntrailer\n' + main.trailer.replace(/\/Size\s+\d+/, '/Size ' + size) + '\nstartxref\n' + xrefAt + '\n%%EOF\n'));
  const all = new Uint8Array(pos);
  let at = 0;
  chunks.forEach(c => { all.set(c, at); at += c.length; });
  return all;
}
