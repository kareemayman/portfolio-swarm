import { box } from "@/swarm/actions/box";
import { heatSweep } from "@/swarm/actions/sweep";
import { type, typeAll } from "@/swarm/actions/type";
import type { Agent } from "@/swarm/agents";
import { pick } from "@/swarm/dom";
import { track, type Script } from "@/swarm/runner";
import { sleep, type Token } from "@/swarm/time";

/**
 * Right now: ai types the heading and builds the Learning and Building cards. backend
 * frames the GitHub panel and types its header, then builds the Shipping card. Once the
 * panel is framed, frontend sweeps its activity grid in, week by week, and types its
 * footer. Without the panel (GitHub couldn't be reached), backend goes straight to
 * Shipping and frontend sits this one out.
 */
export const now: Script = async (T, { fe, be, ai }, [section]) => {
  const [learning, building, shipping] = section.querySelectorAll<HTMLElement>('li[data-b="box"]');
  const panel = section.querySelector<HTMLElement>('div[data-b="box"]');

  // frontend waits for the panel's frame. It settles even if the frame is interrupted, so
  // nobody is left waiting: their next action stops at once on the dead token.
  let framed!: () => void;
  const frame = new Promise<void>((resolve) => (framed = resolve));

  const parts = [
    track(ai, T, async () => {
      await type(ai, pick(section, "h2"), T);
      await card(ai, learning, T);
      await card(ai, building, T);
    }),
    track(be, T, async () => {
      if (panel) {
        await sleep(400, T);
        try {
          await box(be, panel, T);
        } finally {
          framed();
        }
        await typeAll(be, texts(pick(panel, ":scope > :first-child")), T);
      }
      await card(be, shipping, T);
    }),
  ];
  if (panel) {
    parts.push(
      track(fe, T, async () => {
        await frame;
        await heatSweep(fe, pick(panel, '[role="img"]'), T);
        await typeAll(fe, texts(pick(panel, ":scope > :last-child")), T);
      }),
    );
  }
  await Promise.all(parts);
};

/** One of the three cards: its frame, then its label and text. */
async function card(a: Agent, li: HTMLElement, T: Token): Promise<void> {
  await box(a, li, T);
  await typeAll(a, texts(li), T);
}

const texts = (el: HTMLElement) => el.querySelectorAll<HTMLElement>('[data-b="text"]');
