// Slice check: the Runner. Sections queue as they scroll into view and build one at a time.
import { checker, openHarness } from "./harness.mjs";

const { check, failed } = checker();
const near = (v, want, tol) => Math.abs(v - want) <= tol;

const section = (id) => `<section id="${id}" class="sec">
  <div class="card" data-b="box"><p data-b="text" class="t">Section ${id.toUpperCase()}: the text an agent types in.</p></div>
</section>`;

const { browser, page, errors } = await openHarness({
  repo: process.argv[2],
  htmlClass: "js",
  css: `
    .js [data-b="text"]:not(.on) { visibility: hidden }
    .js [data-b="box"]:not(.on) { border-color: transparent !important; background: transparent !important }
    main { position: relative }
    .sec { height: 900px; padding-top: 60px }
    .card { width: 520px; margin-left: 80px; padding: 18px; border: 1px solid var(--line); background: var(--s1); border-radius: 10px }
    .card p { margin: 0 }`,
  body: `<main>${["a", "b", "c", "d"].map(section).join("")}
    <p id="pinned" data-b="text" style="min-height: 60px">A height the page set itself.</p>
    <div style="height: 1200px"></div></main>`,
  imports: `
    import { createAgents } from "/js/agents";
    import { box } from "/js/actions/box";
    import { type } from "/js/actions/type";
    import { Runner } from "/js/runner";
    import { lockSize } from "/js/dom";
    import { ABORT, setSpeed, sleep, speed } from "/js/time";
    window.S = { createAgents, box, type, Runner, lockSize, ABORT, setSpeed, sleep, speed, layer: document.getElementById("swarm") };
    window.A = createAgents(S.layer);
    A.forEach((a, i) => a.set(1000 + i * 40, 600));
    window.log = [];
    window.changes = 0;
    const note = (key, ev) => log.push({ key, ev, t: performance.now(), speed: S.speed(), y: scrollY });
    // A script that waits, noting the speed at its start and halfway.
    window.waits = (key, ms) => async (T) => {
      note(key, "start");
      try {
        await S.sleep(ms / 2, T);
        note(key, "mid");
        await S.sleep(ms / 2, T);
        note(key, "end");
      } catch (e) {
        note(key, e === S.ABORT ? "abort" : "error");
        throw e;
      }
    };
    // A script with real actions: a box and a typed line, by two agents at once.
    window.builds = (key) => async (T) => {
      note(key, "start");
      const root = document.getElementById(key);
      try {
        await Promise.all([S.box(A[0], root.querySelector(".card"), T), S.type(A[1], root.querySelector(".t"), T)]);
        note(key, "end");
      } catch (e) {
        note(key, e === S.ABORT ? "abort" : "error");
        throw e;
      }
    };
    window.sec = (key, script) => ({ name: "section " + key, roots: [document.getElementById(key)], script });
    window.onEls = (key) => [...document.getElementById(key).querySelectorAll("[data-b]")].every((e) => e.classList.contains("on"));
    window.offEls = (key) => [...document.getElementById(key).querySelectorAll("[data-b]")].every((e) => !e.classList.contains("on"));`,
});

const wait = (ms) => page.waitForTimeout(ms);
const to = (y) => page.evaluate((y) => scrollTo({ top: y, behavior: "instant" }), y);
const states = () => page.evaluate(() => Object.fromEntries(["a", "b", "c", "d"].map((k) => [k, R.state(k)])));
const events = () => page.evaluate(() => log.map((e) => `${e.key}:${e.ev}`));

// ---------- queueing as sections scroll into view ----------
{
  await page.evaluate(() => {
    window.R = new S.Runner({ layer: S.layer, agents: A, onChange: () => changes++ });
    R.add("a", sec("a", waits("a", 400)));
    R.add("b", sec("b", waits("b", 800)));
    R.add("c", sec("c", waits("c", 900)));
    R.add("d", sec("d", waits("d", 300)));
    A.forEach((a) => (a.busy = true));
  });
  await wait(150);
  check("nothing builds before start()", JSON.stringify(await states()) === JSON.stringify({ a: "pending", b: "pending", c: "pending", d: "pending" }) && (await events()).length === 0);

  await page.evaluate(() => R.start());
  await wait(100);
  const s1 = await states();
  const st1 = await page.evaluate(() => R.status);
  check("start(): the section in view builds, the ones below wait", s1.a === "building" && s1.b === "pending" && s1.c === "pending" && st1.building === "section a", JSON.stringify({ s1, st1 }));
  await wait(450);
  const after = await page.evaluate(() => ({ a: R.state("a"), on: onEls("a"), freed: A.every((x) => !x.busy) }));
  check("a finished section is built, all its elements .on, the cursors freed", after.a === "built" && after.on && after.freed, JSON.stringify(after));

  await to(700); // b's top is now at 200px
  await wait(100);
  check("scrolling b into the top 82% of the view builds it", (await states()).b === "building");
  await to(1300); // c comes into view while b builds
  await wait(120);
  const st2 = await page.evaluate(() => R.status);
  check("c queues behind b; the control bar would say 1 queued", (await states()).c === "queued" && st2.queued === 1 && st2.building === "section b", JSON.stringify(st2));

  // d comes into view while c builds, then leaves again before c is done.
  await page.waitForFunction(() => R.state("c") === "building");
  await to(2300);
  await wait(120);
  const dQueued = (await states()).d;
  await to(1300);
  await page.waitForFunction(() => R.state("c") === "built" && R.state("d") === "built", null, { timeout: 4000 });
  const log = await page.evaluate(() => log);
  const ev = log.map((e) => `${e.key}:${e.ev}`);
  check("d queued while in view", dQueued === "queued", dQueued);
  check("d left the view before its turn, so it was finished without building", !ev.includes("d:start") && (await page.evaluate(() => onEls("d"))), ev.join(" "));
  check("one at a time, in the order they arrived", ev.join(" ") === "a:start a:mid a:end b:start b:mid b:end c:start c:mid c:end", ev.join(" "));
  const speedOf = (key, e) => log.find((x) => x.key === key && x.ev === e).speed;
  check("1.9x faster while a section waits in the queue, back to 1x when it is empty", speedOf("b", "start") === 1 && near(speedOf("b", "mid"), 1.9, 1e-9) && speedOf("c", "start") === 1, `b ${speedOf("b", "start")} → ${speedOf("b", "mid")}, c ${speedOf("c", "start")}`);
  const bDur = log.find((x) => x.key === "b" && x.ev === "end").t - log.find((x) => x.key === "b" && x.ev === "start").t;
  check("so b's second half ran at 1.9x (400ms + 211ms)", near(bDur, 611, 45), `${Math.round(bDur)}ms`);
  check("the control bar hears about changes", (await page.evaluate(() => changes)) > 8);
}

// ---------- Skip and Replay ----------
{
  await page.evaluate(() => {
    R.resetAll();
    log.length = 0;
  });
  const reset = await page.evaluate(() => ({ states: ["a", "b", "c", "d"].map((k) => R.state(k)), off: ["a", "b", "c", "d"].every(offEls), done: R.status.done }));
  check("resetAll(): every section waits again and loses .on", reset.states.every((s) => s === "pending") && reset.off && !reset.done, JSON.stringify(reset));
  await wait(300);
  check("and nothing rebuilds until start() re-reads the view", (await events()).length === 0);
  await page.evaluate(() => R.start());
  await wait(100);
  check("start() again builds what is in view (b and c at this scroll)", (await states()).b === "building" && (await states()).c === "queued", JSON.stringify(await states()));

  await page.evaluate(() => R.skipAll());
  const skipped = await page.evaluate(() => ({ states: ["a", "b", "c", "d"].map((k) => R.state(k)), on: ["a", "b", "c", "d"].every(onEls), st: R.status }));
  check("skipAll(): everything built at once, nothing queued", skipped.states.every((s) => s === "built") && skipped.on && skipped.st.done && skipped.st.queued === 0 && skipped.st.building === null, JSON.stringify(skipped));
  await wait(450);
  check("skipAll(): the build that was running stops", (await events()).includes("b:abort") && !(await events()).includes("b:end"), (await events()).join(" "));
}

// ---------- stopping a real build ----------
{
  await to(0);
  const before = await page.evaluate(() => {
    R.resetAll();
    log.length = 0;
    R.add("a", sec("a", builds("a")));
    R.start();
    return document.querySelector("#a .t").innerHTML;
  });
  await page.waitForFunction(() => document.querySelector("#a .swarm-caret") && document.querySelector("#a .t").textContent.length > 8);
  const atKill = await page.evaluate(() => {
    R.kill();
    return { state: R.state("a"), on: onEls("a"), overlays: S.layer.querySelectorAll(".tmp").length, freed: A.every((x) => !x.busy), building: R.status.building };
  });
  check("kill(): the section is finished on the spot, overlays cleared, cursors freed", atKill.state === "built" && atKill.on && atKill.overlays === 0 && atKill.freed && atKill.building === null, JSON.stringify(atKill));
  const nextFrame = await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => r({ html: document.querySelector("#a .t").innerHTML, carets: document.querySelectorAll(".swarm-caret").length }))));
  check("kill(): by the next paint the text is whole again, with no caret", nextFrame.html === before && nextFrame.carets === 0, JSON.stringify(nextFrame));
  await wait(400);
  const later = await page.evaluate(() => ({ overlays: S.layer.querySelectorAll(".tmp").length, ev: log.map((e) => `${e.key}:${e.ev}`) }));
  check("kill(): the stopped actions draw nothing more", later.overlays === 0 && later.ev.join(" ") === "a:start a:abort", JSON.stringify(later));
}

// ---------- size locks ----------
{
  const r = await page.evaluate(() => {
    R.resetAll();
    const pinned = document.getElementById("pinned");
    R.add("p", { name: "pinned", roots: [pinned], script: async () => {} });
    const t = document.querySelector("#c .t");
    S.lockSize(pinned, 120, 300); // as type would with `keep`
    S.lockSize(t, 80);
    R.skipAll();
    return { pinned: pinned.style.minHeight, pinnedW: pinned.style.minWidth, t: t.style.minHeight };
  });
  check("finishing releases the engine's locks and puts back the page's own min-height", r.pinned === "60px" && r.pinnedW === "" && r.t === "", JSON.stringify(r));
}

// ---------- a broken script ----------
{
  await to(0);
  await page.evaluate(() => {
    R.resetAll();
    log.length = 0;
    R.add("a", sec("a", async () => {
      throw new Error("a script that breaks");
    }));
    R.start();
  });
  await wait(150);
  const r = await page.evaluate(() => ({ state: R.state("a"), on: onEls("a"), building: R.status.building }));
  check("a script that throws is logged, and its section still ends up built", r.state === "built" && r.on && r.building === null && errors.some((e) => e.includes("a script that breaks")), JSON.stringify(r));
  // That error was on purpose; keep it out of the final check.
  errors.splice(0, errors.length, ...errors.filter((e) => !e.includes("a script that breaks")));
}

// ---------- removing a section mid-build ----------
{
  await to(500); // a and b both in view
  await page.evaluate(() => {
    R.resetAll();
    log.length = 0;
    R.add("a", sec("a", waits("a", 2000)));
    R.add("b", sec("b", waits("b", 2000)));
    R.start();
  });
  await wait(150);
  const before = await states();
  await page.evaluate(() => R.remove("a"));
  await wait(150);
  const r = await page.evaluate(() => ({ a: R.state("a"), aOn: onEls("a"), b: R.state("b") }));
  check("remove(): the building section is dropped and left built", before.a === "building" && r.a === undefined && r.aOn, JSON.stringify({ before, r }));
  check("remove(): the section that was queued behind it builds next", before.b === "queued" && r.b === "building", JSON.stringify(r));
  // a was halfway through a 1000ms sleep, which only looks at its token when it ends.
  const aborted = await page.waitForFunction(() => log.some((e) => e.key === "a" && e.ev === "abort"), null, { timeout: 1500 }).then(() => true, () => false);
  check("remove(): its script rejects with ABORT when its sleep ends, and does nothing more", aborted && !(await events()).includes("a:end"), (await events()).join(" "));
}

// ---------- stop() and the speed boost ----------
{
  const r = await page.evaluate(async () => {
    R.stop();
    const res = { stopped: R.status, speed: S.speed() };
    S.setSpeed(2);
    res.userOnly = S.speed();
    S.setSpeed(1);
    scrollTo({ top: 1500, behavior: "instant" });
    await new Promise((r) => setTimeout(r, 150));
    res.cAfterScroll = R.state("c");
    // Two runners: the project page's runner starts while the page runner is still going,
    // so its 1.35 boost takes over, and the page runner stopping must not clear it.
    const page2 = new S.Runner({ layer: S.layer, agents: A, boost: 1.35, queueBoost: false });
    R.start();
    page2.start();
    R.stop();
    res.otherBoostKept = S.speed();
    page2.stop();
    res.cleared = S.speed();
    return res;
  });
  check("stop(): nothing builds, and the speed is the visitor's alone", r.stopped.building === null && r.speed === 1 && r.userOnly === 2, JSON.stringify(r));
  check("stop(): scrolling no longer queues sections", r.cAfterScroll === "pending", r.cAfterScroll);
  check("stopping one runner leaves another runner's boost alone", near(r.otherBoostKept, 1.35, 1e-9) && r.cleared === 1, JSON.stringify(r));
  await page.evaluate(() => R.start());
  await wait(150);
  check("start() after stop() picks up what is in view", ["building", "queued"].includes((await states()).c), JSON.stringify(await states()));
  await page.evaluate(() => R.stop());
}

// ---------- jumping far past a section mid-build ----------
{
  await to(0);
  const r = await page.evaluate(async () => {
    const seen = [];
    const R9 = new S.Runner({ layer: S.layer, agents: A, onChange: () => seen.push(R9.status.building ?? (R9.status.done ? "done" : "idle")) });
    for (const key of ["a", "b", "c"]) {
      document.querySelectorAll(`#${key} [data-b]`).forEach((e) => e.classList.remove("on"));
      document.getElementById(key).removeAttribute("data-built");
      R9.add(key, { name: key, roots: [document.getElementById(key)], script: (T) => S.sleep(3000, T) });
    }
    const wait = (ms) => new Promise((res) => setTimeout(res, ms));
    R9.start();
    await wait(200);
    const before = ["a", "b", "c"].map((k) => R9.state(k)).join();
    scrollTo({ top: 3000, behavior: "instant" }); // b and c never cross the screen
    await wait(250);
    const after = ["a", "b", "c"].map((k) => R9.state(k)).join();
    const statuses = seen.slice(seen.lastIndexOf("a"));
    R9.stop();
    return { before, after, statuses };
  });
  check("jumping far past a section mid-build finishes it and the ones jumped over, which the observer never reports", r.before === "building,pending,pending" && r.after === "built,built,built", JSON.stringify(r));
  check("and the status goes straight to done", r.statuses[0] === "a" && r.statuses.at(-1) === "done" && !r.statuses.includes("idle"), JSON.stringify(r.statuses));
}

// ---------- leaving the screen completely ----------
{
  await to(0);
  const r = await page.evaluate(async () => {
    const building = []; // what the status says is building, at every change
    const R7 = new S.Runner({ layer: S.layer, agents: A, onChange: () => building.push(R7.status.building) });
    const long = (T) => S.sleep(3000, T);
    const reset = (key) => { document.querySelectorAll(`#${key} [data-b]`).forEach((e) => e.classList.remove("on")); document.getElementById(key).removeAttribute("data-built"); };
    for (const key of ["a", "b", "c"]) { reset(key); R7.add(key, { name: key, roots: [document.getElementById(key)], script: long }); }
    const wait = (ms) => new Promise((res) => setTimeout(res, ms));
    R7.start();
    await wait(200);
    const res = { first: R7.state("a") };
    scrollTo({ top: 600, behavior: "instant" }); // a still shows its bottom 300px
    await wait(250);
    res.partly = R7.state("a");
    scrollTo({ top: 1000, behavior: "instant" }); // a completely off the top, b in view
    await wait(250);
    res.gone = R7.state("a");
    res.next = R7.status.building;
    res.aOn = [...document.querySelectorAll("#a [data-b]")].every((e) => e.classList.contains("on"));
    res.handover = building.slice(building.lastIndexOf("a"), building.indexOf("b") + 1);
    R7.stop();

    // A section waiting its turn that slides off the bottom is finished too.
    scrollTo({ top: 500, behavior: "instant" });
    await wait(100);
    for (const key of ["a", "b"]) reset(key);
    const R8 = new S.Runner({ layer: S.layer, agents: A });
    for (const key of ["a", "b"]) R8.add(key, { name: key, roots: [document.getElementById(key)], script: long });
    R8.start();
    await wait(200);
    res.queued = [R8.state("a"), R8.state("b")];
    scrollTo({ top: 0, behavior: "instant" }); // b now starts 100px below the screen
    await wait(250);
    res.slid = [R8.state("a"), R8.state("b")];
    R8.stop();
    return res;
  });
  check("a building section that is only partly off the screen keeps building", r.first === "building" && r.partly === "building", JSON.stringify(r));
  check("once it leaves the screen completely it is finished at once, and the next one in view starts", r.gone === "built" && r.aOn && r.next === "b", JSON.stringify({ gone: r.gone, next: r.next, aOn: r.aOn }));
  check("and the status goes straight from one to the next, never saying nothing is building", r.handover.join() === "a,b", JSON.stringify(r.handover));
  check("a section waiting its turn that slides off the bottom is finished, while the one on screen builds on", r.queued.join() === "building,queued" && r.slid.join() === "building,built", JSON.stringify({ queued: r.queued, slid: r.slid }));
}

// ---------- jumping far down with nothing building ----------
{
  await to(0);
  const r = await page.evaluate(async () => {
    const R10 = new S.Runner({ layer: S.layer, agents: A });
    const keys = ["a", "b", "c", "d"];
    for (const key of keys) {
      document.querySelectorAll(`#${key} [data-b]`).forEach((e) => e.classList.remove("on"));
      document.getElementById(key).removeAttribute("data-built");
      R10.add(key, { name: key, roots: [document.getElementById(key)], script: async () => {} });
    }
    const wait = (ms) => new Promise((res) => setTimeout(res, ms));
    const states = () => keys.map((k) => R10.state(k)).join();
    R10.start();
    await wait(250); // a builds at once; then nothing is building
    const before = states();
    const idle = R10.status.building === null;
    scrollTo({ top: 3000, behavior: "instant" }); // b and c never cross the screen; d comes into view
    await wait(250);
    const after = states();
    const done = R10.status.done;
    R10.stop();
    return { before, idle, after, done };
  });
  check("jumping far down with nothing building finishes the sections it skipped, which the observer never names", r.before === "built,pending,pending,pending" && r.idle && r.after === "built,built,built,built" && r.done, JSON.stringify(r));
}

check("no unexpected errors in the page", errors.length === 0, errors.join(" ; "));
await browser.close();
console.log(failed() ? `\n${failed()} failed` : "\nall passed");
process.exit(failed() ? 1 : 0);
