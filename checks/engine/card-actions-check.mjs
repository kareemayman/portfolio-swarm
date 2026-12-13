// Slice check: fill, tag and chips, on a bare page with the site's CSS.
import { checker, openHarness } from "./harness.mjs";

const { check, failed } = checker();
const near = (v, want, tol) => Math.abs(v - want) <= tol;

const { browser, page, errors } = await openHarness({
  repo: process.argv[2],
  htmlClass: "js",
  css: `
    body { margin: 0 } main { padding: 120px 0 0 120px; display: grid; gap: 24px; justify-items: start }
    #thumb { width: 320px; aspect-ratio: 16/10; background: var(--s2) }
    .tag { font: 400 10.5px/1 var(--font-space-mono); padding: 5px 7px; border-radius: 4px; color: var(--c, var(--ink-3)); border: 1px solid color-mix(in srgb, var(--c, var(--ink-3)) 45%, transparent); transition: color .3s, border-color .3s }
    .chips { display: flex; gap: 6px } .chip { font: 400 11px/1 var(--font-space-mono); padding: 6px 8px; background: var(--s2) }
    #gonechip { display: none }
    .js [data-b="fill"]:not(.on), .js [data-b="chip"]:not(.on) { opacity: 0; transform: scale(.85) }
    .js [data-b="tag"]:not(.on) { opacity: 0; --c: initial !important }  /* as in swarm.css */`,
  body: `<main>
    <div id="thumb" data-b="fill"></div>
    <span class="tag" id="tagBe" style="--c: var(--be)" data-b="tag">Open source · Desktop</span>
    <span class="tag" id="tagOdd" style="--c: var(--nope)" data-b="tag">Odd color</span>
    <div class="chips"><span class="chip" data-b="chip">React</span><span class="chip" data-b="chip">Next.js</span><span class="chip" id="gonechip" data-b="chip">Hidden</span><span class="chip" data-b="chip">Maps</span></div>
  </main>`,
  imports: `
    import { createAgents } from "/js/agents";
    import { fill } from "/js/actions/fill";
    import { tag } from "/js/actions/tag";
    import { chips } from "/js/actions/chips";
    import { ABORT, setSpeed } from "/js/time";
    window.S = { createAgents, fill, tag, chips, ABORT, setSpeed, layer: document.getElementById("swarm") };
    window.A = createAgents(S.layer);
    A.forEach((a, i) => a.set(800 + i * 40, 500));
    window.colorOf = (v) => { const d = document.createElement("i"); d.style.color = v; document.body.append(d); const c = getComputedStyle(d).color; d.remove(); return c; };`,
});

// ---------- fill ----------
{
  const r = await page.evaluate(async () => {
    const el = document.getElementById("thumb");
    const rr = el.getBoundingClientRect();
    let sel = null, onAt = null, selAt = null;
    const mo = new MutationObserver(() => {
      const s = S.layer.querySelector(".sel:not(.fade-out)");
      if (s && !sel) { sel = { left: parseFloat(s.style.left), top: parseFloat(s.style.top), w: parseFloat(s.style.width), h: parseFloat(s.style.height), tab: s.textContent, cursor: { x: A[0].x, y: A[0].y } }; selAt = performance.now(); }
      if (!onAt && el.classList.contains("on")) onAt = performance.now();
    });
    mo.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["class"] });
    await S.fill(A[0], el, { dead: false });
    const fading = !!S.layer.querySelector(".sel.fade-out");
    mo.disconnect();
    return { sel, rect: { x: rr.left + scrollX, y: rr.top + scrollY, w: rr.width, h: rr.height }, wait: onAt - selAt, on: el.classList.contains("on"), fading };
  });
  check("fill: an outline exactly over the element, tagged 'frontend · placing image'", near(r.sel.left, r.rect.x, 0.01) && near(r.sel.top, r.rect.y, 0.01) && near(r.sel.w, r.rect.w, 0.01) && near(r.sel.h, r.rect.h, 0.01) && r.sel.tab === "frontend · placing image", JSON.stringify(r.sel));
  check("fill: the cursor points at the middle, a little low", near(r.sel.cursor.x, r.rect.x + r.rect.w / 2, 0.01) && near(r.sel.cursor.y, r.rect.y + r.rect.h * 0.55, 0.01));
  check(`fill: built after a beat (${Math.round(r.wait)}ms), then the outline fades`, r.on && near(r.wait, 260, 40) && r.fading, JSON.stringify(r));
  const label = await page.evaluate(async () => {
    const el = document.getElementById("thumb");
    el.classList.remove("on");
    let tab = null;
    const mo = new MutationObserver(() => { const s = S.layer.querySelector(".sel:not(.fade-out) span"); if (s && !tab) tab = s.textContent; });
    mo.observe(S.layer, { subtree: true, childList: true });
    await S.fill(A[1], el, { dead: false }, "placing waveform");
    mo.disconnect();
    return tab;
  });
  check("fill: another label when given one", label === "backend · placing waveform", label);
}

// ---------- tag ----------
{
  const r = await page.evaluate(async () => {
    const el = document.getElementById("tagBe");
    const grey = colorOf("var(--ink-3)"), be = colorOf("var(--be)");
    let firstSeen = null, picker = null;
    const mo = new MutationObserver(() => {
      if (!firstSeen && el.classList.contains("on")) firstSeen = { color: getComputedStyle(el).color, unpicked: el.classList.contains("swarm-unpicked") };
      picker ??= S.layer.querySelector(".pop");
    });
    mo.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["class"] });
    await S.tag(A[1], el, { dead: false });
    mo.disconnect();
    const swatches = [...picker.querySelectorAll(".sw i")];
    const res = { firstSeen, grey, be, count: swatches.length, picked: swatches.findIndex((s) => s.classList.contains("hi")), bgs: swatches.map((s) => s.style.background), unpicked: el.classList.contains("swarm-unpicked"), style: el.getAttribute("style"), fading: picker.classList.contains("fade-out") };
    await new Promise((res2) => setTimeout(res2, 400)); // the tag's own 0.3s color transition
    res.end = getComputedStyle(el).color;
    return res;
  });
  check("tag: it appears grey, before its color is picked", r.firstSeen?.unpicked && r.firstSeen.color === r.grey, JSON.stringify(r.firstSeen));
  check("tag: five swatches, all tokens, and the cursor picks the tag's own (backend pink)", r.count === 5 && r.picked === 1 && r.bgs.every((b) => b.startsWith("var(--")), JSON.stringify({ picked: r.picked, bgs: r.bgs }));
  check("tag: it ends in its own color, with the server's inline style untouched, and the swatches fade", r.end === r.be && !r.unpicked && r.style === "--c: var(--be)" && r.fading, JSON.stringify({ end: r.end, be: r.be, style: r.style }));
  const odd = await page.evaluate(async () => {
    let picked = null;
    const mo = new MutationObserver(() => { const s = [...S.layer.querySelectorAll(".pop .sw i")]; const i = s.findIndex((x) => x.classList.contains("hi")); if (i >= 0 && picked === null) picked = i; });
    mo.observe(S.layer, { subtree: true, childList: true, attributes: true, attributeFilter: ["class"] });
    await S.tag(A[2], document.getElementById("tagOdd"), { dead: false });
    mo.disconnect();
    return picked;
  });
  check("tag: a color not on offer picks the first swatch", odd === 0, String(odd));
  const stopped = await page.evaluate(async () => {
    const el = document.getElementById("tagBe");
    el.classList.remove("on");
    const T = { dead: false };
    const p = S.tag(A[0], el, T).then(() => "done", (e) => (e === S.ABORT ? "abort" : String(e)));
    await new Promise((res) => { const w = () => (el.classList.contains("swarm-unpicked") ? res() : requestAnimationFrame(w)); requestAnimationFrame(w); });
    T.dead = true;
    return { outcome: await p, unpicked: el.classList.contains("swarm-unpicked") };
  });
  check("tag: stopped mid-way, it rejects with ABORT and is left in its own color", stopped.outcome === "abort" && !stopped.unpicked, JSON.stringify(stopped));
}

// ---------- chips ----------
{
  const r = await page.evaluate(async () => {
    const els = [...document.querySelectorAll(".chip")];
    const order = [];
    const clicks = [];
    const mo = new MutationObserver((ms) => ms.forEach((m) => {
      if (m.type === "attributes" && m.target.classList.contains("on") && !order.includes(m.target.textContent)) order.push(m.target.textContent);
      m.addedNodes?.forEach((n) => n.classList?.contains("ripple") && clicks.push({ x: parseFloat(n.style.left), y: parseFloat(n.style.top) }));
    }));
    mo.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["class"] });
    const t0 = performance.now();
    await S.chips(A[2], els, { dead: false });
    const ms = performance.now() - t0;
    mo.disconnect();
    const centers = els.filter((c) => c.getClientRects().length).map((c) => { const b = c.getBoundingClientRect(); return { x: b.left + b.width / 2 + scrollX, y: b.top + b.height / 2 + scrollY }; });
    return { order, clicks, centers, ms, allOn: els.every((c) => c.classList.contains("on")) };
  });
  const clickedOnEach = r.centers.every((c, i) => r.clicks[i] && Math.abs(r.clicks[i].x - c.x) < 0.5 && Math.abs(r.clicks[i].y - c.y) < 0.5);
  check("chips: they pop in one by one, in order, each with a click at its centre", r.order.join() === "React,Next.js,Hidden,Maps" && clickedOnEach && r.clicks.length === 3, JSON.stringify({ order: r.order, clicks: r.clicks.length }));
  check("chips: a chip with no box is just marked built, with no click", r.allOn);
  check(`chips: about 240ms a chip (${Math.round(r.ms)}ms for three)`, r.ms > 3 * 240 - 60 && r.ms < 3 * 240 + 200, `${Math.round(r.ms)}`);
  const fast = await page.evaluate(async () => {
    const els = [...document.querySelectorAll(".chip")];
    els.forEach((c) => c.classList.remove("on"));
    S.setSpeed(2);
    const t0 = performance.now();
    await S.chips(A[0], els, { dead: false });
    S.setSpeed(1);
    return performance.now() - t0;
  });
  check(`chips at 2x take about half as long (${Math.round(fast)}ms)`, fast < 3 * 120 + 120, `${Math.round(fast)}`);
}

check("no errors", errors.length === 0, errors.join(" ; "));
await browser.close();
console.log(failed() ? `\n${failed()} failed` : "\nall passed");
process.exit(failed() ? 1 : 0);
