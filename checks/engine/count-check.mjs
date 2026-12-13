// Slice check: count. A number counts up from zero behind an outline, then is exact.
import { checker, openHarness } from "./harness.mjs";

const { check, failed } = checker();
const near = (v, want, tol) => Math.abs(v - want) <= tol;

const stat = (id, value, unit = "") => `<div class="stat"><div class="n" id="${id}" data-b="count"><span data-v>${value}</span>${unit ? `<small>${unit}</small>` : ""}</div><p data-b="text">caption</p></div>`;
const { browser, page, errors } = await openHarness({
  repo: process.argv[2],
  htmlClass: "js",
  css: `
    body { margin: 0 } main { padding: 120px 0 0 120px; display: grid; gap: 30px }
    .n { font: 300 64px/1 var(--font-raleway); font-variant-numeric: tabular-nums } .n small { font-size: .42em }
    .js [data-b="count"]:not(.on), .js [data-b="text"]:not(.on) { opacity: 0 }
    #gone { display: none }`,
  body: `<main>${stat("seventy", "70", "%")}${stat("big", "561", "cards")}${stat("commas", "1,200")}${stat("about", "~4", "yrs")}${stat("year", "2019–now")}${stat("gone", "12")}</main>`,
  imports: `
    import { createAgents } from "/js/agents";
    import { count } from "/js/actions/count";
    import { ABORT, setSpeed } from "/js/time";
    window.S = { createAgents, count, ABORT, setSpeed, layer: document.getElementById("swarm") };
    window.A = createAgents(S.layer);
    A.forEach((a, i) => a.set(800 + i * 40, 500));
    // Counts an element and records, every frame: the number shown and the outline.
    window.counted = async (a, id, T = { dead: false }) => {
      const el = document.getElementById(id);
      const v = el.querySelector("[data-v]");
      const html0 = el.innerHTML;
      const frames = [];
      let on = null, recording = true;
      const look = () => {
        if (!recording) return;
        const sel = S.layer.querySelector(".sel:not(.fade-out)");
        if (sel || frames.length) frames.push({ t: performance.now(), text: v.textContent, tab: sel?.querySelector("span")?.textContent, on: el.classList.contains("on") });
        requestAnimationFrame(look);
      };
      requestAnimationFrame(look);
      const t0 = performance.now();
      let outcome = "done";
      try { await S.count(a, el, T); } catch (e) { outcome = e === S.ABORT ? "abort" : String(e); }
      const t1 = performance.now();
      const next = await new Promise((r) => requestAnimationFrame(() => r(el.innerHTML)));
      recording = false;
      return { outcome, ms: t1 - t0, html0, html: el.innerHTML, next, frames, on: el.classList.contains("on") };
    };`,
});

// ---------- a number with a unit ----------
{
  const r = await page.evaluate(() => counted(A[0], "seventy"));
  const shown = r.frames.map((f) => f.text);
  const nums = shown.map((t) => Number(t));
  const first = r.frames.find((f) => f.tab);
  const countStart = r.frames.findIndex((f) => f.text !== "70");
  check("count: an outline tagged with the agent and 'count' appears", first?.tab === "frontend · count", first?.tab);
  check("count: the number runs up from 0 to 70, never down or past it", nums[countStart] <= 5 && nums.every((n, i) => !i || n >= nums[i - 1]) && Math.max(...nums) === 70, shown.slice(0, 6).join(" ") + " … " + shown.slice(-3).join(" "));
  check("count: built as it starts", r.frames[countStart]?.on === true);
  check("count: the exact markup is back at the end, unit included", r.html === r.html0 && r.html.includes("<small>%</small>"), r.html);
  const countMs = r.frames.at(-1).t - r.frames[countStart].t;
  check(`count: 70 takes about 770ms (${Math.round(countMs)}ms of counting)`, near(countMs, 770, 60), `${Math.round(countMs)}`);
}

// ---------- bigger numbers, commas, and a "~" ----------
{
  const big = await page.evaluate(() => counted(A[1], "big"));
  const bigStart = big.frames.findIndex((f) => f.text !== "561");
  check(`count: 561 takes the cap, about 1.2s (${Math.round(big.frames.at(-1).t - big.frames[bigStart].t)}ms)`, near(big.frames.at(-1).t - big.frames[bigStart].t, 1200, 60));
  const commas = await page.evaluate(() => counted(A[2], "commas"));
  const mid = commas.frames.map((f) => f.text).filter((t) => /^\d{1,3}(,\d{3})?$/.test(t));
  check("count: a number with a comma keeps it while counting, and ends exact", commas.html === commas.html0 && mid.some((t) => t.includes(",")) && commas.frames.map((f) => f.text).every((t) => /^\d{1,3}(,\d{3})*$/.test(t)), mid.slice(-3).join(" "));
  const about = await page.evaluate(() => counted(A[0], "about"));
  check("count: '~4' counts with its ~ kept", about.frames.every((f) => f.text.startsWith("~")) && about.html === about.html0, about.frames.map((f) => f.text).slice(0, 4).join(" "));
}

// ---------- not a number ----------
{
  const r = await page.evaluate(async () => {
    const el = document.getElementById("year");
    let caret = false;
    const mo = new MutationObserver(() => { if (el.querySelector(".swarm-caret")) caret = true; });
    mo.observe(el, { childList: true, subtree: true });
    const res = await counted(A[1], "year");
    mo.disconnect();
    return { ...res, caret };
  });
  check("count: something that isn't a plain number is typed instead", r.caret && !r.frames.some((f) => f.tab?.includes("count")) && r.html === r.html0 && r.on, JSON.stringify({ caret: r.caret, html: r.html }));
  const gone = await page.evaluate(() => counted(A[1], "gone"));
  check("count: an element with no box is just marked built", gone.on && gone.ms < 20, `${Math.round(gone.ms)}ms`);
}

// ---------- stopping mid-way, and 2x ----------
{
  const r = await page.evaluate(async () => {
    const el = document.getElementById("big");
    el.classList.remove("on");
    const T = { dead: false };
    const p = counted(A[2], "big", T);
    await new Promise((res) => {
      const wait = () => (Number(el.querySelector("[data-v]").textContent) > 50 && Number(el.querySelector("[data-v]").textContent) < 500 ? res() : requestAnimationFrame(wait));
      requestAnimationFrame(wait);
    });
    T.dead = true;
    return p;
  });
  check("count: stopped mid-way, it rejects with ABORT and the exact text is back by the next paint", r.outcome === "abort" && r.next === r.html0, JSON.stringify({ outcome: r.outcome, next: r.next }));
  const fast = await page.evaluate(async () => {
    S.setSpeed(2);
    const res = await counted(A[0], "seventy");
    S.setSpeed(1);
    return res;
  });
  const start = fast.frames.findIndex((f) => f.text !== "70");
  check(`count at 2x takes about half as long (${Math.round(fast.frames.at(-1).t - fast.frames[start].t)}ms)`, near(fast.frames.at(-1).t - fast.frames[start].t, 385, 50));
}

check("no errors", errors.length === 0, errors.join(" ; "));
await browser.close();
console.log(failed() ? `\n${failed()} failed` : "\nall passed");
process.exit(failed() ? 1 : 0);
