// Slice check: abort token, speed, move and the click ripple, driven directly.
// The engine is compiled to ../harness/js and served into a bare page with the real CSS.
import { chromium } from "playwright-core";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const jsDir = join(here, "..", "harness", "js");
const repo = process.argv[2];
const out = join(here, "..", "shots");

let failed = 0;
const check = (name, ok, detail = "") => {
  if (!ok) failed++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  — " + detail : ""}`);
};
const near = (v, want, tol) => Math.abs(v - want) <= tol;

const css = ["tokens.css", "swarm.css"].map((f) => readFileSync(join(repo, "src", "styles", f), "utf8")).join("\n");
const html = `<!doctype html><html data-theme="dark"><head><meta charset="utf-8"><style>${css}</style></head>
<body><div id="swarm" aria-hidden="true"></div><main style="height:2400px"></main>
<script type="module">
  // Extensionless, like the compiled imports, so each module loads once: a module's
  // identity is its URL, and "/js/time" and "/js/time.js" would be two copies.
  import { createAgents } from "/js/agents";
  import { startIdle } from "/js/idle";
  import { mountSwarm } from "/js/mount";
  import { move } from "/js/actions/move";
  import { click, overlay } from "/js/overlay";
  import { ABORT, animate, setSpeed, sleep, speed } from "/js/time";
  window.S = { createAgents, startIdle, mountSwarm, move, click, overlay, ABORT, animate, setSpeed, sleep, speed, layer: document.getElementById("swarm") };
</script></body></html>`;

const browser = await chromium.launch({ channel: "msedge", headless: true });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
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
await page.evaluate(() => (window.A = S.createAgents(S.layer)));

check("each agent knows its layer", await page.evaluate(() => A.every((a) => a.layer === S.layer)));

// ---------- animate ----------
{
  const r = await page.evaluate(async () => {
    const T = { dead: false };
    const ps = [];
    await S.animate(200, T, (p) => ps.push(p));
    const zero = [];
    await S.animate(0, T, (p) => zero.push(p));
    return { first: ps[0], last: ps.at(-1), frames: ps.length, up: ps.every((p, i) => !i || p >= ps[i - 1]), inRange: ps.every((p) => p >= 0 && p <= 1), zero };
  });
  check("animate: progress climbs from 0 to exactly 1", r.last === 1 && r.up && r.inRange, JSON.stringify(r));
  check("animate: a zero duration calls once with 1", r.zero.length === 1 && r.zero[0] === 1, JSON.stringify(r.zero));
}

// ---------- move: duration, landing, speed ----------
{
  const r = await page.evaluate(async () => {
    const a = A[0];
    const T = { dead: false };
    const run = async (from, to, ms) => {
      a.set(...from);
      const t0 = performance.now();
      await S.move(a, to[0], to[1], T, ms);
      return { ms: Math.round(performance.now() - t0), x: a.x, y: a.y };
    };
    const res = {};
    res.d400 = await run([100, 100], [500, 100]);
    res.d100 = await run([100, 100], [200, 100]);
    res.d2000 = await run([100, 100], [100, 2100]);
    res.fixed = await run([100, 100], [500, 100], 500);
    S.setSpeed(2);
    res.fast = await run([100, 100], [500, 100]);
    res.fastFixed = await run([100, 100], [500, 100], 500);
    S.setSpeed(1);
    res.busy = a.busy;
    return res;
  });
  const within = (got, want) => got >= want - 2 && got <= want + 45;
  check("move: 400px takes 300ms (0.75ms per px)", within(r.d400.ms, 300), `${r.d400.ms}ms`);
  check("move: a short hop takes at least 240ms", within(r.d100.ms, 240), `${r.d100.ms}ms`);
  check("move: a long trip takes at most 760ms", within(r.d2000.ms, 760), `${r.d2000.ms}ms`);
  check("move: an explicit duration wins", within(r.fixed.ms, 500), `${r.fixed.ms}ms`);
  check("move: at 2x everything takes half as long", within(r.fast.ms, 150) && within(r.fastFixed.ms, 250), `${r.fast.ms}ms, ${r.fastFixed.ms}ms`);
  check("move: lands on the target", near(r.d400.x, 500, 1e-6) && near(r.d400.y, 100, 1e-6) && near(r.d2000.y, 2100, 1e-6), JSON.stringify(r.d400));
  check("move: leaves the agent busy", r.busy === true);
}

// ---------- move: the arc ----------
{
  const r = await page.evaluate(async () => {
    const T = { dead: false };
    const bend = async (a, x0, x1) => {
      a.set(x0, 300);
      const ys = [];
      const set = a.set;
      a.set = (x, y) => (ys.push(y), set(x, y));
      await S.move(a, x1, 300, T);
      a.set = set;
      return Math.round(ys.reduce((m, y) => (Math.abs(y - 300) > Math.abs(m) ? y - 300 : m), 0) * 10) / 10;
    };
    const res = {};
    for (const a of A) res[a.key] = await bend(a, 100, 600);
    res.shortBe = await bend(A[1], 100, 200);
    res.leftBe = await bend(A[1], 600, 100);
    return res;
  });
  check("arc: moving right, fe and ai bow up 60px and be bows down", near(r.fe, -60, 2) && near(r.ai, -60, 2) && near(r.be, 60, 2), JSON.stringify(r));
  check("arc: a 100px hop bows 12px", near(r.shortBe, 12, 1), String(r.shortBe));
  check("arc: the bow turns with the direction", near(r.leftBe, -60, 2), String(r.leftBe));
}

// ---------- abort ----------
{
  const r = await page.evaluate(async () => {
    const a = A[1];
    a.busy = false;
    a.set(100, 400);
    const T = { dead: false };
    let killedAt = 0;
    const outcome = S.move(a, 1100, 400, T).then(
      () => ({ how: "resolved" }),
      (e) => ({ how: e === S.ABORT ? "abort" : String(e), after: Math.round(performance.now() - killedAt) }),
    );
    await new Promise((r) => setTimeout(r, 250));
    T.dead = true;
    killedAt = performance.now();
    const res = await outcome;
    const at = [a.x, a.y];
    await new Promise((r) => setTimeout(r, 300));
    return { ...res, x: Math.round(at[0]), midway: at[0] > 110 && at[0] < 1090, frozen: a.x === at[0] && a.y === at[1], busy: a.busy };
  });
  check("abort: a killed move rejects with ABORT within a frame or two", r.how === "abort" && r.after < 40, JSON.stringify(r));
  check("abort: the cursor stops where it was", r.midway && r.frozen, `stopped at x=${r.x}`);

  const dead = await page.evaluate(async () => {
    const a = A[2];
    a.busy = false;
    a.set(200, 200);
    const how = await S.move(a, 800, 800, { dead: true }).then(() => "resolved", (e) => (e === S.ABORT ? "abort" : "other"));
    await new Promise((r) => setTimeout(r, 100));
    return { how, busy: a.busy, x: a.x, y: a.y };
  });
  check("abort: a move on a dead token rejects, doesn't move, and doesn't mark the agent busy", dead.how === "abort" && !dead.busy && dead.x === 200 && dead.y === 200, JSON.stringify(dead));
}

// ---------- sleep ----------
{
  const r = await page.evaluate(async () => {
    const T = { dead: false };
    let t0 = performance.now();
    await S.sleep(300, T);
    const normal = Math.round(performance.now() - t0);
    S.setSpeed(2);
    t0 = performance.now();
    await S.sleep(300, T);
    const fast = Math.round(performance.now() - t0);
    S.setSpeed(1);
    const K = { dead: false };
    const killed = S.sleep(300, K).then(() => "resolved", (e) => (e === S.ABORT ? "abort" : "other"));
    setTimeout(() => (K.dead = true), 100);
    return { normal, fast, killed: await killed };
  });
  check("sleep: waits its time, half at 2x", r.normal >= 299 && r.normal < 340 && r.fast >= 149 && r.fast < 190, JSON.stringify(r));
  check("sleep: rejects with ABORT when the token dies meanwhile", r.killed === "abort");
}

// ---------- idle hands a busy agent over and takes it back ----------
{
  const offsets = { fe: [-40, 26], be: [22, 40], ai: [40, -4] };
  const at = () => page.evaluate(() => Object.fromEntries(A.map((a) => [a.key, [a.x, a.y]])));
  const follows = (pos, key, mx, my) => near(pos[key][0], mx + offsets[key][0], 9) && near(pos[key][1], my + offsets[key][1], 9);

  await page.evaluate(() => {
    A.forEach((a) => (a.busy = false));
    window.stopIdle = S.startIdle(A);
  });
  await page.mouse.move(300, 250);
  await page.waitForTimeout(1500);
  const before = await at();
  check("idle: all three follow the mouse", ["fe", "be", "ai"].every((k) => follows(before, k, 300, 250)), JSON.stringify(before));

  await page.evaluate(() => S.move(A[1], 900, 600, { dead: false }));
  await page.mouse.move(500, 300);
  await page.waitForTimeout(1200);
  const held = await at();
  check("idle: leaves a cursor alone once move has made it busy", held.be[0] === 900 && held.be[1] === 600, JSON.stringify(held.be));
  check("idle: the other two keep following", follows(held, "fe", 500, 300) && follows(held, "ai", 500, 300), JSON.stringify(held));

  await page.evaluate(() => (A[1].busy = false));
  await page.waitForTimeout(1500);
  const back = await at();
  check("idle: takes the cursor back when it is freed", follows(back, "be", 500, 300), JSON.stringify(back.be));
  await page.evaluate(() => stopIdle());
}

// ---------- click ripple ----------
{
  const r = await page.evaluate(async () => {
    const res = {};
    A.forEach((a, i) => {
      a.busy = true;
      a.set(400 + i * 120, 300);
      S.click(a);
    });
    const rings = [...S.layer.querySelectorAll(".ripple")];
    res.count = rings.length;
    res.colors = rings.every((ring, i) => getComputedStyle(ring).borderTopColor === getComputedStyle(A[i].el.querySelector("path")).fill);
    res.tmp = rings.every((ring) => ring.classList.contains("tmp"));
    res.events = getComputedStyle(rings[0]).pointerEvents;
    res.zAgent = getComputedStyle(A[0].el).zIndex;
    res.zRing = getComputedStyle(rings[0]).zIndex;
    await new Promise((r) => setTimeout(r, 250));
    res.centers = rings.map((ring) => {
      const b = ring.getBoundingClientRect();
      return [Math.round(b.left + b.width / 2), Math.round(b.top + b.height / 2)];
    });
    res.midOpacity = Number(getComputedStyle(rings[0]).opacity);
    await new Promise((r) => setTimeout(r, 450));
    res.left = S.layer.querySelectorAll(".ripple").length;
    return res;
  });
  check("click: one ring per click, each in its agent's color", r.count === 3 && r.colors, JSON.stringify(r));
  check("click: centred on the cursor's tip", JSON.stringify(r.centers) === JSON.stringify([[400, 300], [520, 300], [640, 300]]), JSON.stringify(r.centers));
  check("click: fades while it grows", r.midOpacity > 0 && r.midOpacity < 1, String(r.midOpacity));
  check("click: the ring is marked tmp and ignores the pointer", r.tmp && r.events === "none");
  check("click: cursors draw above their overlays", r.zAgent === "1" && r.zRing === "auto", `${r.zAgent} / ${r.zRing}`);
  check("click: the ring removes itself", r.left === 0, `${r.left} left`);

  // a picture of the three ripples, mid-animation
  await page.evaluate(() => A.forEach((a) => S.click(a)));
  await page.waitForTimeout(120);
  await page.screenshot({ path: join(out, "ripple.png"), clip: { x: 340, y: 250, width: 400, height: 110 } });
}

// ---------- unmount clears overlays too ----------
{
  const r = await page.evaluate(() => {
    S.layer.replaceChildren();
    const { unmount } = S.mountSwarm(S.layer, {}); // no sections to build here
    const agents = S.layer.querySelectorAll(".agent").length;
    S.overlay({ layer: S.layer, color: "var(--fe)" }, "ripple");
    const before = S.layer.childElementCount;
    unmount();
    return { agents, before, after: S.layer.childElementCount };
  });
  check("unmount: removes the cursors and any overlay left on screen", r.agents === 3 && r.before === 4 && r.after === 0, JSON.stringify(r));
}

check("no errors in the page", errors.length === 0, errors.join(" ; "));
await browser.close();
console.log(failed ? `\n${failed} failed` : "\nall passed");
process.exit(failed ? 1 : 0);
