// Slice check: draw and lines. A divider kept in --p is drawn left to right.
import { checker, openHarness } from "./harness.mjs";

const { check, failed } = checker();
const near = (v, want, tol) => Math.abs(v - want) <= tol;

const { browser, page, errors } = await openHarness({
  repo: process.argv[2],
  htmlClass: "js",
  css: `
    body { margin: 0 } main { padding: 120px 0 0 120px }
    #table { width: 700px; border: 1px solid var(--line) }
    .tr { position: relative; padding: 18px 22px; height: 40px }
    .tr + .tr::before { content: ""; position: absolute; left: 0; right: 0; top: 0; height: 1px; background: var(--line); transform-origin: left; transform: scaleX(var(--p, 1)) }
    .narrow .tr:nth-child(2)::before { display: none }
    .js [data-p]:not(.on) { --p: 0 }`,
  body: `<main><div id="table"><div class="tr">head</div><div class="tr" data-p id="r1">one</div><div class="tr" data-p id="r2">two</div><div class="tr" data-p id="r3">three</div></div></main>`,
  imports: `
    import { createAgents } from "/js/agents";
    import { draw, lines } from "/js/actions/draw";
    import { ABORT, setSpeed } from "/js/time";
    window.S = { createAgents, draw, lines, ABORT, setSpeed, layer: document.getElementById("swarm") };
    window.A = createAgents(S.layer);
    A.forEach((a, i) => a.set(900 + i * 40, 500));
    // How much of a row's divider shows: the scaleX of its ::before.
    window.scale = (el) => { const m = getComputedStyle(el, "::before").transform; return m === "none" ? 1 : Number(m.match(/matrix\\(([^,]+)/)?.[1] ?? NaN); };
    window.reset = () => document.querySelectorAll("[data-p]").forEach((r) => { r.classList.remove("on"); r.removeAttribute("style"); });`,
});

// ---------- one divider ----------
{
  const r = await page.evaluate(async () => {
    reset();
    const row = document.getElementById("r2");
    const rr = row.getBoundingClientRect();
    const x0 = rr.left + scrollX, y = rr.top + scrollY, x1 = x0 + rr.width;
    const before = scale(row);
    const frames = [];
    const a = A[2];
    const set = a.set;
    a.set = (x, yy) => { set(x, yy); frames.push({ x, y: yy, p: Number(row.style.getPropertyValue("--p") || "NaN"), scale: scale(row), t: performance.now() }); };
    const t0 = performance.now();
    await S.draw(a, row, { dead: false }, { x0, y0: y, x1, y1: y });
    a.set = set;
    return { before, frames, ms: performance.now() - t0, after: scale(row), on: row.classList.contains("on"), style: row.getAttribute("style"), x0, x1, y };
  });
  const drawing = r.frames.filter((f) => !Number.isNaN(f.p));
  check("draw: before, the divider is undrawn (--p 0)", r.before === 0, String(r.before));
  check("draw: --p runs from about 0 to 1, never back, and the divider follows it", drawing[0].p < 0.15 && drawing.at(-1).p === 1 && drawing.every((f, i) => !i || f.p >= drawing[i - 1].p) && drawing.every((f) => near(f.scale, f.p, 0.001)), drawing.slice(0, 3).map((f) => f.p.toFixed(2)).join(" ") + " … " + drawing.at(-1).p);
  check("draw: the cursor rides the end of the line", drawing.every((f) => near(f.x, r.x0 + (r.x1 - r.x0) * f.p, 0.01) && near(f.y, r.y, 0.01)));
  const tweenMs = drawing.at(-1).t - drawing[0].t;
  check(`draw: the line takes about 380ms (${Math.round(tweenMs)}ms)`, near(tweenMs, 380, 40));
  check("draw: afterwards it is drawn, built, and has no inline style left", r.after === 1 && r.on && r.style === null, JSON.stringify({ after: r.after, on: r.on, style: r.style }));
}

// ---------- stopped mid-way, hidden, all rows, and 2x ----------
{
  const r = await page.evaluate(async () => {
    reset();
    const row = document.getElementById("r3");
    const rr = row.getBoundingClientRect();
    const T = { dead: false };
    const p = S.draw(A[0], row, T, { x0: rr.left, y0: rr.top + scrollY, x1: rr.right, y1: rr.top + scrollY }).then(() => "done", (e) => (e === S.ABORT ? "abort" : String(e)));
    await new Promise((res) => { const w = () => (Number(row.style.getPropertyValue("--p")) > 0.2 ? res() : requestAnimationFrame(w)); requestAnimationFrame(w); });
    T.dead = true;
    const outcome = await p;
    const stopped = { outcome, style: row.getAttribute("style"), on: row.classList.contains("on"), scale: scale(row) };

    // A divider the CSS hides at this width is just marked built, with no cursor trip.
    reset();
    document.getElementById("table").classList.add("narrow");
    const hidden = document.getElementById("r1");
    const before = { x: A[1].x, y: A[1].y };
    const t0 = performance.now();
    await S.draw(A[1], hidden, { dead: false }, { x0: 0, y0: 0, x1: 10, y1: 0 });
    const skip = { ms: performance.now() - t0, on: hidden.classList.contains("on"), moved: A[1].x !== before.x || A[1].y !== before.y };
    document.getElementById("table").classList.remove("narrow");

    // lines: every data-p row in order.
    reset();
    const order = [];
    const mo = new MutationObserver((ms) => ms.forEach((m) => m.target.style.getPropertyValue("--p") && !order.includes(m.target.id) && order.push(m.target.id)));
    document.querySelectorAll("[data-p]").forEach((rw) => mo.observe(rw, { attributes: true, attributeFilter: ["style"] }));
    await S.lines(A[2], document.getElementById("table"), { dead: false });
    mo.disconnect();
    const all = { order, built: [...document.querySelectorAll("[data-p]")].map((rw) => rw.classList.contains("on") && scale(rw) === 1) };

    reset();
    S.setSpeed(2);
    const t1 = performance.now();
    const row2 = document.getElementById("r2");
    const rr2 = row2.getBoundingClientRect();
    A[0].set(rr2.left, rr2.top + scrollY); // already at the start: the move is short
    await S.draw(A[0], row2, { dead: false }, { x0: rr2.left, y0: rr2.top + scrollY, x1: rr2.right, y1: rr2.top + scrollY });
    const fast = performance.now() - t1;
    S.setSpeed(1);
    return { stopped, skip, all, fast };
  });
  check("draw: stopped mid-way, it rejects with ABORT and takes its inline --p with it", r.stopped.outcome === "abort" && r.stopped.style === null && !r.stopped.on && r.stopped.scale === 0, JSON.stringify(r.stopped));
  check("draw: a divider hidden at this width is just marked built, with no cursor trip", r.skip.on && !r.skip.moved && r.skip.ms < 20, JSON.stringify(r.skip));
  check("lines: draws every row's divider, top to bottom", r.all.order.join() === "r1,r2,r3" && r.all.built.every(Boolean), JSON.stringify(r.all));
  check(`draw at 2x takes about half as long (${Math.round(r.fast)}ms, move included)`, r.fast < 380 / 2 + 240 / 2 + 60, `${Math.round(r.fast)}ms`);
}

check("no errors", errors.length === 0, errors.join(" ; "));
await browser.close();
console.log(failed() ? `\n${failed()} failed` : "\nall passed");
process.exit(failed() ? 1 : 0);
