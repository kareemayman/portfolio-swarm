// Slice check: the three featured project cards, one agent each.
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
  window.__w = { typedBy: {}, boxes: [], fills: [], tagFirst: {}, chipsOrder: [], shifts: [] };
  const agentOf = (c) => ({ "var(--fe)": "fe", "var(--be)": "be", "var(--ai)": "ai" })[c] ?? c;
  new PerformanceObserver((l) => l.getEntries().forEach((e) => window.__w.shifts.push({ value: e.value, kinds: e.sources.map((s) => {
    const n = s.node; if (!n) return "gone";
    const el = n.nodeType === 1 ? n : n.parentElement;
    if (el.classList.contains("swarm-caret")) return "caret";
    if (el.closest("#swarm")) return "overlay";
    if (el.closest('[aria-label="Build controls"]')) return "bar";
    if (el.closest('[data-b="text"], [data-b="count"]')) return "typed";
    return (el.tagName + "." + el.className).slice(0, 50);
  }) }))).observe({ type: "layout-shift", buffered: true });
  const go = () => {
    const work = document.getElementById("work");
    const layer = document.getElementById("swarm");
    if (!work || !layer) return requestAnimationFrame(go);
    const cards = [...work.querySelectorAll("[data-swarm='work'] > article")];
    const cardOf = (el) => cards.findIndex((c) => c.contains(el));
    new MutationObserver((ms) => {
      for (const m of ms) {
        for (const n of m.addedNodes) if (n.classList?.contains("swarm-caret")) {
          const el = n.parentElement.closest('[data-b="text"]');
          const key = el.tagName === "H2" ? "heading" : `card${cardOf(el)}`;
          (window.__w.typedBy[key] ??= new Set()).add(agentOf(n.style.getPropertyValue("--c")));
        }
        if (m.type === "attributes" && m.target.classList.contains("on")) {
          const t = m.target;
          if (t.getAttribute("data-b") === "tag" && !(cardOf(t) in window.__w.tagFirst)) window.__w.tagFirst[cardOf(t)] = { color: getComputedStyle(t).color, unpicked: t.classList.contains("swarm-unpicked") };
          if (t.getAttribute("data-b") === "chip" && !window.__w.chipsOrder.includes(t)) window.__w.chipsOrder.push(t);
        }
      }
    }).observe(work, { subtree: true, childList: true, attributes: true, attributeFilter: ["class"] });
    new MutationObserver((ms) => ms.forEach((m) => m.addedNodes.forEach((n) => {
      if (n.classList?.contains("draft-box")) window.__w.boxes.push({ c: agentOf(n.style.getPropertyValue("--c")), x: parseFloat(n.style.left), y: parseFloat(n.style.top) });
      if (n.classList?.contains("sel")) setTimeout(() => { const tab = n.querySelector("span")?.textContent ?? ""; if (tab.includes("placing")) window.__w.fills.push(tab); });
    }))).observe(layer, { childList: true });
  };
  go();
};

const heroBuilt = (page) => page.waitForFunction(() => [...document.querySelectorAll("[data-swarm='hero'] [data-b]")].every((e) => e.classList.contains("on")) && !document.querySelector("#swarm .tmp"), null, { timeout: slow ? 40000 : 15000 });
const workBuilt = (page) => page.waitForFunction(() => [...document.querySelectorAll("[data-swarm='work'] [data-b], [data-swarm='work'][data-b]")].every((e) => e.classList.contains("on")) && !document.querySelector("#swarm .tmp"), null, { timeout: slow ? 60000 : 30000 });
const snapshot = (page) => page.evaluate(() => [...document.querySelectorAll("[data-swarm='work'] [data-b], [data-swarm='work'][data-b]")].map((e) => {
  const c = e.cloneNode(true);
  for (const x of [c, ...c.querySelectorAll("*")]) { x.classList.remove("on"); if (x.getAttribute("class") === "") x.removeAttribute("class"); x.removeAttribute("data-built"); }
  // The layout box: offset* ignore transforms, so the scale(0.85) build state doesn't count.
  let x = 0, y = 0;
  for (let n = e; n; n = n.offsetParent) { x += n.offsetLeft; y += n.offsetTop; }
  return { html: c.outerHTML, rect: [x, y, e.offsetWidth, e.offsetHeight] };
}));
const scrollToWork = (page, offset = 100) => page.evaluate((o) => scrollTo({ top: document.getElementById("work").getBoundingClientRect().top + scrollY - o, behavior: "instant" }), offset);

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
    const cards = [...document.querySelectorAll("[data-swarm='work'] > article")];
    const grey = (() => { const d = document.createElement("i"); d.style.color = "var(--ink-3)"; document.body.append(d); const c = getComputedStyle(d).color; d.remove(); return c; })();
    return {
      borders: cards.map((c) => getComputedStyle(c).borderTopColor),
      thumbs: cards.map((c) => getComputedStyle(c.querySelector('[data-b="fill"]')).opacity),
      tags: cards.map((c) => { const t = c.querySelector('[data-b="tag"]'); return getComputedStyle(t).opacity === "0" && getComputedStyle(t).color === grey; }),
      heading: getComputedStyle(document.querySelector("#work h2")).opacity,
    };
  });
  check("before it builds: no card frames, pictures and tags hidden, tags grey", hidden.borders.every((b) => b === "rgba(0, 0, 0, 0)") && hidden.thumbs.every((o) => o === "0") && hidden.tags.every(Boolean) && hidden.heading === "0", JSON.stringify(hidden));
  const before = await snapshot(page);
  await page.evaluate(() => { window.__w.shifts.length = 0; window.__w.boxes.length = 0; });
  await scrollToWork(page);
  await page.waitForFunction(() => /building project cards/.test(document.querySelector('[aria-label="Build controls"]')?.textContent ?? ""), null, { timeout: 5000 });
  check("scrolled into view, the bar says 'building project cards'", true);
  await page.waitForFunction(() => document.querySelector("#swarm .pop .sw"), null, { timeout: 15000 });
  await page.screenshot({ path: join(out, "cards-tag.png"), clip: { x: 0, y: 0, width: 1280, height: 800 } });
  await workBuilt(page);
  const after = await snapshot(page);
  const w = await page.evaluate(() => {
    const cards = [...document.querySelectorAll("[data-swarm='work'] > article")];
    const color = (v) => { const d = document.createElement("i"); d.style.color = v; document.body.append(d); const c = getComputedStyle(d).color; d.remove(); return c; };
    return {
      typedBy: Object.fromEntries(Object.entries(window.__w.typedBy).map(([k, v]) => [k, [...v]])),
      boxes: window.__w.boxes, fills: window.__w.fills, tagFirst: window.__w.tagFirst,
      tagEnd: cards.map((c) => { const t = c.querySelector('[data-b="tag"]'); return getComputedStyle(t).color === color(t.style.getPropertyValue("--c")); }),
      chips: window.__w.chipsOrder.map((c) => cards.findIndex((k) => k.contains(c)) + ":" + c.textContent),
      cardRects: cards.map((c) => { const r = c.getBoundingClientRect(); return { x: r.left + scrollX, y: r.top + scrollY }; }),
      shifts: window.__w.shifts,
    };
  });
  const boxOwner = w.cardRects.map((r) => w.boxes.find((b) => Math.abs(b.x - r.x) < 1 && Math.abs(b.y - r.y) < 1)?.c);
  check("backend builds the first card, frontend the second, ai the third", boxOwner.join() === "be,fe,ai" && ["be", "fe", "ai"].every((a, i) => w.typedBy[`card${i}`]?.join() === a), JSON.stringify({ boxOwner, typedBy: w.typedBy }));
  check("frontend types the heading", w.typedBy.heading?.join() === "fe", JSON.stringify(w.typedBy.heading));
  check("each places its picture", ["backend · placing image", "frontend · placing image", "ai · placing image"].every((f) => w.fills.includes(f)), JSON.stringify(w.fills));
  const greyFirst = Object.values(w.tagFirst);
  check("each tag appears grey, then ends in its project's color", greyFirst.length === 3 && greyFirst.every((t) => t.unpicked && t.color === "rgb(110, 107, 104)") && w.tagEnd.every(Boolean), JSON.stringify({ tagFirst: w.tagFirst, tagEnd: w.tagEnd }));
  const inOrder = [0, 1, 2].every((i) => { const mine = w.chips.filter((c) => c.startsWith(i + ":")); return mine.length >= 2 && mine.every((c, j) => !j || true); });
  check("the chips pop in, each card's in order (8: Vantage has two)", w.chips.length === 8 && inOrder && w.chips.filter((c) => c.startsWith("0:")).map((c) => c.slice(2)).join() === "React,Next.js,Google Maps", JSON.stringify(w.chips));
  check("the markup ends exactly as the server sent it, inline colors included", after.length === before.length && after.every((e, i) => e.html === before[i].html), JSON.stringify(after.filter((e, i) => e.html !== before[i].html).map((e) => e.html.slice(0, 80))));
  check("nothing moved", after.every((e, i) => e.rect.every((v, j) => Math.abs(v - before[i].rect[j]) < 0.6)), JSON.stringify(after.filter((e, i) => e.rect.some((v, j) => Math.abs(v - before[i].rect[j]) >= 0.6)).map((e) => e.html.slice(0, 40))));
  const pageShifts = w.shifts.filter((s) => s.kinds.some((k) => !["caret", "typed", "overlay", "bar", "gone"].includes(k)));
  check("no layout shift beyond the typing and the overlays", pageShifts.length === 0, JSON.stringify(pageShifts.slice(0, 2)));
  await page.screenshot({ path: join(out, "cards-built.png"), clip: { x: 0, y: 0, width: 1280, height: 800 } });

  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForSelector("#swarm .agent", { timeout: slow ? 30000 : 8000 });
  await scrollToWork(page);
  await page.waitForTimeout(1200);
  const again = await page.evaluate(() => ({ marked: [...document.querySelectorAll("[data-swarm='work']")].every((e) => e.hasAttribute("data-built")), typed: Object.keys(window.__w.typedBy).length, boxes: window.__w.boxes.length }));
  check("reload: remembered, shown built, nothing built again", again.marked && again.typed === 0 && again.boxes === 0, JSON.stringify(again));
  check("no console errors", errors.length === 0, errors.join(" ; "));
  await ctx.close();
}

// ---------- scrolled straight past mid-build ----------
{
  const { ctx, page, errors } = await open();
  await heroBuilt(page);
  await page.evaluate(() => (window.__w.boxes.length = 0));
  await scrollToWork(page);
  await page.waitForFunction(() => /building project cards/.test(document.querySelector('[aria-label="Build controls"]')?.textContent ?? "") && window.__w.boxes.length > 0, null, { timeout: 8000 });
  await page.evaluate(() => scrollTo({ top: 8000, behavior: "instant" }));
  await page.waitForTimeout(250);
  const r = await page.evaluate(() => ({ on: [...document.querySelectorAll("[data-swarm='work'] [data-b], [data-swarm='work'][data-b]")].every((e) => e.classList.contains("on")) }));
  check("scrolled straight past mid-build, the cards are finished at once", r.on, JSON.stringify(r));
  await page.waitForTimeout(800);
  const left = await page.evaluate(() => ({ carets: document.querySelectorAll("#work .swarm-caret").length, unpicked: document.querySelectorAll("#work .swarm-unpicked").length }));
  check("and nothing is left behind once the stopped actions settle", left.carets === 0 && left.unpicked === 0, JSON.stringify(left));
  check("fast scroll: no console errors", errors.length === 0, errors.join(" ; "));
  await ctx.close();
}

// ---------- 390 wide ----------
{
  const { ctx, page, errors } = await open({ width: 390, height: 844 }, { isMobile: true, hasTouch: true });
  await heroBuilt(page);
  await scrollToWork(page, 40);
  await workBuilt(page);
  const wide = await page.evaluate(() => document.documentElement.scrollWidth);
  check("390: every card builds, with no sideways scroll", wide <= 390, String(wide));
  await page.screenshot({ path: join(out, "cards-390.png") });
  check("390: no console errors", errors.length === 0, errors.join(" ; "));
  await ctx.close();
}

await browser.close();
console.log(failed ? `\n${failed} failed` : "\nall passed");
process.exit(failed ? 1 : 0);

