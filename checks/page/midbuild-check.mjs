// Interrupting the hero build: reduced motion switched on, and leaving for a project page.
import { chromium } from "playwright-core";

const base = process.argv[2] ?? "http://localhost:3111";
let failed = 0;
const check = (name, ok, detail = "") => {
  if (!ok) failed++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  — " + detail : ""}`);
};

const browser = await chromium.launch({ channel: "msedge", headless: true });

async function open() {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(base + "/", { waitUntil: "domcontentloaded" });
  // The server's text of every element the swarm builds.
  const sent = await page.evaluate(() => [...document.querySelectorAll("[data-swarm] [data-b='text']")].map((e) => e.textContent));
  // Well into the build: the name is typed and someone is typing something else.
  await page.waitForFunction(() => document.querySelector("h1").classList.contains("on") && document.querySelector(".swarm-caret") && !document.querySelector("h1 .swarm-caret"), null, { timeout: 10000, polling: "raf" });
  return { ctx, page, errors, sent };
}

const textNow = (page) => page.evaluate(() => [...document.querySelectorAll("[data-swarm] [data-b='text']")].map((e) => e.textContent));

// ---------- reduced motion switched on mid-build ----------
{
  const { ctx, page, errors, sent } = await open();
  const mid = await page.evaluate(() => document.querySelector(".swarm-caret").parentElement.textContent.length);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.waitForTimeout(300);
  const r = await page.evaluate(() => ({
    js: document.documentElement.classList.contains("js"),
    agents: document.querySelectorAll("#swarm .agent").length,
    overlays: document.querySelectorAll("#swarm > :not(.agent)").length,
    carets: document.querySelectorAll(".swarm-caret").length,
    hidden: [...document.querySelectorAll("[data-b]")].filter((e) => ((s) => (s.visibility === "hidden" || s.opacity === "0" ? "hidden" : "visible"))(getComputedStyle(e)) === "hidden").length,
    locks: [...document.querySelectorAll("[data-swarm] [data-b]")].filter((e) => e.style.minHeight || e.style.minWidth).length, // not the colors the server sets inline
  }));
  const text = await textNow(page);
  check("reduced motion mid-build: cursors and overlays gone, everything shown", !r.js && r.agents === 0 && r.overlays === 0 && r.carets === 0 && r.hidden === 0 && r.locks === 0, JSON.stringify({ mid, ...r }));
  check("reduced motion mid-build: every word whole", JSON.stringify(text) === JSON.stringify(sent), JSON.stringify(text.filter((t, i) => t !== sent[i])));
  await page.waitForTimeout(1500);
  check("reduced motion mid-build: nothing more happens", JSON.stringify(await textNow(page)) === JSON.stringify(sent) && errors.length === 0, errors.join(" ; "));
  await ctx.close();
}

// ---------- leaving for a project page mid-build ----------
{
  const { ctx, page, errors, sent } = await open();
  await page.evaluate(() => document.querySelector('a[href="/work/tseppas"]').click());
  await page.waitForURL("**/work/tseppas");
  await page.waitForTimeout(150);
  const at = await page.evaluate(() => ({
    overlays: document.querySelectorAll("#swarm > :not(.agent)").length,
    carets: document.querySelectorAll(".swarm-caret").length,
  }));
  await page.waitForTimeout(1500);
  const later = await page.evaluate(() => ({
    overlays: document.querySelectorAll("#swarm > :not(.agent)").length,
    agents: [...document.querySelectorAll("#swarm .agent svg")].map((s) => Math.round(s.getBoundingClientRect().left)),
    hidden: [...document.querySelectorAll("main [data-b]")].filter((e) => e.checkVisibility() && ((s) => (s.visibility === "hidden" || s.opacity === "0" ? "hidden" : "visible"))(getComputedStyle(e)) === "hidden").length,
  }));
  check("left mid-build: the build stops at once, nothing left drawing on the project page", at.overlays === 0 && at.carets === 0 && later.overlays === 0 && later.hidden === 0, JSON.stringify({ at, later }));
  const homeText = await textNow(page); // the home page is still in the document, hidden
  check("left mid-build: the hidden home page kept every word", JSON.stringify(homeText) === JSON.stringify(sent), JSON.stringify(homeText.filter((t, i) => t !== sent[i])));
  await page.goBack();
  await page.waitForURL(base + "/");
  await page.waitForFunction(() => [...document.querySelectorAll("[data-swarm='hero'] [data-b], [data-swarm='hero'][data-b]")].every((e) => e.classList.contains("on")) && !document.querySelector("#swarm .tmp"), null, { timeout: 15000 });
  check("back home: built, every word whole, no errors", JSON.stringify(await textNow(page)) === JSON.stringify(sent) && errors.length === 0, errors.join(" ; "));
  await ctx.close();
}

await browser.close();
console.log(failed ? `\n${failed} failed` : "\nall passed");
process.exit(failed ? 1 : 0);
