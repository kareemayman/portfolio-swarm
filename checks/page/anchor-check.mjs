// Fix check: opening the page at a section's link (/#work) jumps straight there, and the
// bar goes straight from one build to the next.
import { chromium } from "playwright-core";

const base = process.argv[2] ?? "http://localhost:3111";
const runs = Number(process.argv[3] ?? 3);
let failed = 0;
const check = (name, ok, detail = "") => {
  if (!ok) failed++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  — " + detail : ""}`);
};
const browser = await chromium.launch({ channel: "msedge", headless: true });

const probe = () => {
  window.__a = { ys: [], statuses: [], styles: [] };
  const tick = () => {
    const y = Math.round(scrollY);
    if (y !== window.__a.ys.at(-1)) window.__a.ys.push(y);
    const s = document.querySelector('[aria-label="Build controls"] > span > span')?.textContent;
    if (s && s !== window.__a.statuses.at(-1)) window.__a.statuses.push(s);
    const st = document.documentElement.getAttribute("style");
    if (st !== window.__a.styles.at(-1)) window.__a.styles.push(st);
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
};

async function open(url, extra = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, ...extra });
  await ctx.addInitScript(probe);
  const page = await ctx.newPage();
  const errors = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text().slice(0, 200)));
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(base + url, { waitUntil: "domcontentloaded" });
  return { ctx, page, errors };
}

for (let i = 1; i <= runs; i++) {
  const { ctx, page, errors } = await open("/#work");
  await page.waitForFunction(() => /all sections built|scroll to keep building/.test(document.querySelector('[aria-label="Build controls"] > span > span')?.textContent ?? "") && document.readyState === "complete", null, { timeout: 30000 });
  await page.waitForTimeout(300);
  const r = await page.evaluate(() => ({
    ...window.__a,
    target: Math.round(document.getElementById("work").getBoundingClientRect().top + scrollY - parseFloat(getComputedStyle(document.getElementById("work")).scrollMarginTop || "0")),
    final: Math.round(scrollY),
    behavior: getComputedStyle(document.documentElement).scrollBehavior,
    style: document.documentElement.getAttribute("style"),
  }));
  const inBetween = r.ys.filter((y) => y !== 0 && y !== r.final);
  check(`run ${i}: /#work lands straight at Work (${r.ys.join(" → ")})`, r.final > 1000 && inBetween.length === 0, JSON.stringify({ ys: r.ys.slice(0, 8), final: r.final }));
  const exp = r.statuses.some((s) => s.startsWith("building experience table"));
  const cardsAt = r.statuses.findIndex((s) => s.startsWith("building project cards"));
  const flicker = r.statuses.slice(0, cardsAt).includes("scroll to keep building");
  check(`run ${i}: nothing above builds, and the cards start with no "scroll to keep building" before them`, !exp && cardsAt > 0 && !flicker, r.statuses.join(" > "));
  check(`run ${i}: smooth scrolling is back after load, with no style left on <html>`, r.behavior === "smooth" && r.style === null && r.styles.includes("scroll-behavior: auto;"), JSON.stringify({ behavior: r.behavior, style: r.style, styles: r.styles }));
  check(`run ${i}: no console errors`, errors.length === 0, errors.join(" ; "));
  await ctx.close();
}

// A nav link after load still glides.
{
  const { ctx, page, errors } = await open("/#work");
  await page.waitForFunction(() => document.readyState === "complete", null, { timeout: 15000 });
  await page.waitForTimeout(800);
  await page.evaluate(() => (window.__a.ys = [Math.round(scrollY)]));
  await page.click('nav a[href="/#experience"], nav a[href="#experience"]');
  await page.waitForTimeout(1500);
  const ys = await page.evaluate(() => window.__a.ys);
  check("after load, a nav link still glides there", ys.length > 5 && ys.at(-1) < ys[0], `${ys.length} steps, ${ys[0]} → ${ys.at(-1)}`);
  check("nav link: no console errors", errors.length === 0, errors.join(" ; "));
  await ctx.close();
}

// Without a section in the link, <html> never gets a style.
{
  const { ctx, page, errors } = await open("/");
  await page.waitForFunction(() => document.readyState === "complete", null, { timeout: 15000 });
  await page.waitForTimeout(500);
  const styles = await page.evaluate(() => window.__a.styles);
  check("opened at /, <html> never gets a style", styles.every((s) => s === null), JSON.stringify(styles));
  check("/: no console errors", errors.length === 0, errors.join(" ; "));
  await ctx.close();
}

await browser.close();
console.log(failed ? `\n${failed} failed` : "\nall passed");
process.exit(failed ? 1 : 0);
