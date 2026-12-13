// Slice check: the experience table. backend frames it, ai draws the dividers, all three type.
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
  window.__x = { typedBy: {}, boxes: [], drawn: {}, tableOn: null, shifts: [] };
  const agentOf = (c) => ({ "var(--fe)": "fe", "var(--be)": "be", "var(--ai)": "ai" })[c] ?? c;
  new PerformanceObserver((l) => l.getEntries().forEach((e) => window.__x.shifts.push({ value: e.value, kinds: e.sources.map((s) => {
    const n = s.node; if (!n) return "gone";
    const el = n.nodeType === 1 ? n : n.parentElement;
    if (el.classList.contains("swarm-caret")) return "caret";
    if (el.closest("#swarm")) return "overlay";
    if (el.closest('[aria-label="Build controls"]')) return "bar";
    if (el.closest('[data-b="text"], [data-b="count"]')) return "typed"; // a counting number moves its unit too
    return (el.tagName + "." + el.className).slice(0, 50);
  }) }))).observe({ type: "layout-shift", buffered: true });
  const go = () => {
    const sec = document.getElementById("experience");
    const layer = document.getElementById("swarm");
    if (!sec || !layer) return requestAnimationFrame(go);
    const texts = [...sec.querySelectorAll('[data-b="text"]')];
    new MutationObserver((ms) => {
      for (const m of ms) {
        for (const n of m.addedNodes) if (n.classList?.contains("swarm-caret")) {
          const el = n.parentElement.closest('[data-b="text"]');
          const i = texts.indexOf(el);
          if (i >= 0 && !(i in window.__x.typedBy)) window.__x.typedBy[i] = agentOf(n.style.getPropertyValue("--c"));
        }
        if (m.type === "attributes" && m.attributeName === "style" && m.target.hasAttribute("data-p") && m.target.style.getPropertyValue("--p")) {
          const rows = [...sec.querySelectorAll("[data-p]")];
          window.__x.drawn[rows.indexOf(m.target)] ??= performance.now();
        }
        if (m.type === "attributes" && m.attributeName === "class" && m.target.getAttribute("data-b") === "box" && m.target.classList.contains("on")) window.__x.tableOn ??= performance.now();
      }
    }).observe(sec, { subtree: true, childList: true, attributes: true, attributeFilter: ["style", "class"] });
    new MutationObserver((ms) => ms.forEach((m) => m.addedNodes.forEach((n) => n.classList?.contains("draft-box") && window.__x.boxes.push({ c: agentOf(n.style.getPropertyValue("--c")), t: performance.now(), el: n })))).observe(layer, { childList: true });
  };
  go();
};

const heroBuilt = (page) => page.waitForFunction(() => [...document.querySelectorAll("[data-swarm='hero'] [data-b]")].every((e) => e.classList.contains("on")) && !document.querySelector("#swarm .tmp"), null, { timeout: slow ? 40000 : 15000 });
const xpBuilt = (page) => page.waitForFunction(() => [...document.querySelectorAll("#experience [data-b], #experience [data-p]")].every((e) => e.classList.contains("on")) && !document.querySelector("#swarm .tmp"), null, { timeout: slow ? 40000 : 20000 });
const snapshot = (page) => page.evaluate(() => [...document.querySelectorAll("#experience [data-b], #experience [data-p]")].map((e) => {
  const c = e.cloneNode(true);
  for (const x of c.querySelectorAll(".on")) { x.classList.remove("on"); if (!x.classList.length) x.removeAttribute("class"); }
  const r = e.getBoundingClientRect();
  return { html: c.innerHTML, rect: [r.left, r.top + scrollY, r.width, r.height].map((v) => Math.round(v * 10) / 10), style: e.getAttribute("style") };
}));
const state = (page) => page.evaluate(() => {
  const sec = document.getElementById("experience");
  const table = sec.querySelector('[data-b="box"]');
  const scale = (el) => { const m = getComputedStyle(el, "::before").transform; return m === "none" ? null : Number(m.match(/matrix\(([^,]+)/)?.[1]); };
  return {
    border: getComputedStyle(table).borderTopColor,
    rows: [...table.children].map((r) => getComputedStyle(r).opacity),
    dividers: [...sec.querySelectorAll("[data-p]")].map(scale),
    heading: getComputedStyle(sec.querySelector("h2")).opacity,
  };
});
const scrollToXp = (page, offset = 120) => page.evaluate((o) => scrollTo({ top: document.getElementById("experience").getBoundingClientRect().top + scrollY - o, behavior: "instant" }), offset);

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
  const hidden = await state(page);
  check("before it builds: no frame, rows hidden, dividers undrawn", hidden.border === "rgba(0, 0, 0, 0)" && hidden.rows.every((o) => o === "0") && hidden.dividers.every((s) => s === 0 || s === null) && hidden.heading === "0", JSON.stringify(hidden));
  const before = await snapshot(page);
  // From here on: the hero's boxes don't count.
  await page.evaluate(() => { window.__x.shifts.length = 0; window.__x.boxes.length = 0; });
  await scrollToXp(page);
  await page.waitForFunction(() => /building experience table/.test(document.querySelector('[aria-label="Build controls"]')?.textContent ?? ""), null, { timeout: 5000 });
  check("scrolled into view, the bar says 'building experience table'", true);
  await page.waitForFunction(() => window.__x.drawn[1], null, { timeout: 10000 });
  await page.screenshot({ path: join(out, "experience-drawing.png"), clip: { x: 0, y: 60, width: 1280, height: 560 } });
  await xpBuilt(page);
  const after = await snapshot(page);
  const x = await page.evaluate(() => ({ typedBy: window.__x.typedBy, boxes: window.__x.boxes.map((b) => ({ c: b.c, t: b.t })), drawn: window.__x.drawn, tableOn: window.__x.tableOn, shifts: window.__x.shifts }));
  const done = await state(page);

  // Text order in the section: heading (0), 3 header cells (1-3), then 4 cells per row.
  const by = (from, n) => Array.from({ length: n }, (_, i) => x.typedBy[from + i]);
  const parts = { heading: by(0, 1), header: by(1, 3), row1: by(4, 4), row2: by(8, 4), row3: by(12, 4) };
  check("frontend types the heading and the third row", parts.heading.join() === "fe" && parts.row3.every((a) => a === "fe"), JSON.stringify(parts));
  check("backend types the header and the first row", parts.header.every((a) => a === "be") && parts.row1.every((a) => a === "be"), JSON.stringify(parts));
  check("ai types the second row", parts.row2.every((a) => a === "ai"), JSON.stringify(parts));
  check("backend drags out the frame, and the dividers come after it, top to bottom", x.boxes[0]?.c === "be" && x.tableOn && x.drawn[0] > x.tableOn && x.drawn[0] < x.drawn[1] && x.drawn[1] < x.drawn[2], JSON.stringify({ box: x.boxes[0], tableOn: x.tableOn, drawn: x.drawn }));
  check("afterwards: the frame, the rows and every divider are there", done.border !== "rgba(0, 0, 0, 0)" && done.rows.every((o) => o === "1") && done.dividers.every((s) => s === 1), JSON.stringify(done));
  check("the markup ends exactly as the server sent it, with no inline styles left", after.length === before.length && after.every((e, i) => e.html === before[i].html && !e.style), JSON.stringify(after.filter((e, i) => e.html !== before[i].html || e.style).map((e) => (e.style ?? "") + e.html.slice(0, 40))));
  check("nothing moved", after.every((e, i) => e.rect.every((v, j) => Math.abs(v - before[i].rect[j]) < 0.6)));
  const pageShifts = x.shifts.filter((s) => s.kinds.some((k) => !["caret", "typed", "overlay", "bar", "gone"].includes(k)));
  check("no layout shift beyond the typing and the overlays", pageShifts.length === 0, JSON.stringify(pageShifts.slice(0, 2)));
  await page.screenshot({ path: join(out, "experience-built.png"), clip: { x: 0, y: 60, width: 1280, height: 560 } });

  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForSelector("#swarm .agent", { timeout: slow ? 30000 : 8000 });
  await scrollToXp(page);
  await page.waitForTimeout(1200);
  const again = await page.evaluate(() => ({ marked: document.getElementById("experience").hasAttribute("data-built"), typed: Object.keys(window.__x.typedBy).length, boxes: window.__x.boxes.length }));
  check("reload: remembered, shown built, nothing typed again", again.marked && again.typed === 0 && again.boxes === 0, JSON.stringify(again));
  check("no console errors", errors.length === 0, errors.join(" ; "));
  await ctx.close();
}

// ---------- scrolled straight past mid-build ----------
{
  const { ctx, page, errors } = await open();
  await heroBuilt(page);
  await scrollToXp(page);
  await page.waitForFunction(() => window.__x.boxes.length > 0, null, { timeout: 8000 });
  await page.evaluate(() => scrollTo({ top: 5000, behavior: "instant" }));
  await page.waitForTimeout(250);
  const r = await page.evaluate(() => ({ on: [...document.querySelectorAll("#experience [data-b], #experience [data-p]")].every((e) => e.classList.contains("on")), styles: [...document.querySelectorAll("#experience [style]")].length }));
  check("scrolled straight past mid-build, it is finished at once", r.on, JSON.stringify(r));
  await page.waitForTimeout(800);
  check("and nothing is left behind once the stopped actions settle", (await page.evaluate(() => document.querySelectorAll("#experience [style], #experience .swarm-caret").length)) === 0);
  check("fast scroll: no console errors", errors.length === 0, errors.join(" ; "));
  await ctx.close();
}

// ---------- 390 wide ----------
{
  const { ctx, page, errors } = await open({ width: 390, height: 844 }, { isMobile: true, hasTouch: true });
  await heroBuilt(page);
  await scrollToXp(page, 60);
  await xpBuilt(page);
  const r = await page.evaluate(() => ({ drawn: window.__x.drawn, typedHeader: [1, 2, 3].some((i) => i in window.__x.typedBy), wide: document.documentElement.scrollWidth }));
  check("390: the hidden header isn't typed and the hidden first divider isn't drawn; the rest are", !r.typedHeader && !(0 in r.drawn) && 1 in r.drawn && 2 in r.drawn, JSON.stringify(r));
  check("390: no sideways scroll", r.wide <= 390, String(r.wide));
  await page.screenshot({ path: join(out, "experience-390.png") });
  check("390: no console errors", errors.length === 0, errors.join(" ; "));
  await ctx.close();
}

await browser.close();
console.log(failed ? `\n${failed} failed` : "\nall passed");
process.exit(failed ? 1 : 0);
