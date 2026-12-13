import { mountSwarm } from "@/swarm/mount";
import type { SectionScript } from "@/swarm/sections";
import { ask } from "./Contact.swarm";
import { experience } from "./Experience.swarm";
import { hero } from "./Hero.swarm";
import { now } from "./Now.swarm";
import { outside } from "./Outside.swarm";
import { proof } from "./Proof.swarm";
import { stack } from "./Stack.swarm";
import { index, work } from "./Work.swarm";

/**
 * The sections the swarm builds, by the key their roots carry in `data-swarm`, with the
 * name the control bar shows while each builds.
 */
export const scripts = {
  hero: { name: "hero", script: hero },
  proof: { name: "numbers", script: proof },
  experience: { name: "experience table", script: experience },
  work: { name: "project cards", script: work },
  index: { name: "project index", script: index },
  now: { name: "right now", script: now },
  stack: { name: "stack", script: stack },
  outside: { name: "outside work", script: outside },
  ask: { name: "agent console", script: ask },
} satisfies Record<string, SectionScript>;

/**
 * Mounts the engine with those scripts. `SwarmLayer` loads this file after first paint,
 * so the engine and every script arrive together.
 */
export const mount = (layer: HTMLElement) => mountSwarm(layer, scripts);
