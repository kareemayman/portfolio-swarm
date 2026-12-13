// Slice check: Contact and the agent console, the last section, ending with the gather.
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
// Screenshots keep the caret as it is: hiding it (the default) leaves style="" on the console input.
const browser = await chromium.launch({ channel: "msedge", headless: true });

const probe = () => {
  window.__c = { typedBy: {}, boxes: [], ripples: [], phMin: null, shifts: [] };
  const agentOf = (c) => ({ "var(--fe)": "fe", "var(--be)": "be", "var(--ai)": "ai" })[c] ?? c;
  new PerformanceObserver((l) => l.getEntries().forEach((e) => window.__c.shifts.push({ value: e.value, kinds: e.sources.map((s) => {
    const n = s.node; if (!n) return "gone";
    const el = n.nodeType === 1 ? n : n.parentElement;
    if (el.classList.contains("swarm-caret")) return "caret";
    if (el.closest("#swarm")) return "overlay";
    if (el.closest('[aria-label="Build controls"]')) return "bar";
    if (el.closest('[data-b="text"], [data-b="count"]')) return "typed";
    return (el.tagName + "." + el.className).slice(0, 50);
  }) }))).observe({ type: "layout-shift", buffered: true });
  const go = () => {
    const sec = document.getElementById("ask");
    const layer = document.getElementById("swarm");
    if (!sec || !layer) return requestAnimationFrame(go);
    const con = document.getElementById("console");
    const row = sec.querySelector("code").parentElement;
    const input = con.querySelector("input");
    const where = (el) => el.closest("h2") ? "heading" : con.contains(el) ? "console" : row.contains(el) ? "contact" : "lines";
    new MutationObserver((ms) => ms.forEach((m) => m.addedNodes.forEach((n) => {
      if (n.classList?.contains("swarm-caret")) (window.__c.typedBy[where(n)] ??= new Set()).add(agentOf(n.style.getPropertyValue("--c")));
    }))).observe(sec, { subtree: true, childList: true });
    new MutationObserver((ms) => ms.forEach((m) => m.addedNodes.forEach((n) => {
      const c = agentOf(n.style?.getPropertyValue("--c"));
      if (n.classList?.contains("draft-box")) window.__c.boxes.push({ c, x: parseFloat(n.style.left), y: parseFloat(n.style.top) });
      if (n.classList?.contains("ripple")) window.__c.ripples.push({ c, x: parseFloat(n.style.left), y: parseFloat(n.style.top), t: performance.now() });
    }))).observe(layer, { childList: true });
    const tick = () => {
      if (input.classList.contains("on")) window.__c.phMin = Math.min(window.__c.phMin ?? Infinity, input.placeholder.length);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  };
  go();
};

const ALL = "[data-swarm='ask'] [data-b], [data-swarm='ask'][data-b]";
const heroBuilt = (page) => page.waitForFunction(() => [...document.querySelectorAll("[data-swarm='hero'] [data-b]")].every((e) => e.classList.contains("on")) && !document.querySelector("#swarm .tmp"), null, { timeout: slow ? 40000 : 15000 });
// Built, and the gather over: the bar has moved on from this section.
const askBuilt = (page) => page.waitForFunction((all) => [...document.querySelectorAll(all)].every((e) => e.classList.contains("on")) && !document.querySelector("#swarm .tmp") && !/building agent console/.test(document.querySelector('[aria-label="Build controls"]')?.textContent ?? ""), ALL, { timeout: slow ? 60000 : 30000 });
const snapshot = (page) => page.evaluate((all) => [...document.querySelectorAll(all)].map((e) => {
  const c = e.cloneNode(true);
  for (const x of [c, ...c.querySelectorAll("*")]) { x.classList.remove("on"); if (x.getAttribute("class") === "") x.removeAttribute("class"); x.removeAttribute("data-built"); }
  let x = 0, y = 0;
  for (let n = e; n; n = n.offsetParent) { x += n.offsetLeft; y += n.offsetTop; }
  return { html: c.outerHTML, rect: [x, y, e.offsetWidth, e.offsetHeight] };
}), ALL);
// The section at the top of the screen, so Outside work above it is past and finished.
const scrollToAsk = (page, offset = 0) => page.evaluate((o) => scrollTo({ top: document.getElementById("ask").getBoundingClientRect().top + scrollY - o, behavior: "instant" }), offset);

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
    const sec = document.getElementById("ask");
    return {
      texts: [...sec.querySelectorAll('[data-b="text"]')].every((e) => getComputedStyle(e).opacity === "0"),
      chips: [...sec.querySelectorAll('[data-b="chip"]')].every((e) => getComputedStyle(e).opacity === "0"),
      frames: [...sec.querySelectorAll('[data-b="box"]')].map((b) => getComputedStyle(b).borderTopColor),
      placeholder: getComputedStyle(sec.querySelector("input"), "::placeholder").color,
    };
  });
  check("before it builds: every line, chip and frame hidden, the placeholder too", hidden.texts && hidden.chips && hidden.frames.length >= 3 && hidden.frames.every((b) => b === "rgba(0, 0, 0, 0)") && hidden.placeholder === "rgba(0, 0, 0, 0)", JSON.stringify(hidden));
  const before = await snapshot(page);
  await page.evaluate(() => { window.__c.shifts.length = 0; });
  await scrollToAsk(page);
  await page.waitForFunction(() => /building agent console/.test(document.querySelector('[aria-label="Build controls"]')?.textContent ?? ""), null, { timeout: 5000 });
  check("scrolled into view, the bar says 'building agent console'", true);
  await page.waitForFunction(() => { const i = document.querySelector("#console input"); return i.classList.contains("on") && i.placeholder.length > 8 && i.placeholder.length < 24; }, null, { timeout: 20000, polling: "raf" });
  await page.screenshot({ path: join(out, "contact-ph.png"), clip: { x: 0, y: 0, width: 1280, height: 800 }, caret: "initial" });
  await askBuilt(page);
  await page.screenshot({ path: join(out, "contact-built.png"), clip: { x: 0, y: 0, width: 1280, height: 800 }, caret: "initial" });
  const after = await snapshot(page);
  const w = await page.evaluate(() => {
    const sec = document.getElementById("ask");
    const rect = (el) => { const r = el.getBoundingClientRect(); return { x: r.left + scrollX, y: r.top + scrollY, w: r.width, h: r.height }; };
    const centre = (el) => { const r = rect(el); return { x: r.x + r.w / 2, y: r.y + r.h / 2 }; };
    const row = sec.querySelector("code").parentElement;
    return {
      typedBy: Object.fromEntries(Object.entries(window.__c.typedBy).map(([k, v]) => [k, [...v].join()])),
      boxes: window.__c.boxes, ripples: window.__c.ripples, phMin: window.__c.phMin,
      console: rect(document.getElementById("console")),
      buttons: [...row.querySelectorAll(':scope > [data-b="box"]')].map(rect),
      chips: [...sec.querySelectorAll('[data-b="chip"]')].map(centre),
      form: rect(document.querySelector("#console form")),
      shifts: window.__c.shifts,
    };
  });
  const owner = (r) => w.boxes.find((b) => Math.abs(b.x - r.x) < 1 && Math.abs(b.y - r.y) < 1)?.c;
  check("backend frames the console; frontend frames the copy button and every link", owner(w.console) === "be" && w.buttons.length >= 2 && w.buttons.every((b) => owner(b) === "fe"), JSON.stringify({ console: owner(w.console), buttons: w.buttons.map(owner) }));
  check("ai types the heading and intro, backend the console, frontend the email and the buttons", w.typedBy.heading === "ai" && w.typedBy.lines === "ai" && w.typedBy.console === "be" && w.typedBy.contact === "fe", JSON.stringify(w.typedBy));
  const chipClicks = w.chips.map((p) => w.ripples.find((r) => Math.abs(r.x - p.x) < 1 && Math.abs(r.y - p.y) < 1)?.c ?? "none");
  check("frontend pops every suggestion in", chipClicks.length > 0 && chipClicks.every((c) => c === "fe"), JSON.stringify(chipClicks));
  check("the placeholder is typed in from nothing", w.phMin === 0, String(w.phMin));
  const f = w.form;
  const spots = { fe: [f.x + f.w * 0.3, f.y + f.h + 12], be: [f.x + f.w * 0.6, f.y - 8], ai: [f.x + f.w - 60, f.y + f.h + 6] };
  const last = w.ripples.slice(-3);
  const atSpots = last.length === 3 && last.every((r) => spots[r.c] && Math.abs(r.x - spots[r.c][0]) < 1 && Math.abs(r.y - spots[r.c][1]) < 1) && new Set(last.map((r) => r.c)).size === 3;
  const spread = last.length === 3 ? Math.max(...last.map((r) => r.t)) - Math.min(...last.map((r) => r.t)) : Infinity;
  check(`at the end all three gather around the input and click together (${Math.round(spread)}ms apart)`, atSpots && spread < 20, JSON.stringify(last));
  const firstDiff = after.findIndex((e, i) => e.html !== before[i].html);
  check("the markup ends exactly as the server sent it, placeholder included", after.length === before.length && firstDiff < 0, firstDiff < 0 ? "" : JSON.stringify({ before: before[firstDiff].html, after: after[firstDiff].html }));
  check("nothing moved", after.every((e, i) => e.rect.every((v, j) => Math.abs(v - before[i].rect[j]) < 0.6)), JSON.stringify(after.filter((e, i) => e.rect.some((v, j) => Math.abs(v - before[i].rect[j]) >= 0.6)).map((e) => e.html.slice(0, 40))));
  const pageShifts = w.shifts.filter((s) => s.kinds.some((k) => !["caret", "typed", "overlay", "bar", "gone"].includes(k)));
  check("no layout shift beyond the typing and the overlays", pageShifts.length === 0, JSON.stringify(pageShifts.slice(0, 2)));
  // React still owns the label the swarm typed.
  const copyLabel = () => page.evaluate(() => document.getElementById("ask").querySelector("code").parentElement.querySelector("button span").textContent);
  const labels = [await copyLabel()];
  await page.click("#ask code + button");
  await page.waitForTimeout(200);
  labels.push(await copyLabel());
  check("after the build, the copy button still answers its click", labels[0] === "Copy email" && labels[1] !== "Copy email", labels.join(" → "));

  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForSelector("#swarm .agent", { timeout: slow ? 30000 : 8000 });
  await scrollToAsk(page);
  await page.waitForTimeout(1200);
  const again = await page.evaluate(() => ({ marked: document.getElementById("ask").hasAttribute("data-built"), typed: Object.keys(window.__c.typedBy).length, clicks: window.__c.ripples.length, placeholder: getComputedStyle(document.querySelector("#console input"), "::placeholder").color }));
  check("reload: remembered, shown built (placeholder too), nothing built again", again.marked && again.typed === 0 && again.clicks === 0 && again.placeholder !== "rgba(0, 0, 0, 0)", JSON.stringify(again));
  check("no console errors", errors.length === 0, errors.join(" ; "));
  await ctx.close();
}

// ---------- scrolled straight past mid-build ----------
{
  const { ctx, page, errors } = await open();
  await heroBuilt(page);
  await scrollToAsk(page);
  // Its own build under way: the bar says so and ai is typing in it. (A count of boxes would
  // include the hero's.)
  await page.waitForFunction(() => /building agent console/.test(document.querySelector('[aria-label="Build controls"]')?.textContent ?? "") && document.querySelector("#ask .swarm-caret"), null, { timeout: 15000 });
  await page.evaluate(() => scrollTo({ top: 0, behavior: "instant" }));
  await page.waitForTimeout(250);
  const r = await page.evaluate((all) => ({ on: [...document.querySelectorAll(all)].every((e) => e.classList.contains("on")) }), ALL);
  check("scrolled straight past mid-build, the section is finished at once", r.on, JSON.stringify(r));
  await page.waitForTimeout(800);
  const left = await page.evaluate(() => ({ carets: document.querySelectorAll("#ask .swarm-caret").length, locks: [...document.querySelectorAll("#ask [data-b]")].filter((e) => e.style.minHeight || e.style.minWidth).length, placeholder: document.querySelector("#console input").placeholder }));
  check("and nothing is left behind once the stopped actions settle", left.carets === 0 && left.locks === 0 && left.placeholder === "what did he build at meetusvr?", JSON.stringify(left));
  check("fast scroll: no console errors", errors.length === 0, errors.join(" ; "));
  await ctx.close();
}

// ---------- 390 wide ----------
{
  const { ctx, page, errors } = await open({ width: 390, height: 844 }, { isMobile: true, hasTouch: true });
  await heroBuilt(page);
  await scrollToAsk(page, 40);
  await askBuilt(page);
  const wide = await page.evaluate(() => document.documentElement.scrollWidth);
  check("390: it builds and gathers, with no sideways scroll", wide <= 390, String(wide));
  await page.screenshot({ path: join(out, "contact-390.png"), caret: "initial" });
  check("390: no console errors", errors.length === 0, errors.join(" ; "));
  await ctx.close();
}

await browser.close();
console.log(failed ? `\n${failed} failed` : "\nall passed");
process.exit(failed ? 1 : 0);
