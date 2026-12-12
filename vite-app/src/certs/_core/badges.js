// html2canvas 1.4.1 draws inline-block elements badly, so just before a PDF is drawn they are
// made blocks: still sized to their text and aligned as on screen, not stretched across the cell
export function fitBadgesForPdf(doc) {
  const styleOf = el => doc.defaultView.getComputedStyle(el);
  // read every alignment before changing anything
  const badges = Array.from(doc.querySelectorAll('*'))
    .filter(el => styleOf(el).display === 'inline-block')
    .map(el => ({ el, align: styleOf(el.parentElement).textAlign }));
  badges.forEach(({ el, align }) => {
    el.style.display = 'block';
    if (!el.style.width) el.style.width = 'fit-content';   // the unanswered circles keep their own size
    if (align === 'right' || align === 'end' || align === 'center') el.style.marginLeft = 'auto';
    if (align === 'center') el.style.marginRight = 'auto';
  });
}
