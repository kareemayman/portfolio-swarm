// The js class through hydration, and arriving at /#work from a project page.
// Run against `next dev` too: React resets attributes on <html> in some dev re-renders.
import { chromium } from "playwright-core";

const base = process.argv[2] ?? "http://localhost:3111";
const slow = !base.includes("3111"); // dev compiles on demand
let failed = 0;
const check = (name, ok, detail = "") => {
  if (!ok) failed++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  — " + detail : ""}`);
};
const builtNow = () => [...document.querySelectorAll("[data-swarm='hero'] [data-b], [data-swarm='hero'][data-b]")].every((e) => e.classList.contains("on")) && !document.querySelector("#swarm .tmp");

const browser = await chromium.launch({ channel: "msedge", headless: true });

// ---------- a first visit ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await ctx.addInitScript(() => {
    window.__js = [];
    const note = () => window.__js.push([Math.round(performance.now()), document.documentElement.classList.contains("js")]);
    new MutationObserver(note).observe(document, { attributes: true, subtree: true, attributeFilter: ["class"] });
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text().slice(0, 300)));
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(base + "/", { waitUntil: "domcontentloaded" });
  const ok = await page.waitForFunction(builtNow, null, { timeout: slow ? 40000 : 15000 }).then(() => true, () => false);
  const r = await page.evaluate(() => ({
    js: document.documentElement.classList.contains("js"),
    flips: window.__js.filter((x, i, a) => i === 0 || x[1] !== a[i - 1][1]),
    h1: document.querySelector("h1").classList.contains("on"),
  }));
  check("first visit: the js class stays on through hydration and the hero builds", ok && r.js && r.flips.every((x) => x[1]), JSON.stringify(r));
  check("first visit: no console errors", errors.length === 0, errors.join(" ; "));
  await ctx.close();
}

// ---------- a project page first, then "← All work" to /#work ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  // The cards at /#work build in view, so overlays alone say nothing about the hero. What
  // would: the bar saying "building hero", or a caret typing inside it.
  await ctx.addInitScript(() => {
    window.__seen = { statuses: new Set(), heroCaret: false };
    const tick = () => {
      const s = document.querySelector('[aria-label="Build controls"] > span > span')?.textContent;
      if (s) window.__seen.statuses.add(s);
      if (document.querySelector("[data-swarm='hero'] .swarm-caret")) window.__seen.heroCaret = true;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  const heroRebuilt = () => window.__seen.statuses.has("building hero") || window.__seen.heroCaret;
  const page = await ctx.newPage();
  const errors = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text().slice(0, 300)));
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(base + "/work/tseppas", { waitUntil: "networkidle" });
  await page.waitForSelector("#swarm .agent", { timeout: slow ? 30000 : 8000 });
  await page.waitForTimeout(2500); // the engine is up and running by now
  await page.click("text=← All work");
  await page.waitForURL(/\/#work$/);
  const ok = await page.waitForFunction(builtNow, null, { timeout: 8000 }).then(() => true, () => false);
  await page.waitForTimeout(500);
  const r = await page.evaluate(() => ({
    y: Math.round(scrollY),
    statuses: [...window.__seen.statuses],
    nav: ((s) => (s.visibility === "hidden" || s.opacity === "0" ? "hidden" : "visible"))(getComputedStyle(document.querySelector("nav [data-b='text']"))),
    navLine: getComputedStyle(document.querySelector("nav")).borderBottomColor,
  }));
  check("from a project page to /#work: the hero above is finished, not built, so the sticky nav shows", ok && r.y > 500 && !(await page.evaluate(heroRebuilt)) && r.nav === "visible" && r.navLine !== "rgba(0, 0, 0, 0)", JSON.stringify({ ok, ...r }));
  check("and the cards in view build", r.statuses.some((s) => s.startsWith("building project cards")), JSON.stringify(r.statuses));
  await page.evaluate(() => scrollTo({ top: 0, behavior: "instant" }));
  await page.waitForTimeout(1200);
  const top = await page.evaluate(() => ({ statuses: [...window.__seen.statuses], heroCaret: window.__seen.heroCaret, h1: ((s) => (s.visibility === "hidden" || s.opacity === "0" ? "hidden" : "visible"))(getComputedStyle(document.querySelector("h1"))) }));
  check("scrolling back up shows the hero built, without building it again", !(await page.evaluate(heroRebuilt)) && top.h1 === "visible", JSON.stringify(top));
  check("project page first: no console errors", errors.length === 0, errors.join(" ; "));
  await ctx.close();
}

await browser.close();
console.log(failed ? `\n${failed} failed` : "\nall passed");
process.exit(failed ? 1 : 0);

