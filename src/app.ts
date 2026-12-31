import { Sim, type Brush } from "./gl/sim";
import { PALETTES, paletteById, paletteUniform } from "./core/palettes";
import { presetById } from "./core/presets";
import { makeSeed, type SeedKind } from "./core/seeds";
import { DEFAULTS, mapToParams, type AppState } from "./core/state";

export class App {
  readonly sim: Sim;
  state: AppState;
  paused = false;
  frames = 0;
  private stops: Float32Array;
  private brush: Brush = { x: 0, y: 0, radius: 0, mode: 0 };
  private pointerDown = false;
  private stopped = false;
  private erase = false;
  private listeners: Array<(s: AppState) => void> = [];

  constructor(readonly canvas: HTMLCanvasElement, initial: Partial<AppState> = {}) {
    this.sim = new Sim(canvas);
    this.state = { ...DEFAULTS, seed: (Math.random() * 1e6) | 0, ...initial };
    this.stops = paletteUniform(paletteById(this.state.palette) ?? PALETTES[0]);
    this.bindPointer();
    this.resize(true);

    let t: number | undefined;
    window.addEventListener("resize", () => {
      clearTimeout(t);
      t = window.setTimeout(() => this.resize(false), 200);
    });
  }

  onChange(fn: (s: AppState) => void) {
    this.listeners.push(fn);
  }

  private emit() {
    for (const fn of this.listeners) fn(this.state);
  }

  set(patch: Partial<AppState>) {
    const prev = this.state;
    this.state = { ...prev, ...patch };
    if (patch.palette && patch.palette !== prev.palette) {
      this.stops = paletteUniform(paletteById(patch.palette) ?? PALETTES[0]);
    }
    if (this.state.resolution !== prev.resolution || this.state.map !== prev.map ||
        patch.seed !== undefined || patch.seedKind !== undefined) {
      this.resize(true);
    }
    this.emit();
  }

  applyPreset(id: string) {
    const p = presetById(id);
    if (p) this.set({ feed: p.feed, kill: p.kill, map: false });
  }

  /** Clear the dish and plant a fresh initial condition. */
  reseed(kind?: SeedKind, seed = (Math.random() * 1e6) | 0) {
    // R refreshes the current mode. Choosing a shape plants it in the dish.
    this.set({ seedKind: kind ?? this.state.seedKind, seed, map: !kind && this.state.map });
  }

  /** Seed the dish from rendered text (B where the glyphs are). */
  seedText(text: string) {
    const { width: w, height: h } = this.sim;
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const ctx = c.getContext("2d")!;
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, w, h);
    // Outlines grow into crisper letterforms than solid fills, which tend to
    // starve in their interiors and collapse.
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = Math.max(2, h / 120);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    let size = h * 0.4;
    ctx.font = `800 ${size}px "Space Grotesk", system-ui, sans-serif`;
    const mw = ctx.measureText(text).width;
    if (mw > w * 0.85) size *= (w * 0.85) / mw;
    ctx.font = `800 ${size}px "Space Grotesk", system-ui, sans-serif`;
    ctx.strokeText(text, w / 2, h / 2);
    const px = ctx.getImageData(0, 0, w, h).data;
    const grid = new Float32Array(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        // flip y: canvas rows go down, texture rows go up
        const i = ((h - 1 - y) * w + x) * 4;
        const on = px[(y * w + x) * 4] > 128;
        grid[i] = on ? 0.5 : 1;
        grid[i + 1] = on ? 1 : 0;
        grid[i + 3] = 1;
      }
    }
    this.sim.reset(w, h, grid);
  }

  /** Render the current frame and return it as a PNG blob. */
  snapshot(): Promise<Blob | null> {
    this.sim.draw(this.stops, this.state.shade);
    return new Promise((res) => this.canvas.toBlob(res, "image/png"));
  }

  toggleMap() {
    this.set({ map: !this.state.map });
  }

  /** The lost graphics context cannot reuse its existing GPU resources. */
  stop() {
    this.stopped = true;
    this.pointerDown = false;
  }

  private resize(force: boolean) {
    if (this.stopped) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cw = Math.max(1, Math.round(window.innerWidth * dpr));
    const ch = Math.max(1, Math.round(window.innerHeight * dpr));
    this.canvas.width = cw;
    this.canvas.height = ch;
    const sw = Math.max(16, Math.round(window.innerWidth * this.state.resolution));
    const sh = Math.max(16, Math.round(window.innerHeight * this.state.resolution));
    if (force || Math.abs(sw - this.sim.width) > 4 || Math.abs(sh - this.sim.height) > 4) {
      // Map mode needs full coverage. Use noise only for its texture, keeping
      // the dish seed in the share link for every way back out of the map.
      const kind = this.state.map ? "noise" : this.state.seedKind;
      this.sim.reset(sw, sh, makeSeed(kind, sw, sh, this.state.seed));
    }
  }

  private bindPointer() {
    const c = this.canvas;
    const move = (e: PointerEvent) => {
      const r = c.getBoundingClientRect();
      this.brush.x = (e.clientX - r.left) / r.width;
      this.brush.y = 1 - (e.clientY - r.top) / r.height;
    };
    c.addEventListener("contextmenu", (e) => e.preventDefault());
    c.addEventListener("pointerdown", (e) => {
      this.pointerDown = true;
      this.erase = e.button === 2 || e.shiftKey;
      c.setPointerCapture(e.pointerId);
      move(e);
      if (this.state.map) {
        // In map mode a click picks the (feed, kill) under the cursor.
        this.pointerDown = false;
        this.set({ ...mapToParams(this.brush.x, this.brush.y), map: false });
      }
    });
    c.addEventListener("pointermove", move);
    const up = () => (this.pointerDown = false);
    c.addEventListener("pointerup", up);
    c.addEventListener("pointercancel", up);
  }

  frame() {
    if (this.stopped) return;
    this.frames++;
    const s = this.state;
    const r = c01(s.brush / Math.max(1, window.innerHeight));
    this.brush.radius = r;
    this.brush.mode = this.pointerDown ? (this.erase ? -1 : 1) : 0;
    if (!this.paused) {
      this.sim.step({ feed: s.feed, kill: s.kill, diffA: 1, diffB: 0.5, dt: 1, map: s.map }, this.brush, s.speed);
    } else if (this.brush.mode !== 0) {
      this.sim.step({ feed: s.feed, kill: s.kill, diffA: 1, diffB: 0.5, dt: 1, map: s.map }, this.brush, 1);
    }
    this.sim.draw(this.stops, s.shade);
  }
}

function c01(v: number) {
  return Math.min(1, Math.max(0, v));
}
