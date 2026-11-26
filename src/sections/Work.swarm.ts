import { box } from "@/swarm/actions/box";
import { chips } from "@/swarm/actions/chips";
import { fill } from "@/swarm/actions/fill";
import { sweep } from "@/swarm/actions/sweep";
import { tag } from "@/swarm/actions/tag";
import { type, typeAll } from "@/swarm/actions/type";
import type { Agent } from "@/swarm/agents";
import { pick } from "@/swarm/dom";
import { track, type Script } from "@/swarm/runner";
import { sleep, type Token } from "@/swarm/time";

/**
 * The three featured project cards, one agent each: backend the first, frontend the
 * second after typing the section's heading, ai the third a beat later.
 */
export const work: Script = async (T, { fe, be, ai }, [heading, cards]) => {
  const [first, second, third] = cards.querySelectorAll<HTMLElement>(":scope > article");
  await Promise.all([
    track(be, T, () => card(be, first, T)),
    track(fe, T, async () => {
      await type(fe, heading, T);
      await card(fe, second, T);
    }),
    track(ai, T, async () => {
      await sleep(200, T);
      await card(ai, third, T);
    }),
  ]);
};

/**
 * One card: its box, then its picture dropped in, its tag's color picked, its title and
 * text typed, its tech chips popped in, and the links along its foot typed.
 */
async function card(a: Agent, el: HTMLElement, T: Token): Promise<void> {
  await box(a, el, T);
  await fill(a, pick(el, '[data-b="fill"]'), T);
  await tag(a, pick(el, '[data-b="tag"]'), T);
  await type(a, pick(el, "h3"), T);
  await type(a, pick(el, ":scope > p"), T);
  await chips(a, el.querySelectorAll('[data-b="chip"]'), T);
  await typeAll(a, pick(el, ":scope > :last-child").querySelectorAll<HTMLElement>('[data-b="text"]'), T);
}

/**
 * The project index, a section of its own: ai sweeps in the first half of the rows while
 * backend types the heading and sweeps in the rest. frontend's part, popping the filter
 * chips, comes with the filters in milestone 4.
 */
export const index: Script = async (T, { be, ai }, [root]) => {
  const rows = [...root.querySelectorAll<HTMLElement>('[data-b="row"]')];
  const half = Math.ceil(rows.length / 2);
  await Promise.all([
    track(be, T, async () => {
      await type(be, pick(root, "h3"), T);
      await sweep(be, rows.slice(half), T);
    }),
    track(ai, T, () => sweep(ai, rows.slice(0, half), T)),
  ]);
};
