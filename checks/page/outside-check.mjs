// Slice check: Outside work. backend types the heading; frontend builds the music card
// (frame, waveform, lines, play button); ai builds the competitive programming card.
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
  window.__o = { typedBy: {}, boxes: [], ripples: [], tabs: [], shifts: [] };
  const agentOf = (c) => ({ "var(--fe)": "fe", "var(--be)": "be", "var(--ai)": "ai" })[c] ?? c;
  new PerformanceObserver((l) => l.getEntries().forEach((e) => window.__o.shifts.push({ value: e.value, kinds: e.sources.map((s) => {
    const n = s.node; if (!n) return "gone";
    const el = n.nodeType === 1 ? n : n.parentElement;
    if (el.classList.contains("swarm-caret")) return "caret";
    if (el.closest("#swarm")) return "overlay";
    if (el.closest('[aria-label="Build controls"]')) return "bar";
    if (el.closest('[data-b="text"], [data-b="count"]')) return "typed";
    return (el.tagName + "." + el.className).slice(0, 50);
  }) }))).observe({ type: "layout-shift", buffered: true });
  const go = () => {
    const sec = document.getElementById("outside");
    const layer = document.getElementById("swarm");
    if (!sec || !layer) return requestAnimationFrame(go);
    const [music, programming] = sec.querySelectorAll('div[data-b="box"]');
    const where = (el) => el.closest("h2") ? "heading" : el.closest("button") ? "button" : music.contains(el) ? "music" : programming.contains(el) ? "programming" : "other";
    new MutationObserver((ms) => ms.forEach((m) => m.addedNodes.forEach((n) => {
      if (n.classList?.contains("swarm-caret")) (window.__o.typedBy[where(n)] ??= new Set()).add(agentOf(n.style.getPropertyValue("--c")));
    }))).observe(sec, { subtree: true, childList: true });
    new MutationObserver((ms) => ms.forEach((m) => m.addedNodes.forEach((n) => {
      const c = agentOf(n.style?.getPropertyValue("--c"));
      if (n.classList?.contains("draft-box")) window.__o.boxes.push({ c, x: parseFloat(n.style.left), y: parseFloat(n.style.top) });
      if (n.classList?.contains("sel")) setTimeout(() => { const t = n.querySelector("span")?.textContent; if (t?.includes("placing")) window.__o.tabs.push(t); });
    }))).observe(layer, { childList: true });
  };
  go();
};

const ALL = "[data-swarm='outside'] [data-b], [data-swarm='outside'][data-b]";
const heroBuilt = (page) => page.waitForFunction(() => [...document.querySelectorAll("[data-swarm='hero'] [data-b]")].every((e) => e.classList.contains("on")) && !document.querySelector("#swarm .tmp"), null, { timeout: slow ? 40000 : 15000 });
const outsideBuilt = (page) => page.waitForFunction((all) => [...document.querySelectorAll(all)].every((e) => e.classList.contains("on")) && !document.querySelector("#swarm .tmp"), ALL, { timeout: slow ? 60000 : 30000 });
const snapshot = (page) => page.evaluate((all) => [...document.querySelectorAll(all)].map((e) => {
  const c = e.cloneNode(true);
  for (const x of [c, ...c.querySelectorAll("*")]) { x.classList.remove("on"); if (x.getAttribute("class") === "") x.removeAttribute("class"); x.removeAttribute("data-built"); }
  let x = 0, y = 0;
  for (let n = e; n; n = n.offsetParent) { x += n.offsetLeft; y += n.offsetTop; }
  return { html: c.outerHTML, rect: [x, y, e.offsetWidth, e.offsetHeight] };
}), ALL);
// The section at the top of the screen, so the stack above it is past and finished.
const scrollToOutside = (page, offset = 0) => page.evaluate((o) => scrollTo({ top: document.getElementById("outside").getBoundingClientRect().top + scrollY - o, behavior: "instant" }), offset);
const label = (page) => page.evaluate(() => document.querySelector("#outside button span").textContent);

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
    const sec = document.getElementById("outside");
    const op = (el) => getComputedStyle(el).opacity;
    return {
      heading: op(sec.querySelector("h2")),
      frames: [...sec.querySelectorAll('[data-b="box"]')].map((b) => getComputedStyle(b).borderTopColor),
      wave: op(sec.querySelector('[data-b="fill"]')),
      lines: [...sec.querySelectorAll('[data-b="text"]')].map(op),
    };
  });
  check("before it builds: heading, waveform and every line hidden, no frames", hidden.heading === "0" && hidden.frames.length === 3 && hidden.frames.every((b) => b === "rgba(0, 0, 0, 0)") && hidden.wave === "0" && hidden.lines.every((o) => o === "0"), JSON.stringify(hidden));
  const before = await snapshot(page);
  await page.evaluate(() => { window.__o.shifts.length = 0; });
  await scrollToOutside(page);
  await page.waitForFunction(() => /building outside work/.test(document.querySelector('[aria-label="Build controls"]')?.textContent ?? ""), null, { timeout: 5000 });
  check("scrolled into view, the bar says 'building outside work'", true);
  await page.waitForFunction(() => window.__o.tabs.length > 0, null, { timeout: 15000, polling: "raf" });
  await page.screenshot({ path: join(out, "outside-wave.png"), clip: { x: 0, y: 0, width: 1280, height: 800 } });
  await outsideBuilt(page);
  const after = await snapshot(page);
  const w = await page.evaluate(() => {
    const sec = document.getElementById("outside");
    const rect = (el) => { const r = el.getBoundingClientRect(); return { x: r.left + scrollX, y: r.top + scrollY }; };
    const [music, programming] = sec.querySelectorAll('div[data-b="box"]');
    return {
      typedBy: Object.fromEntries(Object.entries(window.__o.typedBy).map(([k, v]) => [k, [...v].join()])),
      boxes: window.__o.boxes, tabs: window.__o.tabs,
      music: rect(music), programming: rect(programming), button: rect(sec.querySelector("button")),
      shifts: window.__o.shifts,
    };
  });
  const owner = (r) => w.boxes.find((b) => Math.abs(b.x - r.x) < 1 && Math.abs(b.y - r.y) < 1)?.c;
  check("frontend frames the music card and its play button, ai the programming card", owner(w.music) === "fe" && owner(w.button) === "fe" && owner(w.programming) === "ai", JSON.stringify({ music: owner(w.music), button: owner(w.button), programming: owner(w.programming) }));
  check("frontend places the waveform", w.tabs.join() === "frontend · placing waveform", JSON.stringify(w.tabs));
  check("backend types the heading, frontend the music card and the button's label, ai the programming card", w.typedBy.heading === "be" && w.typedBy.music === "fe" && w.typedBy.button === "fe" && w.typedBy.programming === "ai", JSON.stringify(w.typedBy));
  check("the markup ends exactly as the server sent it", after.length === before.length && after.every((e, i) => e.html === before[i].html), JSON.stringify(after.filter((e, i) => e.html !== before[i].html).map((e) => e.html.slice(0, 90))));
  check("nothing moved", after.every((e, i) => e.rect.every((v, j) => Math.abs(v - before[i].rect[j]) < 0.6)), JSON.stringify(after.filter((e, i) => e.rect.some((v, j) => Math.abs(v - before[i].rect[j]) >= 0.6)).map((e) => e.html.slice(0, 40))));
  const pageShifts = w.shifts.filter((s) => s.kinds.some((k) => !["caret", "typed", "overlay", "bar", "gone"].includes(k)));
  check("no layout shift beyond the typing and the overlays", pageShifts.length === 0, JSON.stringify(pageShifts.slice(0, 2)));
  // React still owns the label the swarm typed.
  const labels = [await label(page)];
  await page.click("#outside button");
  await page.waitForTimeout(200);
  labels.push(await label(page));
  await page.click("#outside button");
  await page.waitForTimeout(200);
  labels.push(await label(page));
  check("after the build, the play button still plays and stops, its label following", labels.join(" | ") === "▶ Play a 4-bar loop | ■ Stop the loop | ▶ Play a 4-bar loop", labels.join(" | "));
  await page.screenshot({ path: join(out, "outside-built.png"), clip: { x: 0, y: 0, width: 1280, height: 800 } });

  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForSelector("#swarm .agent", { timeout: slow ? 30000 : 8000 });
  await scrollToOutside(page);
  await page.waitForTimeout(1200);
  const again = await page.evaluate(() => ({ marked: document.getElementById("outside").hasAttribute("data-built"), typed: Object.keys(window.__o.typedBy).length, boxes: window.__o.boxes.length }));
  check("reload: remembered, shown built, nothing built again", again.marked && again.typed === 0 && again.boxes === 0, JSON.stringify(again));
  check("no console errors", errors.length === 0, errors.join(" ; "));
  await ctx.close();
}

// ---------- scrolled straight past mid-build ----------
{
  const { ctx, page, errors } = await open();
  await heroBuilt(page);
  await scrollToOutside(page);
  await page.waitForFunction(() => window.__o.tabs.length > 0, null, { timeout: 15000 });
  await page.evaluate(() => scrollTo({ top: 0, behavior: "instant" }));
  await page.waitForTimeout(250);
  const r = await page.evaluate((all) => ({ on: [...document.querySelectorAll(all)].every((e) => e.classList.contains("on")) }), ALL);
  check("scrolled straight past mid-build, the section is finished at once", r.on, JSON.stringify(r));
  await page.waitForTimeout(800);
  const left = await page.evaluate(() => ({ carets: document.querySelectorAll("#outside .swarm-caret").length, locks: [...document.querySelectorAll("#outside [data-b]")].filter((e) => e.style.minHeight || e.style.minWidth).length }));
  check("and nothing is left behind once the stopped actions settle", left.carets === 0 && left.locks === 0, JSON.stringify(left));
  check("fast scroll: no console errors", errors.length === 0, errors.join(" ; "));
  await ctx.close();
}

// ---------- 390 wide ----------
{
  const { ctx, page, errors } = await open({ width: 390, height: 844 }, { isMobile: true, hasTouch: true });
  await heroBuilt(page);
  await scrollToOutside(page, 40);
  await outsideBuilt(page);
  const wide = await page.evaluate(() => document.documentElement.scrollWidth);
  check("390: both cards build, with no sideways scroll", wide <= 390, String(wide));
  await page.screenshot({ path: join(out, "outside-390.png") });
  check("390: no console errors", errors.length === 0, errors.join(" ; "));
  await ctx.close();
}

await browser.close();
console.log(failed ? `\n${failed} failed` : "\nall passed");
process.exit(failed ? 1 : 0);
