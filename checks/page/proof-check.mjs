// Slice check: the numbers section (proof). Three numbers count up, one agent each.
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
const BAR = '[aria-label="Build controls"]';

const probe = () => {
  window.__p = { frames: [], shifts: [], tabs: new Set(), carets: new Set() };
  new PerformanceObserver((l) => l.getEntries().forEach((e) => window.__p.shifts.push({ value: e.value, kinds: e.sources.map((s) => {
    const n = s.node; if (!n) return "gone";
    const el = n.nodeType === 1 ? n : n.parentElement;
    if (el.classList.contains("swarm-caret")) return "caret";
    if (el.closest("#swarm")) return "overlay";
    if (el.closest('[aria-label="Build controls"]')) return "bar";
    if (el.closest('[data-b="text"], [data-b="count"]')) return "typed";
    return (el.tagName + "." + el.className).slice(0, 50);
  }) }))).observe({ type: "layout-shift", buffered: true });
  const tick = (now) => {
    const nums = [...document.querySelectorAll('#proof [data-b="count"]')];
    if (nums.length) {
      window.__p.frames.push({ t: now, v: nums.map((n) => (n.classList.contains("on") ? n.querySelector("[data-v]").textContent : null)) });
      for (const s of document.querySelectorAll("#swarm .sel span")) window.__p.tabs.add(s.textContent);
      document.querySelectorAll("#proof p .swarm-caret").forEach((c) => window.__p.carets.add([...document.querySelectorAll("#proof p")].indexOf(c.closest("p"))));
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
};

const heroBuilt = (page) => page.waitForFunction(() => [...document.querySelectorAll("[data-swarm='hero'] [data-b]")].every((e) => e.classList.contains("on")) && !document.querySelector("#swarm .tmp"), null, { timeout: slow ? 40000 : 15000 });
const proofBuilt = (page) => page.waitForFunction(() => [...document.querySelectorAll("#proof [data-b]")].every((e) => e.classList.contains("on")) && !document.querySelector("#swarm .tmp"), null, { timeout: slow ? 40000 : 15000 });
const snapshot = (page) => page.evaluate(() => [...document.querySelectorAll("#proof [data-b]")].map((e) => {
  const c = e.cloneNode(true);
  for (const x of c.querySelectorAll(".on")) { x.classList.remove("on"); if (!x.classList.length) x.removeAttribute("class"); }
  const r = e.getBoundingClientRect();
  return { html: c.innerHTML, rect: [r.left, r.top + scrollY, r.width, r.height].map((v) => Math.round(v * 10) / 10), style: e.getAttribute("style") };
}));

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
  await page.waitForTimeout(400);
  const waiting = await page.evaluate(() => ({ hidden: [...document.querySelectorAll('#proof [data-b="count"]')].every((n) => getComputedStyle(n).opacity === "0"), bar: document.querySelector('[aria-label="Build controls"] > span > span')?.textContent }));
  check("below the view, the numbers wait hidden, and the bar says to scroll", waiting.hidden && waiting.bar === "scroll to keep building", JSON.stringify(waiting));
  const before = await snapshot(page);
  await page.evaluate(() => { window.__p.frames.length = 0; window.__p.shifts.length = 0; scrollTo({ top: 420, behavior: "instant" }); });
  await page.waitForFunction(() => /building numbers/.test(document.querySelector('[aria-label="Build controls"]')?.textContent ?? ""), null, { timeout: 5000 });
  check("scrolled into view, they build, and the bar says 'building numbers'", true);
  await page.waitForTimeout(500);
  await page.screenshot({ path: join(out, "proof-counting.png"), clip: { x: 0, y: 250, width: 1280, height: 300 } });
  await proofBuilt(page);
  const after = await snapshot(page);
  const p = await page.evaluate(() => ({ frames: window.__p.frames, shifts: window.__p.shifts, tabs: [...window.__p.tabs], carets: [...window.__p.carets] }));
  const want = ["70", "150", "561"];
  const series = [0, 1, 2].map((i) => p.frames.map((f) => f.v[i]).filter((v) => v !== null));
  const counted = series.map((s, i) => Number(s[0]) <= 10 && s.every((v, j) => !j || Number(v) >= Number(s[j - 1])) && s.at(-1) === want[i]);
  check("each number counts up from 0 to its value", counted.every(Boolean), series.map((s) => `${s[0]}→${s.at(-1)} (${s.length} frames)`).join(", "));
  check("each under its own agent's count outline", ["frontend · count", "backend · count", "ai · count"].every((t) => p.tabs.includes(t)), p.tabs.join(", "));
  check("then each caption is typed", [0, 1, 2].every((i) => p.carets.includes(i)), JSON.stringify(p.carets));
  check("the markup ends exactly as the server sent it, with no inline styles left", after.length === before.length && after.every((e, i) => e.html === before[i].html && !e.style), JSON.stringify(after.filter((e, i) => e.html !== before[i].html || e.style).map((e) => e.html.slice(0, 40))));
  check("nothing moved", after.every((e, i) => e.rect.every((v, j) => Math.abs(v - before[i].rect[j]) < 0.6)), "");
  const pageShifts = p.shifts.filter((s) => s.kinds.some((k) => !["caret", "typed", "overlay", "bar", "gone"].includes(k)));
  check("no layout shift beyond the typing and the overlays", pageShifts.length === 0, JSON.stringify(pageShifts.slice(0, 2)));
  await page.screenshot({ path: join(out, "proof-built.png"), clip: { x: 0, y: 250, width: 1280, height: 300 } });
  // What it says next depends on the sections below (the experience table builds next,
  // the cards wait below the view), so this only asks that it has moved on.
  const bar = await page.evaluate((BAR) => document.querySelector(`${BAR} > span > span`)?.textContent, BAR);
  check("then the bar moves on from the numbers", /^(building experience table|scroll to keep building|all sections built)$/.test(bar ?? ""), bar);

  // A reload in the same session shows them built, without building again.
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForSelector("#swarm .agent", { timeout: slow ? 30000 : 8000 });
  await page.evaluate(() => { window.__p.frames.length = 0; scrollTo({ top: 420, behavior: "instant" }); });
  await page.waitForTimeout(1500);
  const again = await page.evaluate(() => ({ marked: document.getElementById("proof").hasAttribute("data-built"), hidden: window.__p.frames.some((f) => f.v.some((v) => v === null)), values: [...document.querySelectorAll("#proof [data-v]")].map((v) => v.textContent).join(" "), stored: JSON.parse(sessionStorage.getItem("swarm:built")) }));
  check("reload: remembered, so shown built from the first frame", again.marked && !again.hidden && again.values === "70 150 561" && again.stored.includes("proof"), JSON.stringify(again));
  check("no console errors", errors.length === 0, errors.join(" ; "));
  await ctx.close();
}

// ---------- scrolling fast past them ----------
{
  const { ctx, page, errors } = await open();
  await heroBuilt(page);
  await page.evaluate(() => { scrollTo({ top: 420, behavior: "instant" }); });
  await page.waitForTimeout(60);
  await page.evaluate(() => { scrollTo({ top: 4000, behavior: "instant" }); });
  await page.waitForTimeout(1500);
  const r = await page.evaluate(() => ({ on: [...document.querySelectorAll("#proof [data-b]")].every((e) => e.classList.contains("on")), counted: window.__p.frames.some((f) => f.v.some((v) => v !== null && v !== "70" && v !== "150" && v !== "561")), values: [...document.querySelectorAll("#proof [data-v]")].map((v) => v.textContent).join(" ") }));
  check("scrolled straight past, they are finished out of sight, exact", r.on && r.values === "70 150 561", JSON.stringify(r));
  check("fast scroll: no console errors", errors.length === 0, errors.join(" ; "));
  await ctx.close();
}

// ---------- 390 wide ----------
{
  const { ctx, page, errors } = await open({ width: 390, height: 844 }, { isMobile: true, hasTouch: true });
  await heroBuilt(page);
  const top = await page.evaluate(() => document.getElementById("proof").getBoundingClientRect().top + scrollY);
  await page.evaluate((y) => scrollTo({ top: y - 200, behavior: "instant" }), top);
  await proofBuilt(page);
  const p = await page.evaluate(() => ({ values: [...document.querySelectorAll("#proof [data-v]")].map((v) => v.textContent).join(" "), wide: document.documentElement.scrollWidth, counted: window.__p.frames.some((f) => f.v.some((v) => v !== null && Number(v) < 50)) }));
  check("390: they count and end exact, with no sideways scroll", p.counted && p.values === "70 150 561" && p.wide <= 390, JSON.stringify(p));
  await page.screenshot({ path: join(out, "proof-390.png") });
  check("390: no console errors", errors.length === 0, errors.join(" ; "));
  await ctx.close();
}

await browser.close();
console.log(failed ? `\n${failed} failed` : "\nall passed");
process.exit(failed ? 1 : 0);
