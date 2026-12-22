// ============================================================
//  paginate.js — keeps certificate pages strictly A4 (794 × 1123 px at 96 dpi).
//  Used by the Fire Alarm and EL certificates, which share the same page parts:
//  .ch-cont (continuation header), .cb (body) and .cert-footer.
//  Whatever would not fit moves onto a new page: long tables are split between
//  rows with their header repeated, and headings stay with what follows them.
// ============================================================
const PAGE_H = 1123;
const SAFE = 4;                  // px kept clear above the footer
const WHOLE_TABLE_H = 260;       // shorter tables move to the next page instead of being split
const SQUEEZE_UP_TO = 90;        // only this far over: close up the spacing instead of adding a nearly empty page

const wait = ms => new Promise(r => setTimeout(r, ms));
const marginBelow = el => parseFloat(el.ownerDocument.defaultView.getComputedStyle(el).marginBottom) || 0;
// Where an element ends on its page, including the space below it
const endOn = (el, pageTop) => el.getBoundingClientRect().bottom + marginBelow(el) - pageTop;

// Heights are only right once the document's styles, fonts and images have arrived
export async function paginateWhenReady(doc) {
  if (!doc || !doc.body) return;
  const run = doc.paginateRun = (doc.paginateRun || 0) + 1;   // the live preview rewrites the same document
  try {
    if (doc.readyState !== 'complete') await Promise.race([new Promise(r => doc.defaultView.addEventListener('load', r, { once: true })), wait(4000)]);
    doc.body.getBoundingClientRect();   // lays the pages out, so the fonts they use start loading
    if (doc.fonts) await Promise.race([doc.fonts.ready, wait(3000)]);
    await Promise.race([Promise.all(Array.from(doc.images).map(img => img.complete ? null : new Promise(r => { img.onload = img.onerror = r; }))), wait(3000)]);
  } catch (e) {}
  if (doc.paginateRun === run && doc.body) paginate(doc);
}

// Safe to run again: a page that already fits is left alone
export function paginate(doc) {
  try {
    for (let i = 0; i < 80; i++) {
      const page = doc.querySelectorAll('.cert-page')[i];
      if (!page) break;
      splitPage(doc, page);
    }
    const pages = doc.querySelectorAll('.cert-page');
    pages.forEach((p, i) => {
      p.style.height = p.style.minHeight = PAGE_H + 'px';
      p.style.overflow = 'hidden';
      p.style.position = 'relative';
      const foot = p.querySelector(':scope > .cert-footer');
      if (foot) Object.assign(foot.style, { position: 'absolute', left: '0', right: '0', bottom: '0', marginTop: '0' });
      p.querySelectorAll('.cert-footer, .ch-cont').forEach(part => {
        const walk = doc.createTreeWalker(part, 4 /* text nodes */);
        for (let n; (n = walk.nextNode());) n.nodeValue = n.nodeValue.replace(/Page \d+ of \d+/g, 'Page ' + (i + 1) + ' of ' + pages.length);
      });
    });
    if (!doc.getElementById('paginate-css')) {
      const css = doc.createElement('style');
      css.id = 'paginate-css';
      css.textContent = '.cert-page::after{display:none!important}';
      doc.head.appendChild(css);
    }
  } catch (e) {
    console.warn('Certificate paging failed:', e);
  }
}

function splitPage(doc, page) {
  const footer = page.querySelector(':scope > .cert-footer');
  const footH = footer ? footer.getBoundingClientRect().height : 0;
  const limit = PAGE_H - footH - SAFE;
  const blocks = Array.from(page.children).filter(el => el !== footer && !/^(SCRIPT|STYLE)$/.test(el.tagName));
  let spill = spills(page, blocks, limit);
  const worst = Math.max(0, ...spill);
  if (worst && worst <= SQUEEZE_UP_TO) { closeUp(page); spill = spills(page, blocks, limit); }
  const i = spill.findIndex(px => px > 0);
  if (i < 0) return;
  const top = page.getBoundingClientRect().top;

  const next = continuationPage(doc, page);
  page.after(next);
  const target = next.querySelector(':scope > .cb');
  const room = PAGE_H - next.querySelector(':scope > .ch-cont').getBoundingClientRect().height - footH - 44;
  const el = blocks[i];
  if (el.classList.contains('cb')) {
    const pad = parseFloat(doc.defaultView.getComputedStyle(el).paddingBottom) || 0;
    const rest = splitChildren(doc, page, el, limit - pad, room);
    if (rest) Array.from(rest.children).forEach(c => target.appendChild(c));
  } else {
    blocks.slice(i).forEach(b => {
      if (b.classList.contains('cb')) Array.from(b.children).forEach(c => target.appendChild(c));
      else target.appendChild(b);
    });
  }
  if (!target.children.length) next.remove();
}

// How far each block's content runs past the space available on the page
function spills(page, blocks, limit) {
  const top = page.getBoundingClientRect().top;
  return blocks.map(el => {
    if (!el.classList.contains('cb')) return endOn(el, top) - limit;
    // the body stretches to fill the page, so measure what is inside it
    const pad = parseFloat(page.ownerDocument.defaultView.getComputedStyle(el).paddingBottom) || 0;
    return Math.max(0, ...Array.from(el.children).map(c => endOn(c, top) - (limit - pad)));
  });
}

function closeUp(page) {
  const view = page.ownerDocument.defaultView;
  page.querySelectorAll(':scope > .cb, :scope > .cb *').forEach(el => {
    const cs = view.getComputedStyle(el);
    for (const side of ['paddingTop', 'paddingBottom', 'marginTop', 'marginBottom']) {
      const px = parseFloat(cs[side]);
      if (px > 3) el.style[side] = Math.round(px * 0.6) + 'px';
    }
  });
}

function continuationPage(doc, page) {
  const next = page.cloneNode(false);
  const own = page.querySelector(':scope > .ch-cont');
  const template = own || doc.querySelector('.cert-page > .ch-cont');
  let head;
  if (template) head = template.cloneNode(true);
  else { head = doc.createElement('div'); head.className = 'ch-cont'; head.innerHTML = '<div class="ch-cont-title"></div>'; }
  const title = head.querySelector('.ch-cont-title');
  if (title) title.textContent = (own ? (own.querySelector('.ch-cont-title') || own).textContent.replace(/ \(continued\)$/, '') : 'Certificate Details') + ' (continued)';
  const body = doc.createElement('div');
  body.className = 'cb';
  next.append(head, body);
  const footer = page.querySelector(':scope > .cert-footer');
  if (footer) next.append(footer.cloneNode(true));
  return next;
}

const isHeading = el => !!el && (el.classList.contains('sec-head') || el.classList.contains('purp-label') || el.classList.contains('ob-lbl') ||
  (el.tagName !== 'TABLE' && !!el.previousElementSibling && el.previousElementSibling.classList.contains('sec-head') && el.getBoundingClientRect().height < 60));

// Keeps in `box` what ends above `limit`; returns a copy of `box` holding the rest
function splitChildren(doc, page, box, limit, room) {
  const kids = Array.from(box.children);
  const top = page.getBoundingClientRect().top;
  let i = kids.findIndex(el => endOn(el, top) > limit);
  if (i < 0) return null;
  while (i > 0 && kids[i - 1].offsetTop === kids[i].offsetTop) i--;   // keep a grid row together
  const tail = splitElement(doc, page, kids[i], limit, room);
  const rest = box.cloneNode(false);
  (tail ? [tail, ...kids.slice(i + 1)] : kids.slice(i)).forEach(n => rest.appendChild(n));
  while (!tail && isHeading(box.lastElementChild)) rest.insertBefore(box.lastElementChild, rest.firstChild);
  return rest;
}

// The part of one element that belongs on the next page, or null to move it whole
function splitElement(doc, page, el, limit, room) {
  const h = el.getBoundingClientRect().height;
  if (el.tagName === 'TABLE') {
    const rest = h > WHOLE_TABLE_H ? splitTable(doc, page, el, limit - marginBelow(el)) : null;
    if (!rest && h > room) el.style.zoom = (room / h).toFixed(3);
    return rest;
  }
  // the headings above it move with it, so they have to fit on the new page too (else the same block moves on page after page)
  let carried = 0;
  for (let s = el.previousElementSibling; s && isHeading(s); s = s.previousElementSibling) carried += s.getBoundingClientRect().height + marginBelow(s);
  if (h + carried <= room) return null;
  if (!el.childElementCount) return splitText(page, el, limit);
  const cs = doc.defaultView.getComputedStyle(el);
  if (cs.display === 'block' || cs.flexDirection === 'column' || el.classList.contains('fg')) return splitChildren(doc, page, el, limit, room);
  el.style.zoom = (room / h).toFixed(3);   // a side-by-side block taller than a page: shrink it to fit
  return null;
}

function splitTable(doc, page, table, limit) {
  const top = page.getBoundingClientRect().top;
  // the column titles: a <thead>, or else a first row made only of <th> cells
  const first = table.rows[0];
  const titles = table.tHead ? Array.from(table.tHead.rows) : (first && Array.from(first.cells).every(c => c.tagName === 'TH') ? [first] : []);
  const rows = Array.from(table.rows).filter(r => !titles.includes(r));
  let k = rows.findIndex(r => r.getBoundingClientRect().bottom - top > limit);
  if (k < 0) return null;
  const isGroup = r => r.cells.length === 1 && r.cells[0].colSpan > 1;
  while (k > 0 && isGroup(rows[k - 1])) k--;   // never leave a group heading at the foot of a page
  if (k > 2 && rows[k].classList.contains('total-row')) k--;   // nor carry a total over on its own
  if (k < 2) return null;
  const rest = table.cloneNode(false);
  if (table.tHead) rest.appendChild(table.tHead.cloneNode(true));
  const body = doc.createElement('tbody');
  if (!table.tHead) titles.forEach(r => body.appendChild(r.cloneNode(true)));
  if (!isGroup(rows[k])) {
    // repeat the group heading the remaining rows belong to
    for (let j = k - 1; j >= 0; j--) if (isGroup(rows[j])) {
      const g = rows[j].cloneNode(true);
      g.cells[0].textContent += ' (continued)';
      body.appendChild(g);
      break;
    }
  }
  rows.slice(k).forEach(r => body.appendChild(r));
  rest.appendChild(body);
  return rest;
}

function splitText(page, el, limit) {
  const full = el.textContent;
  const words = full.split(/(\s+)/);
  const top = page.getBoundingClientRect().top;
  let lo = 0, hi = words.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    el.textContent = words.slice(0, mid).join('');
    if (el.getBoundingClientRect().bottom - top > limit) hi = mid - 1; else lo = mid;
  }
  if (lo < 20) { el.textContent = full; return null; }
  el.textContent = words.slice(0, lo).join('');
  const rest = el.cloneNode(false);
  rest.textContent = words.slice(lo).join('');
  return rest;
}
