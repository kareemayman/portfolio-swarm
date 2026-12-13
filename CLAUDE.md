# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

@AGENTS.md

## What this is

Kareem Ayman's portfolio. Three agent cursors (`fe`, `be`, `ai`) build each section of the page in front of the visitor as it scrolls into view, then follow the mouse when idle.

- `design/HANDOFF.md` is the spec and the source of truth. Read all of it before feature work. This file only adds what the handoff does not say, and where the installed stack forces a different implementation.
- `design/prototype.html` is the look, motion and timing reference (the handoff calls it `reference/prototype.html`; same file). It is one 125 KB file, so read it by section: search for the banner comments `SWARM ENGINE`, `PAGE`, `CASE STUDY`, `CONSOLE`, `BOOT`, and the `PROJECTS` array. Port its behavior, not its code style. Nothing in `design/` is imported or shipped.

## How work proceeds

Build one milestone at a time in the order of handoff section 13, and stop for review after each one.

Current milestone: **3, every page section, on `feat/page-sections`: built, waiting for review.** Done: 3a, the numbers (`count`); 3b, the experience table (`draw`, `lines`); 3c, the project cards (`fill`, `tag`, `chips`); 3d, the project index (`sweep`); 3e, right now (`heatSweep`); 3f, the stack; 3g, outside work; 3h, contact and the console (`typePh`, the final gather); 3i, whole-page checks at 1× and 2×, flung fast, jumped with End and instantly, and at 390px (2026-12-12). Parts, one section each: 3a numbers; 3b experience table (`draw`, `lines`); 3c project cards (`fill`, `tag`, `chips`); 3d project index (`sweep`); 3e right now (`heatSweep`); 3f stack; 3g outside work; 3h contact and console (`typePh`, the final gather); 3i checks at 1× and 2×, with fast scrolling and at 390px. Merged into `main`: milestone 2, engine core (pull request #2, 2026-11-24), and Lenis smooth scrolling (pull request #3, 2026-11-24). Update this line as work lands.

Milestone 1 deliberately leaves these for the milestone that owns them:

- Work index filters, hover previews and the project-page overlay (4). Cards and rows are plain links to `/work/[slug]`. Frontend's part of the index build, popping the filter chips, comes with the filters; until then it sits that section out.
- The agent console (5). It is markup with disabled controls and says it is offline. No guard count or source count is shown, because those would be invented numbers.
- Project media (4). `ProjectArt` draws placeholder SVG screens ported from the prototype's canvas art; `poster` is optional in the schema until recordings exist. The two confidential projects keep illustrative art for good.
- The `/` shortcut hinted in the nav (5).

Left for polish (7), Kareem's call (2026-12-12): the stand-in fonts. Until a web font arrives, `next/font` shows a resized system font, and Space Mono's stand-in is a resized Arial, which is proportional, so Space Mono text narrows when the real font lands; the nav's links jump 28px. Only visitors who see the page unbuilt (JavaScript off, reduced motion) can see it, on a slow font load: with the swarm, that text is still hidden then.

### Planned beyond the handoff

- **Smooth scrolling with Lenis.** Kareem asked for this on 2026-11-13, and it was built on `feat/smooth-scroll` after milestone 2 (2026-11-24). See "Smooth scrolling is Lenis" below.

## Commands

```bash
pnpm dev         # dev server (Turbopack) on http://localhost:3000
pnpm build       # production build, includes type-check
pnpm start       # serve the production build
pnpm lint        # ESLint flat config (eslint-config-next)
pnpm typecheck   # next typegen && tsc --noEmit
pnpm check       # the checks; build first: it serves the last build on port 3111
pnpm check type sweep                    # only checks whose names start with these
pnpm check --url http://localhost:3000   # page checks against a running server
```

The checks live in `checks/` and drive headless Edge through `playwright-core` (a dev dependency, so no browser download). `checks/engine` runs the compiled engine on a bare test page (`harness.mjs`), one action or the runner at a time. `checks/page` runs against the site: one file per section, plus `page-check.mjs` for the whole page (read at 1× and 2×, flung, jumped, at 390px, Skip mid-build in every section, Replay, JavaScript off, reduced motion). `run.mjs` compiles the engine, serves the build, runs every file and prints what failed; screenshots land in `checks/shots`. They began as scratch scripts and moved here after the scratch folder was wiped (2026-12-12). Gotchas: a Playwright screenshot hides the text caret by default, which leaves `style=""` on any input, so screenshots pass `caret: "initial"`; and a check that waits for "something in this section" must not count overlays from other sections.

pnpm is pinned through `packageManager` in `package.json`. pnpm blocks dependency install scripts unless they are listed under `allowBuilds` in `pnpm-workspace.yaml`, so a new dependency that needs a postinstall step has to be allowed there.

## Where the handoff's paths land

The handoff writes `app/...`; this repo uses a `src/` directory.

| Handoff | Here |
| --- | --- |
| `app/layout.tsx`, `app/work/[slug]`, `app/@modal/(.)work/[slug]` | `src/app/...` |
| `src/swarm/` (framework-agnostic engine) | `src/swarm/` |
| `sections/Experience.swarm.ts` (section + its build script) | `src/sections/` |
| the project page (not named in the handoff) | `src/project/`, one component for the route now and the overlay later |
| `content/` (typed content, Zod) | `content/` at the repo root, shared with the API |
| `api/` (Express agent service, milestone 6) | `api/` at the repo root |

`@/*` resolves to `src/*` and `@content/*` to `content/*`. Shared pieces (buttons, the section grid, stats) live in `src/styles/ui.module.css`; tokens and element rules in `src/styles/tokens.css`.

The content schema has one field the handoff's does not: `card`, the featured card's own tag, text and chips, which differ from the project page's wording in the prototype.

The prototype's code says "case study" (`.cs-*` classes, the `CASE STUDY` script) for what the handoff and the UI call the "project page".

## Architecture in one pass

- **Content first, animation second.** Every section is a server component that renders its final text with `data-b` attributes. The swarm only reveals what is already in the HTML. Hidden build states are CSS attribute selectors in `swarm.css` (`[data-b="text"]:not(.on)` and so on) that apply only inside a section's roots, marked `data-swarm="<key>"`, while the `js` class is on `<html>`. The marker is what lets a section with no script yet, and a project page opened directly, show in full. A line drawn through a `--p` custom property (an element marked `data-p`, whose CSS reads `scaleX(var(--p, 1))`) counts too: unbuilt it gets `--p: 0`, and `draw` animates `--p` inline, then marks it `.on` and removes the inline value. A tag's color is the `--c` the server sets inline. Unbuilt, and until `tag` picks the color, `--c: initial !important` turns it grey: only `!important` lets a stylesheet beat an inline style. A row of the project index starts covered (`clip-path: inset(0 100% 0 0)`), and `sweep` uncovers it from the left up to the cursor through an inline `clip-path`, so the row's CSS has no `clip-path` transition. The prototype's rows pop in whole instead: a transition from `inset()` to `none` can't animate. Uncovering with the cursor, as the handoff describes, is Kareem's call (2026-11-26). An input marked `data-b="ph"` keeps its placeholder in the HTML but hides it (`::placeholder { color: transparent }`) until `typePh` types it in.
- **The page shows in full unless the swarm takes over.** An inline script in `<head>` sets the `js` class, except under reduced motion, and takes it away again if any script fails, or 4 seconds pass, before the engine fires `swarm:ready`. The engine and every script are one lazily loaded chunk (`src/sections/swarm.ts`), so by then nothing a hidden section needs is still downloading. If the class is already gone, the engine adds the cursors and builds nothing. When the page opens at a section's link (`/#work`), the same script turns smooth scrolling off until the page has loaded, so the browser jumps straight there. `scroll-behavior: smooth` would glide that jump down from the top too, and the swarm would start on whatever passed by; Next's `data-scroll-behavior="smooth"` only covers its own route changes.
- **The engine does not know React.** `src/swarm/` holds agents, abortable actions (`move`, `box`, `type`, ...) and a `Runner` that queues sections from an `IntersectionObserver`. A client `SwarmLayer` mounts it. A section hands itself over with `<SwarmSection section="hero" />`, which stands in for the handoff's `useSwarmSection(key, script, rootRef)`: the sections are server components, so they can't call a hook, pass a script or hold a ref. To add one: mark its roots `data-swarm` (with `suppressHydrationWarning`, see below), render `SwarmSection`, write `sections/X.swarm.ts` and list it in `sections/swarm.ts`.
- **A script gets `(T, { fe, be, ai }, roots)`**, with the roots in document order; the last is the scroll trigger. Wrap each agent's part in `track(agent, T, ...)` and find elements with `pick`, which throws when the markup no longer fits. Markup that may rightly be missing is looked up with `querySelector` and skipped instead: without the GitHub panel (GitHub couldn't be reached), the Right now script sends backend straight to its card and frontend sits that section out. A move after the parts are done, like the final gather around the console, claims the agents again with `track`: a free agent follows the mouse, which would pull it off course. A script that throws is logged, its other parts are stopped, and its section shows built.
- **The control bar is React; the engine hands it `controls`.** `mountSwarm` returns them (a status snapshot for `useSyncExternalStore`, speed, Skip, Replay) only when it builds, and `SwarmLayer` renders `ControlBar` with them. So there is no bar with reduced motion, with JavaScript off, after the head script gave up, or on a page with no sections, such as a project page opened directly. The runner only counts as running once its observer has said where the sections are, so the bar never says "scroll to keep building" just before a build starts.
- **Built sections are remembered for the session.** The page runner keeps their keys in sessionStorage (`swarm:built`) and finishes a remembered section as soon as it registers; Replay forgets them. So a reload never paints them hidden while the engine loads, the head script reads the same key and marks their roots `data-built` as the parser inserts them (a `MutationObserver`), and the build states skip marked roots. Two gotchas: React reports attributes it didn't render, so every section root carries `suppressHydrationWarning`; and `SwarmSection` registers in a layout effect, so a section rendered on the client (navigating home from a project page) is finished before it paints.
- **Some sections are finished, not built.** One above the view, as when the page opens at `#work`: nobody would see it build, and the sticky nav it builds would stay hidden. And one that takes keyboard focus: hidden elements can still be tabbed to, so the section shows at once, focus ring and all. A mouse click on something already built leaves the build alone. And one that leaves the screen completely while it builds or waits its turn: nobody would see it, and the section scrolled to can start at once. A second `IntersectionObserver`, on the whole screen, catches that; the queue's observer only watches the top 82%. The handoff and the prototype carry on building out of sight (Kareem's call to change it, 2026-11-25). A build finished early hands over straight to the next section in the queue, so the bar never says "scroll to keep building" in between. Every report from the observer, and every build finished early, also finishes any section still waiting above the view: a jump down the page (dragging the scrollbar, a link, the End key with smooth scrolling off) skips sections without the observer ever naming them, because they never cross the screen's edge (Kareem's call, 2026-12-12). The observer reports a frame or two after what it sees, so during a fast glide the bar can name a section that has just left for that long.
- **The layer covers the document and clips.** `#swarm` is positioned against `<body>` with `inset: 0` and `overflow: clip`, not `height: 0` as the handoff says. A zero-height layer lets a cursor that hangs past the end of the page make the document taller, so following the mouse at the bottom would scroll forever. A position inside the layer is still a document coordinate, as long as `<body>` starts at the top of the document. That is why it is `display: flow-root`: without it, a first child's top margin collapses through `<body>` and draws every cursor and overlay that much too low.
- **Smooth scrolling is Lenis, on the window.** `components/SmoothScroll` loads it after first paint, only with a mouse or trackpad (`pointer: fine`) and not under reduced motion (it comes and goes if that changes); touch devices keep native scrolling and never download it. Lenis moves the real scroll position, so `scrollY`, the runner's `IntersectionObserver` and `position: sticky` keep working, and it writes with `behavior: "instant"`, so `html { scroll-behavior: smooth }` stays as the fallback without it. `allowNestedScroll` lets anything that can still scroll the wheel's way take it, and respects `overscroll-behavior: contain`, so nested scrollers need no markup. Gotchas: back and forward restore their own scroll position, so `SmoothScroll` drops any glide on `popstate` (`stop()` then `start()`, since `reset()` is private), or the glide pulls the page away; and the project-page overlay (milestone 4) has to stop Lenis while it is open. Pinned to 1.3.27: 1.3.28 was a day old when this went in. The glide is `lerp: 0.075`, a little floatier than Lenis's 0.1 (Kareem's call, 2026-11-24).
- **Every action is abortable and speed-scaled.** Actions take a token and reject with an `ABORT` sentinel when it dies (Skip, Replay, opening a project page). Every duration is divided by `speed()`.
- **Timings the prototype counted in frames run at its 120Hz pace.** The prototype typed one step per frame (`type`, `typePh`, the console's answers), and its idle cursors closed a share of the gap to the mouse every frame, so both went twice as fast on a 120Hz screen as on 60Hz. Ours is time-based, at the pace Kareem sees on his 120Hz screen: `type` does 120 characters a second and at most 0.65s per element, and the idle follow closes its share every 120th of a second (his call, 2026-11-24). He tried the handoff's 220 to 1300ms per element and found 1× too slow (2026-11-23). To keep that pace smooth, the cursor glides after the caret instead of landing on it every frame. Its moves and drags were already timed in milliseconds.
- **Actions clean up after themselves.** When its token dies, `type` puts the element's full text back before the next paint, so the runner keeps no copy of the original text (the handoff's capture-once map). Size locks go through `lockSize`/`unlockSize`, so finishing a section releases only the engine's own locks and restores any `min-height` the page set. To put a `style` attribute back exactly, write it before removing it, as `sweep` does: Chrome copies inline style changes into the attribute lazily, and removing it before that leaves an empty `style=""` behind.
- **Project pages are one view on two routes.** `/work/[slug]` renders the page for direct visits; the intercepting route shows the same content as an overlay with its own runner.
- **One content source.** `content/` feeds the page, the project pages, the agent's knowledge base and the scripted fallback.

## Numbers to tune

Every number that changes how the build looks or feels, as of 3i. Add new ones here as each part lands. Measured in 3i (2026-12-12), reading the page one section at a time: the whole page builds in about 41.5s at 1× and 21s at 2×; a section takes from 2.5s (the numbers) to 6.7s (contact) at 1×. Engine durations are at 1×: `animate`, `tween` and `sleep` divide them by `speed()`, so 2× halves them. The timers outside the actions (startup, Replay, the head script) and everything in CSS stay the same at any speed. Most numbers are the prototype's. Kareem's own picks so far: the typing pace and the idle follow's 120Hz timing, and the Lenis glide (all 2026-11-24).

**Speed, and when sections build**

| What | Value | Where |
| --- | --- | --- |
| The speeds on the bar | 1×, 2× | `SPEEDS` in `src/swarm/ControlBar.tsx` |
| Catch-up speed while more sections wait their turn | ×1.9 | `QUEUE_BOOST` in `src/swarm/runner.ts` |
| A section starts when its last root scrolls above this line | 82% down the screen | `ROOT_MARGIN` (`-18%`) in `src/swarm/runner.ts` |
| First build: wait for the fonts, at most this long, then let the cursors drift in | 1500ms, then 350ms | `mountSwarm` in `src/swarm/mount.ts` |
| Replay: pause before building again | 250ms | `replay` in `src/swarm/mount.ts` |
| The head script gives up and shows the whole page | 4s | the inline script in `src/app/layout.tsx` |

**Cursors**

| What | Value | Where |
| --- | --- | --- |
| How long a move takes | 0.75ms per px, from 240 to 760ms | `move` in `src/swarm/actions/move.ts` |
| How far a move bows to the side | 12% of the distance, at most 60px | `move` in `src/swarm/actions/move.ts` |
| Idle follow: share of the gap to the mouse closed every 1/120s | fe 0.07, be 0.095, ai 0.12 | `perFrame` in `src/swarm/idle.ts` |
| Idle wobble | ±6px | `startIdle` in `src/swarm/idle.ts` |
| Each cursor's place beside the mouse | fe (−40, 26), be (22, 40), ai (40, −4) | `SPECS` in `src/swarm/agents.ts` |
| Where they park with no mouse | 170px from the right, 60% down | `startIdle` in `src/swarm/idle.ts` |
| Where they come in from | 30px below the screen, 120px from the right | `placeBelow` in `src/swarm/mount.ts` |

**Actions**

| What | Value | Where |
| --- | --- | --- |
| Typing | 120 characters a second, at most 650ms an element | `CHARS_PER_SECOND`, `MAX_MS` in `src/swarm/actions/type.ts` |
| How closely the cursor glides after the caret | 20ms | `GLIDE_MS` in `src/swarm/actions/type.ts` |
| Typing a placeholder (the prototype's two characters a frame at 120Hz) | 240 characters a second | `PH_CHARS_PER_SECOND` in `src/swarm/actions/type.ts` |
| Dragging out a box | 300ms + 0.35ms per px of width plus height, at most 720ms | `box` in `src/swarm/actions/box.ts` |
| The hero's guide sliding in | 520ms | `vguide` in `src/swarm/actions/guide.ts` |
| The nav's line being drawn | 620ms | `hline` in `src/swarm/actions/guide.ts` |
| Font picker: pause on an option, hop to the next, pause before the click | 240ms, 200ms, 200ms | `font` in `src/swarm/actions/font.ts` |
| Counting up | 700ms + 1ms per unit of the number, at most 1200ms | `count` in `src/swarm/actions/count.ts` |
| A divider: move to its start, then draw it | 240ms, 380ms | `draw` in `src/swarm/actions/draw.ts` |
| A picture: outline up before the click, then before it fades | 260ms, 220ms | `fill` in `src/swarm/actions/fill.ts` |
| A tag: pause before heading for a swatch, the move, pause before the swatches fade | 120ms, 300ms, 200ms | `tag` in `src/swarm/actions/tag.ts` |
| Chips: hop to each, pause after each click | 190ms, 50ms | `chips` in `src/swarm/actions/chips.ts` |
| A row: move to its left edge, then the ride across it | 160ms, 300ms | `sweep` in `src/swarm/actions/sweep.ts` |
| The activity grid: move to its top-left corner, then the ride across it | 260ms, 1100ms | `heatSweep` in `src/swarm/actions/sweep.ts` |

**Section scripts: who waits, and how long**

| What | Value | Where |
| --- | --- | --- |
| Hero: frontend pauses after the draft name, before the font picker | 240ms | `src/sections/Hero.swarm.ts` |
| Hero: ai starts after | 300ms | `src/sections/Hero.swarm.ts` |
| Numbers: backend and ai start after | 150ms, 300ms | `src/sections/Proof.swarm.ts` |
| Experience: frontend waits after the frame, before row 3 | 600ms | `src/sections/Experience.swarm.ts` |
| Cards: ai starts after | 200ms | `src/sections/Work.swarm.ts` |
| Right now: backend starts on the GitHub panel after | 400ms | `src/sections/Now.swarm.ts` |
| Stack: backend and ai start after | 150ms, 300ms | `src/sections/Stack.swarm.ts` |
| Outside work: ai starts on its card after | 250ms | `src/sections/Outside.swarm.ts` |
| Contact: backend and frontend start after | 300ms, 500ms | `src/sections/Contact.swarm.ts` |
| The final gather: where each stands around the console's input, then the hold | fe 30% along and 12px below, be 60% along and 8px above, ai 60px from the right end and 6px below; 600ms | `src/sections/Contact.swarm.ts` |

**CSS.** Three of these have a JS timer that removes the element or class a little after they end. Change both together.

| What | Value | Where |
| --- | --- | --- |
| A click's ripple | 0.5s | `swarm-ripple` in `src/styles/swarm.css`; removed after 600ms in `click`, `src/swarm/overlay.ts` |
| An overlay fading out | 0.35s | `#swarm .fade-out` in `src/styles/swarm.css`; removed after 400ms in `fadeOut`, `src/swarm/overlay.ts` |
| The font swap's blur | 0.5s | `swarm-swap` in `src/styles/swarm.css`; class removed after 600ms in `font`, `src/swarm/actions/font.ts` |
| A popover opening (font picker, swatches) | 0.2s | `swarm-popin` in `src/styles/swarm.css` |
| The caret's blink | 0.8s | `swarm-blink` in `src/styles/swarm.css` |
| Pictures and chips appearing: the fade, and growing from 85% | 0.25s, 0.35s | the build states in `src/styles/swarm.css` |
| A tag easing into its color | 0.3s | `.tag` in `src/styles/ui.module.css` |
| A week of the activity grid appearing: the fade, and growing from 30% height | 0.3s, 0.4s | `.col` in `src/sections/Now.module.css`; the 30% in the build states in `src/styles/swarm.css` |
| The bar's dot blinking while it builds | 0.7s | `.busy i` in `src/swarm/ControlBar.module.css` |

**Smooth scrolling**

| What | Value | Where |
| --- | --- | --- |
| Lenis's glide: lower is floatier (Lenis's default is 0.1) | 0.075 | `lerp` in `src/components/SmoothScroll.tsx` |

## Rules that constrain every change

These come from handoff section 2 and are not negotiable.

- Content is server-rendered real HTML. With JavaScript off, every word is visible.
- No layout shift. Hidden states use `opacity` (with `pointer-events: none`) or `clip-path`, never `display: none`. Not `visibility: hidden` either, though the handoff allows it (Kareem's call, 2026-11-23): like `display: none` it takes the text away from screen readers, and rule 1 says they get the whole page. Lock `min-width` and `min-height` while text types. Hover and focus effects count too: move things with `transform`, never padding or margins, which take width from the layout (the index rows' hover once added `padding-left`, and a line near its edge wrapped and pushed every row below down; fixed 2026-12-13).
- `prefers-reduced-motion: reduce` shows everything built, with no cursors and no control bar.
- The cursor layer is decorative: `aria-hidden="true"`, `pointer-events: none`, never takes focus.
- Colors come only from the tokens in handoff section 4. Agent colors appear only on cursors, selection boxes, small role tags and layer dots.
- Every fact is Kareem's. Use only the copy in `content/`, which comes from the prototype. Never invent metrics, employers or dates. Handoff section 12 lists facts he still has to confirm; keep their wording as written.

## Where the installed stack differs from the handoff

Next.js 16.4 with `cacheComponents` and `partialPrefetching` on (`next.config.ts`). The handoff was written without them, so read the bundled doc before implementing each of these:

- **No route segment configs.** `revalidate`, `dynamic`, `fetchCache` and `runtime` exports are errors. "Revalidate once a day" for the GitHub contribution calendar becomes a `"use cache"` function with `cacheLife("days")`. See `02-guides/migrating-to-cache-components.md`.
- **Uncached or request-time data must be inside `"use cache"` or behind `<Suspense>`**, or the route fails the blocking-route validation. See `01-getting-started/08-caching.md`.
- **Never put page content behind `<Suspense>`, even when its data is cached.** Content behind a boundary is prerendered as a late chunk that a script reveals, so it vanishes with JavaScript off and breaks the first rule above. Cached data awaited with no boundary prerenders inline. The GitHub panel in `Now.tsx` is the example.
- **`/work/[slug]` sets `ensureStatic = "navigation"` and `instant = false`.** The first makes an unknown slug wait for the render so `notFound()` returns a real 404 instead of a 200 fallback shell (`dynamicParams` is not supported). The second tells the dev validation that reading `params` with no boundary is intended.
- **`dynamic(..., { ssr: false })` is only allowed in a Client Component.** The handoff loads the engine this way from the layout; the call has to live in a client wrapper. See `02-guides/lazy-loading.md`.
- **Routes stay mounted but hidden on client navigation** (React `<Activity>`), and their effects are cleaned up and re-run. Every rAF loop, observer and listener the engine starts must stop in effect cleanup and restart safely. This matters most for the project-page overlay. See `02-guides/preserving-ui-state.md`.
- **The inline `<head>` scripts** (the `js` class and the theme read from `localStorage`): see `02-guides/preventing-flash-before-hydration.md`. In development React logs "Encountered a script tag" when the layout re-renders on the client, for example on a 404. That is expected and does not happen in production. Neither script runs on a 404 for an unknown project: Next sends a client-rendered document there, so it shows the dark theme whatever the visitor chose. The 404 page (milestone 7) has to deal with that.

Doc paths are relative to `node_modules/next/dist/docs/01-app/`.

ESLint is held at 9 because `eslint-plugin-react`, `-jsx-a11y` and `-import` (bundled by `eslint-config-next`) do not support 10. The deprecation warning on install is expected.
