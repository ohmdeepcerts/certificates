// A signature pad for the Fire Alarm wizard.
// A box on the screen that takes a finger, a pen or the mouse, and gives back a small see-through picture of just the signature
// (trimmed to the ink, never bigger than 420 x 130, usually a few kilobytes). It knows nothing about certificates or the database:
// the wizard keeps the picture in the certificate and the PDF prints it.
//
//   var pad = createPad(canvasElement, { onChange: function (picture) { ... } });
//   pad.load(dataUrl)   draws a picture that was signed earlier (it can be undone and signed over)
//   pad.undo()  pad.clear()  pad.picture()  pad.hasInk()
//
// onChange is called when a stroke ends and after undo or clear. picture is a PNG data URL, or '' when nothing is drawn.

var W = 900, H = 360;                 // the drawing area in its own units. The box on the screen is 5:2 and scales this to fit.
var INK = '#13265a';                  // dark blue, like a pen
var LINE = 6.5;                       // pen width in drawing units (about 3 px on a computer, 2 px on a phone)
var OUT_MAX_W = 420, OUT_MAX_H = 130, OUT_PAD = 6;   // size limits of the picture given back, and a little space round the ink

export var PAD_RATIO = W + ':' + H;

export function createPad(canvas, opts) {
  opts = opts || {};
  canvas.width = W; canvas.height = H;
  canvas.style.touchAction = 'none';   // so drawing with a finger does not scroll the page
  var ctx = canvas.getContext('2d');
  var strokes = [];       // finished strokes, each a list of { x, y }
  var cur = null;         // the stroke being drawn now
  var base = null;        // a picture put there by load(): drawn first, under the strokes
  var activeId = null;
  var dead = false;

  function pos(e) {
    var r = canvas.getBoundingClientRect();
    var w = r.width || W, h = r.height || H;
    return { x: (e.clientX - r.left) * (W / w), y: (e.clientY - r.top) * (H / h) };
  }
  function pen() { ctx.strokeStyle = INK; ctx.fillStyle = INK; ctx.lineWidth = LINE; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; }
  function drawStroke(pts) {
    if (!pts || !pts.length) return;
    pen();
    if (pts.length === 1) { ctx.beginPath(); ctx.arc(pts[0].x, pts[0].y, LINE / 2, 0, Math.PI * 2); ctx.fill(); return; }
    ctx.beginPath(); ctx.moveTo(pts[0].x, pts[0].y);
    for (var i = 1; i < pts.length - 1; i++) {
      ctx.quadraticCurveTo(pts[i].x, pts[i].y, (pts[i].x + pts[i + 1].x) / 2, (pts[i].y + pts[i + 1].y) / 2);   // smooth the corners
    }
    var last = pts[pts.length - 1]; ctx.lineTo(last.x, last.y);
    ctx.stroke();
  }
  function redraw() {
    ctx.clearRect(0, 0, W, H);
    if (base) ctx.drawImage(base.img, base.x, base.y, base.w, base.h);
    strokes.forEach(drawStroke);
    if (cur) drawStroke(cur);
  }

  // The smallest rectangle that holds any ink, found by looking at the pixels
  function inkBox() {
    var d;
    try { d = ctx.getImageData(0, 0, W, H).data; } catch (e) { return null; }
    var x0 = W, y0 = H, x1 = -1, y1 = -1;
    for (var y = 0; y < H; y++) {
      for (var x = 0; x < W; x++) {
        if (d[(y * W + x) * 4 + 3] > 24) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
      }
    }
    return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
  }
  function hasInk() { return strokes.length > 0 || !!base; }
  function picture() {
    if (!hasInk()) return '';
    var b = inkBox(); if (!b) return '';
    var s = Math.min(1, OUT_MAX_W / b.w, OUT_MAX_H / b.h);
    var ow = Math.max(1, Math.round(b.w * s)), oh = Math.max(1, Math.round(b.h * s));
    var out = document.createElement('canvas');
    out.width = ow + OUT_PAD * 2; out.height = oh + OUT_PAD * 2;
    var o = out.getContext('2d');
    o.imageSmoothingEnabled = true; o.imageSmoothingQuality = 'high';
    o.drawImage(canvas, b.x, b.y, b.w, b.h, OUT_PAD, OUT_PAD, ow, oh);
    return out.toDataURL('image/png');
  }
  function changed() { if (!dead && opts.onChange) opts.onChange(picture()); }

  function down(e) {
    if (dead) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (e.preventDefault) e.preventDefault();
    activeId = e.pointerId === undefined ? 'x' : e.pointerId;
    try { if (e.pointerId !== undefined) canvas.setPointerCapture(e.pointerId); } catch (x) {}
    cur = [pos(e)];
    redraw();
  }
  function move(e) {
    if (!cur) return;
    if (e.pointerId !== undefined && e.pointerId !== activeId) return;
    if (e.preventDefault) e.preventDefault();
    var list = (e.getCoalescedEvents && e.getCoalescedEvents()) || [];
    if (!list.length) list = [e];
    list.forEach(function (ev) { cur.push(pos(ev)); });
    redraw();
  }
  function up(e) {
    if (!cur) return;
    if (e && e.pointerId !== undefined && e.pointerId !== activeId) return;
    if (e && e.preventDefault) e.preventDefault();
    strokes.push(cur); cur = null; activeId = null;
    redraw(); changed();
  }
  function cancel() { if (cur) { cur = null; activeId = null; redraw(); } }

  if (window.PointerEvent) {
    canvas.addEventListener('pointerdown', down);
    canvas.addEventListener('pointermove', move);
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', cancel);
  } else {   // an old browser with no pointer events: mouse and touch
    var mouseOn = false;
    canvas.addEventListener('mousedown', function (e) { mouseOn = true; down(e); });
    canvas.addEventListener('mousemove', function (e) { if (mouseOn) move(e); });
    window.addEventListener('mouseup', function (e) { if (mouseOn) { mouseOn = false; up(e); } });
    var t0 = function (e) { return e.touches && e.touches[0] ? { clientX: e.touches[0].clientX, clientY: e.touches[0].clientY, preventDefault: function () { e.preventDefault(); } } : null; };
    canvas.addEventListener('touchstart', function (e) { var t = t0(e); if (t) down(t); }, { passive: false });
    canvas.addEventListener('touchmove', function (e) { var t = t0(e); if (t) move(t); }, { passive: false });
    canvas.addEventListener('touchend', function (e) { e.preventDefault(); up(null); }, { passive: false });
    canvas.addEventListener('touchcancel', cancel);
  }
  canvas.addEventListener('contextmenu', function (e) { e.preventDefault(); });

  return {
    hasInk: hasInk,
    picture: picture,
    undo: function () {
      if (strokes.length) strokes.pop(); else if (base) base = null; else return;
      redraw(); changed();
    },
    clear: function () { strokes = []; base = null; cur = null; redraw(); changed(); },
    // Draws a picture signed earlier, in the middle of the box, so more can be signed over it. Does not call onChange.
    load: function (dataUrl) {
      return new Promise(function (resolve) {
        if (!dataUrl) { resolve(false); return; }
        var img = new Image();
        img.onload = function () {
          if (dead) { resolve(false); return; }
          var s = Math.min((W * 0.86) / img.width, (H * 0.86) / img.height, 2.2);
          var w = img.width * s, h = img.height * s;
          base = { img: img, x: (W - w) / 2, y: (H - h) / 2, w: w, h: h };
          redraw(); resolve(true);
        };
        img.onerror = function () { resolve(false); };
        img.src = dataUrl;
      });
    },
    destroy: function () { dead = true; cur = null; }
  };
}
