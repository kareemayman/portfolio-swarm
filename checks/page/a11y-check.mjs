// Slice check: unbuilt text is transparent, not visibility: hidden. Screen readers get the
// whole page, the pointer passes through what can't be seen, and keyboard focus inside an
// unbuilt section shows it at once.
import { chromium } from "playwright-core";

const base = process.argv[2] ?? "http://localhost:3111";
let failed = 0;
const check = (name, ok, detail = "") => {
  if (!ok) failed++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  — " + detail : ""}`);
};
const browser = await chromium.launch({ channel: "msedge", headless: true });

// A context whose engine download is held back for `hold` ms.
async function open({ hold = 0, opts = {} } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, ...opts });
  await ctx.addInitScript(() => {
    window.__overlays = 0;
    const watch = () => {
      const layer = document.getElementById("swarm");
      if (!layer) return requestAnimationFrame(watch);
      new MutationObserver((m) => m.forEach((x) => x.addedNodes.forEach((n) => n.classList?.contains("tmp") && window.__overlays++))).observe(layer, { childList: true });
    };
    watch();
  });
  if (hold)
    await ctx.route("**/_next/static/chunks/**", async (route) => {
      const res = await route.fetch();
      const body = await res.text();
      if (body.includes('class="tagname"')) await new Promise((r) => setTimeout(r, hold));
      return route.fulfill({ response: res, body }).catch(() => {});
    });
  const page = await ctx.newPage();
  const errors = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text().slice(0, 200)));
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(base + "/", { waitUntil: "domcontentloaded" });
  return { ctx, page, errors };
}

const heroState = (page) =>
  page.evaluate(() => {
    const els = [...document.querySelectorAll("[data-swarm='hero'] [data-b], [data-swarm='hero'][data-b]")];
    return { on: els.filter((e) => e.classList.contains("on")).length, of: els.length, tmp: document.querySelectorAll("#swarm .tmp").length, carets: document.querySelectorAll(".swarm-caret").length };
  });

// ---------- screen readers get the page before it is built ----------
{
  const { ctx, page } = await open({ hold: 3000 });
  const cdp = await ctx.newCDPSession(page);
  const { nodes } = await cdp.send("Accessibility.getFullAXTree");
  const shown = nodes.filter((n) => !n.ignored);
  const names = (role) => shown.filter((n) => n.role?.value === role).map((n) => n.name?.value);
  const seen = await page.evaluate(() => ({ js: document.documentElement.classList.contains("js"), opacity: getComputedStyle(document.querySelector("h1")).opacity, on: document.querySelectorAll(".on").length }));
  const links = names("link");
  check("before the build, the hero is invisible on screen", seen.js && seen.opacity === "0" && seen.on === 0, JSON.stringify(seen));
  check("but a screen reader already gets the name, the role line and the nav links", names("heading")[0] === "Kareem Ayman" && ["Work", "Experience", "Now", "See my work"].every((l) => links.includes(l)), JSON.stringify({ headings: names("heading").slice(0, 2), links: links.slice(0, 6) }));

  // ---------- the pointer passes through what can't be seen ----------
  const at = await page.evaluate(() => {
    const r = (sel) => { const b = document.querySelector(sel).getBoundingClientRect(); return [b.left + b.width / 2, b.top + b.height / 2]; };
    return { cta: r('header a[data-b="box"]'), toggle: r('nav button[data-b="box"]'), theme: document.documentElement.dataset.theme };
  });
  await page.mouse.click(...at.cta);
  await page.mouse.click(...at.toggle);
  await page.waitForTimeout(300);
  const after = await page.evaluate(() => ({ url: location.hash, y: scrollY, theme: document.documentElement.dataset.theme }));
  check("clicking where an unbuilt button sits does nothing", after.url === "" && after.y === 0 && after.theme === at.theme, JSON.stringify({ at, after }));
  await ctx.close();
}

// ---------- tabbing in before the swarm starts ----------
{
  const { ctx, page, errors } = await open({ hold: 2500 });
  await page.waitForTimeout(400);
  await page.keyboard.press("Tab");
  const focused = await page.evaluate(() => ({ text: document.activeElement.textContent.trim(), opacity: getComputedStyle(document.activeElement).opacity }));
  await page.waitForFunction(() => document.querySelector("#swarm .agent"), null, { timeout: 8000 });
  await page.waitForTimeout(2600); // past the fonts wait and the beat before the first build
  const s = await heroState(page);
  const overlays = await page.evaluate(() => window.__overlays);
  check("Tab before the swarm starts: focus is on the first nav link, still invisible", focused.text === "Work" && focused.opacity === "0", JSON.stringify(focused));
  check("once the swarm starts, that section shows at once instead of building", s.on === s.of && overlays === 0, JSON.stringify({ ...s, overlays }));
  check("no console errors", errors.length === 0, errors.join(" ; "));
  await ctx.close();
}

// ---------- tabbing in mid-build ----------
{
  const { ctx, page, errors } = await open();
  await page.waitForFunction(() => window.__overlays > 3 && document.querySelector(".swarm-caret"), null, { timeout: 10000, polling: "raf" });
  const before = await heroState(page);
  await page.keyboard.press("Tab");
  const now = await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => {
    const els = [...document.querySelectorAll("[data-swarm='hero'] [data-b], [data-swarm='hero'][data-b]")];
    const a = document.activeElement;
    r({ on: els.filter((e) => e.classList.contains("on")).length, of: els.length, tmp: document.querySelectorAll("#swarm .tmp").length, carets: document.querySelectorAll(".swarm-caret").length,
        focus: a.textContent.trim(), ring: a.matches(":focus-visible"), opacity: getComputedStyle(a).opacity, outline: getComputedStyle(a).outlineStyle });
  })));
  check("Tab mid-build: the hero is finished by the next frame, with nothing left drawing", before.on < before.of && now.on === now.of && now.tmp === 0 && now.carets === 0, JSON.stringify({ before, now }));
  check("and the focused link can be seen, with its focus ring", now.focus === "Work" && now.ring && now.opacity === "1" && now.outline !== "none", JSON.stringify(now));
  await page.screenshot({ path: "../shots/tab-mid-build.png", clip: { x: 600, y: 0, width: 680, height: 90 } });
  check("Tab mid-build: no console errors", errors.length === 0, errors.join(" ; "));
  await ctx.close();
}

// ---------- a click on something built leaves the build alone ----------
{
  const { ctx, page, errors } = await open();
  // The theme toggle is boxed while the nav's line is still to be drawn (backend does that next).
  const ok = await page.waitForFunction(() => document.querySelector('nav button[data-b="box"]').classList.contains("on") && !document.querySelector("nav").classList.contains("on"), null, { timeout: 10000, polling: "raf" }).then(() => true, () => false);
  const theme = await page.evaluate(() => document.documentElement.dataset.theme);
  await page.click('nav button[data-b="box"]');
  await page.waitForTimeout(60);
  const s = await heroState(page);
  const after = await page.evaluate(() => document.documentElement.dataset.theme);
  check("clicking the built theme toggle mid-build switches the theme and the build carries on", ok && after !== theme && s.on < s.of, JSON.stringify({ ok, theme, after, ...s }));
  await page.waitForFunction(() => [...document.querySelectorAll("[data-swarm='hero'] [data-b], [data-swarm='hero'][data-b]")].every((e) => e.classList.contains("on")) && !document.querySelector("#swarm .tmp"), null, { timeout: 10000 });
  check("and it still finishes, with no errors", errors.length === 0, errors.join(" ; "));
  await ctx.close();
}

await browser.close();
console.log(failed ? `\n${failed} failed` : "\nall passed");
process.exit(failed ? 1 : 0);
