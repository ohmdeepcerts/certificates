// ============================================================
//  plan/draw-canvas.js: draws a scene (scene.js) on a canvas, for the picture printed on the certificate page.
//  Real text is not drawn: it is handed back so the page can lay it as text (sharp, searchable, in Inter).
// ============================================================

function roundRect(ctx, x, y, w, h, r) {
  r = Math.min(r || 0, w / 2, h / 2);
  ctx.beginPath();
  if (!r) { ctx.rect(x, y, w, h); return; }
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

function tile(kind, color, pxMm) {
  const s = Math.round(2.6 * pxMm), t = document.createElement('canvas');
  t.width = t.height = s;
  const g = t.getContext('2d');
  g.strokeStyle = color; g.fillStyle = color; g.lineWidth = Math.max(1, 0.22 * pxMm);
  if (kind === 'diag') { g.beginPath(); g.moveTo(-1, s + 1); g.lineTo(s + 1, -1); g.moveTo(-1, 1); g.lineTo(1, -1); g.moveTo(s - 1, s + 1); g.lineTo(s + 1, s - 1); g.stroke(); }
  else if (kind === 'dots') { g.beginPath(); g.arc(s / 2, s / 2, 0.32 * pxMm, 0, 7); g.fill(); }
  else { g.beginPath(); g.moveTo(0, s / 2); g.lineTo(s, s / 2); g.moveTo(s / 2, 0); g.lineTo(s / 2, s); g.stroke(); }
  return t;
}

// Draws the shapes with 1 mm = pxMm pixels. Returns the real text, still in millimetres.
export function drawScene(ctx, items, pxMm) {
  const texts = [];
  const pat = {};
  const setDash = d => ctx.setLineDash(d && d.length ? d.map(v => v * pxMm) : []);
  const paint = it => {
    if (it.pattern) {
      const key = it.pattern.kind + it.pattern.color;
      pat[key] = pat[key] || ctx.createPattern(tile(it.pattern.kind, it.pattern.color, pxMm), 'repeat');
      ctx.fillStyle = pat[key];
      ctx.save(); if (it.opacity != null) ctx.globalAlpha = it.opacity; ctx.fill(); ctx.restore();
    } else if (it.fill && it.fill !== 'none') {
      ctx.fillStyle = it.fill;
      ctx.save(); if (it.opacity != null) ctx.globalAlpha = it.opacity; ctx.fill(); ctx.restore();
    }
    if (it.stroke && it.sw !== 0) {
      ctx.strokeStyle = it.stroke; ctx.lineWidth = (it.sw || 0.3) * pxMm; ctx.lineJoin = it.join || 'round'; ctx.lineCap = it.cap || 'round'; setDash(it.dash);
      ctx.stroke(); setDash(null);
    }
  };
  ctx.save();
  items.forEach(it => {
    switch (it.k) {
      case 'img': {
        ctx.save();
        if (it.alpha != null) ctx.globalAlpha = it.alpha;
        ctx.imageSmoothingQuality = 'high';
        ctx.translate(it.tx * pxMm, it.ty * pxMm); ctx.rotate(it.rot); ctx.scale(it.s, it.s);
        ctx.drawImage(it.src, 0, 0, it.w * pxMm, it.h * pxMm);
        ctx.restore();
        break;
      }
      case 'rect': roundRect(ctx, it.x * pxMm, it.y * pxMm, it.w * pxMm, it.h * pxMm, (it.rr || 0) * pxMm); paint(it); break;
      case 'circle': ctx.beginPath(); ctx.arc(it.x * pxMm, it.y * pxMm, it.r * pxMm, 0, 7); paint(it); break;
      case 'poly':
        ctx.beginPath(); it.pts.forEach((p, i) => (i ? ctx.lineTo(p[0] * pxMm, p[1] * pxMm) : ctx.moveTo(p[0] * pxMm, p[1] * pxMm)));
        if (it.close) ctx.closePath();
        paint(it); break;
      case 'arc': ctx.beginPath(); ctx.arc(it.x * pxMm, it.y * pxMm, it.r * pxMm, it.a0, it.a1); paint({ ...it, fill: 'none' }); break;
      case 'glyph':
        ctx.fillStyle = it.fill; ctx.font = `${it.weight || 700} ${it.size * pxMm}px Inter, "Helvetica Neue", Arial, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
        ctx.fillText(it.s, it.x * pxMm, (it.y + it.size * 0.36) * pxMm); break;
      case 'text': texts.push(it); break;
      case 'clip': ctx.save(); ctx.beginPath(); it.pts.forEach((p, i) => (i ? ctx.lineTo(p[0] * pxMm, p[1] * pxMm) : ctx.moveTo(p[0] * pxMm, p[1] * pxMm))); ctx.closePath(); ctx.clip(); break;
      case 'unclip': ctx.restore(); break;
    }
  });
  ctx.restore();
  return texts;
}

// A white picture of the scene, w x h millimetres, at dpi dots per inch
export function sceneToCanvas(scene, { dpi = 288, background = '#fff' } = {}) {
  const pxMm = dpi / 25.4, W = Math.round(scene.w * pxMm), H = Math.round(scene.h * pxMm);
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d');
  ctx.fillStyle = background; ctx.fillRect(0, 0, W, H);
  const texts = drawScene(ctx, scene.items, pxMm);
  return { canvas: cv, texts, pxMm };
}
