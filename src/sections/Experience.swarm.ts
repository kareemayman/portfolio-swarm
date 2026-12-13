import { box } from "@/swarm/actions/box";
import { lines } from "@/swarm/actions/draw";
import { type, typeAll } from "@/swarm/actions/type";
import { pick } from "@/swarm/dom";
import { track, type Script } from "@/swarm/runner";
import { sleep } from "@/swarm/time";

/**
 * The experience table. backend drags out its frame, then types the header and the
 * first row. Once the frame is there, ai draws each row's divider and types the second
 * row, and frontend, who has typed the heading meanwhile, types the third.
 */
export const experience: Script = async (T, { fe, be, ai }, [section]) => {
  const table = pick(section, '[data-b="box"]');
  const [header, first, second, third] = table.querySelectorAll<HTMLElement>(":scope > *");
  const cells = (row: HTMLElement) => row.querySelectorAll<HTMLElement>('[data-b="text"]');

  // The other two wait for the frame. It settles even if the frame is interrupted, so
  // nobody is left waiting: their next action stops at once on the dead token.
  let framed!: () => void;
  const frame = new Promise<void>((resolve) => (framed = resolve));

  await Promise.all([
    track(fe, T, async () => {
      await type(fe, pick(section, "h2"), T);
      await frame;
      await sleep(600, T);
      await typeAll(fe, cells(third), T);
    }),
    track(be, T, async () => {
      try {
        await box(be, table, T);
      } finally {
        framed();
      }
      await typeAll(be, cells(header), T);
      await typeAll(be, cells(first), T);
    }),
    track(ai, T, async () => {
      await frame;
      await lines(ai, table, T);
      await typeAll(ai, cells(second), T);
    }),
  ]);
};
