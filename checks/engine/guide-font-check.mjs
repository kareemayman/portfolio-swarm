// Slice check: vguide, hline and font, on a bare page with the site's CSS.
import { checker, openHarness } from "./harness.mjs";

const { check, failed } = checker();
const near = (v, want, tol) => Math.abs(v - want) <= tol;

const run = async (viewport) =>
  openHarness({
    repo: process.argv[2],
    viewport,
    css: `
      body { margin: 0 }
      main { padding: 120px 0 0 120px }
      #nav { width: 900px; height: 60px; border-bottom: 1px solid var(--line) }
      .js #nav:not(.on) { border-bottom-color: transparent }
      .name { font: 800 96px/0.9 var(--font-raleway); letter-spacing: -0.045em; margin: 40px 0 0; min-height: 30px }
      .name.draft { font-family: var(--f-draft); font-weight: 400; letter-spacing: 0 }
      #after { margin: 0 }
      #hidden { display: none }`,
    htmlClass: "js",
    body: `<main><div id="nav" data-b="line"></div><h1 class="name" id="name" data-b="text">Kareem Ayman</h1><p id="after">Below the name.</p><div id="hidden" data-b="line"></div></main>`,
    imports: `
      import { createAgents } from "/js/agents";
      import { vguide, hline } from "/js/actions/guide";
      import { font } from "/js/actions/font";
      import { type } from "/js/actions/type";
      import { lockSize } from "/js/dom";
      import { ABORT, setSpeed } from "/js/time";
      window.S = { createAgents, vguide, hline, font, type, lockSize, ABORT, setSpeed, layer: document.getElementById("swarm") };
      window.A = createAgents(S.layer);
      A.forEach((a, i) => a.set(700 + i * 40, 500));
      // Logs every cursor position with the time.
      window.trace = (a) => { const log = []; const set = a.set; a.set = (x, y) => (log.push({ x, y, t: performance.now() }), set(x, y)); return { log, stop: () => (a.set = set) }; };`,
  });

// ---------- vguide ----------
{
  const { browser, page, errors } = await run({ width: 1280, height: 800 });
  const r = await page.evaluate(async () => {
    const a = A[0];
    const tr = trace(a);
    const seen = [];
    const mo = new MutationObserver(() => { const g = S.layer.querySelector(".guide.v"); if (g) seen.push({ left: parseFloat(g.style.left), cursorX: a.x, t: performance.now() }); });
    mo.observe(S.layer, { subtree: true, attributes: true, attributeFilter: ["style"] });
    const t0 = performance.now();
    const g = await S.vguide(a, 120, 200, 600, { dead: false });
    const t1 = performance.now();
    mo.disconnect();
    tr.stop();
    return {
      ms: t1 - t0, left: parseFloat(g.style.left), top: parseFloat(g.style.top), height: parseFloat(g.style.height),
      label: g.textContent, attached: g.isConnected, fading: g.classList.contains("fade-out"),
      firstLeft: seen[0]?.left, rides: seen.every((s) => near(s.left, s.cursorX, 0.5)), cursor: { x: a.x, y: a.y }, color: getComputedStyle(g).backgroundColor,
    };
    function near(v, w, t) { return Math.abs(v - w) <= t; }
  });
  check("vguide: comes in from the left edge of the viewport to x, spanning y0 to y1", near(r.firstLeft, 6, 1) && near(r.left, 120, 0.01) && r.top === 200 && r.height === 400, JSON.stringify(r));
  check("vguide: labelled with its position", r.label === "left edge · 120px", r.label);
  check("vguide: the cursor rides the guide, 60px below its top", r.rides && near(r.cursor.x, 120, 0.01) && near(r.cursor.y, 260, 0.01), JSON.stringify(r.cursor));
  check("vguide: the guide stays for the caller to fade", r.attached && !r.fading);
  check("vguide: in the agent's color", r.color === "rgb(110, 168, 255)", r.color);

  // ---------- hline ----------
  const h = await page.evaluate(async () => {
    const a = A[1];
    const nav = document.getElementById("nav");
    const nr = nav.getBoundingClientRect();
    const widths = [];
    const mo = new MutationObserver(() => { const l = S.layer.querySelector(".guide.h:not(.fade-out)"); if (l && l.style.width) widths.push({ w: parseFloat(l.style.width), cursorX: a.x, onYet: nav.classList.contains("on") }); });
    mo.observe(S.layer, { subtree: true, attributes: true, attributeFilter: ["style"] });
    const before = getComputedStyle(nav).borderBottomColor;
    await S.hline(a, nav, { dead: false });
    mo.disconnect();
    const line = S.layer.querySelector(".guide.h");
    const res = {
      before, after: getComputedStyle(nav).borderBottomColor, on: nav.classList.contains("on"),
      lineTop: parseFloat(line.style.top), lineLeft: parseFloat(line.style.left), navBottom: nr.bottom + scrollY, navLeft: nr.left + scrollX, navW: nr.width,
      grows: widths.every((w, i) => !i || w.w >= widths[i - 1].w), first: widths[0]?.w, last: widths.at(-1)?.w,
      rides: widths.every((w) => Math.abs(w.cursorX - (nr.left + scrollX + w.w)) < 0.5), onlyAtEnd: widths.every((w) => !w.onYet), fading: line.classList.contains("fade-out"),
    };
    await new Promise((r) => setTimeout(r, 450));
    res.removed = !S.layer.querySelector(".guide.h");
    const hidden = document.getElementById("hidden");
    await S.hline(a, hidden, { dead: false });
    res.hiddenOn = hidden.classList.contains("on");
    return res;
  });
  check("hline: a line runs from the bottom-left corner along the bottom edge", near(h.lineLeft, h.navLeft, 0.01) && near(h.lineTop, h.navBottom - 1, 0.01) && h.grows && h.first < 40 && near(h.last, h.navW, 0.01), JSON.stringify(h));
  check("hline: the cursor rides the line's end", h.rides);
  check("hline: the border appears only once the line is drawn", h.onlyAtEnd && h.on && h.before === "rgba(0, 0, 0, 0)" && h.after !== h.before, JSON.stringify({ before: h.before, after: h.after }));
  check("hline: then the line fades and goes", h.fading && h.removed);
  check("hline: an element with no box is just marked built", h.hiddenOn);
  check("no errors (vguide, hline)", errors.length === 0, errors.join(" ; "));
  await browser.close();
}

// ---------- font ----------
for (const width of [1280, 390]) {
  const { browser, page, errors } = await run({ width, height: 800 });
  const r = await page.evaluate(async () => {
    const a = A[0];
    const name = document.getElementById("name");
    const after = document.getElementById("after");
    const below0 = after.getBoundingClientRect().top;
    name.style.minHeight = "30px"; // a size the page set itself
    await S.type(a, name, { dead: false }, { draft: true, keep: true });
    const typed = { draft: name.classList.contains("draft"), family: getComputedStyle(name).fontFamily, minH: name.style.minHeight, below: after.getBoundingClientRect().top };
    const hl = [];
    let picker = null;
    const mo = new MutationObserver(() => {
      picker ??= S.layer.querySelector(".pop");
      const hi = picker?.querySelector(".opt.hi")?.textContent;
      if (hi && hl.at(-1) !== hi) hl.push(hi);
    });
    mo.observe(S.layer, { subtree: true, childList: true, attributes: true, attributeFilter: ["class"] });
    const t0 = performance.now();
    await S.font(a, name, { dead: false });
    const ms = performance.now() - t0;
    mo.disconnect();
    const pr = picker.getBoundingClientRect();
    const res = {
      typed, hl, ms, options: [...picker.querySelectorAll(".opt")].map((o) => o.textContent),
      pickerRight: pr.right, viewport: innerWidth, pickerFading: picker.classList.contains("fade-out"),
      draftAfter: name.classList.contains("draft"), familyAfter: getComputedStyle(name).fontFamily, minHAfter: name.style.minHeight,
      swapping: name.classList.contains("swarm-swap"), animation: getComputedStyle(name).animationName, below: after.getBoundingClientRect().top, below0,
    };
    await new Promise((r) => setTimeout(r, 650));
    res.swapLater = name.classList.contains("swarm-swap");
    res.pickerGone = !S.layer.querySelector(".pop");
    return res;
  });
  const w = `font at ${width}`;
  check(`${w}: typed in the draft font, and the lock is kept for the swap`, r.typed.draft && /Times/.test(r.typed.family) && r.typed.minH !== "30px", JSON.stringify(r.typed));
  check(`${w}: the picker offers Times New Roman, Inter and Raleway, and steps down to Raleway`, r.options.join() === "Times New Roman · 400,Inter · 600,Raleway · 800" && r.hl.join(" > ") === "Times New Roman · 400 > Inter · 600 > Raleway · 800", r.hl.join(" > "));
  check(`${w}: the picker stays inside the viewport`, r.pickerRight <= r.viewport - 8 + 0.5, `${Math.round(r.pickerRight)} of ${r.viewport}`);
  check(`${w}: then the real font comes in with a short blur, and the page's own min-height is back`, !r.draftAfter && !/Times/.test(r.familyAfter) && r.swapping && r.animation === "swarm-swap" && r.minHAfter === "30px", JSON.stringify(r));
  check(`${w}: the swap class goes once the blur is done; the picker fades and goes`, !r.swapLater && r.pickerFading && r.pickerGone);
  check(`${w}: nothing below the name moved`, Math.abs(r.below - r.below0) < 0.5 && Math.abs(r.typed.below - r.below0) < 0.5, `${r.below0} → ${r.typed.below} → ${r.below}`);
  if (width === 1280) check(`${w}: about 1.1s after reaching the picker (${Math.round(r.ms)}ms with the move)`, r.ms > 1080 && r.ms < 1080 + 760 + 120, `${Math.round(r.ms)}ms`);
  check(`no errors (${w})`, errors.length === 0, errors.join(" ; "));

  if (width === 1280) {
    // 2x, and stopping mid-way.
    const s = await page.evaluate(async () => {
      const a = A[0];
      const name = document.getElementById("name");
      name.classList.add("draft");
      S.setSpeed(2);
      const t0 = performance.now();
      await S.font(a, name, { dead: false });
      const fast = performance.now() - t0;
      S.setSpeed(1);
      await new Promise((r) => setTimeout(r, 700));
      S.layer.querySelectorAll(".tmp").forEach((e) => e.remove());
      name.classList.add("draft");
      S.lockSize(name, 200);
      const T = { dead: false };
      const p = S.font(a, name, T).then(() => "done", (e) => (e === S.ABORT ? "abort" : String(e)));
      await new Promise((r) => setTimeout(r, 900));
      T.dead = true;
      const outcome = await p;
      await new Promise((r) => setTimeout(r, 700));
      return { fast, outcome, draft: name.classList.contains("draft"), swap: name.classList.contains("swarm-swap"), minH: name.style.minHeight };
    });
    check(`font at 2x takes about half as long (${Math.round(s.fast)}ms)`, s.fast < 1080, `${Math.round(s.fast)}ms`);
    check("font stopped mid-way rejects with ABORT and swaps nothing: the runner finishes the section", s.outcome === "abort" && s.draft && !s.swap && s.minH === "200px", JSON.stringify(s));
  }
  await browser.close();
}

console.log(failed() ? `\n${failed()} failed` : "\nall passed");
process.exit(failed() ? 1 : 0);
