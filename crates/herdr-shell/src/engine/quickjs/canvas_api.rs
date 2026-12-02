//! HERDR: the script half of `crate::canvas`: `Canvas`, its 2D context and the
//! `canvas(surface)` element.
//!
//! The context is JavaScript: every call writes a few numbers into one
//! `Float64Array`, and the whole buffer crosses into Rust once, in a microtask
//! after the script's turn (or at once when the script reads pixels back). A
//! frame of a few hundred draws is one crossing, not a few hundred.

use std::rc::Weak;

use rquickjs::{
    ArrayBuffer, Ctx, Exception, IntoJs, Result as JsResult, TypedArray, Value, function::Func,
};

use super::{ShellRuntime, upgrade};
use crate::spec::{Component, SpecId};

pub(super) fn install(ctx: &Ctx<'_>, runtime: Weak<ShellRuntime>) -> JsResult<()> {
    let globals = ctx.globals();

    let r = runtime.clone();
    globals.set(
        "__canvas_create",
        Func::from(
            move |ctx: Ctx<'_>, width: f64, height: f64, shown: bool| -> JsResult<u32> {
                let size = |v: f64| {
                    if v.is_finite() && v > 0. {
                        v.min(u32::MAX as f64) as u32
                    } else {
                        0
                    }
                };
                upgrade(&r, &ctx)?
                    .canvases()
                    .create(size(width), size(height), shown)
                    .map_err(|e| Exception::throw_range(&ctx, &e))
            },
        ),
    )?;
    let r = runtime.clone();
    globals.set(
        "__canvas_release",
        Func::from(move |ctx: Ctx<'_>, id: u32| -> JsResult<()> {
            upgrade(&r, &ctx)?.canvases().release(id);
            Ok(())
        }),
    )?;
    let r = runtime.clone();
    globals.set(
        "__canvas_flush",
        Func::from(
            move |ctx: Ctx<'_>,
                  ops: TypedArray<'_, f64>,
                  count: usize,
                  strings: Vec<String>|
                  -> JsResult<()> {
                let all: &[f64] = ops.as_ref();
                let ops = &all[..count.min(all.len())];
                upgrade(&r, &ctx)?
                    .canvases()
                    .apply(ops, &strings)
                    .map_err(|e| Exception::throw_type(&ctx, &format!("canvas: {e}")))
            },
        ),
    )?;
    let r = runtime.clone();
    globals.set(
        "__canvas_info",
        Func::from(move |ctx: Ctx<'_>, id: u32| -> JsResult<Vec<f64>> {
            Ok(match upgrade(&r, &ctx)?.canvases().info(id) {
                Some((w, h, scale, visible)) => vec![
                    w as f64,
                    h as f64,
                    scale as f64,
                    if visible { 1. } else { 0. },
                ],
                None => vec![0., 0., 1., 0.],
            })
        }),
    )?;
    let r = runtime.clone();
    globals.set(
        "__canvas_read",
        Func::from(
            move |ctx: Ctx<'_>, id: u32, x: i32, y: i32, w: u32, h: u32| -> JsResult<Pixels> {
                upgrade(&r, &ctx)?
                    .canvases()
                    .read(id, x, y, w, h)
                    .map(Pixels)
                    .map_err(|e| Exception::throw_type(&ctx, &e))
            },
        ),
    )?;
    let r = runtime.clone();
    globals.set(
        "__canvas_write",
        Func::from(
            move |ctx: Ctx<'_>,
                  id: u32,
                  x: i32,
                  y: i32,
                  w: u32,
                  h: u32,
                  data: TypedArray<'_, u8>|
                  -> JsResult<()> {
                upgrade(&r, &ctx)?
                    .canvases()
                    .write(id, x, y, w, h, data.as_ref())
                    .map_err(|e| Exception::throw_type(&ctx, &e))
            },
        ),
    )?;
    let r = runtime.clone();
    globals.set(
        "__canvas_measure",
        Func::from(
            move |ctx: Ctx<'_>, text: String, font: String| -> JsResult<f64> {
                let runtime = upgrade(&r, &ctx)?;
                let store = runtime.canvases().clone();
                // Text is measured by the window's text system, so it agrees with what
                // the shown canvas draws. Outside a host call, an estimate.
                Ok(crate::scope::with_current(|window, cx| {
                    store.measure(&text, &font, window, cx) as f64
                })
                .unwrap_or_else(|| {
                    let size = crate::canvas::FontSpec::parse(&font).map_or(10., |f| f.size as f64);
                    text.chars().count() as f64 * size * 0.6
                }))
            },
        ),
    )?;
    let r = runtime;
    globals.set(
        "__canvas",
        Func::from(move |ctx: Ctx<'_>, id: u32| -> JsResult<SpecId> {
            Ok(upgrade(&r, &ctx)?.push_node(Component::Canvas(id)))
        }),
    )?;

    ctx.eval::<(), _>(CANVAS_PRELUDE)
}

/// RGBA bytes handed to the script as an `ArrayBuffer`, not an array of numbers.
struct Pixels(Vec<u8>);

impl<'js> IntoJs<'js> for Pixels {
    fn into_js(self, ctx: &Ctx<'js>) -> JsResult<Value<'js>> {
        ArrayBuffer::new(ctx.clone(), self.0)?.into_js(ctx)
    }
}

const CANVAS_PRELUDE: &str = r##"
globalThis.__canvas_api = (() => {
  // ── The one buffer every context writes into ─────────────────────────────
  let buf = new Float64Array(4096);
  let n = 0;
  let strings = [];
  let stringAt = new Map();
  let scheduled = false;
  const released = [];
  const room = (k) => {
    if (n + k <= buf.length) return;
    let size = buf.length * 2;
    while (size < n + k) size *= 2;
    const next = new Float64Array(size);
    next.set(buf.subarray(0, n));
    buf = next;
  };
  const str = (s) => {
    let i = stringAt.get(s);
    if (i === undefined) { i = strings.length; strings.push(s); stringAt.set(s, i); }
    return i;
  };
  const flush = () => {
    scheduled = false;
    if (n > 0) {
      const count = n, list = strings;
      n = 0; strings = []; stringAt = new Map();
      __canvas_flush(buf, count, list);
    }
    while (released.length) __canvas_release(released.pop());
  };
  const later = () => {
    if (scheduled) return;
    scheduled = true;
    Promise.resolve().then(flush);
  };
  const put = (...values) => {
    room(values.length);
    for (let i = 0; i < values.length; i++) buf[n++] = values[i];
    later();
  };

  // ── Colours: CSS strings to 0xRRGGBBAA, once per string ──────────────────
  const NAMED = {
    black: 0x000000ff, white: 0xffffffff, red: 0xff0000ff, lime: 0x00ff00ff, green: 0x008000ff,
    blue: 0x0000ffff, yellow: 0xffff00ff, cyan: 0x00ffffff, aqua: 0x00ffffff, magenta: 0xff00ffff,
    fuchsia: 0xff00ffff, orange: 0xffa500ff, purple: 0x800080ff, gray: 0x808080ff, grey: 0x808080ff,
    silver: 0xc0c0c0ff, maroon: 0x800000ff, navy: 0x000080ff, olive: 0x808000ff, teal: 0x008080ff,
    pink: 0xffc0cbff, brown: 0xa52a2aff, gold: 0xffd700ff, transparent: 0,
  };
  const colors = new Map();
  const clamp255 = (v) => Math.max(0, Math.min(255, Math.round(v)));
  const pack = (r, g, b, a) => ((clamp255(r) << 24) | (clamp255(g) << 16) | (clamp255(b) << 8) | clamp255(a * 255)) >>> 0;
  const channel = (t) => t.endsWith("%") ? parseFloat(t) * 2.55 : parseFloat(t);
  const alphaOf = (t) => t === undefined ? 1 : t.endsWith("%") ? parseFloat(t) / 100 : parseFloat(t);
  const hue = (p, q, t) => {
    if (t < 0) t += 1; if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  const parseColor = (text) => {
    const s = String(text).trim().toLowerCase();
    if (s in NAMED) return NAMED[s];
    if (s[0] === "#") {
      const h = s.slice(1);
      if (!/^[0-9a-f]+$/.test(h)) return null;
      const d = (i, len) => parseInt(len === 1 ? h[i] + h[i] : h.substr(i, 2), 16);
      if (h.length === 3 || h.length === 4) return pack(d(0, 1), d(1, 1), d(2, 1), h.length === 4 ? d(3, 1) / 255 : 1);
      if (h.length === 6 || h.length === 8) return pack(d(0, 2), d(2, 2), d(4, 2), h.length === 8 ? d(6, 2) / 255 : 1);
      return null;
    }
    const m = /^(rgba?|hsla?)\(([^)]*)\)$/.exec(s);
    if (!m) return null;
    const parts = m[2].split(/[\s,\/]+/).filter(Boolean);
    if (parts.length < 3 || parts.some((p) => !Number.isFinite(parseFloat(p)))) return null;
    if (m[1].startsWith("rgb")) return pack(channel(parts[0]), channel(parts[1]), channel(parts[2]), alphaOf(parts[3]));
    const hh = ((parseFloat(parts[0]) % 360) + 360) % 360 / 360;
    const sat = parseFloat(parts[1]) / 100, lig = parseFloat(parts[2]) / 100;
    if (sat === 0) return pack(lig * 255, lig * 255, lig * 255, alphaOf(parts[3]));
    const q = lig < 0.5 ? lig * (1 + sat) : lig + sat - lig * sat;
    const p = 2 * lig - q;
    return pack(hue(p, q, hh + 1 / 3) * 255, hue(p, q, hh) * 255, hue(p, q, hh - 1 / 3) * 255, alphaOf(parts[3]));
  };
  const color = (v) => {
    let c = colors.get(v);
    if (c === undefined) {
      c = parseColor(v);
      if (colors.size > 4096) colors.clear();
      colors.set(v, c);
    }
    return c;
  };

  const COMPOSITE = {
    "source-over": 0, multiply: 1, "destination-in": 2, "destination-out": 3, "source-in": 4,
    "source-atop": 5, "destination-over": 6, copy: 7, lighter: 8, xor: 9, screen: 10, darken: 11,
    lighten: 12, "destination-atop": 13, "source-out": 14,
  };
  const ALIGN = { left: 0, start: 0, center: 1, right: 2, end: 2 };
  const BASELINE = { alphabetic: 0, top: 1, middle: 2, bottom: 3, hanging: 4, ideographic: 5 };
  const OP = { SIZE: 1, FILL_RECT: 2, CLEAR_RECT: 3, DRAW_IMAGE: 4, STROKE: 5, FILL_TEXT: 6, FILL_PATH: 7 };

  const fresh = () => ({
    fillStyle: "#000000", fill: 0x000000ff, strokeStyle: "#000000", stroke: 0x000000ff,
    globalAlpha: 1, globalCompositeOperation: "source-over", comp: 0, imageSmoothingEnabled: true,
    lineWidth: 1, dash: [], font: "10px sans-serif", textAlign: "start", textBaseline: "alphabetic",
    m: [1, 0, 0, 1, 0, 0],
  });
  const finite = (...values) => values.every(Number.isFinite);
  const warned = new Set();
  const warn = (what) => { if (!warned.has(what)) { warned.add(what); console.warn("canvas: " + what); } };
  const measures = new Map();

  class CanvasRenderingContext2D {
    constructor(canvas) {
      this.canvas = canvas;
      this._s = fresh();
      this._stack = [];
      this._path = [];
    }
    _reset() { this._s = fresh(); this._stack = []; this._path = []; }

    get fillStyle() { return this._s.fillStyle; }
    set fillStyle(v) { const c = color(v); if (c !== null) { this._s.fillStyle = String(v); this._s.fill = c; } }
    get strokeStyle() { return this._s.strokeStyle; }
    set strokeStyle(v) { const c = color(v); if (c !== null) { this._s.strokeStyle = String(v); this._s.stroke = c; } }
    get globalAlpha() { return this._s.globalAlpha; }
    set globalAlpha(v) { v = Number(v); if (Number.isFinite(v) && v >= 0 && v <= 1) this._s.globalAlpha = v; }
    get globalCompositeOperation() { return this._s.globalCompositeOperation; }
    set globalCompositeOperation(v) { if (v in COMPOSITE) { this._s.globalCompositeOperation = v; this._s.comp = COMPOSITE[v]; } }
    get imageSmoothingEnabled() { return this._s.imageSmoothingEnabled; }
    set imageSmoothingEnabled(v) { this._s.imageSmoothingEnabled = !!v; }
    get lineWidth() { return this._s.lineWidth; }
    set lineWidth(v) { v = Number(v); if (Number.isFinite(v) && v > 0) this._s.lineWidth = v; }
    get font() { return this._s.font; }
    set font(v) { this._s.font = String(v); }
    get textAlign() { return this._s.textAlign; }
    set textAlign(v) { if (v in ALIGN) this._s.textAlign = v; }
    get textBaseline() { return this._s.textBaseline; }
    set textBaseline(v) { if (v in BASELINE) this._s.textBaseline = v; }
    setLineDash(list) {
      if (!Array.isArray(list) || list.some((d) => !Number.isFinite(d) || d < 0)) return;
      this._s.dash = list.length % 2 ? list.concat(list) : list.slice();
    }
    getLineDash() { return this._s.dash.slice(); }

    save() { this._stack.push({ ...this._s, m: this._s.m.slice(), dash: this._s.dash.slice() }); }
    restore() { if (this._stack.length) this._s = this._stack.pop(); }

    // Transforms: kept here and applied to every point before it is recorded.
    setTransform(a, b, c, d, e, f) {
      if (typeof a === "object" && a) ({ a, b, c, d, e, f } = a);
      const m = [a, b, c, d, e, f].map(Number);
      if (m.every(Number.isFinite)) this._s.m = m;
    }
    getTransform() { const [a, b, c, d, e, f] = this._s.m; return { a, b, c, d, e, f }; }
    resetTransform() { this._s.m = [1, 0, 0, 1, 0, 0]; }
    transform(a, b, c, d, e, f) {
      const [A, B, C, D, E, F] = this._s.m;
      this._s.m = [A * a + C * b, B * a + D * b, A * c + C * d, B * c + D * d, A * e + C * f + E, B * e + D * f + F];
    }
    translate(x, y) { this.transform(1, 0, 0, 1, x, y); }
    scale(x, y) { this.transform(x, 0, 0, y, 0, 0); }
    rotate(t) { const c = Math.cos(t), s = Math.sin(t); this.transform(c, s, -s, c, 0, 0); }
    _pt(x, y) { const [a, b, c, d, e, f] = this._s.m; return [a * x + c * y + e, b * x + d * y + f]; }
    _straight() { return this._s.m[1] === 0 && this._s.m[2] === 0; }

    // fillRect and drawImage run hundreds of times a frame: no rest arguments, destructuring or
    // spread on their way (QuickJS walks an iterator for each), three times faster.
    fillRect(x, y, w, h) {
      const s = this._s, m = s.m;
      if (m[1] !== 0 || m[2] !== 0) {
        this._pathOp(OP.FILL_PATH, [[0, x, y], [1, x + w, y], [1, x + w, y + h], [1, x, y + h], [2, 0, 0]], s.fill);
        return;
      }
      room(9);
      buf[n++] = OP.FILL_RECT; buf[n++] = this.canvas.__canvas;
      buf[n++] = m[0] * x + m[4]; buf[n++] = m[3] * y + m[5]; buf[n++] = m[0] * w; buf[n++] = m[3] * h;
      buf[n++] = s.fill; buf[n++] = s.globalAlpha; buf[n++] = s.comp;
      later();
    }
    clearRect(x, y, w, h) {
      if (!this._straight()) return warn("clearRect under a rotation is skipped");
      const m = this._s.m;
      put(OP.CLEAR_RECT, this.canvas.__canvas, m[0] * x + m[4], m[3] * y + m[5], m[0] * w, m[3] * h);
    }
    strokeRect(x, y, w, h) {
      this._stroke([[0, x, y], [1, x + w, y], [1, x + w, y + h], [1, x, y + h], [2, 0, 0]]);
    }

    drawImage(image, a0, a1, a2, a3, a4, a5, a6, a7) {
      const id = image?.__canvas ?? image?.canvas?.__canvas;
      if (id === undefined) throw new TypeError("drawImage: the source must be a Canvas");
      const source = image.__canvas === undefined ? image.canvas : image;
      const iw = source.__shown ? source.width : source._w, ih = source.__shown ? source.height : source._h;
      let sx = 0, sy = 0, sw = iw, sh = ih, dx, dy, dw, dh;
      const count = arguments.length;
      if (count === 3) { dx = a0; dy = a1; dw = iw; dh = ih; }
      else if (count === 5) { dx = a0; dy = a1; dw = a2; dh = a3; }
      else if (count === 9) { sx = a0; sy = a1; sw = a2; sh = a3; dx = a4; dy = a5; dw = a6; dh = a7; }
      else throw new TypeError("drawImage takes 3, 5 or 9 arguments");
      const s = this._s, m = s.m;
      if (m[1] !== 0 || m[2] !== 0) return warn("drawImage under a rotation is skipped");
      room(14);
      buf[n++] = OP.DRAW_IMAGE; buf[n++] = this.canvas.__canvas; buf[n++] = id;
      buf[n++] = sx; buf[n++] = sy; buf[n++] = sw; buf[n++] = sh;
      buf[n++] = m[0] * dx + m[4]; buf[n++] = m[3] * dy + m[5]; buf[n++] = m[0] * dw; buf[n++] = m[3] * dh;
      buf[n++] = s.globalAlpha; buf[n++] = s.comp; buf[n++] = s.imageSmoothingEnabled ? 1 : 0;
      later();
    }

    // Paths: kept as [kind, x, y] already transformed: 0 move, 1 line, 2 close.
    // Arguments that aren't finite numbers make the call do nothing, as in a browser.
    beginPath() { this._path = []; }
    moveTo(x, y) { if (finite(x, y)) this._path.push([0, ...this._pt(x, y)]); }
    lineTo(x, y) {
      if (!finite(x, y)) return;
      if (!this._path.length) this.moveTo(x, y); else this._path.push([1, ...this._pt(x, y)]);
    }
    closePath() { if (this._path.length) this._path.push([2, 0, 0]); }
    rect(x, y, w, h) {
      if (!finite(x, y, w, h)) return;
      this.moveTo(x, y); this.lineTo(x + w, y); this.lineTo(x + w, y + h); this.lineTo(x, y + h); this.closePath();
    }
    arc(x, y, r, start, end, ccw = false) {
      if (!finite(x, y, r, start, end) || r < 0) return;
      let sweep = end - start;
      if (!ccw && sweep < 0) sweep = (sweep % (2 * Math.PI)) + 2 * Math.PI;
      if (ccw && sweep > 0) sweep = (sweep % (2 * Math.PI)) - 2 * Math.PI;
      if (Math.abs(end - start) >= 2 * Math.PI) sweep = ccw ? -2 * Math.PI : 2 * Math.PI;
      const steps = Math.max(4, Math.ceil(Math.abs(sweep) / (Math.PI / 16)));
      for (let i = 0; i <= steps; i++) {
        const t = start + (sweep * i) / steps;
        this.lineTo(x + r * Math.cos(t), y + r * Math.sin(t));
      }
    }
    _pathOp(code, parts, rgba) {
      const transformed = code === OP.FILL_PATH && parts !== this._path
        ? parts.map(([k, x, y]) => (k === 2 ? [2, 0, 0] : [k, ...this._pt(x, y)]))
        : parts;
      const head = [code, this.canvas.__canvas, rgba, this._s.globalAlpha, this._s.comp];
      put(...head, transformed.length, ...transformed.flat());
    }
    fill() { if (this._path.length) this._pathOp(OP.FILL_PATH, this._path, this._s.fill); }
    _stroke(parts) {
      const [a, b, c, d] = this._s.m;
      const k = Math.sqrt(Math.abs(a * d - b * c));
      const pts = parts === this._path ? parts : parts.map(([kind, x, y]) => (kind === 2 ? [2, 0, 0] : [kind, ...this._pt(x, y)]));
      const dash = this._s.dash.map((v) => v * k);
      put(OP.STROKE, this.canvas.__canvas, this._s.stroke, this._s.globalAlpha, this._s.comp, this._s.lineWidth * k,
        dash.length, ...dash, pts.length, ...pts.flat());
    }
    stroke() { if (this._path.length) this._stroke(this._path); }

    fillText(text, x, y) {
      const [px, py] = this._pt(x, y);
      put(OP.FILL_TEXT, this.canvas.__canvas, str(String(text)), str(this._s.font), px, py,
        this._s.fill, this._s.globalAlpha, this._s.comp, ALIGN[this._s.textAlign], BASELINE[this._s.textBaseline]);
    }
    measureText(text) {
      const key = this._s.font + "\u0000" + text;
      let width = measures.get(key);
      if (width === undefined) {
        width = __canvas_measure(String(text), this._s.font);
        if (measures.size > 8192) measures.clear();
        measures.set(key, width);
      }
      return { width };
    }

    createImageData(w, h) {
      if (typeof w === "object") ({ width: w, height: h } = w);
      return { width: w, height: h, data: new Uint8ClampedArray(Math.max(0, w * h * 4)) };
    }
    getImageData(x, y, w, h) {
      flush();
      const bytes = __canvas_read(this.canvas.__canvas, x | 0, y | 0, w | 0, h | 0);
      return { width: w | 0, height: h | 0, data: new Uint8ClampedArray(bytes) };
    }
    putImageData(image, x, y) {
      flush();
      const d = image.data;
      __canvas_write(this.canvas.__canvas, x | 0, y | 0, image.width | 0, image.height | 0,
        new Uint8Array(d.buffer, d.byteOffset, d.length));
    }
  }

  // QuickJS keeps a registration's unregister token alive: the token is a
  // small object of its own, never the canvas, or no canvas would be collected.
  const finalizer = typeof FinalizationRegistry === "function"
    ? new FinalizationRegistry((id) => { released.push(id); later(); })
    : null;
  const watch = (c) => {
    c.__token = {};
    finalizer?.register(c, c.__canvas, c.__token);
  };

  class Canvas {
    /** A canvas in memory: sprites, tiles, scratch pictures. */
    constructor(width = 300, height = 150) {
      this._w = Math.max(0, width | 0);
      this._h = Math.max(0, height | 0);
      this.__canvas = __canvas_create(this._w, this._h, false);
      watch(this);
    }
    /** A canvas the screen shows: put it in the layout with `canvas(surface)`. */
    static screen() {
      const c = Object.create(Canvas.prototype);
      c.__shown = true;
      c.__canvas = __canvas_create(0, 0, true);
      watch(c);
      return c;
    }
    _info() { return __canvas_info(this.__canvas); }
    get shown() { return !!this.__shown; }
    get width() { return this.__shown ? this._info()[0] : this._w; }
    set width(v) { this._resize(v, this.height); }
    get height() { return this.__shown ? this._info()[1] : this._h; }
    set height(v) { this._resize(this.width, v); }
    _resize(w, h) {
      if (!this.__shown) { this._w = Math.max(0, w | 0); this._h = Math.max(0, h | 0); }
      put(OP.SIZE, this.__canvas, this._w ?? 0, this._h ?? 0);
      this._ctx?._reset();
    }
    /** Device pixels per window pixel where it is shown (1 in memory). */
    get scale() { return this.__shown ? this._info()[2] : 1; }
    /** Whether it is on the screen now: shown, and painted since it last changed. */
    get visible() { return this.__shown ? this._info()[3] === 1 : false; }
    getContext(kind) {
      if (kind !== "2d") return null;
      return (this._ctx ??= new CanvasRenderingContext2D(this));
    }
    /** Lets the canvas go now instead of when it is collected. */
    release() {
      if (this.__canvas === 0) return;
      flush();
      finalizer?.unregister(this.__token);
      __canvas_release(this.__canvas);
      this.__canvas = 0;
    }
  }

  return { Canvas, CanvasRenderingContext2D, flush, idOf: (surface) => {
    if (!surface?.__shown) throw new TypeError("canvas(surface) shows a Canvas.screen()");
    return surface.__canvas;
  } };
})();
"##;
