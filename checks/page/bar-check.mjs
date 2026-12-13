// Slice check: the control bar. Status, 1x / 2x, Skip and Replay.
import { chromium } from "playwright-core";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const base = process.argv[2] ?? "http://localhost:3111";
const out = join(dirname(fileURLToPath(import.meta.url)), "..", "shots");
let failed = 0;
const check = (name, ok, detail = "") => {
  if (!ok) failed++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  — " + detail : ""}`);
};
const browser = await chromium.launch({ channel: "msedge", headless: true });

async function open(opts = {}, url = "/") {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, ...opts });
  await ctx.addInitScript(() => {
    window.__t = { overlays: 0, first: null, texts: [] };
    const watch = () => {
      const layer = document.getElementById("swarm");
      if (!layer) return requestAnimationFrame(watch);
      new MutationObserver((m) => m.forEach((x) => x.addedNodes.forEach((n) => {
        if (n.classList?.contains("tmp")) { window.__t.overlays++; window.__t.first ??= performance.now(); }
      }))).observe(layer, { childList: true });
      // Every status the bar shows, in order.
      new MutationObserver(() => {
        const t = document.querySelector('[aria-label="Build controls"] > span > span')?.textContent;
        if (t && window.__t.texts.at(-1) !== t) window.__t.texts.push(t);
      }).observe(document.body, { subtree: true, childList: true, characterData: true });
    };
    watch();
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text().slice(0, 200)));
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(base + url, { waitUntil: "domcontentloaded" });
  return { ctx, page, errors };
}

const BAR = '[aria-label="Build controls"]';
const bar = (page) =>
  page.evaluate((BAR) => {
    const b = document.querySelector(BAR);
    if (!b) return null;
    const dot = b.querySelector("i");
    const r = b.getBoundingClientRect();
    return {
      text: b.querySelector(":scope > span > span").textContent,
      blinking: getComputedStyle(dot).animationName !== "none",
      dot: getComputedStyle(dot).backgroundColor,
      pressed: [...b.querySelectorAll("button[aria-pressed]")].map((x) => `${x.textContent}:${x.getAttribute("aria-pressed")}`).join(" "),
      speedsShown: [...b.querySelectorAll("button[aria-pressed]")].some((x) => x.getClientRects().length > 0),
      rect: [r.left, r.top, r.right, r.bottom].map(Math.round),
    };
  }, BAR);
const built = (page, timeout = 15000) =>
  page.waitForFunction(() => [...document.querySelectorAll("[data-swarm='hero'] [data-b], [data-swarm='hero'][data-b]")].every((e) => e.classList.contains("on")) && !document.querySelector("#swarm .tmp"), null, { timeout });
const heroText = (page) => page.evaluate(() => [...document.querySelectorAll("[data-swarm] [data-b='text']")].map((e) => e.textContent).join("|"));
const tokens = (page) => page.evaluate(() => { const c = (v) => { const d = document.createElement("i"); d.style.color = `var(${v})`; document.body.append(d); const x = getComputedStyle(d).color; d.remove(); return x; }; return { ok: c("--ok"), ai: c("--ai") }; });

// ---------- a first visit ----------
let sent;
{
  const html = await (await fetch(base + "/")).text();
  check("the bar is not in the server's HTML (it means nothing without the swarm)", !html.includes("Build controls"));
  const { ctx, page, errors } = await open();
  sent = await heroText(page);
  await page.waitForSelector(BAR, { timeout: 10000 });
  const early = await bar(page);
  await page.waitForFunction(() => window.__t.first, null, { timeout: 10000 });
  await page.waitForTimeout(400);
  const mid = await bar(page);
  await page.screenshot({ path: join(out, "bar-building.png"), clip: { x: 760, y: 700, width: 520, height: 100 } });
  await built(page);
  await page.waitForTimeout(100);
  const end = await bar(page);
  const t = await tokens(page);
  const texts = await page.evaluate(() => window.__t.texts);
  check("before the first build it says the agents are warming up", early.text === "agents warming up" && early.blinking, JSON.stringify(early));
  check("while the hero builds it says so, with the dot blinking", mid.text === "building hero" && mid.blinking && mid.dot === t.ai, JSON.stringify(mid));
  check("then, with the numbers still below, scroll to keep building, with a steady amber dot", end.text === "scroll to keep building" && !end.blinking && end.dot === t.ai, JSON.stringify(end));
  check("it went through exactly those states", texts.join(" > ") === "agents warming up > building hero > scroll to keep building", texts.join(" > "));
  check("1x is pressed, 2x is not", end.pressed === "1×:true 2×:false", end.pressed);
  check("bottom right, inside the viewport", end.rect[2] <= 1280 - 16 && end.rect[3] <= 800 - 16 && end.rect[0] > 640, JSON.stringify(end.rect));
  await page.screenshot({ path: join(out, "bar-built.png"), clip: { x: 760, y: 700, width: 520, height: 100 } });
  check("no console errors", errors.length === 0, errors.join(" ; "));
  await ctx.close();
}

// ---------- Skip mid-build ----------
{
  const { ctx, page, errors } = await open();
  await page.waitForFunction(() => window.__t.overlays > 3 && document.querySelector(".swarm-caret"), null, { timeout: 10000, polling: "raf" });
  await page.click(`${BAR} >> text=Skip`);
  const r = await page.evaluate(() => new Promise((res) => requestAnimationFrame(() => {
    const els = [...document.querySelectorAll("[data-swarm='hero'] [data-b], [data-swarm='hero'][data-b]")];
    res({ on: els.every((e) => e.classList.contains("on")), tmp: document.querySelectorAll("#swarm .tmp").length, carets: document.querySelectorAll(".swarm-caret").length });
  })));
  const b = await bar(page);
  await page.waitForTimeout(600);
  const later = await page.evaluate(() => document.querySelectorAll("#swarm .tmp").length);
  check("Skip mid-build: everything built by the next frame, no caret, box or outline left", r.on && r.tmp === 0 && r.carets === 0 && later === 0, JSON.stringify({ ...r, later }));
  check("and the bar says all sections built", b.text === "all sections built", b.text);
  check("every word whole after Skip", (await heroText(page)) === sent);
  check("Skip: no console errors", errors.length === 0, errors.join(" ; "));
  await ctx.close();
}

// ---------- Replay from further down, then 2x ----------
{
  const { ctx, page, errors } = await open();
  await built(page);
  await page.evaluate(() => scrollTo({ top: 2000, behavior: "instant" }));
  await page.waitForTimeout(300);
  await page.evaluate(() => { window.__t.first = null; window.__t.texts = []; });
  await page.click(`${BAR} >> text=Replay`);
  const right = await page.evaluate(() => ({ y: scrollY, on: document.querySelectorAll("[data-swarm] .on, [data-swarm].on").length, h1: getComputedStyle(document.querySelector("h1")).opacity }));
  check("Replay: straight back to the top, with the hero unbuilt again", right.y === 0 && right.on === 0 && right.h1 === "0", JSON.stringify(right));
  await page.waitForFunction(() => window.__t.first, null, { timeout: 5000 });
  const start1 = await page.evaluate(() => window.__t.first);
  await built(page);
  const dur1 = (await page.evaluate(() => performance.now())) - start1;
  const texts = await page.evaluate(() => window.__t.texts);
  check(`Replay: the hero builds again, at 1x in ${Math.round(dur1)}ms`, dur1 > 3500 && texts.includes("building hero") && texts.at(-1) === "scroll to keep building", texts.join(" > "));
  check("Replay: every word whole afterwards", (await heroText(page)) === sent);

  await page.click(`${BAR} >> text=2×`);
  const pressed = (await bar(page)).pressed;
  await page.evaluate(() => { window.__t.first = null; });
  await page.click(`${BAR} >> text=Replay`);
  await page.waitForFunction(() => window.__t.first, null, { timeout: 5000 });
  const start2 = await page.evaluate(() => window.__t.first);
  await built(page);
  const dur2 = (await page.evaluate(() => performance.now())) - start2;
  check("2x is pressed after choosing it", pressed === "1×:false 2×:true", pressed);
  check(`2x builds in about half the time (${Math.round(dur2)}ms against ${Math.round(dur1)}ms)`, dur2 < dur1 * 0.62 && dur2 > dur1 * 0.38);
  await page.click(`${BAR} >> text=1×`);
  check("and back to 1x", (await bar(page)).pressed === "1×:true 2×:false");
  check("Replay and speed: no console errors", errors.length === 0, errors.join(" ; "));
  await ctx.close();
}

// ---------- the keyboard ----------
{
  const { ctx, page, errors } = await open();
  await page.waitForFunction(() => window.__t.overlays > 3 && document.querySelector(".swarm-caret"), null, { timeout: 10000, polling: "raf" });
  await page.focus(`${BAR} >> text=Skip`);
  const ring = await page.evaluate(() => { const a = document.activeElement; return { name: a.textContent, visible: a.matches(":focus-visible"), outline: getComputedStyle(a).outlineStyle }; });
  await page.keyboard.press("Enter");
  await page.waitForTimeout(50);
  const r = await page.evaluate(() => [...document.querySelectorAll("[data-swarm] [data-b]")].every((e) => e.classList.contains("on")));
  check("Skip works from the keyboard, with a focus ring", ring.name === "Skip" && ring.outline !== "none" && r, JSON.stringify({ ring, r }));
  check("keyboard: no console errors", errors.length === 0, errors.join(" ; "));
  await ctx.close();
}

// ---------- 390 wide ----------
{
  const { ctx, page, errors } = await open({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await page.waitForSelector(BAR, { timeout: 10000 });
  await page.waitForFunction(() => window.__t.first, null, { timeout: 10000 });
  await page.waitForTimeout(300);
  const b = await bar(page);
  const wide = await page.evaluate(() => document.documentElement.scrollWidth);
  check("390: no speed buttons, the bar inside the screen, no sideways scroll", !b.speedsShown && b.rect[0] >= 16 && b.rect[2] <= 390 - 16 && wide <= 390, JSON.stringify({ ...b, wide }));
  await page.screenshot({ path: join(out, "bar-390.png"), clip: { x: 0, y: 744, width: 390, height: 100 } });
  await built(page);
  check("390: no console errors", errors.length === 0, errors.join(" ; "));
  await ctx.close();
}

// ---------- where there is no bar ----------
{
  const cases = [
    ["reduced motion", { reducedMotion: "reduce" }, "/"],
    ["JavaScript off", { javaScriptEnabled: false }, "/"],
    ["a project page opened directly (nothing to build)", {}, "/work/tseppas"],
  ];
  for (const [name, opts, url] of cases) {
    const { ctx, page } = await open(opts, url);
    await page.waitForTimeout(3500);
    const n = await page.evaluate((BAR) => document.querySelectorAll(BAR).length, BAR);
    check(`no bar: ${name}`, n === 0, String(n));
    await ctx.close();
  }
  // The engine arrives after the head script gave up: the page shows in full, nothing builds.
  const { ctx, page } = await open();
  await ctx.route("**/_next/static/chunks/**", async (route) => { await new Promise((r) => setTimeout(r, 5000)); route.continue().catch(() => {}); });
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForSelector("#swarm .agent", { timeout: 20000 });
  await page.waitForTimeout(1500);
  check("no bar: the engine arrived too late to build", (await page.evaluate((BAR) => document.querySelectorAll(BAR).length, BAR)) === 0);
  await ctx.close();
}

// ---------- reduced motion switched on mid-build, and a project page and back ----------
{
  const { ctx, page, errors } = await open();
  await page.waitForFunction(() => window.__t.overlays > 3, null, { timeout: 10000 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.waitForTimeout(200);
  check("reduced motion switched on mid-build takes the bar away", (await page.evaluate((BAR) => document.querySelectorAll(BAR).length, BAR)) === 0);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await ctx.close();

  const second = await open();
  await built(second.page);
  await second.page.click('a[href="/work/tseppas"]');
  await second.page.waitForURL("**/work/tseppas");
  await second.page.waitForTimeout(400);
  const onProject = await second.page.evaluate((BAR) => document.querySelectorAll(BAR).length, BAR);
  await second.page.goBack();
  await second.page.waitForURL(base + "/");
  await second.page.waitForTimeout(400);
  const backHome = await bar(second.page);
  check("on a project page the bar goes; back home it returns", onProject === 0 && backHome !== null, JSON.stringify({ onProject, backHome: backHome?.text }));
  check("project page and back: no console errors", errors.length === 0 && second.errors.length === 0, [...errors, ...second.errors].join(" ; "));
  await second.ctx.close();
}

await browser.close();
console.log(failed ? `\n${failed} failed` : "\nall passed");
process.exit(failed ? 1 : 0);
