import { chips } from "@/swarm/actions/chips";
import { type } from "@/swarm/actions/type";
import type { Agent } from "@/swarm/agents";
import { pick } from "@/swarm/dom";
import { track, type Script } from "@/swarm/runner";
import { sleep, type Token } from "@/swarm/time";

/**
 * The stack, one layer each, a beat apart: frontend types the heading and then its row,
 * backend and ai theirs. A row is its label typed, then its chips popped in.
 */
export const stack: Script = async (T, { fe, be, ai }, [section]) => {
  // The rows' labels, in the content's order: Frontend, Backend, AI.
  const [frontend, backend, aiLabel] = section.querySelectorAll<HTMLElement>('span[data-b="text"]');
  await Promise.all([
    track(fe, T, async () => {
      await type(fe, pick(section, "h2"), T);
      await row(fe, frontend, T);
    }),
    track(be, T, async () => {
      await sleep(150, T);
      await row(be, backend, T);
    }),
    track(ai, T, async () => {
      await sleep(300, T);
      await row(ai, aiLabel, T);
    }),
  ]);
};

async function row(a: Agent, label: HTMLElement, T: Token): Promise<void> {
  await type(a, label, T);
  await chips(a, label.parentElement!.querySelectorAll('[data-b="chip"]'), T);
}
