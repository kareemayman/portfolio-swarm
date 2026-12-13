// Slice check: sweep, on a bare page with the site's CSS.
import { checker, openHarness } from "./harness.mjs";

const { check, failed } = checker();

const { browser, page, errors } = await openHarness({
  repo: process.argv[2],
  htmlClass: "js",
  css: `
    body { margin: 0 } main { padding: 120px 0 0 120px; width: 640px }
    ul { list-style: none; margin: 0; padding: 0 }
    .row { display: grid; grid-template-columns: 96px 1fr 20px; gap: 18px; padding: 17px 6px; border-top: 1px solid var(--line-2); color: inherit; text-decoration: none }
    #gone { display: none }
    .js [data-b="row"]:not(.on) { clip-path: inset(0 100% 0 0); pointer-events: none }  /* as in swarm.css */`,
  body: `<main><ul>
    <li><a class="row" id="r1" href="#a" style="--c: var(--fe)" data-b="row"><span>MeetusVR</span><span>Tseppas</span><span>→</span></a></li>
    <li><a class="row" id="r2" href="#b" style="--c:var(--be)" data-b="row"><span>Side project</span><span>Type Beat Beast</span><span>→</span></a></li>
    <li><a class="row" id="gone" href="#c" data-b="row"><span>Hidden</span><span>Gone</span><span>→</span></a></li>
    <li><a class="row" id="r3" href="#d" data-b="row"><span>Freelance</span><span>Vantage</span><span>→</span></a></li>
  </ul></main>`,
  imports: `
    import { createAgents } from "/js/agents";
    import { sweep } from "/js/actions/sweep";
    import { ABORT, setSpeed } from "/js/time";
    window.S = { createAgents, sweep, ABORT, setSpeed, layer: document.getElementById("swarm") };
    window.A = createAgents(S.layer);
    A.forEach((a, i) => a.set(800 + i * 40, 500));`,
});

const hidden = await page.evaluate(() => getComputedStyle(document.getElementById("r1")).clipPath);
check("before: a row is covered", hidden === "inset(0px 100% 0px 0px)", hidden);

// ---------- a sweep, frame by frame ----------
{
  const r = await page.evaluate(async () => {
    const rows = [...document.querySelectorAll(".row")];
    const before = rows.map((e) => e.getAttribute("style"));
    const rects = rows.map((e) => { const b = e.getBoundingClientRect(); return { x: b.left + scrollX, y: b.top + scrollY, w: b.width, h: b.height }; });
    const frames = [];
    let sampling = true;
    const tick = () => {
      rows.forEach((e, i) => e.style.clipPath && frames.push({ i, clip: e.style.clipPath, x: A[1].x, y: A[1].y }));
      if (sampling) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    const order = [];
    const mo = new MutationObserver((ms) => ms.forEach((m) => m.target.classList.contains("on") && !order.includes(m.target.id) && order.push(m.target.id)));
    mo.observe(document.querySelector("main"), { subtree: true, attributes: true, attributeFilter: ["class"] });
    const t0 = performance.now();
    await S.sweep(A[1], rows, { dead: false });
    const ms = performance.now() - t0;
    sampling = false;
    mo.disconnect();
    return { before, after: rows.map((e) => e.getAttribute("style")), allOn: rows.every((e) => e.classList.contains("on")), frames, rects, order, ms };
  });
  // Near the end the browser writes tiny values in exponent form (1.8e-06%).
  const shown = (f) => 1 - parseFloat(f.clip.match(/inset\(0(?:px)? ([\d.e+-]+)%/)[1]) / 100;
  const off = r.frames.map((f) => { const b = r.rects[f.i]; return { dx: Math.abs(b.x + b.w * shown(f) - f.x), dy: Math.abs(b.y + b.h / 2 - f.y) }; });
  check("the row is uncovered exactly up to the cursor, which rides along its middle", r.frames.length > 20 && off.every((o) => o.dx < 1 && o.dy < 0.5), JSON.stringify({ frames: r.frames.length, worst: off.reduce((w, o) => (o.dx > w.dx ? o : w), { dx: 0 }) }));
  const per = [0, 1, 3].map((i) => r.frames.filter((f) => f.i === i).map(shown));
  check("each row is uncovered from the left, all the way across", per.every((s) => s.length > 5 && s[0] < 0.1 && s.every((v, j) => !j || v >= s[j - 1]) && s.at(-1) > 0.9), per.map((s) => `${s.length} frames ${s[0]?.toFixed(2)}→${s.at(-1)?.toFixed(2)}`).join(", "));
  check("one row at a time, in order", r.order.join() === "r1,r2,gone,r3", r.order.join());
  check("a row with no box is just marked built", r.allOn && !r.frames.some((f) => f.i === 2));
  check("every row ends with its inline style exactly as the server sent it", r.after.every((s, i) => s === r.before[i]), JSON.stringify(r.after));
  check(`about 460ms a row (${Math.round(r.ms)}ms for three)`, r.ms > 3 * 460 - 80 && r.ms < 3 * 460 + 250, `${Math.round(r.ms)}`);
}

// ---------- at 2x ----------
{
  const ms = await page.evaluate(async () => {
    const rows = [...document.querySelectorAll(".row")];
    rows.forEach((e) => e.classList.remove("on"));
    S.setSpeed(2);
    const t0 = performance.now();
    await S.sweep(A[0], rows, { dead: false });
    S.setSpeed(1);
    return performance.now() - t0;
  });
  check(`at 2x it takes about half as long (${Math.round(ms)}ms)`, ms < 3 * 230 + 150, `${Math.round(ms)}`);
}

// ---------- stopped mid-sweep ----------
{
  const r = await page.evaluate(async () => {
    const rows = [...document.querySelectorAll(".row")];
    rows.forEach((e) => e.classList.remove("on"));
    const r1 = rows[0];
    const before = r1.getAttribute("style");
    const T = { dead: false };
    const p = S.sweep(A[2], rows, T).then(() => "done", (e) => (e === S.ABORT ? "abort" : String(e)));
    await new Promise((res) => { const w = () => (r1.style.clipPath && parseFloat(r1.style.clipPath.match(/([\d.]+)%/)[1]) < 70 ? res() : requestAnimationFrame(w)); requestAnimationFrame(w); });
    T.dead = true;
    const outcome = await p;
    return { outcome, on: r1.classList.contains("on"), style: r1.getAttribute("style"), before, clip: getComputedStyle(r1).clipPath, next: rows[1].classList.contains("on") };
  });
  check("stopped mid-sweep, it rejects with ABORT and leaves the row uncovered, its style as sent", r.outcome === "abort" && r.on && r.style === r.before && r.clip === "none", JSON.stringify(r));
  check("and the rows after it are left for the runner to finish", !r.next);
}

check("no errors", errors.length === 0, errors.join(" ; "));
await browser.close();
console.log(failed() ? `\n${failed()} failed` : "\nall passed");
process.exit(failed() ? 1 : 0);
