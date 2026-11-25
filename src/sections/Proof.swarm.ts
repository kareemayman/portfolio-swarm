import { count } from "@/swarm/actions/count";
import { type } from "@/swarm/actions/type";
import type { Agent } from "@/swarm/agents";
import { pick } from "@/swarm/dom";
import { track, type Script } from "@/swarm/runner";
import { sleep, type Token } from "@/swarm/time";

/**
 * The three numbers under the hero, one agent each, a beat apart: each counts its
 * number up from zero, then types the caption under it.
 */
export const proof: Script = async (T, { fe, be, ai }, [section]) => {
  const [first, second, third] = section.querySelectorAll<HTMLElement>('[data-b="count"]');
  await Promise.all([
    track(fe, T, () => stat(fe, first, T)),
    track(be, T, async () => {
      await sleep(150, T);
      await stat(be, second, T);
    }),
    track(ai, T, async () => {
      await sleep(300, T);
      await stat(ai, third, T);
    }),
  ]);
};

async function stat(a: Agent, number: HTMLElement, T: Token): Promise<void> {
  await count(a, number, T);
  await type(a, pick(number.parentElement!, ':scope > [data-b="text"]'), T);
}
