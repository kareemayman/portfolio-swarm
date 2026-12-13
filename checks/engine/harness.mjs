// A bare page with the site's CSS and the compiled engine (../harness/js), for checking
// engine pieces that nothing on the real page calls yet.
import { chromium } from "playwright-core";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const jsDir = join(here, "..", "harness", "js");

export function checker() {
  let failed = 0;
  const check = (name, ok, detail = "") => {
    if (!ok) failed++;
    console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  — " + detail : ""}`);
  };
  return { check, failed: () => failed };
}

/**
 * `imports` is module code that must set window.S. Import extensionless paths, like the
 * compiled files do, so each module loads once ("/js/time" and "/js/time.js" would be two).
 */
export async function openHarness({ repo, css = "", body = "", imports, htmlClass = "", viewport = { width: 1280, height: 800 } }) {
  const site = ["tokens.css", "swarm.css"].map((f) => readFileSync(join(repo, "src", "styles", f), "utf8")).join("\n");
  // next/font defines these on the real site; without them --f-mono and friends are invalid.
  const fonts = `:root{--font-raleway:"Segoe UI";--font-merriweather:Georgia;--font-space-mono:Consolas}`;
  const html = `<!doctype html><html class="${htmlClass}" data-theme="dark"><head><meta charset="utf-8">
<style>${fonts}\n${site}\n${css}</style></head>
<body><div id="swarm" aria-hidden="true"></div>${body}
<script type="module">${imports}</script></body></html>`;

  const browser = await chromium.launch({ channel: "msedge", headless: true });
  const ctx = await browser.newContext({ viewport });
  await ctx.route("http://harness.test/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/") return route.fulfill({ contentType: "text/html", body: html });
    let file = path.replace(/^\/js\//, "");
    if (!file.endsWith(".js")) file += ".js";
    try {
      return route.fulfill({ contentType: "text/javascript", body: readFileSync(join(jsDir, file), "utf8") });
    } catch {
      return route.fulfill({ status: 404, body: "" });
    }
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on("console", (m) => m.type() === "error" && !m.text().includes("404") && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("http://harness.test/");
  await page.waitForFunction(() => window.S);
  return { browser, page, errors };
}
