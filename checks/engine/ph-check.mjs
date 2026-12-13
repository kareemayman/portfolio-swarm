// Slice check: typePh, on a bare page with the site's CSS.
import { checker, openHarness } from "./harness.mjs";

const { check, failed } = checker();
const PH = "what did he build at meetusvr?";

const { browser, page, errors } = await openHarness({
  repo: process.argv[2],
  htmlClass: "js",
  css: `
    body { margin: 0 } main { padding: 160px 0 0 140px; display: grid; gap: 20px; justify-items: start }
    input { width: 420px; font: 13px monospace; border: 1px solid var(--line); padding: 6px 10px; background: none; color: var(--ink) }
    input::placeholder { color: rgb(110, 107, 104) }
    #gone { display: none }
    .js [data-b="ph"]:not(.on)::placeholder { color: transparent }  /* as in swarm.css */
    #probe { position: absolute; visibility: hidden; white-space: pre; font: 13px monospace }`,
  body: `<main>
    <input id="q" placeholder="${PH}" data-b="ph" disabled>
    <input id="empty" placeholder="" data-b="ph">
    <input id="gone" placeholder="${PH}" data-b="ph">
    <span id="probe"></span>
  </main>`,
  imports: `
    import { createAgents } from "/js/agents";
    import { typePh } from "/js/actions/type";
    import { ABORT, setSpeed } from "/js/time";
    window.S = { createAgents, typePh, ABORT, setSpeed, layer: document.getElementById("swarm") };
    window.A = createAgents(S.layer);
    A.forEach((a, i) => a.set(800 + i * 40, 500));`,
});

const hidden = await page.evaluate(() => getComputedStyle(document.getElementById("q"), "::placeholder").color);
check("before: the placeholder is hidden", hidden === "rgba(0, 0, 0, 0)", hidden);

// ---------- typing, frame by frame ----------
{
  const r = await page.evaluate(async () => {
    const el = document.getElementById("q");
    const before = el.outerHTML;
    const rr = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    const left = rr.left + scrollX + parseFloat(cs.borderLeftWidth) + parseFloat(cs.paddingLeft);
    const probe = document.getElementById("probe");
    const width = (text) => { probe.textContent = text; return probe.getBoundingClientRect().width; };
    const frames = [];
    let sampling = true;
    const tick = () => {
      if (el.classList.contains("on")) frames.push({ ph: el.placeholder, x: A[1].x, y: A[1].y });
      if (sampling) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    const t0 = performance.now();
    await S.typePh(A[1], el, { dead: false });
    const ms = performance.now() - t0;
    sampling = false;
    // From the first character: the frame before typing starts still has the cursor where
    // the move left it.
    const typing = frames.slice(frames.findIndex((f) => f.ph.length > 0));
    return {
      ms, before, after: el.outerHTML, on: el.classList.contains("on"),
      shown: getComputedStyle(el, "::placeholder").color,
      lengths: frames.map((f) => f.ph.length),
      off: typing.map((f) => ({ ph: f.ph, dx: f.x - (left + width(f.ph)), dy: f.y - (rr.top + scrollY + rr.height * 0.7) })),
    };
  });
  // The last sample may be one frame short: the final step lands after this frame's read.
  const grows = r.lengths.every((n, i) => !i || n >= r.lengths[i - 1]) && r.lengths[0] < 3 && r.lengths.at(-1) >= PH.length - 3;
  check("the placeholder grows from nothing to its full text", grows && r.lengths.length >= 5, r.lengths.join(","));
  const worst = r.off.reduce((w, o) => (Math.abs(o.dx) > Math.abs(w.dx) ? o : w), { dx: 0 });
  check("the cursor rides the end of the text, at 70% of the input's height", r.off.length > 3 && r.off.every((o) => Math.abs(o.dx) < 1 && Math.abs(o.dy) < 0.5), JSON.stringify(worst));
  check("it ends shown, with the markup exactly as it was", r.on && r.shown === "rgb(110, 107, 104)" && r.after.replace(' class="on"', "") === r.before, JSON.stringify({ after: r.after }));
  check(`about 240 characters a second after the move (${Math.round(r.ms)}ms with the move)`, r.ms < 760 + (PH.length / 240) * 1000 + 120, `${Math.round(r.ms)}`);
}

// ---------- at 2x ----------
{
  const r = await page.evaluate(async () => {
    const el = document.getElementById("q");
    el.classList.remove("on");
    const lengths = [];
    let sampling = true;
    const tick = () => { if (el.classList.contains("on")) lengths.push(el.placeholder.length); if (sampling) requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
    S.setSpeed(2);
    let typedAt = null;
    const watch = () => { if (el.classList.contains("on") && typedAt === null) typedAt = performance.now(); if (sampling) requestAnimationFrame(watch); };
    requestAnimationFrame(watch);
    await S.typePh(A[0], el, { dead: false });
    const typing = performance.now() - typedAt;
    S.setSpeed(1);
    sampling = false;
    return { typing, steps: lengths.length };
  });
  check(`at 2x the typing takes about half as long (${Math.round(r.typing)}ms)`, r.typing < (PH.length / 240) * 1000 / 2 + 50, JSON.stringify(r));
}

// ---------- stopped mid-way ----------
{
  const r = await page.evaluate(async () => {
    const el = document.getElementById("q");
    el.classList.remove("on");
    const T = { dead: false };
    const p = S.typePh(A[2], el, T).then(() => "done", (e) => (e === S.ABORT ? "abort" : String(e)));
    await new Promise((res) => { const w = () => (el.classList.contains("on") && el.placeholder.length > 2 && el.placeholder.length < 20 ? res() : requestAnimationFrame(w)); requestAnimationFrame(w); });
    const partly = el.placeholder;
    T.dead = true;
    return { outcome: await p, partly, ph: el.placeholder, on: el.classList.contains("on") };
  });
  check("stopped mid-way, it rejects with ABORT and puts the full placeholder back", r.outcome === "abort" && r.partly.length < PH.length && r.ph === PH && r.on, JSON.stringify(r));
}

// ---------- nothing to type ----------
{
  const r = await page.evaluate(async () => {
    const x0 = A[0].x;
    await S.typePh(A[0], document.getElementById("empty"), { dead: false });
    await S.typePh(A[0], document.getElementById("gone"), { dead: false });
    return { empty: document.getElementById("empty").classList.contains("on"), gone: document.getElementById("gone").classList.contains("on"), moved: A[0].x !== x0 };
  });
  check("an empty placeholder or an input with no box is just marked built, with no move", r.empty && r.gone && !r.moved, JSON.stringify(r));
}

check("no errors", errors.length === 0, errors.join(" ; "));
await browser.close();
console.log(failed() ? `\n${failed()} failed` : "\nall passed");
process.exit(failed() ? 1 : 0);
