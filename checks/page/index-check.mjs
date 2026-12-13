// Slice check: the project index. ai sweeps in rows 1 to 5, backend types the heading and
// sweeps in rows 6 to 9, each row uncovered from the left up to the cursor.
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
  window.__i = { sweptBy: {}, order: [], typedBy: {}, misses: 0, shifts: [] };
  const agentOf = (c) => ({ "var(--fe)": "fe", "var(--be)": "be", "var(--ai)": "ai" })[c] ?? c;
  new PerformanceObserver((l) => l.getEntries().forEach((e) => window.__i.shifts.push({ value: e.value, kinds: e.sources.map((s) => {
    const n = s.node; if (!n) return "gone";
    const el = n.nodeType === 1 ? n : n.parentElement;
    if (el.classList.contains("swarm-caret")) return "caret";
    if (el.closest("#swarm")) return "overlay";
    if (el.closest('[aria-label="Build controls"]')) return "bar";
    if (el.closest('[data-b="text"], [data-b="count"]')) return "typed";
    return (el.tagName + "." + el.className).slice(0, 50);
  }) }))).observe({ type: "layout-shift", buffered: true });
  // Every frame: for each row being swept, which cursor sits on its uncovered edge.
  const tick = () => {
    const rows = [...document.querySelectorAll("#index [data-b='row']")];
    const agents = [...document.querySelectorAll("#swarm .agent")].map((a) => {
      const m = a.style.transform.match(/translate\(([-\d.e+]+)px,\s*([-\d.e+]+)px\)/);
      return m && { key: agentOf(a.style.getPropertyValue("--c")), x: +m[1] + 3, y: +m[2] + 2 };
    }).filter(Boolean);
    rows.forEach((row, i) => {
      const m = row.style.clipPath.match(/inset\(0(?:px)? ([\d.e+-]+)%/);
      if (!m) return;
      const b = row.getBoundingClientRect();
      const ex = b.left + scrollX + b.width * (1 - parseFloat(m[1]) / 100);
      const ey = b.top + scrollY + b.height / 2;
      const who = agents.find((a) => Math.abs(a.x - ex) < 1 && Math.abs(a.y - ey) < 1);
      if (who) (window.__i.sweptBy[i] ??= new Set()).add(who.key);
      else window.__i.misses++;
      if (!window.__i.order.includes(i)) window.__i.order.push(i);
    });
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  const go = () => {
    const index = document.getElementById("index");
    if (!index) return requestAnimationFrame(go);
    new MutationObserver((ms) => ms.forEach((m) => m.addedNodes.forEach((n) => {
      if (n.classList?.contains("swarm-caret")) (window.__i.typedBy.heading ??= new Set()).add(agentOf(n.style.getPropertyValue("--c")));
    }))).observe(index, { subtree: true, childList: true });
  };
  go();
};

const ALL = "[data-swarm='index'] [data-b], [data-swarm='index'][data-b]";
const heroBuilt = (page) => page.waitForFunction(() => [...document.querySelectorAll("[data-swarm='hero'] [data-b]")].every((e) => e.classList.contains("on")) && !document.querySelector("#swarm .tmp"), null, { timeout: slow ? 40000 : 15000 });
const indexBuilt = (page) => page.waitForFunction((all) => [...document.querySelectorAll(all)].every((e) => e.classList.contains("on") && !e.style.clipPath) && !document.querySelector("#swarm .tmp"), ALL, { timeout: slow ? 60000 : 30000 });
const snapshot = (page) => page.evaluate((all) => [...document.querySelectorAll(all)].map((e) => {
  const c = e.cloneNode(true);
  for (const x of [c, ...c.querySelectorAll("*")]) { x.classList.remove("on"); if (x.getAttribute("class") === "") x.removeAttribute("class"); x.removeAttribute("data-built"); }
  let x = 0, y = 0;
  for (let n = e; n; n = n.offsetParent) { x += n.offsetLeft; y += n.offsetTop; }
  return { html: c.outerHTML, rect: [x, y, e.offsetWidth, e.offsetHeight] };
}), ALL);
// The index at the top of the screen, so the cards above it are past and finished.
const scrollToIndex = (page, offset = 0) => page.evaluate((o) => scrollTo({ top: document.getElementById("index").getBoundingClientRect().top + scrollY - o, behavior: "instant" }), offset);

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
  const hidden = await page.evaluate(() => ({
    rows: [...document.querySelectorAll("#index [data-b='row']")].map((r) => getComputedStyle(r).clipPath),
    heading: getComputedStyle(document.querySelector("#index h3")).opacity,
  }));
  check("before it builds: the heading hidden, all nine rows covered", hidden.rows.length === 9 && hidden.rows.every((c) => c === "inset(0px 100% 0px 0px)") && hidden.heading === "0", JSON.stringify(hidden));
  const before = await snapshot(page);
  await page.evaluate(() => { window.__i.shifts.length = 0; });
  await scrollToIndex(page);
  await page.waitForFunction(() => /building project index/.test(document.querySelector('[aria-label="Build controls"]')?.textContent ?? ""), null, { timeout: 5000 });
  check("scrolled into view, the bar says 'building project index'", true);
  await page.waitForFunction(() => [...document.querySelectorAll("#index [data-b='row']")].some((r) => { const m = r.style.clipPath.match(/([\d.]+)%/); return m && +m[1] > 30 && +m[1] < 60; }), null, { timeout: 10000 });
  await page.screenshot({ path: join(out, "index-sweep.png"), clip: { x: 0, y: 0, width: 1280, height: 800 } });
  await indexBuilt(page);
  const after = await snapshot(page);
  const w = await page.evaluate(() => ({
    sweptBy: Object.fromEntries(Object.entries(window.__i.sweptBy).map(([k, v]) => [k, [...v].join()])),
    order: window.__i.order, misses: window.__i.misses,
    typedBy: Object.fromEntries(Object.entries(window.__i.typedBy).map(([k, v]) => [k, [...v]])),
    shifts: window.__i.shifts,
    clips: [...document.querySelectorAll("#index [data-b='row']")].map((r) => getComputedStyle(r).clipPath),
  }));
  const want = ["ai", "ai", "ai", "ai", "ai", "be", "be", "be", "be"];
  check("ai sweeps rows 1 to 5, backend rows 6 to 9, the edge always at the cursor", want.every((a, i) => w.sweptBy[i] === a) && w.misses === 0, JSON.stringify({ sweptBy: w.sweptBy, misses: w.misses }));
  check("backend types the heading; frontend takes no part", w.typedBy.heading?.join() === "be" && !Object.values(w.sweptBy).some((s) => s.includes("fe")), JSON.stringify(w.typedBy));
  const halves = [w.order.filter((i) => i < 5), w.order.filter((i) => i >= 5)];
  check("each half goes top to bottom, one row at a time", halves[0].join() === "0,1,2,3,4" && halves[1].join() === "5,6,7,8", JSON.stringify(w.order));
  check("every row ends uncovered", w.clips.every((c) => c === "none"), JSON.stringify(w.clips));
  check("the markup ends exactly as the server sent it, inline colors included", after.length === before.length && after.every((e, i) => e.html === before[i].html), JSON.stringify(after.filter((e, i) => e.html !== before[i].html).map((e) => e.html.slice(0, 90))));
  check("nothing moved", after.every((e, i) => e.rect.every((v, j) => Math.abs(v - before[i].rect[j]) < 0.6)), JSON.stringify(after.filter((e, i) => e.rect.some((v, j) => Math.abs(v - before[i].rect[j]) >= 0.6)).map((e) => e.html.slice(0, 40))));
  const pageShifts = w.shifts.filter((s) => s.kinds.some((k) => !["caret", "typed", "overlay", "bar", "gone"].includes(k)));
  check("no layout shift beyond the typing and the overlays", pageShifts.length === 0, JSON.stringify(pageShifts.slice(0, 2)));
  await page.screenshot({ path: join(out, "index-built.png"), clip: { x: 0, y: 0, width: 1280, height: 800 } });

  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForSelector("#swarm .agent", { timeout: slow ? 30000 : 8000 });
  await scrollToIndex(page);
  await page.waitForTimeout(1200);
  const again = await page.evaluate(() => ({ marked: document.getElementById("index").hasAttribute("data-built"), swept: window.__i.order.length, typed: Object.keys(window.__i.typedBy).length }));
  check("reload: remembered, shown built, nothing swept again", again.marked && again.swept === 0 && again.typed === 0, JSON.stringify(again));
  check("no console errors", errors.length === 0, errors.join(" ; "));
  await ctx.close();
}

// ---------- scrolled straight past mid-build ----------
{
  const { ctx, page, errors } = await open();
  await heroBuilt(page);
  await scrollToIndex(page);
  await page.waitForFunction(() => window.__i.order.length >= 2, null, { timeout: 10000 });
  await page.evaluate(() => scrollTo({ top: 0, behavior: "instant" }));
  await page.waitForTimeout(250);
  const r = await page.evaluate((all) => ({ on: [...document.querySelectorAll(all)].every((e) => e.classList.contains("on")) }), ALL);
  check("scrolled straight past mid-build, the index is finished at once", r.on, JSON.stringify(r));
  await page.waitForTimeout(800);
  const left = await page.evaluate(() => ({ clipped: [...document.querySelectorAll("#index [data-b='row']")].filter((e) => e.style.clipPath || getComputedStyle(e).clipPath !== "none").length, carets: document.querySelectorAll("#index .swarm-caret").length }));
  check("and nothing is left behind once the stopped sweeps settle", left.clipped === 0 && left.carets === 0, JSON.stringify(left));
  check("fast scroll: no console errors", errors.length === 0, errors.join(" ; "));
  await ctx.close();
}

// ---------- the keyboard reaches a covered row ----------
{
  const { ctx, page, errors } = await open();
  await heroBuilt(page);
  await page.evaluate(() => (document.activeElement)?.blur?.());
  let inIndex = false;
  for (let i = 0; i < 60 && !inIndex; i++) {
    await page.keyboard.press("Tab");
    inIndex = await page.evaluate(() => !!document.activeElement?.closest("#index"));
  }
  await page.waitForTimeout(100);
  const r = await page.evaluate((all) => ({
    focused: document.activeElement?.closest("[data-b='row']") ? "row" : document.activeElement?.tagName,
    on: [...document.querySelectorAll(all)].every((e) => e.classList.contains("on")),
    clip: getComputedStyle(document.activeElement).clipPath,
  }), ALL);
  check("tabbing to a covered row shows the whole index, focused row and all", inIndex && r.focused === "row" && r.on && r.clip === "none", JSON.stringify({ inIndex, ...r }));
  check("keyboard: no console errors", errors.length === 0, errors.join(" ; "));
  await ctx.close();
}

// ---------- hovering a row ----------
// Hovering must move nothing: no column may narrow (a line near its edge would wrap and
// push the rows below down), and no row may change height.
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await ctx.addInitScript(() => sessionStorage.setItem("swarm:built", JSON.stringify(["hero", "proof", "experience", "work", "index", "now", "stack", "outside", "ask"])));
  await ctx.addInitScript(() => {
    window.__shifts = [];
    new PerformanceObserver((l) => l.getEntries().forEach((e) => window.__shifts.push(e.value))).observe({ type: "layout-shift" });
  });
  const page = await ctx.newPage();
  await page.goto(base + "/", { waitUntil: "load" });
  await scrollToIndex(page, 60);
  await page.waitForTimeout(400);
  const measure = () => page.evaluate(() => [...document.querySelectorAll("#index [data-b='row']")].map((r) => ({ h: r.offsetHeight, cols: [...r.children].map((c) => c.offsetWidth).join(" ") })));
  const rest = await measure();
  await page.evaluate(() => (window.__shifts.length = 0));
  const changed = [];
  for (let i = 0; i < rest.length; i++) {
    const box = await page.evaluate((n) => { const b = document.querySelectorAll("#index [data-b='row']")[n].getBoundingClientRect(); return { x: b.left + b.width * 0.4, y: b.top + b.height / 2 }; }, i);
    await page.mouse.move(box.x, box.y);
    await page.waitForTimeout(350); // the hover's transition
    const now = await measure();
    if (now[i].h !== rest[i].h || now[i].cols !== rest[i].cols) changed.push({ row: i, rest: rest[i], hovered: now[i] });
  }
  const shift = await page.evaluate(() => window.__shifts.reduce((a, v) => a + v, 0));
  check("hovering each row changes no column's width and no row's height", changed.length === 0, JSON.stringify(changed.slice(0, 2)));
  check("and causes no layout shift", shift === 0, String(shift));
  await ctx.close();
}

// ---------- 390 wide ----------
{
  const { ctx, page, errors } = await open({ width: 390, height: 844 }, { isMobile: true, hasTouch: true });
  await heroBuilt(page);
  await scrollToIndex(page, 40);
  await indexBuilt(page);
  const wide = await page.evaluate(() => document.documentElement.scrollWidth);
  check("390: every row sweeps in, with no sideways scroll", wide <= 390, String(wide));
  await page.screenshot({ path: join(out, "index-390.png") });
  check("390: no console errors", errors.length === 0, errors.join(" ; "));
  await ctx.close();
}

await browser.close();
console.log(failed ? `\n${failed} failed` : "\nall passed");
process.exit(failed ? 1 : 0);
