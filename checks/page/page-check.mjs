// 3i: the whole home page, as visitors meet it. Read top to bottom at 1x and at 2x, flung
// through fast with the wheel, jumped with the End key, and read at 390px on a phone.
// Every frame: the section the bar says is building is on screen, and nothing shifts.
// At the end: every section built, nothing left behind, the markup as the server sent it.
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

// The sections in page order: their key (data-swarm) and the name the bar gives them.
const SECTIONS = [
  ["hero", "hero"], ["proof", "numbers"], ["experience", "experience table"], ["work", "project cards"],
  ["index", "project index"], ["now", "right now"], ["stack", "stack"], ["outside", "outside work"], ["ask", "agent console"],
];

const probe = (sections) => {
  const keyOf = Object.fromEntries(sections.map(([k, n]) => [n, k]));
  window.__p = { statuses: [], offscreen: [], shifts: [], maxWidth: 0 };
  new PerformanceObserver((l) => l.getEntries().forEach((e) => window.__p.shifts.push({ value: e.value, at: Math.round(e.startTime), y: Math.round(scrollY), status: document.querySelector('[aria-label="Build controls"] > span > span')?.textContent, moved: e.sources.map((x) => x.previousRect && `${Math.round(x.previousRect.x)},${Math.round(x.previousRect.y)} → ${Math.round(x.currentRect.x)},${Math.round(x.currentRect.y)}`), kinds: e.sources.map((s) => {
    const n = s.node; if (!n) return "gone";
    const el = n.nodeType === 1 ? n : n.parentElement;
    if (el.classList.contains("swarm-caret")) return "caret";
    if (el.closest("#swarm")) return "overlay";
    if (el.closest('[aria-label="Build controls"]')) return "bar";
    if (el.closest('[data-b="text"], [data-b="count"]')) return "typed";
    return (el.tagName + "." + el.className).slice(0, 50);
  }) }))).observe({ type: "layout-shift", buffered: true });
  const tick = (now) => {
    const s = document.querySelector('[aria-label="Build controls"] > span > span')?.textContent;
    if (s && s !== window.__p.statuses.at(-1)?.s) window.__p.statuses.push({ s, t: now });
    const name = s?.match(/^building (.+?)( ·|$)/)?.[1];
    if (name) {
      const roots = [...document.querySelectorAll(`[data-swarm="${keyOf[name]}"]`)];
      const seen = roots.some((r) => { const b = r.getBoundingClientRect(); return b.bottom > 0 && b.top < innerHeight; });
      if (!seen) window.__p.offscreen.push({ name, y: Math.round(scrollY) });
    }
    window.__p.maxWidth = Math.max(window.__p.maxWidth, document.documentElement.scrollWidth);
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
};

// Every section root, cleaned of what building adds, with each built element's layout box.
const snapshot = (page) => page.evaluate(() => [...document.querySelectorAll("[data-swarm]")].map((root) => {
  const c = root.cloneNode(true);
  for (const x of [c, ...c.querySelectorAll("*")]) { x.classList.remove("on"); if (x.getAttribute("class") === "") x.removeAttribute("class"); x.removeAttribute("data-built"); }
  const boxes = [...root.querySelectorAll("[data-b], [data-p]")].map((e) => { let x = 0, y = 0; for (let n = e; n; n = n.offsetParent) { x += n.offsetLeft; y += n.offsetTop; } return [x, y, e.offsetWidth, e.offsetHeight]; });
  return { key: root.dataset.swarm, html: c.outerHTML, boxes };
}));

// What a finished page must not still carry.
const leftovers = (page) => page.evaluate(() => {
  const all = [...document.querySelectorAll("[data-swarm] [data-b], [data-swarm] [data-p], [data-swarm][data-b]")];
  return {
    unbuilt: all.filter((e) => !e.classList.contains("on")).map((e) => `${e.closest("[data-swarm]").dataset.swarm}:${e.tagName}`).slice(0, 5),
    carets: document.querySelectorAll(".swarm-caret").length,
    overlays: document.querySelectorAll("#swarm .tmp").length,
    locks: all.filter((e) => e.style.minHeight || e.style.minWidth).length,
    inline: all.filter((e) => e.style.clipPath || e.style.getPropertyValue("--p")).length,
    marks: document.querySelectorAll(".swarm-unpicked, .draft, .swarm-swap").length,
    placeholder: document.querySelector("#console input")?.placeholder,
    bar: document.querySelector('[aria-label="Build controls"] > span > span')?.textContent,
  };
});
const clean = (l) => !l.unbuilt.length && !l.carets && !l.overlays && !l.locks && !l.inline && !l.marks && l.placeholder === "what did he build at meetusvr?";

async function open(viewport = { width: 1280, height: 800 }, extra = {}) {
  const ctx = await browser.newContext({ viewport, ...extra });
  await ctx.addInitScript(probe, SECTIONS);
  const page = await ctx.newPage();
  const errors = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text().slice(0, 200)));
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(base + "/", { waitUntil: "domcontentloaded" });
  // The markup before anything builds: once the engine is up and the fonts are in, which is
  // 350ms before the first build.
  await page.waitForSelector("#swarm .agent", { timeout: slow ? 40000 : 10000 });
  await page.evaluate(() => document.fonts.ready);
  const before = await snapshot(page);
  return { ctx, page, errors, before };
}

const bar = (page) => page.evaluate(() => document.querySelector('[aria-label="Build controls"] > span > span')?.textContent ?? "");
const settle = (page, ms = 60000) => page.waitForFunction(() => !/^building/.test(document.querySelector('[aria-label="Build controls"] > span > span')?.textContent ?? "") && !document.querySelector("#swarm .tmp"), null, { timeout: slow ? ms * 2 : ms });

// Reads the page: each section scrolled to 70% down the screen, so the next one is still
// below the line that starts a build, and left alone until it is built.
async function read(page) {
  await page.waitForFunction(() => /^building hero/.test(document.querySelector('[aria-label="Build controls"] > span > span')?.textContent ?? ""), null, { timeout: 15000 });
  await settle(page);
  for (const [key, name] of SECTIONS.slice(1)) {
    await page.evaluate((k) => { const roots = document.querySelectorAll(`[data-swarm="${k}"]`); const t = roots[roots.length - 1]; scrollTo({ top: t.getBoundingClientRect().top + scrollY - innerHeight * 0.7, behavior: "instant" }); }, key);
    await page.waitForFunction((n) => (document.querySelector('[aria-label="Build controls"] > span > span')?.textContent ?? "").startsWith("building " + n), name, { timeout: 15000 }).catch(() => {});
    await settle(page);
  }
  await page.waitForTimeout(700); // the last fades and the gather's hold
  return page.evaluate(() => window.__p);
}

// How long each section built for, by its name on the bar.
const durations = (statuses) => {
  const d = {};
  statuses.forEach((x, i) => { const n = x.s.match(/^building (.+?)( ·|$)/)?.[1]; if (n && statuses[i + 1]) d[n] = (d[n] ?? 0) + statuses[i + 1].t - x.t; });
  return d;
};

const endChecks = async (label, page, errors, before, p) => {
  const l = await leftovers(page);
  check(`${label}: every section ends built, with nothing left behind`, clean(l), JSON.stringify(l));
  // Read at the top of the page, like the "before": the nav is sticky, so its box follows the scroll.
  await page.evaluate(() => scrollTo({ top: 0, behavior: "instant" }));
  await page.waitForTimeout(100);
  const after = await snapshot(page);
  const diff = after.findIndex((s, i) => s.html !== before[i]?.html);
  check(`${label}: the markup of all ${after.length} section roots is exactly as the server sent it`, after.length === before.length && diff < 0, diff < 0 ? "" : JSON.stringify({ key: after[diff].key, at: [...after[diff].html].findIndex((ch, i) => ch !== before[diff].html[i]) }));
  const moved = after.flatMap((s, i) => s.boxes.filter((b, j) => b.some((v, k) => Math.abs(v - before[i].boxes[j][k]) > 0.6)).map(() => s.key));
  check(`${label}: nothing moved`, moved.length === 0, JSON.stringify([...new Set(moved)]));
  // Before the swarm starts (no bar yet), a shift is the web fonts replacing their stand-ins,
  // not the build: reported, not failed.
  const stray = p.shifts.filter((s) => s.kinds.some((k) => !["caret", "typed", "overlay", "bar", "gone"].includes(k)));
  const early = stray.filter((s) => !s.status);
  if (early.length) console.log(`INFO  ${label}: a shift before the swarm started (fonts swapping in): ${JSON.stringify(early.map((s) => ({ at: s.at, moved: s.moved, kinds: s.kinds })))}`);
  const shifts = stray.filter((s) => s.status);
  check(`${label}: no layout shift beyond the typing and the overlays`, shifts.length === 0, JSON.stringify(shifts.slice(0, 2)));
  // The observer reports a frame or two after what it sees, so a section that just left can
  // still be named that long. Longer would mean it builds out of sight.
  const frames = p.offscreen.reduce((m, o) => ((m[o.name] = (m[o.name] ?? 0) + 1), m), {});
  check(`${label}: no section builds out of sight (at most the observer's lag of two frames)`, Object.values(frames).every((n) => n <= 2), JSON.stringify(frames));
  check(`${label}: no console errors`, errors.length === 0, errors.join(" ; "));
};

const names = SECTIONS.map(([, n]) => n);
const results = {};

// ---------- read at 1x, then at 2x ----------
for (const speed of ["1×", "2×"]) {
  const { ctx, page, errors, before } = await open();
  if (speed === "2×") await page.click(`[aria-label="Build controls"] >> text=${speed}`);
  const p = await read(page);
  const built = p.statuses.map((x) => x.s.match(/^building (.+?)( ·|$)/)?.[1]).filter(Boolean);
  check(`${speed}: each section builds once, in page order, one at a time`, JSON.stringify([...new Set(built)]) === JSON.stringify(names) && built.length === names.length && !p.statuses.some((x) => /queued/.test(x.s)), built.join(" > "));
  check(`${speed}: the bar ends on 'all sections built'`, (await bar(page)) === "all sections built", await bar(page));
  await endChecks(speed, page, errors, before, p);
  results[speed] = durations(p.statuses);
  await ctx.close();
}
const table = names.map((n) => `${n.padEnd(17)} ${String(Math.round(results["1×"][n] ?? 0)).padStart(5)}ms  ${String(Math.round(results["2×"][n] ?? 0)).padStart(5)}ms  ${((results["2×"][n] ?? 0) / (results["1×"][n] || 1)).toFixed(2)}`);
console.log("\n  section            at 1×    at 2×   ratio\n  " + table.join("\n  ") + `\n  ${"whole page".padEnd(17)} ${String(Math.round(Object.values(results["1×"]).reduce((a, b) => a + b, 0))).padStart(5)}ms  ${String(Math.round(Object.values(results["2×"]).reduce((a, b) => a + b, 0))).padStart(5)}ms\n`);
const ratios = names.map((n) => (results["2×"][n] ?? 0) / (results["1×"][n] || 1));
check("2× builds every section in about half the time", ratios.every((r) => r > 0.4 && r < 0.65), ratios.map((r) => r.toFixed(2)).join(" "));

// ---------- flung through with the wheel, down and back up ----------
{
  const { ctx, page, errors, before } = await open();
  await page.waitForFunction(() => /^building hero/.test(document.querySelector('[aria-label="Build controls"] > span > span')?.textContent ?? ""), null, { timeout: 15000 });
  await page.waitForTimeout(800); // mid-build
  await page.mouse.move(640, 400);
  for (let i = 0; i < 40; i++) { await page.mouse.wheel(0, 600); await page.waitForTimeout(40); }
  await page.waitForTimeout(1500); // the glide lands at the bottom
  const atBottom = await page.evaluate(() => Math.round(scrollY + innerHeight) >= document.documentElement.scrollHeight - 2);
  await settle(page);
  const down = await leftovers(page);
  check("fling down: it lands at the bottom, and every section above is finished, none built out of sight", atBottom && clean(down) && down.bar === "all sections built", JSON.stringify(down));
  const downCount = await page.evaluate(() => window.__p.statuses.length);
  for (let i = 0; i < 40; i++) { await page.mouse.wheel(0, -600); await page.waitForTimeout(40); }
  await page.waitForTimeout(1500);
  const p = await page.evaluate(() => window.__p);
  const rebuilt = p.statuses.slice(downCount).filter((x) => /^building/.test(x.s)).map((x) => x.s);
  check("fling back up: nothing builds again", (await bar(page)) === "all sections built" && rebuilt.length === 0 && (await page.evaluate(() => scrollY)) === 0, rebuilt.join(" > "));
  await endChecks("fling", page, errors, before, p);
  await ctx.close();
}

// ---------- the End key from the top, while nothing is building ----------
{
  const { ctx, page, errors, before } = await open();
  await page.waitForFunction(() => /^building hero/.test(document.querySelector('[aria-label="Build controls"] > span > span')?.textContent ?? ""), null, { timeout: 15000 });
  await settle(page);
  await page.keyboard.press("End");
  await page.waitForFunction(() => (document.querySelector('[aria-label="Build controls"] > span > span')?.textContent ?? "").startsWith("building agent console"), null, { timeout: 10000 });
  const skipped = await page.evaluate(() => ["proof", "experience", "work", "index", "now", "stack", "outside"].filter((k) => [...document.querySelectorAll(`[data-swarm="${k}"] [data-b], [data-swarm="${k}"][data-b], [data-swarm="${k}"] [data-p]`)].some((e) => !e.classList.contains("on"))));
  check("End key: every section it skipped is finished at once, and contact builds in view", skipped.length === 0, JSON.stringify(skipped));
  await settle(page);
  check("End key: the bar ends on 'all sections built'", (await bar(page)) === "all sections built", await bar(page));
  await endChecks("End key", page, errors, before, await page.evaluate(() => window.__p));
  await ctx.close();
}

// ---------- an instant jump to the bottom, while nothing is building ----------
{
  const { ctx, page, errors, before } = await open();
  await page.waitForFunction(() => /^building hero/.test(document.querySelector('[aria-label="Build controls"] > span > span')?.textContent ?? ""), null, { timeout: 15000 });
  await settle(page);
  const n = await page.evaluate(() => window.__p.statuses.length);
  await page.evaluate(() => scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" }));
  await page.waitForTimeout(150);
  const skipped = await page.evaluate(() => ["proof", "experience", "work", "index", "now", "stack", "outside"].filter((k) => [...document.querySelectorAll(`[data-swarm="${k}"] [data-b], [data-swarm="${k}"][data-b], [data-swarm="${k}"] [data-p]`)].some((e) => !e.classList.contains("on"))));
  check("jump: the sections it skipped are finished at once", skipped.length === 0, JSON.stringify(skipped));
  await settle(page);
  const p = await page.evaluate(() => window.__p);
  const after = p.statuses.slice(n).filter((x) => /^building/.test(x.s)).map((x) => x.s);
  check("jump: only contact builds, in view, and the bar ends on 'all sections built'", after.join() === "building agent console" && (await bar(page)) === "all sections built", after.join(" > ") + " | " + (await bar(page)));
  await endChecks("jump", page, errors, before, p);
  await ctx.close();
}

// ---------- read at 390 on a phone ----------
{
  const { ctx, page, errors, before } = await open({ width: 390, height: 844 }, { isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  const p = await read(page);
  const built = p.statuses.map((x) => x.s.match(/^building (.+?)( ·|$)/)?.[1]).filter(Boolean);
  check("390: every section builds, in page order", JSON.stringify([...new Set(built)]) === JSON.stringify(names), built.join(" > "));
  check(`390: never wider than the screen, even mid-build (widest ${p.maxWidth}px)`, p.maxWidth <= 390, String(p.maxWidth));
  const ui = await page.evaluate(() => { const b = document.querySelector('[aria-label="Build controls"]').getBoundingClientRect(); return { left: b.left, right: b.right, speeds: [...document.querySelectorAll('[aria-label="Build controls"] button')].filter((x) => /×/.test(x.textContent) && x.getClientRects().length).length }; });
  check("390: the control bar fits the screen, without the speed buttons", ui.left >= 0 && ui.right <= 390 && ui.speeds === 0, JSON.stringify(ui));
  await page.screenshot({ path: join(out, "page-390.png"), caret: "initial" });
  await endChecks("390", page, errors, before, p);
  await ctx.close();
}

// ---------- Skip halfway through each section's build ----------
// Each on a fresh page, with the sections before it remembered as built, so it builds alone.
for (const [i, [key, name]] of SECTIONS.entries()) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await ctx.addInitScript((keys) => sessionStorage.setItem("swarm:built", JSON.stringify(keys)), SECTIONS.slice(0, i).map(([k]) => k));
  await ctx.addInitScript(probe, SECTIONS);
  const page = await ctx.newPage();
  const errors = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text().slice(0, 200)));
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(base + "/", { waitUntil: "domcontentloaded" });
  await page.waitForSelector("#swarm .agent", { timeout: slow ? 40000 : 10000 });
  await page.evaluate(() => document.fonts.ready);
  const before = await snapshot(page);
  if (i) await page.evaluate((k) => { const roots = document.querySelectorAll(`[data-swarm="${k}"]`); const t = roots[roots.length - 1]; scrollTo({ top: t.getBoundingClientRect().top + scrollY - innerHeight * 0.7, behavior: "instant" }); }, key);
  await page.waitForFunction((n) => (document.querySelector('[aria-label="Build controls"] > span > span')?.textContent ?? "").startsWith("building " + n), name, { timeout: 15000 });
  await page.waitForTimeout(Math.round((results["1×"][name] ?? 3000) * 0.45)); // about halfway
  const mid = await page.evaluate(() => ({ overlays: document.querySelectorAll("#swarm .tmp").length, carets: document.querySelectorAll(".swarm-caret").length }));
  await page.click('[aria-label="Build controls"] >> text=Skip');
  await page.waitForTimeout(100);
  const now = await leftovers(page);
  await page.waitForTimeout(700); // a fading overlay would be gone by now too
  const later = await leftovers(page);
  const after = await snapshot(page);
  const same = after.every((s, j) => s.html === before[j]?.html);
  check(`Skip mid-build (${name}): built at once, nothing half-typed, no stray boxes or popovers`, clean(now) && now.bar === "all sections built" && clean(later) && same && errors.length === 0, JSON.stringify({ mid, now: clean(now) ? "clean" : now, markup: same ? "as sent" : "changed", errors }));
  await ctx.close();
}

// ---------- Replay ----------
{
  const { ctx, page, errors } = await open();
  await page.waitForFunction(() => /^building hero/.test(document.querySelector('[aria-label="Build controls"] > span > span')?.textContent ?? ""), null, { timeout: 15000 });
  await page.click('[aria-label="Build controls"] >> text=Skip');
  await page.evaluate(() => scrollTo({ top: 3000, behavior: "instant" }));
  await page.waitForTimeout(300);
  await page.click('[aria-label="Build controls"] >> text=Replay');
  await page.waitForFunction(() => /^building hero/.test(document.querySelector('[aria-label="Build controls"] > span > span')?.textContent ?? ""), null, { timeout: 5000 });
  const r = await page.evaluate(() => ({ y: scrollY, below: [...document.querySelectorAll('[data-swarm="proof"] [data-b], [data-swarm="ask"] [data-b]')].some((e) => !e.classList.contains("on")) }));
  check("Replay: back at the top, the hero builds again and the sections below wait unbuilt", r.y === 0 && r.below && errors.length === 0, JSON.stringify({ ...r, errors }));
  await ctx.close();
}

// ---------- JavaScript off, and reduced motion ----------
for (const [label, options] of [["JavaScript off", { javaScriptEnabled: false }], ["reduced motion", { reducedMotion: "reduce" }]]) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, ...options });
  const page = await ctx.newPage();
  await page.goto(base + "/", { waitUntil: "load" });
  await page.waitForTimeout(1500); // long enough for the engine to have started, had it
  const r = await page.evaluate(() => {
    const hidden = (e) => { const s = getComputedStyle(e); return s.opacity === "0" || s.visibility === "hidden" || /inset\(0px 100%/.test(s.clipPath); };
    const input = document.querySelector("#console input");
    return {
      js: document.documentElement.classList.contains("js"),
      hidden: [...document.querySelectorAll("[data-b], [data-p]")].filter(hidden).map((e) => `${e.closest("[data-swarm]")?.dataset.swarm}:${e.tagName}`).slice(0, 5),
      placeholder: getComputedStyle(input, "::placeholder").color,
      cursors: document.querySelectorAll("#swarm .agent").length,
      bar: !!document.querySelector('[aria-label="Build controls"]'),
    };
  });
  check(`${label}: every word shows, built, with no cursors and no bar`, !r.js && r.hidden.length === 0 && r.placeholder !== "rgba(0, 0, 0, 0)" && r.cursors === 0 && !r.bar, JSON.stringify(r));
  await ctx.close();
}

await browser.close();
console.log(failed ? `\n${failed} failed` : "\nall passed");
process.exit(failed ? 1 : 0);
