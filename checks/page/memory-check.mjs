// Slice check: building once per session.
import { chromium } from "playwright-core";

const base = process.argv[2] ?? "http://localhost:3111";
const slow = !base.includes("3111");
let failed = 0;
const check = (name, ok, detail = "") => {
  if (!ok) failed++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  — " + detail : ""}`);
};
const browser = await chromium.launch({ channel: "msedge", headless: true });

// From the very first frame: is the name ever painted hidden, and is anything drawn?
const probe = () => {
  window.__m = { frames: 0, hidden: 0, overlays: 0 };
  const tick = () => {
    const h1 = document.querySelector("h1");
    if (h1 && h1.checkVisibility()) {
      window.__m.frames++;
      if (getComputedStyle(h1).opacity === "0") window.__m.hidden++;
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  const watch = () => {
    const layer = document.getElementById("swarm");
    if (!layer) return requestAnimationFrame(watch);
    new MutationObserver((m) => m.forEach((x) => x.addedNodes.forEach((n) => n.classList?.contains("tmp") && window.__m.overlays++))).observe(layer, { childList: true });
  };
  watch();
};

const BAR = '[aria-label="Build controls"]';
const built = (page) =>
  page.waitForFunction(() => [...document.querySelectorAll("[data-swarm='hero'] [data-b], [data-swarm='hero'][data-b]")].every((e) => e.classList.contains("on")) && !document.querySelector("#swarm .tmp"), null, { timeout: slow ? 40000 : 15000 });
const stored = (page) => page.evaluate(() => JSON.parse(sessionStorage.getItem("swarm:built") ?? "null"));
const m = (page) => page.evaluate(() => ({ ...window.__m }));

async function open(init) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  if (init) await ctx.addInitScript(init);
  await ctx.addInitScript(probe);
  const page = await ctx.newPage();
  const errors = [];
  page.on("console", (msg) => msg.type() === "error" && errors.push(msg.text().slice(0, 300)));
  page.on("pageerror", (e) => errors.push(e.message));
  return { ctx, page, errors };
}

// ---------- one session ----------
{
  const { ctx, page, errors } = await open();
  await page.goto(base + "/", { waitUntil: "domcontentloaded" });
  await built(page);
  const first = { stored: await stored(page), ...(await m(page)) };
  check("first visit: the hero builds, and is remembered for the session", first.overlays > 10 && first.stored?.includes("hero"), JSON.stringify(first));

  await page.reload({ waitUntil: "domcontentloaded" });
  // Only the hero was built, so only its two roots (nav and header) come back marked.
  const early = await page.evaluate(() => ({ marked: [...document.querySelectorAll("[data-swarm='hero']")].map((e) => e.hasAttribute("data-built")), others: document.querySelectorAll("[data-swarm]:not([data-swarm='hero'])[data-built]").length }));
  await page.waitForSelector("#swarm .agent", { timeout: slow ? 30000 : 8000 });
  await page.waitForTimeout(2500);
  const again = { ...early, ...(await m(page)), on: await page.evaluate(() => [...document.querySelectorAll("[data-swarm='hero'] [data-b], [data-swarm='hero'][data-b]")].every((e) => e.classList.contains("on"))), bar: await page.evaluate((BAR) => document.querySelector(BAR)?.textContent, BAR) };
  check("reload: the head script marked the hero's two roots built while parsing, and no others", again.marked.length === 2 && again.marked.every(Boolean) && again.others === 0, JSON.stringify({ marked: again.marked, others: again.others }));
  check(`reload: the name never paints hidden, not for a single frame (${again.frames} frames)`, again.frames > 10 && again.hidden === 0, JSON.stringify(again));
  check("reload: nothing is built again, and with the numbers still below the bar says to scroll", again.overlays === 0 && again.on && /scroll to keep building/.test(again.bar ?? ""), JSON.stringify(again));

  // Replay still works, and the hero is remembered again once rebuilt.
  await page.evaluate(() => (window.__m.overlays = 0));
  await page.click(`${BAR} >> text=Replay`);
  await page.waitForTimeout(150);
  const during = { stored: await stored(page), h1: await page.evaluate(() => getComputedStyle(document.querySelector("h1")).opacity) };
  await built(page);
  const replayed = { stored: await stored(page), overlays: (await m(page)).overlays };
  check("Replay: the hero is forgotten and hidden again, then rebuilt and remembered", !during.stored?.includes("hero") && during.h1 === "0" && replayed.overlays > 10 && replayed.stored?.includes("hero"), JSON.stringify({ during, replayed }));

  // A project page and back, by client navigation.
  await page.click('a[href="/work/tseppas"]');
  await page.waitForURL("**/work/tseppas");
  await page.evaluate(() => (window.__m.overlays = 0));
  await page.goBack();
  await page.waitForURL(base + "/");
  await page.waitForTimeout(1500);
  check("a project page and back: nothing is built again", (await m(page)).overlays === 0, JSON.stringify(await m(page)));

  // A project page loaded fresh, then "← All work": the home page renders on the client.
  await page.goto(base + "/work/tseppas", { waitUntil: "networkidle" });
  await page.waitForSelector("#swarm .agent", { timeout: slow ? 30000 : 8000 });
  await page.waitForTimeout(1200);
  await page.click("text=← All work");
  await page.waitForURL(/\/#work$/);
  await page.evaluate(() => scrollTo({ top: 0, behavior: "instant" }));
  await page.waitForTimeout(1200);
  const client = await m(page);
  check("rendered on the client: the name never shows hidden, nothing is built again", client.frames > 10 && client.hidden === 0 && client.overlays === 0, JSON.stringify(client));
  check("one session: no console errors (hydration included)", errors.length === 0, errors.join(" ; "));
  await ctx.close();
}

// ---------- a new session builds again ----------
{
  const { ctx, page } = await open();
  await page.goto(base + "/", { waitUntil: "domcontentloaded" });
  await built(page);
  check("a new session builds again", (await m(page)).overlays > 10);
  await ctx.close();
}

// ---------- Skip counts as built ----------
{
  const { ctx, page } = await open();
  await page.goto(base + "/", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.__m.overlays > 3, null, { timeout: slow ? 40000 : 10000 });
  await page.click(`${BAR} >> text=Skip`);
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForSelector("#swarm .agent", { timeout: slow ? 30000 : 8000 });
  await page.waitForTimeout(2000);
  const r = await m(page);
  check("Skip mid-build, then reload: the hero shows built at once", r.hidden === 0 && r.overlays === 0, JSON.stringify(r));
  await ctx.close();
}

// ---------- storage blocked ----------
{
  const { ctx, page, errors } = await open(() => {
    Storage.prototype.getItem = () => { throw new DOMException("blocked", "SecurityError"); };
    Storage.prototype.setItem = () => { throw new DOMException("blocked", "SecurityError"); };
  });
  await page.goto(base + "/", { waitUntil: "domcontentloaded" });
  await built(page);
  const r = { ...(await m(page)), js: await page.evaluate(() => document.documentElement.classList.contains("js")) };
  check("storage blocked: the page still builds, with no errors", r.overlays > 10 && r.js && errors.length === 0, JSON.stringify({ r, errors }));
  await ctx.close();
}

await browser.close();
console.log(failed ? `\n${failed} failed` : "\nall passed");
process.exit(failed ? 1 : 0);
