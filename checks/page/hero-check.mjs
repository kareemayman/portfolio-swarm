// Slice check: the runner mounted on the real page, building the hero.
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

// Runs in the page before anything else: notes when overlays first appear, and every
// layout shift.
const probe = () => {
  window.__t = { overlays: 0, firstOverlay: null, shifts: [], statuses: new Set(), heroCaret: false, tabs: new Set(), carets: 0 };
  // Whether the hero itself ever builds: the bar saying so, or a caret typing in it.
  const tick = () => {
    const s = document.querySelector('[aria-label="Build controls"] > span > span')?.textContent;
    if (s) window.__t.statuses.add(s);
    if (document.querySelector("[data-swarm='hero'] .swarm-caret")) window.__t.heroCaret = true;
    for (const t of document.querySelectorAll("#swarm .sel span")) window.__t.tabs.add(t.textContent);
    window.__t.carets = Math.max(window.__t.carets, document.querySelectorAll(".swarm-caret").length);
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  new PerformanceObserver((list) => {
    for (const e of list.getEntries()) {
      const kinds = e.sources.map((src) => {
        const n = src.node;
        if (!n) return "gone";
        const el = n.nodeType === 1 ? n : n.parentElement;
        if (el.classList.contains("swarm-caret")) return "caret";
        if (el.closest("#swarm")) return "overlay"; // the size badge rides the box being dragged
        if (el.closest('[aria-label="Build controls"]')) return "bar";
        if (el.closest('[data-b="text"]')) return "typed";
        return (el.tagName + "." + el.className).slice(0, 60);
      });
      window.__t.shifts.push({ value: e.value, at: e.startTime, input: e.hadRecentInput, kinds });
    }
  }).observe({ type: "layout-shift", buffered: true });
  const watch = () => {
    const layer = document.getElementById("swarm");
    if (!layer) return requestAnimationFrame(watch);
    new MutationObserver((muts) => {
      for (const m of muts) for (const n of m.addedNodes) {
        if (n.classList?.contains("tmp")) {
          window.__t.overlays++;
          window.__t.firstOverlay ??= performance.now();
        }
      }
    }).observe(layer, { childList: true });
  };
  watch();
};

const swarmEls = `[...document.querySelectorAll('[data-swarm="hero"] [data-b], [data-swarm="hero"][data-b]')]`;
const built = (page) =>
  page.waitForFunction(`${swarmEls}.every((e) => e.classList.contains("on")) && !document.querySelector("#swarm .tmp")`, null, { timeout: 15000 });

// What each built element shows: its markup without what building adds (.on, data-built),
// and whether it is visible.
const snapshot = (page) =>
  page.evaluate((sel) => {
    const els = eval(sel);
    return els.map((e) => {
      const s = getComputedStyle(e);
      const r = e.getBoundingClientRect();
      return {
        tag: e.tagName + "." + e.getAttribute("data-b"),
        html: ((c) => { for (const x of [c, ...c.querySelectorAll("*")]) { x.classList.remove("on"); if (x.getAttribute("class") === "") x.removeAttribute("class"); x.removeAttribute("data-built"); } return c.innerHTML; })(e.cloneNode(true)),
        visible: s.visibility !== "hidden" && s.opacity !== "0",
        border: s.borderTopColor,
        lineColor: s.borderBottomColor,
        rect: [r.left, r.top + scrollY, r.width, r.height].map((v) => Math.round(v * 10) / 10),
        locks: e.style.minHeight + e.style.minWidth,
        rendered: e.getClientRects().length > 0,
      };
    });
  }, swarmEls);

const browser = await chromium.launch({ channel: "msedge", headless: true });

async function open(opts = {}, url = "/") {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, ...opts });
  await ctx.addInitScript(probe);
  const page = await ctx.newPage();
  const errors = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(e.message));
  return { ctx, page, errors, go: () => page.goto(base + url, { waitUntil: "domcontentloaded" }) };
}

// ---------- a first visit at 1280 ----------
{
  const { ctx, page, errors, go } = await open();
  await go();
  const first = await page.evaluate(() => {
    const vis = (el) => ((s) => (s.visibility === "hidden" || s.opacity === "0" ? "hidden" : "visible"))(getComputedStyle(el));
    const nav = document.querySelector("nav");
    return {
      js: document.documentElement.classList.contains("js"),
      h1: vis(document.querySelector("h1")),
      logo: vis(nav.querySelector('[data-b="text"]')),
      navLine: getComputedStyle(nav).borderBottomColor,
      pillBorder: getComputedStyle(document.querySelector('header [data-b="box"]')).borderTopColor,
      on: document.querySelectorAll(".on").length,
    };
  });
  check("before the swarm starts, the nav and hero are hidden", first.js && first.h1 === "hidden" && first.logo === "hidden" && first.navLine === "rgba(0, 0, 0, 0)" && first.pillBorder === "rgba(0, 0, 0, 0)" && first.on === 0, JSON.stringify(first));

  // The text as the server sent it, read once the fonts are in and before the build starts.
  await page.evaluate(() => document.fonts.ready);
  const before = await snapshot(page);
  const t0 = await page.evaluate(() => performance.now());

  await page.waitForFunction(() => window.__t.firstOverlay, null, { timeout: 8000 });
  const start = await page.evaluate(() => window.__t.firstOverlay);
  await page.waitForTimeout(700);
  await page.screenshot({ path: join(out, "hero-building-1.png"), clip: { x: 0, y: 0, width: 1280, height: 800 } });
  await page.waitForTimeout(800);
  await page.screenshot({ path: join(out, "hero-building-2.png"), clip: { x: 0, y: 0, width: 1280, height: 800 } });

  await built(page);
  const end = await page.evaluate(() => performance.now());
  const after = await snapshot(page);
  const seen = await page.evaluate(() => ({ tabs: [...window.__t.tabs].sort(), carets: window.__t.carets }));
  check("all three agents type under their name tags, with a caret", seen.tabs.join() === "ai,backend,frontend" && seen.carets >= 1, JSON.stringify(seen));
  check(`the build starts after the fonts plus a beat (${Math.round(start - t0)}ms after fonts)`, start - t0 >= 300 && start - t0 < 1500);
  check(`the hero builds in about the prototype's 5.1s (${Math.round(end - start)}ms)`, end - start > 3000 && end - start < 6500);
  check("every element is built and visible", after.every((e) => e.visible) && after.every((e) => e.border !== "rgba(0, 0, 0, 0)" || !e.tag.endsWith(".box")), JSON.stringify(after.filter((e) => !e.visible).map((e) => e.tag)));
  check("the nav line is drawn", after[0].tag === "NAV.line" && after[0].lineColor !== "rgba(0, 0, 0, 0)", after[0].lineColor);
  const changed = after.filter((e, i) => e.html !== before[i].html);
  check("every word is back exactly as the server sent it", after.length === before.length && changed.length === 0, JSON.stringify(changed.map((e) => e.tag)));
  const moved = after.filter((e, i) => e.rect.some((v, j) => Math.abs(v - before[i].rect[j]) > 0.5));
  check("nothing moved: every element has its size and place from before the build", moved.length === 0, JSON.stringify(moved.map((e) => [e.tag, e.rect])));
  const shifts = await page.evaluate((s) => window.__t.shifts.filter((x) => x.at >= s - 50 && x.kinds.some((k) => !["caret", "typed", "overlay", "bar", "gone"].includes(k))), start);
  check("no layout shift beyond the typing and the overlays", shifts.length === 0, JSON.stringify(shifts.slice(0, 3)));
  check("no size locks left behind", after.every((e) => e.locks === ""), JSON.stringify(after.filter((e) => e.locks).map((e) => [e.tag, e.locks])));
  const left = await page.evaluate(() => ({ carets: document.querySelectorAll(".swarm-caret").length, tmp: document.querySelectorAll("#swarm .tmp").length }));
  check("no caret or overlay left behind", left.carets === 0 && left.tmp === 0, JSON.stringify(left));
  await page.screenshot({ path: join(out, "hero-built.png"), clip: { x: 0, y: 0, width: 1280, height: 800 } });

  // Back to following the mouse once the build is done.
  await page.mouse.move(500, 400);
  await page.waitForTimeout(1500);
  const idle = await page.evaluate(() =>
    [...document.querySelectorAll("#swarm .agent svg")].map((s) => {
      const r = s.getBoundingClientRect();
      return [Math.round(r.left + 3), Math.round(r.top + 2)];
    }),
  );
  check("afterwards the cursors follow the mouse again", idle.every(([x, y]) => Math.abs(x - 500) < 60 && Math.abs(y - 400) < 60), JSON.stringify(idle));
  check("no console errors", errors.length === 0, errors.join(" ; "));
  await ctx.close();
}

// ---------- reduced motion ----------
{
  const { ctx, page, errors, go } = await open({ reducedMotion: "reduce" });
  await go();
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(2500);
  const r = await page.evaluate(() => ({
    js: document.documentElement.classList.contains("js"),
    agents: document.querySelectorAll("#swarm .agent").length,
    overlays: window.__t.overlays,
    hidden: [...document.querySelectorAll("[data-b]")].filter((e) => ((s) => (s.visibility === "hidden" || s.opacity === "0" ? "hidden" : "visible"))(getComputedStyle(e)) === "hidden").length,
  }));
  check("reduced motion: no js class, no cursors, nothing built or hidden", !r.js && r.agents === 0 && r.overlays === 0 && r.hidden === 0, JSON.stringify(r));
  check("reduced motion: no console errors", errors.length === 0, errors.join(" ; "));
  await ctx.close();
}

// ---------- JavaScript off ----------
{
  const { ctx, page, go } = await open({ javaScriptEnabled: false });
  await go();
  const r = await page.evaluate(() => ({
    js: document.documentElement.classList.contains("js"),
    hidden: [...document.querySelectorAll("[data-b]")].filter((e) => ((s) => (s.visibility === "hidden" || s.opacity === "0" ? "hidden" : "visible"))(getComputedStyle(e)) === "hidden").length,
    h1: document.querySelector("h1").textContent,
  }));
  check("JavaScript off: every word visible", !r.js && r.hidden === 0 && r.h1 === "Kareem Ayman", JSON.stringify(r));
  await ctx.close();
}

// ---------- opening at #work ----------
{
  const { ctx, page, errors, go } = await open({}, "/#work");
  await go();
  await page.waitForFunction(() => document.querySelector("h1").classList.contains("on"), null, { timeout: 8000 });
  await page.waitForTimeout(600);
  // The sections in view there build, so overlays alone say nothing about the hero.
  const r = await page.evaluate(() => ({
    y: Math.round(scrollY),
    statuses: [...window.__t.statuses],
    heroCaret: window.__t.heroCaret,
    navVisible: ((s) => (s.visibility === "hidden" || s.opacity === "0" ? "hidden" : "visible"))(getComputedStyle(document.querySelector("nav [data-b='text']"))),
    navLine: getComputedStyle(document.querySelector("nav")).borderBottomColor,
  }));
  check("opened at #work: the hero above is finished, not built out of sight, and the sticky nav shows", r.y > 500 && !r.statuses.includes("building hero") && !r.heroCaret && r.navVisible === "visible" && r.navLine !== "rgba(0, 0, 0, 0)", JSON.stringify(r));
  check("opened at #work: no console errors", errors.length === 0, errors.join(" ; "));
  await ctx.close();
}

// ---------- the engine arrives too late ----------
{
  const { ctx, page, go } = await open();
  await ctx.route("**/_next/static/chunks/**", async (route) => {
    await new Promise((r) => setTimeout(r, 5000));
    route.continue();
  });
  await go();
  await page.waitForTimeout(4400);
  const r1 = await page.evaluate(() => ({ js: document.documentElement.classList.contains("js"), h1: ((s) => (s.visibility === "hidden" || s.opacity === "0" ? "hidden" : "visible"))(getComputedStyle(document.querySelector("h1"))) }));
  check("after 4s with no swarm, the head script shows the page", !r1.js && r1.h1 === "visible", JSON.stringify(r1));
  await page.waitForSelector("#swarm .agent", { timeout: 15000 });
  await page.waitForTimeout(2500);
  const r2 = await page.evaluate(() => ({ overlays: window.__t.overlays, h1: document.querySelector("h1").textContent }));
  check("when the engine arrives after that, the cursors come but nothing rebuilds", r2.overlays === 0 && r2.h1 === "Kareem Ayman", JSON.stringify(r2));
  await ctx.close();
}

// ---------- the engine fails to load ----------
{
  const { ctx, page, go } = await open();
  let blocked = 0;
  await ctx.route("**/_next/static/chunks/**", async (route) => {
    const res = await route.fetch();
    const body = await res.text();
    if (body.includes('class="tagname"')) {
      blocked++;
      return route.abort();
    }
    return route.fulfill({ response: res, body });
  });
  await go();
  await page.waitForTimeout(1800);
  const r = await page.evaluate(() => ({ js: document.documentElement.classList.contains("js"), h1: ((s) => (s.visibility === "hidden" || s.opacity === "0" ? "hidden" : "visible"))(getComputedStyle(document.querySelector("h1"))), agents: document.querySelectorAll("#swarm .agent").length }));
  check("when the engine fails to load, the page shows at once", blocked > 0 && !r.js && r.h1 === "visible" && r.agents === 0, JSON.stringify({ blocked, ...r }));
  await ctx.close();
}

// ---------- 390 wide ----------
{
  const { ctx, page, errors, go } = await open({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await go();
  await page.evaluate(() => document.fonts.ready);
  const before = await snapshot(page);
  await built(page);
  const after = await snapshot(page);
  const hiddenLinks = after.filter((e) => !e.rendered);
  check("390: the links hidden at this width are marked built without typing", hiddenLinks.length === 3 && hiddenLinks.every((e) => e.tag === "A.text"), JSON.stringify(hiddenLinks.map((e) => e.tag)));
  check("390: every word back as sent", after.every((e, i) => e.html === before[i].html));
  const moved = after.filter((e, i) => e.rendered && e.rect.some((v, j) => Math.abs(v - before[i].rect[j]) > 0.5));
  check("390: nothing moved", moved.length === 0, JSON.stringify(moved.map((e) => e.tag)));
  const wide = await page.evaluate(() => document.documentElement.scrollWidth);
  check("390: no horizontal scroll", wide <= 390, String(wide));
  await page.screenshot({ path: join(out, "hero-built-390.png") });
  check("390: no console errors", errors.length === 0, errors.join(" ; "));
  await ctx.close();
}

// ---------- a project page, and back ----------
{
  const { ctx, page, errors, go } = await open();
  await go();
  await built(page);
  await page.click('a[href="/work/tseppas"]');
  await page.waitForURL("**/work/tseppas");
  await page.waitForTimeout(800);
  const r = await page.evaluate(() => {
    const visible = (e) => ((s) => (s.visibility === "hidden" || s.opacity === "0" ? "hidden" : "visible"))(getComputedStyle(e)) !== "hidden" && e.checkVisibility();
    const shown = [...document.querySelectorAll("main [data-b]")].filter((e) => e.checkVisibility());
    return { title: document.querySelector("main h1")?.textContent, hidden: shown.filter((e) => !visible(e)).length, count: shown.length };
  });
  check("a project page opened from the home page shows in full", r.title === "Tseppas" && r.count > 10 && r.hidden === 0, JSON.stringify(r));
  // The way back is a client-side navigation: same window, so forget the first build first.
  const overlaysBefore = await page.evaluate(() => { window.__t.statuses = new Set(); window.__t.heroCaret = false; return window.__t.overlays; });
  await page.goBack();
  await page.waitForURL(base + "/");
  await page.waitForTimeout(3500);
  const back = await page.evaluate((n) => ({ rebuilt: window.__t.overlays - n, hidden: [...document.querySelectorAll("[data-swarm='hero'] [data-b], [data-swarm='hero'][data-b]")].filter((e) => ((s) => (s.visibility === "hidden" || s.opacity === "0" ? "hidden" : "visible"))(getComputedStyle(e)) === "hidden").length }), overlaysBefore);
    check("back on the home page, the hero shows built, without building again", back.hidden === 0 && !(await page.evaluate(() => window.__t.statuses.has("building hero") || window.__t.heroCaret)), JSON.stringify(back));
  check("project page and back: no console errors", errors.length === 0, errors.join(" ; "));
  await ctx.close();
}

// ---------- a project page, directly ----------
{
  const { ctx, page, errors, go } = await open({}, "/work/tseppas");
  await go();
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(2500);
  const r = await page.evaluate(() => ({
    js: document.documentElement.classList.contains("js"),
    hidden: [...document.querySelectorAll("[data-b]")].filter((e) => e.checkVisibility() && ((s) => (s.visibility === "hidden" || s.opacity === "0" ? "hidden" : "visible"))(getComputedStyle(e)) === "hidden").length,
    agents: document.querySelectorAll("#swarm .agent").length,
    overlays: window.__t.overlays,
  }));
  check("/work/tseppas directly: fully shown, cursors idle, nothing built", r.js && r.hidden === 0 && r.agents === 3 && r.overlays === 0, JSON.stringify(r));
  check("/work/tseppas directly: no console errors", errors.length === 0, errors.join(" ; "));
  await ctx.close();
}

await browser.close();
console.log(failed ? `\n${failed} failed` : "\nall passed");
process.exit(failed ? 1 : 0);
