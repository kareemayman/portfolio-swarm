// Slice check: heatSweep, on a bare page with the site's CSS. The grid is wider than its
// frame, as on a phone, so some columns are scrolled out of view.
import { checker, openHarness } from "./harness.mjs";

const { check, failed } = checker();
const near = (v, want, tol) => Math.abs(v - want) <= tol;
const cols = (n) => Array.from({ length: n }, () => `<div class="col" data-b="col">${"<i></i>".repeat(7)}</div>`).join("");

const { browser, page, errors } = await openHarness({
  repo: process.argv[2],
  htmlClass: "js",
  css: `
    body { margin: 0 } main { padding: 160px 0 0 140px }
    .frame { width: 300px; overflow-x: auto; padding-bottom: 2px }
    .heat { display: flex; gap: 3px; width: max-content }
    .col { display: grid; grid-template-rows: repeat(7, 11px); gap: 3px; transform-origin: bottom; transition: opacity .3s, transform .4s cubic-bezier(.2,.8,.2,1) }
    .heat i { width: 11px; height: 11px; display: block; background: var(--s2) }
    #gone { display: none }
    .js [data-b="col"]:not(.on) { opacity: 0; transform: scaleY(.3); pointer-events: none }  /* as in swarm.css */`,
  body: `<main>
    <div class="frame" id="frame"><div class="heat" id="grid" role="img" aria-label="activity">${cols(30)}</div></div>
    <div class="frame" id="goneFrame"><div class="heat" id="gone" role="img">${cols(4)}</div></div>
  </main>`,
  imports: `
    import { createAgents } from "/js/agents";
    import { heatSweep } from "/js/actions/sweep";
    import { ABORT, setSpeed } from "/js/time";
    window.S = { createAgents, heatSweep, ABORT, setSpeed, layer: document.getElementById("swarm") };
    window.A = createAgents(S.layer);
    A.forEach((a, i) => a.set(700 + i * 40, 500));`,
});

const before = await page.evaluate(() => [...document.querySelectorAll("#grid .col")].map((c) => getComputedStyle(c).opacity));
check("before: every week is hidden", before.every((o) => o === "0"), before.slice(0, 3).join());

// ---------- a sweep, frame by frame ----------
{
  const r = await page.evaluate(async () => {
    const grid = document.getElementById("grid");
    const frame = document.getElementById("frame");
    const cols = [...grid.children];
    const fr = frame.getBoundingClientRect();
    const box = { x: fr.left + scrollX, y: fr.top + scrollY, w: fr.width };
    const lefts = cols.map((c) => c.getBoundingClientRect().left + scrollX);
    const samples = [];
    let ripple = null;
    const mo = new MutationObserver((ms) => ms.forEach((m) => m.addedNodes.forEach((n) => { if (n.classList?.contains("ripple") && !ripple) ripple = { x: parseFloat(n.style.left), y: parseFloat(n.style.top) }; })));
    mo.observe(S.layer, { childList: true });
    let sampling = true;
    const tick = () => {
      if (ripple) samples.push({ x: A[0].x, y: A[0].y, on: cols.map((c) => c.classList.contains("on")) });
      if (sampling) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    const t0 = performance.now();
    await S.heatSweep(A[0], grid, { dead: false });
    const ms = performance.now() - t0;
    sampling = false;
    mo.disconnect();
    return { box, lefts, samples, ripple, ms, allOn: cols.every((c) => c.classList.contains("on")) };
  });
  check("the click is just above the frame's top-left corner", r.ripple && near(r.ripple.x, r.box.x, 0.5) && near(r.ripple.y, r.box.y - 8, 0.5), JSON.stringify({ ripple: r.ripple, box: r.box }));
  const along = r.samples.every((s) => near(s.y, r.box.y - 8, 0.01) && s.x >= r.box.x - 0.01 && s.x <= r.box.x + r.box.w + 0.01);
  check("the cursor rides along the frame's top edge, left to right", along && r.samples.at(-1).x > r.box.x + r.box.w - 2, `${r.samples.length} frames, ${Math.round(r.samples[0]?.x)} → ${Math.round(r.samples.at(-1)?.x)}`);
  // From the sweep's first step: the frame between the click and that step shows none yet.
  const sweeping = r.samples.slice(r.samples.findIndex((s) => s.on.some(Boolean)));
  const wrong = sweeping.filter((s) => s.on.some((on, i) => on !== (r.lefts[i] <= s.x) && r.lefts[i] <= r.box.x + r.box.w));
  check("in every frame, exactly the weeks the cursor has passed are shown", sweeping.length > 30 && wrong.length === 0, JSON.stringify({ frames: sweeping.length, wrong: wrong.slice(0, 1) }));
  const outside = r.lefts.map((l, i) => i).filter((i) => r.lefts[i] > r.box.x + r.box.w);
  check(`weeks scrolled out of the frame (${outside.length}) are shown at the end`, outside.length > 0 && r.allOn, JSON.stringify(outside));
  check(`about 1360ms with the move (${Math.round(r.ms)}ms)`, r.ms > 1360 - 80 && r.ms < 1360 + 250, `${Math.round(r.ms)}`);
}

// ---------- at 2x ----------
{
  const ms = await page.evaluate(async () => {
    const grid = document.getElementById("grid");
    grid.querySelectorAll(".col").forEach((c) => c.classList.remove("on"));
    S.setSpeed(2);
    const t0 = performance.now();
    await S.heatSweep(A[1], grid, { dead: false });
    S.setSpeed(1);
    return performance.now() - t0;
  });
  check(`at 2x it takes about half as long (${Math.round(ms)}ms)`, ms < 680 + 150, `${Math.round(ms)}`);
}

// ---------- stopped mid-sweep ----------
{
  const r = await page.evaluate(async () => {
    const grid = document.getElementById("grid");
    const cols = [...grid.children];
    cols.forEach((c) => c.classList.remove("on"));
    const T = { dead: false };
    const p = S.heatSweep(A[2], grid, T).then(() => "done", (e) => (e === S.ABORT ? "abort" : String(e)));
    await new Promise((res) => { const w = () => (cols[3].classList.contains("on") ? res() : requestAnimationFrame(w)); requestAnimationFrame(w); });
    const partly = cols.filter((c) => c.classList.contains("on")).length;
    T.dead = true;
    return { outcome: await p, partly, allOn: cols.every((c) => c.classList.contains("on")) };
  });
  check("stopped mid-sweep, it rejects with ABORT and every week ends shown", r.outcome === "abort" && r.partly < 30 && r.allOn, JSON.stringify(r));
}

// ---------- a grid with no box ----------
{
  const r = await page.evaluate(async () => {
    const x0 = A[0].x;
    await S.heatSweep(A[0], document.getElementById("gone"), { dead: false });
    return { allOn: [...document.querySelectorAll("#gone .col")].every((c) => c.classList.contains("on")), moved: A[0].x !== x0 };
  });
  check("a grid with no box is just marked built, with no move", r.allOn && !r.moved, JSON.stringify(r));
}

check("no errors", errors.length === 0, errors.join(" ; "));
await browser.close();
console.log(failed() ? `\n${failed()} failed` : "\nall passed");
process.exit(failed() ? 1 : 0);
