// Slice check: the stack. frontend types the heading and the Frontend row, backend and ai
// their rows a beat apart: each row's label typed, then its chips popped in.
import { chromium } from "playwright-core";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const base = process.argv[2] ?? "http://localhost:3111";
const slow = !base.includes("3111");
const out = join(dirname(fileURLToPath(import.meta.url)), "..", "shots");
let failed = 0;
const check = (name, ok, detail = "") => {
  if (!ok) failed++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  — " + detail : ""}`);
};
const browser = await chromium.launch({ channel: "msedge", headless: true });

const probe = () => {
  window.__s = { typedBy: {}, ripples: [], chipsOrder: [], firstCaret: {}, shifts: [] };
  const agentOf = (c) => ({ "var(--fe)": "fe", "var(--be)": "be", "var(--ai)": "ai" })[c] ?? c;
  new PerformanceObserver((l) => l.getEntries().forEach((e) => window.__s.shifts.push({ value: e.value, kinds: e.sources.map((s) => {
    const n = s.node; if (!n) return "gone";
    const el = n.nodeType === 1 ? n : n.parentElement;
    if (el.classList.contains("swarm-caret")) return "caret";
    if (el.closest("#swarm")) return "overlay";
    if (el.closest('[aria-label="Build controls"]')) return "bar";
    if (el.closest('[data-b="text"], [data-b="count"]')) return "typed";
    return (el.tagName + "." + el.className).slice(0, 50);
  }) }))).observe({ type: "layout-shift", buffered: true });
  const go = () => {
    const stack = document.getElementById("stack");
    const layer = document.getElementById("swarm");
    if (!stack || !layer) return requestAnimationFrame(go);
    const labels = [...stack.querySelectorAll('span[data-b="text"]')];
    const rowOf = (el) => labels.findIndex((l) => l.parentElement.contains(el));
    new MutationObserver((ms) => {
      for (const m of ms) {
        for (const n of m.addedNodes) if (n.classList?.contains("swarm-caret")) {
          const key = n.closest("h2") ? "heading" : `row${rowOf(n)}`;
          const who = agentOf(n.style.getPropertyValue("--c"));
          (window.__s.typedBy[key] ??= new Set()).add(who);
          window.__s.firstCaret[who] ??= performance.now();
        }
        if (m.type === "attributes" && m.target.dataset.b === "chip" && m.target.classList.contains("on") && !window.__s.chipsOrder.includes(m.target)) window.__s.chipsOrder.push(m.target);
      }
    }).observe(stack, { subtree: true, childList: true, attributes: true, attributeFilter: ["class"] });
    new MutationObserver((ms) => ms.forEach((m) => m.addedNodes.forEach((n) => {
      if (n.classList?.contains("ripple")) window.__s.ripples.push({ c: agentOf(n.style.getPropertyValue("--c")), x: parseFloat(n.style.left), y: parseFloat(n.style.top) });
    }))).observe(layer, { childList: true });
  };
  go();
};

const ALL = "[data-swarm='stack'] [data-b], [data-swarm='stack'][data-b]";
const heroBuilt = (page) => page.waitForFunction(() => [...document.querySelectorAll("[data-swarm='hero'] [data-b]")].every((e) => e.classList.contains("on")) && !document.querySelector("#swarm .tmp"), null, { timeout: slow ? 40000 : 15000 });
const stackBuilt = (page) => page.waitForFunction((all) => [...document.querySelectorAll(all)].every((e) => e.classList.contains("on")) && !document.querySelector("#swarm .tmp"), ALL, { timeout: slow ? 60000 : 30000 });
const snapshot = (page) => page.evaluate((all) => [...document.querySelectorAll(all)].map((e) => {
  const c = e.cloneNode(true);
  for (const x of [c, ...c.querySelectorAll("*")]) { x.classList.remove("on"); if (x.getAttribute("class") === "") x.removeAttribute("class"); x.removeAttribute("data-built"); }
  let x = 0, y = 0;
  for (let n = e; n; n = n.offsetParent) { x += n.offsetLeft; y += n.offsetTop; }
  return { html: c.outerHTML, rect: [x, y, e.offsetWidth, e.offsetHeight] };
}), ALL);
// The section at the top of the screen, so Right now above it is past and finished.
const scrollToStack = (page, offset = 0) => page.evaluate((o) => scrollTo({ top: document.getElementById("stack").getBoundingClientRect().top + scrollY - o, behavior: "instant" }), offset);

async function open(viewport = { width: 1280, height: 800 }, extra = {}) {
  const ctx = await browser.newContext({ viewport, ...extra });
  await ctx.addInitScript(probe);
  const page = await ctx.newPage();
  const errors = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text().slice(0, 200)));
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(base + "/", { waitUntil: "domcontentloaded" });
  return { ctx, page, errors };
}

// ---------- at 1280 ----------
{
  const { ctx, page, errors } = await open();
  await heroBuilt(page);
  const hidden = await page.evaluate(() => {
    const stack = document.getElementById("stack");
    return {
      heading: getComputedStyle(stack.querySelector("h2")).opacity,
      labels: [...stack.querySelectorAll('span[data-b="text"]')].map((l) => getComputedStyle(l).opacity),
      chips: [...stack.querySelectorAll('[data-b="chip"]')].map((c) => getComputedStyle(c).opacity),
    };
  });
  check("before it builds: the heading, the three labels and every chip hidden", hidden.heading === "0" && hidden.labels.length === 3 && hidden.labels.every((o) => o === "0") && hidden.chips.length > 6 && hidden.chips.every((o) => o === "0"), JSON.stringify({ heading: hidden.heading, labels: hidden.labels, chips: hidden.chips.length }));
  const before = await snapshot(page);
  await page.evaluate(() => { window.__s.shifts.length = 0; });
  await scrollToStack(page);
  await page.waitForFunction(() => /building stack/.test(document.querySelector('[aria-label="Build controls"]')?.textContent ?? ""), null, { timeout: 5000 });
  check("scrolled into view, the bar says 'building stack'", true);
  await page.waitForFunction(() => window.__s.chipsOrder.length >= 4, null, { timeout: 15000, polling: "raf" });
  await page.screenshot({ path: join(out, "stack-chips.png"), clip: { x: 0, y: 0, width: 1280, height: 800 } });
  await stackBuilt(page);
  const after = await snapshot(page);
  const w = await page.evaluate(() => {
    const stack = document.getElementById("stack");
    const labels = [...stack.querySelectorAll('span[data-b="text"]')];
    const centre = (el) => { const r = el.getBoundingClientRect(); return { x: r.left + scrollX + r.width / 2, y: r.top + scrollY + r.height / 2 }; };
    const rows = labels.map((l) => [...l.parentElement.querySelectorAll('[data-b="chip"]')]);
    return {
      typedBy: Object.fromEntries(Object.entries(window.__s.typedBy).map(([k, v]) => [k, [...v].join()])),
      chipAgents: rows.map((chips) => chips.map((c) => { const p = centre(c); return window.__s.ripples.find((r) => Math.abs(r.x - p.x) < 1 && Math.abs(r.y - p.y) < 1)?.c ?? "none"; })),
      inOrder: rows.every((chips) => chips.every((c, i) => !i || window.__s.chipsOrder.indexOf(c) > window.__s.chipsOrder.indexOf(chips[i - 1]))),
      firstCaret: window.__s.firstCaret,
      shifts: window.__s.shifts,
    };
  });
  check("frontend types the heading and the Frontend label, backend the Backend label, ai the AI label", w.typedBy.heading === "fe" && w.typedBy.row0 === "fe" && w.typedBy.row1 === "be" && w.typedBy.row2 === "ai", JSON.stringify(w.typedBy));
  const owners = ["fe", "be", "ai"];
  check("each row's chips are clicked in by the row's own agent", w.chipAgents.every((row, i) => row.length > 0 && row.every((a) => a === owners[i])), JSON.stringify(w.chipAgents));
  check("within each row the chips pop in left to right", w.inOrder);
  check("the markup ends exactly as the server sent it, inline colors included", after.length === before.length && after.every((e, i) => e.html === before[i].html), JSON.stringify(after.filter((e, i) => e.html !== before[i].html).map((e) => e.html.slice(0, 90))));
  check("nothing moved", after.every((e, i) => e.rect.every((v, j) => Math.abs(v - before[i].rect[j]) < 0.6)), JSON.stringify(after.filter((e, i) => e.rect.some((v, j) => Math.abs(v - before[i].rect[j]) >= 0.6)).map((e) => e.html.slice(0, 40))));
  const pageShifts = w.shifts.filter((s) => s.kinds.some((k) => !["caret", "typed", "overlay", "bar", "gone"].includes(k)));
  check("no layout shift beyond the typing and the overlays", pageShifts.length === 0, JSON.stringify(pageShifts.slice(0, 2)));
  await page.screenshot({ path: join(out, "stack-built.png"), clip: { x: 0, y: 0, width: 1280, height: 800 } });

  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForSelector("#swarm .agent", { timeout: slow ? 30000 : 8000 });
  await scrollToStack(page);
  await page.waitForTimeout(1200);
  // Finishing it marks every chip .on at once, so "built again" means carets or clicks.
  const again = await page.evaluate(() => ({ marked: document.getElementById("stack").hasAttribute("data-built"), typed: Object.keys(window.__s.typedBy).length, clicks: window.__s.ripples.length }));
  check("reload: remembered, shown built, nothing built again", again.marked && again.typed === 0 && again.clicks === 0, JSON.stringify(again));
  check("no console errors", errors.length === 0, errors.join(" ; "));
  await ctx.close();
}

// ---------- scrolled straight past mid-build ----------
{
  const { ctx, page, errors } = await open();
  await heroBuilt(page);
  await scrollToStack(page);
  await page.waitForFunction(() => window.__s.chipsOrder.length >= 1, null, { timeout: 15000 });
  await page.evaluate(() => scrollTo({ top: 0, behavior: "instant" }));
  await page.waitForTimeout(250);
  const r = await page.evaluate((all) => ({ on: [...document.querySelectorAll(all)].every((e) => e.classList.contains("on")) }), ALL);
  check("scrolled straight past mid-build, the stack is finished at once", r.on, JSON.stringify(r));
  await page.waitForTimeout(800);
  const left = await page.evaluate(() => ({ carets: document.querySelectorAll("#stack .swarm-caret").length, locks: [...document.querySelectorAll("#stack [data-b]")].filter((e) => e.style.minHeight || e.style.minWidth).length }));
  check("and nothing is left behind once the stopped actions settle", left.carets === 0 && left.locks === 0, JSON.stringify(left));
  check("fast scroll: no console errors", errors.length === 0, errors.join(" ; "));
  await ctx.close();
}

// ---------- 390 wide ----------
{
  const { ctx, page, errors } = await open({ width: 390, height: 844 }, { isMobile: true, hasTouch: true });
  await heroBuilt(page);
  await scrollToStack(page, 40);
  await stackBuilt(page);
  const wide = await page.evaluate(() => document.documentElement.scrollWidth);
  check("390: every row builds, with no sideways scroll", wide <= 390, String(wide));
  await page.screenshot({ path: join(out, "stack-390.png") });
  check("390: no console errors", errors.length === 0, errors.join(" ; "));
  await ctx.close();
}

await browser.close();
console.log(failed ? `\n${failed} failed` : "\nall passed");
process.exit(failed ? 1 : 0);
