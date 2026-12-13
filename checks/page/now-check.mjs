// Slice check: Right now. ai types the heading and builds Learning and Building; backend
// frames the GitHub panel, types its header, then builds Shipping; frontend waits for the
// frame, sweeps the activity grid in, then types the footer.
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
  window.__n = { typedBy: {}, boxes: [], ripples: [], panelOnAt: null, colOnAt: null, shifts: [] };
  const agentOf = (c) => ({ "var(--fe)": "fe", "var(--be)": "be", "var(--ai)": "ai" })[c] ?? c;
  new PerformanceObserver((l) => l.getEntries().forEach((e) => window.__n.shifts.push({ value: e.value, kinds: e.sources.map((s) => {
    const n = s.node; if (!n) return "gone";
    const el = n.nodeType === 1 ? n : n.parentElement;
    if (el.classList.contains("swarm-caret")) return "caret";
    if (el.closest("#swarm")) return "overlay";
    if (el.closest('[aria-label="Build controls"]')) return "bar";
    if (el.closest('[data-b="text"], [data-b="count"]')) return "typed";
    return (el.tagName + "." + el.className).slice(0, 50);
  }) }))).observe({ type: "layout-shift", buffered: true });
  const go = () => {
    const now = document.getElementById("now");
    const layer = document.getElementById("swarm");
    if (!now || !layer) return requestAnimationFrame(go);
    const panel = now.querySelector('div[data-b="box"]');
    const cards = [...now.querySelectorAll('li[data-b="box"]')];
    const where = (el) => {
      if (el.closest("h2")) return "heading";
      const li = el.closest("li");
      if (li) return "card" + cards.indexOf(li);
      if (panel?.firstElementChild.contains(el)) return "panelHead";
      if (panel?.lastElementChild.contains(el)) return "panelFoot";
      return "other";
    };
    new MutationObserver((ms) => {
      for (const m of ms) {
        for (const n of m.addedNodes) if (n.classList?.contains("swarm-caret")) (window.__n.typedBy[where(n)] ??= new Set()).add(agentOf(n.style.getPropertyValue("--c")));
        if (m.type === "attributes" && m.target.classList.contains("on")) {
          if (m.target === panel) window.__n.panelOnAt ??= performance.now();
          if (m.target.dataset.b === "col") window.__n.colOnAt ??= performance.now();
        }
      }
    }).observe(now, { subtree: true, childList: true, attributes: true, attributeFilter: ["class"] });
    new MutationObserver((ms) => ms.forEach((m) => m.addedNodes.forEach((n) => {
      const kind = n.classList?.contains("draft-box") ? "boxes" : n.classList?.contains("ripple") ? "ripples" : null;
      if (kind) window.__n[kind].push({ c: agentOf(n.style.getPropertyValue("--c")), x: parseFloat(n.style.left), y: parseFloat(n.style.top) });
    }))).observe(layer, { childList: true });
  };
  go();
};

const ALL = "[data-swarm='now'] [data-b], [data-swarm='now'][data-b]";
const heroBuilt = (page) => page.waitForFunction(() => [...document.querySelectorAll("[data-swarm='hero'] [data-b]")].every((e) => e.classList.contains("on")) && !document.querySelector("#swarm .tmp"), null, { timeout: slow ? 40000 : 15000 });
const nowBuilt = (page) => page.waitForFunction((all) => [...document.querySelectorAll(all)].every((e) => e.classList.contains("on")) && !document.querySelector("#swarm .tmp"), ALL, { timeout: slow ? 60000 : 30000 });
const snapshot = (page) => page.evaluate((all) => [...document.querySelectorAll(all)].map((e) => {
  const c = e.cloneNode(true);
  for (const x of [c, ...c.querySelectorAll("*")]) { x.classList.remove("on"); if (x.getAttribute("class") === "") x.removeAttribute("class"); x.removeAttribute("data-built"); }
  let x = 0, y = 0;
  for (let n = e; n; n = n.offsetParent) { x += n.offsetLeft; y += n.offsetTop; }
  return { html: c.outerHTML, rect: [x, y, e.offsetWidth, e.offsetHeight] };
}), ALL);
// The section at the top of the screen, so the index above it is past and finished.
const scrollToNow = (page, offset = 0) => page.evaluate((o) => scrollTo({ top: document.getElementById("now").getBoundingClientRect().top + scrollY - o, behavior: "instant" }), offset);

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
    const now = document.getElementById("now");
    const panel = now.querySelector('div[data-b="box"]');
    return {
      panel: !!panel,
      heading: getComputedStyle(now.querySelector("h2")).opacity,
      cards: [...now.querySelectorAll('li[data-b="box"]')].map((li) => getComputedStyle(li).borderTopColor),
      frame: panel && getComputedStyle(panel).borderTopColor,
      cols: panel && [...panel.querySelectorAll('[data-b="col"]')].every((c) => getComputedStyle(c).opacity === "0"),
      weeks: panel?.querySelectorAll('[data-b="col"]').length,
    };
  });
  check(`the GitHub panel is there, with ${hidden.weeks} weeks (the build reached GitHub)`, hidden.panel && hidden.weeks >= 52, JSON.stringify({ panel: hidden.panel, weeks: hidden.weeks }));
  check("before it builds: heading hidden, no card or panel frames, every week hidden", hidden.heading === "0" && hidden.cards.length === 3 && hidden.cards.every((b) => b === "rgba(0, 0, 0, 0)") && hidden.frame === "rgba(0, 0, 0, 0)" && hidden.cols, JSON.stringify(hidden));
  const before = await snapshot(page);
  await page.evaluate(() => { window.__n.shifts.length = 0; });
  await scrollToNow(page);
  await page.waitForFunction(() => /building right now/.test(document.querySelector('[aria-label="Build controls"]')?.textContent ?? ""), null, { timeout: 5000 });
  check("scrolled into view, the bar says 'building right now'", true);
  await page.waitForFunction(() => { const c = [...document.querySelectorAll('#now [data-b="col"]')]; const on = c.filter((x) => x.classList.contains("on")).length; return on > c.length * 0.35 && on < c.length * 0.75; }, null, { timeout: 20000, polling: "raf" });
  await page.screenshot({ path: join(out, "now-sweep.png"), clip: { x: 0, y: 0, width: 1280, height: 800 } });
  await nowBuilt(page);
  const after = await snapshot(page);
  const w = await page.evaluate(() => {
    const now = document.getElementById("now");
    const rect = (el) => { const r = el.getBoundingClientRect(); return { x: r.left + scrollX, y: r.top + scrollY }; };
    const panel = now.querySelector('div[data-b="box"]');
    return {
      typedBy: Object.fromEntries(Object.entries(window.__n.typedBy).map(([k, v]) => [k, [...v].join()])),
      boxes: window.__n.boxes, ripples: window.__n.ripples,
      cards: [...now.querySelectorAll('li[data-b="box"]')].map(rect),
      panel: rect(panel), frame: rect(panel.querySelector('[role="img"]').parentElement),
      panelOnAt: window.__n.panelOnAt, colOnAt: window.__n.colOnAt,
      shifts: window.__n.shifts,
    };
  });
  const owner = (r) => w.boxes.find((b) => Math.abs(b.x - r.x) < 1 && Math.abs(b.y - r.y) < 1)?.c;
  const sweeper = w.ripples.find((p) => Math.abs(p.x - w.frame.x) < 1 && Math.abs(p.y - (w.frame.y - 8)) < 1)?.c;
  check("ai frames Learning and Building, backend frames Shipping and the GitHub panel", w.cards.map(owner).join() === "ai,ai,be" && owner(w.panel) === "be", JSON.stringify({ cards: w.cards.map(owner), panel: owner(w.panel) }));
  check("ai types the heading and its two cards; backend the panel's header and Shipping; frontend the footer", w.typedBy.heading === "ai" && w.typedBy.card0 === "ai" && w.typedBy.card1 === "ai" && w.typedBy.card2 === "be" && w.typedBy.panelHead === "be" && w.typedBy.panelFoot === "fe", JSON.stringify(w.typedBy));
  check("frontend sweeps the grid in, starting once the panel is framed", sweeper === "fe" && w.colOnAt > w.panelOnAt, JSON.stringify({ sweeper, gap: Math.round(w.colOnAt - w.panelOnAt) }));
  check("the markup ends exactly as the server sent it, inline colors and levels included", after.length === before.length && after.every((e, i) => e.html === before[i].html), JSON.stringify(after.filter((e, i) => e.html !== before[i].html).map((e) => e.html.slice(0, 90))));
  check("nothing moved", after.every((e, i) => e.rect.every((v, j) => Math.abs(v - before[i].rect[j]) < 0.6)), JSON.stringify(after.filter((e, i) => e.rect.some((v, j) => Math.abs(v - before[i].rect[j]) >= 0.6)).map((e) => e.html.slice(0, 40))));
  const pageShifts = w.shifts.filter((s) => s.kinds.some((k) => !["caret", "typed", "overlay", "bar", "gone"].includes(k)));
  check("no layout shift beyond the typing and the overlays", pageShifts.length === 0, JSON.stringify(pageShifts.slice(0, 2)));
  await page.screenshot({ path: join(out, "now-built.png"), clip: { x: 0, y: 0, width: 1280, height: 800 } });

  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForSelector("#swarm .agent", { timeout: slow ? 30000 : 8000 });
  await scrollToNow(page);
  await page.waitForTimeout(1200);
  const again = await page.evaluate(() => ({ marked: document.getElementById("now").hasAttribute("data-built"), typed: Object.keys(window.__n.typedBy).length, boxes: window.__n.boxes.length }));
  check("reload: remembered, shown built, nothing built again", again.marked && again.typed === 0 && again.boxes === 0, JSON.stringify(again));
  check("no console errors", errors.length === 0, errors.join(" ; "));
  await ctx.close();
}

// ---------- scrolled straight past mid-build ----------
{
  const { ctx, page, errors } = await open();
  await heroBuilt(page);
  await scrollToNow(page);
  await page.waitForFunction(() => window.__n.colOnAt, null, { timeout: 15000 });
  await page.evaluate(() => scrollTo({ top: 0, behavior: "instant" }));
  await page.waitForTimeout(250);
  const r = await page.evaluate((all) => ({ on: [...document.querySelectorAll(all)].every((e) => e.classList.contains("on")) }), ALL);
  check("scrolled straight past mid-sweep, the section is finished at once", r.on, JSON.stringify(r));
  await page.waitForTimeout(1300);
  const left = await page.evaluate(() => ({ carets: document.querySelectorAll("#now .swarm-caret").length, styles: [...document.querySelectorAll("#now [data-b]")].filter((e) => e.style.minHeight || e.style.minWidth).length, hidden: [...document.querySelectorAll('#now [data-b="col"]')].filter((c) => getComputedStyle(c).opacity !== "1").length }));
  check("and nothing is left behind once the stopped actions settle", left.carets === 0 && left.styles === 0 && left.hidden === 0, JSON.stringify(left));
  check("fast scroll: no console errors", errors.length === 0, errors.join(" ; "));
  await ctx.close();
}

// ---------- 390 wide ----------
{
  const { ctx, page, errors } = await open({ width: 390, height: 844 }, { isMobile: true, hasTouch: true });
  await heroBuilt(page);
  await scrollToNow(page, 40);
  await nowBuilt(page);
  const r = await page.evaluate(() => ({ wide: document.documentElement.scrollWidth, cols: [...document.querySelectorAll('#now [data-b="col"]')].every((c) => c.classList.contains("on")) }));
  check("390: it builds, every week shown, with no sideways scroll", r.wide <= 390 && r.cols, JSON.stringify(r));
  await page.screenshot({ path: join(out, "now-390.png") });
  check("390: no console errors", errors.length === 0, errors.join(" ; "));
  await ctx.close();
}

await browser.close();
console.log(failed ? `\n${failed} failed` : "\nall passed");
process.exit(failed ? 1 : 0);
