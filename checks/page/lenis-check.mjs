// Slice check: Lenis smooth scrolling.
import { chromium } from "playwright-core";

const base = process.argv[2] ?? "http://localhost:3111";
let failed = 0;
const check = (name, ok, detail = "") => {
  if (!ok) failed++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  — " + detail : ""}`);
};
const browser = await chromium.launch({ channel: "msedge", headless: true });

async function open(opts = {}, url = "/") {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, ...opts });
  const page = await ctx.newPage();
  const errors = [];
  const requests = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text().slice(0, 200)));
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("request", (r) => requests.push(r.url()));
  await page.goto(base + url, { waitUntil: "networkidle" });
  return { ctx, page, errors, requests };
}
const lenisOn = (page) => page.evaluate(() => document.documentElement.classList.contains("lenis"));
// Scrolls with the wheel at (x, y) and records scrollY every frame for `ms`.
const wheel = (page, x, y, dx, dy, ms = 900) =>
  page.evaluate(async ({ ms }) => {
    window.__ys = [];
    const t0 = performance.now();
    await new Promise((res) => { const f = () => { window.__ys.push([performance.now() - t0, scrollY]); if (performance.now() - t0 < ms) requestAnimationFrame(f); else res(); }; requestAnimationFrame(f); });
  }, { ms }).then(() => 0) && Promise.all([
    page.evaluate(async (ms) => new Promise((res) => {
      window.__ys = [];
      const t0 = performance.now();
      const f = () => { window.__ys.push([Math.round(performance.now() - t0), scrollY]); if (performance.now() - t0 < ms) requestAnimationFrame(f); else res(window.__ys); };
      requestAnimationFrame(f);
    }), ms),
    page.mouse.move(x, y).then(() => page.mouse.wheel(dx, dy)),
  ]).then(([ys]) => ys);
// How many frames it took to get within 2px of where it ended, after it started moving.
const glide = (ys) => {
  const end = ys.at(-1)[1];
  const start = ys.findIndex(([, y]) => y !== ys[0][1]);
  const done = ys.findIndex(([, y]) => Math.abs(y - end) < 2);
  return { from: ys[0][1], to: end, frames: start < 0 ? 0 : done - start + 1, ms: start < 0 ? 0 : ys[done][0] - ys[start][0] };
};

// ---------- a mouse: Lenis on ----------
{
  const { ctx, page, errors, requests } = await open();
  await page.waitForFunction(() => document.documentElement.classList.contains("lenis"), null, { timeout: 10000 });
  const html = await (await fetch(base + "/")).text();
  const initial = [...html.matchAll(/\/_next\/static\/chunks\/[^"\\\s]+?\.js/g)].map((m) => m[0]);
  let lenisChunk = null;
  for (const u of new Set(requests.filter((r) => r.includes("/_next/static/chunks/") && r.endsWith(".js")))) {
    const body = await (await fetch(u)).text();
    if (body.includes("lenis-scrolling")) lenisChunk = new URL(u).pathname;
  }
  check("with a mouse, Lenis is running", await lenisOn(page));
  check("and it loads after first paint, not with the page", lenisChunk && !initial.includes(lenisChunk), JSON.stringify({ lenisChunk, initial: initial.length }));

  const g = glide(await wheel(page, 640, 400, 0, 400));
  check(`the wheel glides: 400px over ${g.frames} frames (${Math.round(g.ms)}ms)`, g.to - g.from > 350 && g.frames > 10, JSON.stringify(g));

  // A link to a section on the page glides there.
  await page.evaluate(() => scrollTo({ top: 0, behavior: "instant" }));
  await page.waitForTimeout(400);
  await page.evaluate(() => { window.__ys = []; const t0 = performance.now(); const f = () => { window.__ys.push([performance.now() - t0, scrollY]); if (performance.now() - t0 < 2200) requestAnimationFrame(f); }; requestAnimationFrame(f); });
  await page.click('nav a[href="#work"]');
  await page.waitForTimeout(2400);
  const a = await page.evaluate(() => ({ ys: window.__ys, top: Math.round(document.getElementById("work").getBoundingClientRect().top), y: Math.round(scrollY), hash: location.hash }));
  const steps = new Set(a.ys.map(([, y]) => Math.round(y))).size;
  check(`a link to #work glides there (${steps} distinct positions) and lands on the section`, steps > 15 && Math.abs(a.top) <= 2 && a.hash === "#work", JSON.stringify({ steps, top: a.top, y: a.y, hash: a.hash }));

  // The console log: give it more lines than it shows, so it can scroll.
  await page.evaluate(() => {
    const log = document.querySelector('[role="log"]');
    for (let i = 0; i < 40; i++) { const p = document.createElement("p"); p.textContent = "a line to scroll " + i; log.append(p); }
    log.scrollIntoView({ block: "center", behavior: "instant" });
  });
  await page.waitForTimeout(2200); // Lenis's nested-scroll check caches for 2s
  const box = await page.evaluate(() => { const r = document.querySelector('[role="log"]').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  const y0 = await page.evaluate(() => scrollY);
  await page.mouse.move(box.x, box.y);
  await page.mouse.wheel(0, 200);
  await page.waitForTimeout(600);
  const inLog = await page.evaluate(() => ({ log: document.querySelector('[role="log"]').scrollTop, y: scrollY }));
  check("over a console log that can scroll, the wheel scrolls the log and not the page", inLog.log > 100 && Math.abs(inLog.y - y0) < 1, JSON.stringify({ ...inLog, y0 }));
  await page.mouse.wheel(0, 5000); // to its end, and keep going
  await page.waitForTimeout(500);
  await page.mouse.wheel(0, 300);
  await page.waitForTimeout(600);
  const atEnd = await page.evaluate(() => { const l = document.querySelector('[role="log"]'); return { atEnd: l.scrollTop + l.clientHeight >= l.scrollHeight - 1, y: scrollY }; });
  check("at the end of the log the page stays put (its overscroll-behavior: contain)", atEnd.atEnd && Math.abs(atEnd.y - y0) < 1, JSON.stringify({ ...atEnd, y0 }));

  // Replay jumps straight to the top and stays there.
  await page.click('[aria-label="Build controls"] >> text=Replay');
  await page.waitForTimeout(700);
  check("Replay still jumps straight to the top, and stays there", (await page.evaluate(() => scrollY)) === 0);

  // A project page and back. The cards are in view at 1500 and build there; wait for them,
  // because a card's link takes no clicks until it is typed, and Playwright would scroll
  // the page around while it retries the click.
  await built(page);
  await page.evaluate(() => scrollTo({ top: 1500, behavior: "instant" }));
  await page.waitForFunction(() => [...document.querySelectorAll("[data-swarm='work'] [data-b], [data-swarm='work'][data-b]")].every((e) => e.classList.contains("on")) && !document.querySelector("#swarm .tmp"), null, { timeout: 20000 });
  await page.waitForTimeout(400);
  await page.click('a[href="/work/tseppas"]');
  await page.waitForURL("**/work/tseppas");
  await page.waitForTimeout(600);
  const arrived = await page.evaluate(() => scrollY);
  const down = glide(await wheel(page, 640, 400, 0, 300));
  check("a project page opens at the top, and the wheel scrolls on from there", arrived === 0 && down.from === 0 && down.to > 250, JSON.stringify({ arrived, down }));
  await page.mouse.wheel(0, 300); // and go back while this glide is still running
  await page.waitForTimeout(150);
  const gliding = await page.evaluate(() => document.documentElement.classList.contains("lenis-scrolling"));
  await page.goBack();
  await page.waitForURL((u) => u.pathname === "/"); // /#work, from the link earlier
  await page.waitForTimeout(1500);
  const back = await page.evaluate(() => scrollY);
  const onwards = glide(await wheel(page, 640, 400, 0, 300));
  check(`back home mid-glide, it is where it was (${back}px), and the wheel goes on from there`, gliding && Math.abs(back - 1500) < 2 && Math.abs(onwards.from - back) < 2 && onwards.to > back + 250, JSON.stringify({ back, onwards }));
  check("no console errors", errors.length === 0, errors.join(" ; "));
  await ctx.close();
}

// ---------- a sideways scroller on a narrow window ----------
{
  const { ctx, page } = await open({ viewport: { width: 700, height: 800 } });
  await page.waitForFunction(() => document.documentElement.classList.contains("lenis"), null, { timeout: 10000 });
  const info = await page.evaluate(() => {
    const w = document.querySelector('[role="img"]')?.parentElement;
    if (!w) return null;
    w.scrollIntoView({ block: "center", behavior: "instant" });
    const r = w.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, sideways: w.scrollWidth > w.clientWidth };
  });
  if (!info || !info.sideways) {
    console.log("SKIP  the GitHub grid isn't wider than its frame here", JSON.stringify(info));
  } else {
    await page.waitForTimeout(2200);
    const v = glide(await wheel(page, info.x, info.y, 0, 300));
    check("a vertical wheel over the sideways GitHub grid still glides the page", v.to - v.from > 250 && v.frames > 10, JSON.stringify(v));
    // That glide's tail lasts past the 900ms the helper records: let it land first.
    await page.waitForFunction(() => !document.documentElement.classList.contains("lenis-scrolling"), null, { timeout: 5000 });
    await page.waitForTimeout(150);
    const before = await page.evaluate(() => ({ left: document.querySelector('[role="img"]').parentElement.scrollLeft, y: scrollY }));
    const box = await page.evaluate(() => { const r = document.querySelector('[role="img"]').parentElement.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
    await page.mouse.move(box.x, box.y);
    await page.mouse.wheel(200, 0);
    await page.waitForTimeout(500);
    const after = await page.evaluate(() => ({ left: document.querySelector('[role="img"]').parentElement.scrollLeft, y: scrollY }));
    check("a sideways wheel scrolls the grid itself", after.left > before.left + 50 && Math.abs(after.y - before.y) < 1, JSON.stringify({ before, after }));
  }
  await ctx.close();
}

// ---------- reduced motion and phones ----------
{
  const { ctx, page } = await open({ reducedMotion: "reduce" });
  await page.waitForTimeout(1500);
  const on = await lenisOn(page);
  const g = glide(await wheel(page, 640, 400, 0, 400));
  check(`reduced motion: no glide, the page moves at once (${g.frames} frames)`, g.to - g.from > 350 && g.frames <= 2, JSON.stringify({ on, ...g }));
  await ctx.close();

  const phone = await open({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await phone.page.waitForTimeout(2500);
  const fetched = [];
  for (const u of new Set(phone.requests.filter((r) => r.includes("/_next/static/chunks/") && r.endsWith(".js")))) {
    if ((await (await fetch(u)).text()).includes("lenis-scrolling")) fetched.push(u);
  }
  check("a phone keeps its own scrolling and never downloads Lenis", !(await lenisOn(phone.page)) && fetched.length === 0, JSON.stringify({ fetched }));
  check("phone: no console errors", phone.errors.length === 0, phone.errors.join(" ; "));
  await phone.ctx.close();
}

async function built(page) {
  await page.waitForFunction(() => [...document.querySelectorAll("[data-swarm='hero'] [data-b], [data-swarm='hero'][data-b]")].every((e) => e.classList.contains("on")) && !document.querySelector("#swarm .tmp"), null, { timeout: 15000 });
}

await browser.close();
console.log(failed ? `\n${failed} failed` : "\nall passed");
process.exit(failed ? 1 : 0);
