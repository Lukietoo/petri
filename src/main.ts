import "./style.css";
import { App } from "./app";
import { decodeState, encodeState } from "./core/state";
import { mountPanel } from "./ui/panel";

const canvas = document.getElementById("stage") as HTMLCanvasElement;
const toastEl = document.getElementById("toast")!;

function toast(msg: string) {
  toastEl.textContent = msg;
  toastEl.classList.add("show");
  clearTimeout((toast as unknown as { t: number }).t);
  (toast as unknown as { t: number }).t = window.setTimeout(() => toastEl.classList.remove("show"), 1800);
}

function fail(message: string, canRestart = false) {
  document.body.classList.add("failed");
  document.body.classList.remove("ready", "zen", "map-mode");
  canvas.style.pointerEvents = "none";
  const error = document.getElementById("error")!;
  const status = document.createElement("p");
  status.setAttribute("role", "alert");
  status.textContent = message;
  error.replaceChildren(status);
  if (canRestart) {
    const restart = document.createElement("button");
    restart.type = "button";
    restart.textContent = "Restart dish";
    restart.onclick = () => location.reload();
    error.append(restart);
    restart.focus();
  }
}

try {
  const app = new App(canvas, decodeState(location.hash));
  mountPanel(app, toast);

  let hashTimer: number | undefined;
  app.onChange((s) => {
    clearTimeout(hashTimer);
    hashTimer = window.setTimeout(() => history.replaceState(null, "", "#" + encodeState(s)), 250);
  });
  history.replaceState(null, "", "#" + encodeState(app.state));

  // fps meter
  const fpsEl = document.getElementById("fps")!;
  let last = performance.now();
  let lastFrames = 0;
  const meter = setInterval(() => {
    const now = performance.now();
    fpsEl.textContent = String(Math.round(((app.frames - lastFrames) * 1000) / (now - last)));
    last = now;
    lastFrames = app.frames;
  }, 500);

  let stopped = false;
  canvas.addEventListener("webglcontextlost", () => {
    if (stopped) return;
    stopped = true;
    app.stop();
    clearInterval(meter);
    clearTimeout(hashTimer);
    // Keep the exact current settings, including any controls changed less
    // than 250 ms ago. The live texture and brush history cannot be restored.
    history.replaceState(null, "", "#" + encodeState(app.state));
    fail("Graphics context lost. Restart from your current settings; the live pattern is not saved.", true);
  });
  const loop = () => {
    if (stopped) return;
    app.frame();
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
  document.body.classList.add("ready");

  if (import.meta.env.DEV) (window as unknown as { petri: App }).petri = app;
} catch (err) {
  console.error(err);
  fail(err instanceof Error ? err.message : String(err));
}
