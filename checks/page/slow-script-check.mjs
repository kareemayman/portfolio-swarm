// The head script's fallback has to cover everything the first build needs. Here only the
// download holding the hero's own script is slow; everything else arrives at once.
import { chromium } from "playwright-core";

const base = process.argv[2] ?? "http://localhost:3111";
let failed = 0;
const check = (name, ok, detail = "") => {
  if (!ok) failed++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  — " + detail : ""}`);
};
const browser = await chromium.launch({ channel: "msedge", headless: true });

for (const mode of ["slow", "fails"]) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  let held = 0;
  await ctx.route("**/_next/static/chunks/**", async (route) => {
    const res = await route.fetch();
    const body = await res.text();
    if (body.includes(":scope > p")) {
      held++;
      if (mode === "fails") return route.abort();
      await new Promise((r) => setTimeout(r, 9000));
    }
    return route.fulfill({ response: res, body }).catch(() => {});
  });
  await page.goto(base + "/", { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(5200);
  const r = await page.evaluate(() => ({
    js: document.documentElement.classList.contains("js"),
    h1: getComputedStyle(document.querySelector("h1")).visibility,
    nav: getComputedStyle(document.querySelector("nav [data-b='text']")).visibility,
  }));
  check(`the hero's script ${mode === "slow" ? "is still downloading" : "fails to download"}: the page is readable after 5s`, held > 0 && r.h1 === "visible" && r.nav === "visible", JSON.stringify({ held, ...r }));
  if (mode === "slow") {
    await page.waitForTimeout(8500);
    const late = await page.evaluate(() => ({ h1: document.querySelector("h1").textContent, vis: getComputedStyle(document.querySelector("h1")).visibility, carets: document.querySelectorAll(".swarm-caret").length }));
    check("when it arrives late, nothing is taken away again", late.h1 === "Kareem Ayman" && late.vis === "visible" && late.carets === 0, JSON.stringify(late));
  }
  await ctx.close();
}
await browser.close();
console.log(failed ? `\n${failed} failed` : "\nall passed");
process.exit(failed ? 1 : 0);
