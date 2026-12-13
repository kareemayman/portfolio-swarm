// Slice check: box. The cursor drags a rectangle over an element and the element is built.
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { checker, openHarness } from "./harness.mjs";

const out = join(dirname(fileURLToPath(import.meta.url)), "..", "shots");
const { check, failed } = checker();
const near = (v, want, tol) => Math.abs(v - want) <= tol;

const { browser, page, errors } = await openHarness({
  repo: process.argv[2],
  htmlClass: "js",
  // The build state for boxes from handoff section 6. It ships with the runner slice;
  // here it shows what `.on` will do.
  css: `
    .js [data-b="box"]:not(.on) { border-color: transparent !important; background: transparent !important }
    .js [data-b="box"]:not(.on) > *:not([data-b]) { visibility: hidden }
    main { position: relative; height: 2400px }
    .card { position: absolute; left: 200px; top: 160px; width: 360px; height: 180px; margin: 0;
            border: 1px solid var(--line); background: var(--s1); border-radius: 10px; padding: 16px }
    .card p { margin: 0 }`,
  body: `<main>
    <div class="card" data-b="box" id="card"><p>A card the agent builds</p></div>
    <div class="card" data-b="box" id="low" style="top:1300px"><p>Further down</p></div>
    <div data-b="box" id="gone" style="display:none">not laid out at this width</div>
  </main>`,
  imports: `
    import { createAgents } from "/js/agents";
    import { box } from "/js/actions/box";
    import { ABORT, setSpeed } from "/js/time";
    window.S = { createAgents, box, ABORT, setSpeed, layer: document.getElementById("swarm") };
    window.A = createAgents(S.layer);
    A.forEach((a, i) => a.set(900 + i * 40, 600));

    // Runs box and logs every cursor position with the draft box's state at that moment,
    // and every ripple.
    window.recorded = async (agent, el, T = { dead: false }) => {
      // A finished run's rectangle fades for 400ms; clear it so this run only sees its own.
      S.layer.querySelectorAll(".draft-box").forEach((e) => e.remove());
      const log = { frames: [], ripples: [] };
      const mo = new MutationObserver((ms) => ms.forEach((m) => m.addedNodes.forEach((n) => {
        if (n.classList?.contains("ripple")) log.ripples.push({ x: parseFloat(n.style.left), y: parseFloat(n.style.top), t: performance.now() });
      })));
      mo.observe(S.layer, { childList: true });
      const set = agent.set;
      agent.set = (x, y) => {
        set(x, y);
        const d = S.layer.querySelector(".draft-box");
        log.frames.push({ x, y, d: d && { l: parseFloat(d.style.left), t: parseFloat(d.style.top), w: parseFloat(d.style.width), h: parseFloat(d.style.height), badge: d.querySelector("b").textContent } });
      };
      const r = el.getBoundingClientRect();
      log.rect = { x: r.left + scrollX, y: r.top + scrollY, w: r.width, h: r.height };
      const t0 = performance.now();
      try {
        await S.box(agent, el, T);
        log.outcome = "done";
      } catch (e) {
        log.outcome = e === S.ABORT ? "abort" : String(e);
      }
      log.ms = performance.now() - t0;
      agent.set = set;
      await new Promise((r) => setTimeout(r, 0));
      mo.disconnect();
      const d = S.layer.querySelector(".draft-box");
      const er = el.getBoundingClientRect();
      log.after = { on: el.classList.contains("on"), draft: !!d, fading: !!d?.classList.contains("fade-out"),
        aligned: d ? ["left", "top", "width", "height"].every((k) => Math.abs(d.getBoundingClientRect()[k] - er[k]) <= 0.5) : null };
      return log;
    };`,
});

// ---------- the build ----------
{
  const before = await page.evaluate(() => ({ border: getComputedStyle(card).borderTopColor, text: getComputedStyle(card.querySelector("p")).visibility }));
  check("before: the card has no border and its text is hidden (harness build state)", before.border === "rgba(0, 0, 0, 0)" && before.text === "hidden", JSON.stringify(before));

  const log = await page.evaluate(() => recorded(A[0], card));
  const r = log.rect;
  const drag = log.frames.filter((f) => f.d);
  const first = drag[0];
  const last = drag.at(-1);
  check("box finishes", log.outcome === "done", log.outcome);
  check("the cursor first travels to the top-left corner", log.frames.indexOf(first) > 1 && near(first.x, r.x, 1e-6) && near(first.y, r.y, 1e-6), JSON.stringify(first));
  check("the rectangle starts there at 0 × 0", first.d.w === 0 && first.d.h === 0 && first.d.badge === "0 × 0" && first.d.l === r.x && first.d.t === r.y, JSON.stringify(first.d));
  // style.width reads back rounded to a few decimals, hence 0.01 rather than exact.
  const off = drag.filter((f) => !(near(f.d.w, f.x - r.x, 0.01) && near(f.d.h, f.y - r.y, 0.01) && f.d.l === r.x && f.d.t === r.y));
  check("the cursor rides the rectangle's bottom-right corner", off.length === 0, `${drag.length} frames, ${off.length} off: ${JSON.stringify(off.slice(0, 2))}`);
  check("the badge shows the live size", drag.every((f) => f.d.badge === `${Math.round(f.d.w)} × ${Math.round(f.d.h)}`));
  check("it only grows", drag.every((f, i) => !i || (f.d.w >= drag[i - 1].d.w && f.d.h >= drag[i - 1].d.h)));
  check("it ends at the element's full size", near(last.d.w, r.w, 0.01) && near(last.d.h, r.h, 0.01) && last.d.badge === "360 × 180", last.d.badge);
  check("a click at each corner", log.ripples.length === 2 && near(log.ripples[0].x, r.x, 1e-6) && near(log.ripples[0].y, r.y, 1e-6) && near(log.ripples[1].x, r.x + r.w, 1e-6) && near(log.ripples[1].y, r.y + r.h, 1e-6), JSON.stringify(log.ripples));
  const dragMs = log.ripples[1].t - log.ripples[0].t;
  check("the drag takes 300ms plus 0.35ms per px of width and height (489ms here)", dragMs >= 487 && dragMs <= 535, `${Math.round(dragMs)}ms`);
  check("the rectangle lands exactly on the element", log.after.aligned === true);
  check("the element is built (.on) and the rectangle fades out", log.after.on && log.after.fading, JSON.stringify(log.after));

  const built = await page.evaluate(() => ({ border: getComputedStyle(card).borderTopColor, text: getComputedStyle(card.querySelector("p")).visibility }));
  check("after: border and text show", built.border !== "rgba(0, 0, 0, 0)" && built.text === "visible", JSON.stringify(built));
  await page.waitForTimeout(450);
  check("the rectangle is removed once faded", (await page.evaluate(() => S.layer.querySelectorAll(".draft-box").length)) === 0);
  await page.screenshot({ path: join(out, "box-built.png"), clip: { x: 170, y: 130, width: 480, height: 300 } });
}

// ---------- the long card ----------
{
  const t = await page.evaluate(async () => {
    const el = document.createElement("div");
    el.className = "card";
    el.dataset.b = "box";
    el.style.cssText = "top:420px;width:900px;height:400px";
    document.querySelector("main").append(el);
    const log = await recorded(A[2], el);
    el.remove();
    return log.ripples[1].t - log.ripples[0].t;
  });
  check("a big element's drag is capped at 720ms", t >= 718 && t <= 765, `${Math.round(t)}ms`);
}

// ---------- scrolled ----------
{
  await page.evaluate(() => scrollTo({ top: 1000, behavior: "instant" }));
  const log = await page.evaluate(() => recorded(A[1], low));
  const tip = await page.evaluate(() => {
    const r = A[1].el.querySelector("svg").getBoundingClientRect();
    const e = low.getBoundingClientRect();
    return { dx: r.left + 3 - e.right, dy: r.top + 2 - e.bottom };
  });
  check("scrolled: the rectangle still lands on the element", log.outcome === "done" && log.after.aligned === true, JSON.stringify(log.after));
  check("scrolled: the cursor's tip ends on the element's corner", near(tip.dx, 0, 0.5) && near(tip.dy, 0, 0.5), JSON.stringify(tip));
  await page.evaluate(() => scrollTo({ top: 0, behavior: "instant" }));
}

// ---------- edge cases ----------
{
  const gone = await page.evaluate(async () => {
    const before = [A[0].x, A[0].y];
    const log = await recorded(A[0], document.querySelector("#gone"));
    return { outcome: log.outcome, ms: log.ms, on: log.after.on, draft: log.after.draft, moved: A[0].x !== before[0] || A[0].y !== before[1] };
  });
  check("an element with no box (display: none) is just marked built", gone.outcome === "done" && gone.on && !gone.draft && !gone.moved && gone.ms < 20, JSON.stringify(gone));

  const dead = await page.evaluate(async () => {
    card.classList.remove("on");
    const log = await recorded(A[0], card, { dead: true });
    return { outcome: log.outcome, on: log.after.on, draft: log.after.draft, frames: log.frames.length };
  });
  check("a dead token: rejects, draws nothing, builds nothing", dead.outcome === "abort" && !dead.on && !dead.draft && dead.frames === 0, JSON.stringify(dead));

  const killed = await page.evaluate(async () => {
    card.classList.remove("on");
    const T = { dead: false };
    const run = recorded(A[0], card, T);
    await new Promise((resolve) => {
      const wait = () => (S.layer.querySelector(".draft-box") ? setTimeout(resolve, 150) : requestAnimationFrame(wait));
      wait();
    });
    T.dead = true;
    const log = await run;
    const d = S.layer.querySelector(".draft-box");
    const res = { outcome: log.outcome, on: log.after.on, tmp: !!d?.classList.contains("tmp"), fading: !!d?.classList.contains("fade-out"), w: d && parseFloat(d.style.width) };
    S.layer.querySelectorAll(".tmp").forEach((e) => e.remove());
    return res;
  });
  check("killed mid-drag: rejects with ABORT and the element stays unbuilt", killed.outcome === "abort" && !killed.on, JSON.stringify(killed));
  check("killed mid-drag: the half-drawn rectangle stays, marked tmp, for the runner to clear", killed.tmp && !killed.fading && killed.w > 0 && killed.w < 360, JSON.stringify(killed));

  const fast = await page.evaluate(async () => {
    card.classList.remove("on");
    S.setSpeed(2);
    const log = await recorded(A[0], card);
    S.setSpeed(1);
    return log.ripples[1].t - log.ripples[0].t;
  });
  check("at 2x the drag takes half as long", fast >= 243 && fast <= 290, `${Math.round(fast)}ms`);
}

// ---------- pictures ----------
for (const theme of ["dark", "light"]) {
  await page.evaluate((t) => {
    S.layer.querySelectorAll(".draft-box, .ripple").forEach((e) => e.remove());
    document.documentElement.dataset.theme = t;
    card.classList.remove("on");
    A[0].set(520, 420);
    window.run = S.box(A[0], card, { dead: false });
  }, theme);
  await page.waitForSelector("#swarm .draft-box:not(.fade-out)");
  await page.waitForTimeout(200);
  await page.screenshot({ path: join(out, `box-drag-${theme}.png`), clip: { x: 170, y: 130, width: 480, height: 300 } });
  await page.evaluate(() => window.run);
}

check("no errors in the page", errors.length === 0, errors.join(" ; "));
await browser.close();
console.log(failed() ? `\n${failed()} failed` : "\nall passed");
process.exit(failed() ? 1 : 0);
