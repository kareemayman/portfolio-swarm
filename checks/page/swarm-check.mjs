// Slice check: the three cursors and their idle behaviour.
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

const agents = (page) =>
  page.evaluate(() =>
    [...document.querySelectorAll("#swarm .agent")].map((el) => {
      const r = el.querySelector("svg").getBoundingClientRect();
      return { label: el.textContent.trim(), x: Math.round(r.left + 3), y: Math.round(r.top + 2) };
    }),
  );

// These checks are about idle cursors and the layer, so every section is remembered as built
// for the session: nothing builds, and the cursors are free throughout.
const allBuilt = () => sessionStorage.setItem("swarm:built", JSON.stringify(["hero", "proof", "experience", "work", "index", "now", "stack", "outside", "ask"]));
const browser = await chromium.launch({ channel: "msedge", headless: true });

// ---------- mouse ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await ctx.addInitScript(allBuilt);
  const page = await ctx.newPage();
  const errors = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(base + "/", { waitUntil: "networkidle" });
  await page.waitForSelector("#swarm .agent");

  const layer = await page.evaluate(() => {
    const el = document.querySelector("#swarm");
    const s = getComputedStyle(el);
    return { hidden: el.getAttribute("aria-hidden"), events: s.pointerEvents, h: el.offsetHeight, doc: document.documentElement.scrollHeight, focusable: el.querySelectorAll("a,button,[tabindex]").length };
  });
  check("layer is aria-hidden and ignores the pointer", layer.hidden === "true" && layer.events === "none" && layer.focusable === 0, JSON.stringify(layer));
  check("layer spans the whole document", Math.abs(layer.h - layer.doc) <= 1, `${layer.h} vs ${layer.doc}`);
  check("three cursors with their labels", (await agents(page)).map((a) => a.label).join(",") === "frontend,backend,ai");

  // no mouse yet: parked at the right of the viewport
  await page.waitForTimeout(1500);
  const parked = await agents(page);
  check("with no mouse they park at the right", parked.every((a) => a.x > 1280 - 200 && a.y > 300 && a.y < 800), JSON.stringify(parked));

  // follow the mouse
  await page.mouse.move(400, 300);
  await page.waitForTimeout(1800);
  const near = await agents(page);
  const offsets = { frontend: [-40, 26], backend: [22, 40], ai: [40, -4] };
  const follows = near.every((a) => Math.abs(a.x - (400 + offsets[a.label][0])) <= 9 && Math.abs(a.y - (300 + offsets[a.label][1])) <= 9);
  check("they follow the mouse, each at its own offset", follows, JSON.stringify(near));
  await page.screenshot({ path: join(out, "swarm-idle.png"), clip: { x: 200, y: 150, width: 460, height: 300 } });

  // they stay with the pointer in document space while the page scrolls
  await page.mouse.wheel(0, 900);
  await page.waitForTimeout(1500);
  const scrolled = await agents(page);
  check("they keep up after a scroll", scrolled.every((a) => Math.abs(a.x - (400 + offsets[a.label][0])) <= 9 && Math.abs(a.y - (300 + offsets[a.label][1])) <= 9), JSON.stringify(scrolled));

  // clicks pass through the layer: hover a link under the cursors and click it
  await page.evaluate(() => scrollTo({ top: 0, behavior: "instant" }));
  const box = await page.locator('nav a[href="#work"]').boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.waitForTimeout(800);
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await page.waitForTimeout(300);
  check("clicks go through to the page", page.url().endsWith("#work"), page.url());

  // the bottom of the page: cursors must not make the document taller
  const before = await page.evaluate(() => document.documentElement.scrollHeight);
  await page.evaluate(() => scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" }));
  await page.mouse.move(640, 798);
  await page.waitForTimeout(1500);
  await page.mouse.wheel(0, 2000);
  await page.waitForTimeout(800);
  const after = await page.evaluate(() => ({ h: document.documentElement.scrollHeight, w: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
  check("cursors at the bottom edge don't grow the page", after.h === before, `${before} -> ${after.h}`);
  await page.mouse.move(1279, 400);
  await page.waitForTimeout(1200);
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check("cursors at the right edge don't add sideways scroll", wide <= 0, `overflow ${wide}px`);

  // light theme: the same cursors, recoloured by the tokens
  await page.evaluate(() => scrollTo({ top: 0, behavior: "instant" }));
  await page.click("nav button");
  await page.waitForTimeout(900);
  await page.mouse.move(400, 300);
  await page.waitForTimeout(1500);
  await page.screenshot({ path: join(out, "swarm-idle-light.png"), clip: { x: 200, y: 150, width: 460, height: 300 } });

  // a project page has them too, and a short page still gets a full-height layer
  await page.goto(base + "/work/tseppas", { waitUntil: "networkidle" });
  await page.waitForSelector("#swarm .agent");
  check("cursors are on project pages", (await agents(page)).length === 3);
  await page.goto(base + "/work/nope", { waitUntil: "networkidle" });
  const short = await page.evaluate(() => ({ layer: document.querySelector("#swarm")?.offsetHeight, vh: innerHeight }));
  check("on a short page the layer still fills the screen", short.layer >= short.vh, JSON.stringify(short));

  check("no console errors", errors.filter((e) => !e.includes("404")).length === 0, errors.join(" ; "));
  await ctx.close();
}

// ---------- reduced motion ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, reducedMotion: "reduce" });
  await ctx.addInitScript(allBuilt);
  const page = await ctx.newPage();
  await page.goto(base + "/", { waitUntil: "networkidle" });
  await page.waitForTimeout(800);
  check("reduced motion: no cursors", (await agents(page)).length === 0);
  // turning the preference off while the page is open brings them in, and back on removes them
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.waitForSelector("#swarm .agent", { timeout: 4000 }).catch(() => {});
  check("turning reduced motion off adds them", (await agents(page)).length === 3);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.waitForTimeout(500);
  check("turning it back on removes them", (await agents(page)).length === 0);
  await ctx.close();
}

// ---------- touch ----------
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await ctx.addInitScript(allBuilt);
  const page = await ctx.newPage();
  await page.goto(base + "/", { waitUntil: "networkidle" });
  await page.waitForSelector("#swarm .agent");
  await page.touchscreen.tap(100, 400);
  await page.waitForTimeout(1500);
  const parked = await agents(page);
  check("touch: a tap doesn't pull them; they stay parked at the right", parked.every((a) => a.x > 390 - 200), JSON.stringify(parked));
  const o = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check("touch: no sideways scroll at 390", o <= 0, `overflow ${o}px`);
  await page.screenshot({ path: join(out, "swarm-phone.png") });
  await ctx.close();
}

// ---------- JavaScript off ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, javaScriptEnabled: false });
  await ctx.addInitScript(allBuilt);
  const page = await ctx.newPage();
  await page.goto(base + "/", { waitUntil: "load" });
  check("JavaScript off: empty layer, page intact", (await agents(page)).length === 0 && (await page.textContent("h1")) === "Kareem Ayman");
  await ctx.close();
}

await browser.close();
console.log(failed ? `\n${failed} failed` : "\nall passed");
process.exit(failed ? 1 : 0);
