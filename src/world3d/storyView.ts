// The side stories in the shed (src/people/stories.ts): a chapter is a few speech bubbles over the object it happens at —
// what's there, then your choices, then the answer — and what it leaves behind: a cat on the skip (and her saucer, and the
// bed you made her), a sign up on the office wall for the bakery, an odd docket pinned by the desk. Props are plain boxes,
// rebuilt only when a chapter changes them. Nothing here touches the money; Jess's trust is the only number it moves.
import * as THREE from 'three';
import type { Game } from '../sim/Game.js';
import { PEOPLE } from '../people/config.js';
import { people } from '../people/state.js';
import { BEATS, beatById, choose, nextBeat, openingFor, propsFor, stories, withCat, type StoryBeat } from '../people/stories.js';
import { Talk } from '../ui/talk.js';
import { WORLD } from '../world/worldConfig.js';
import { objectById } from '../world/layout.js';
import { logEvent, type WorldState } from '../world/state.js';
import { boxAt, toon } from './build.js';
import { removeAndDispose } from './dispose.js';

const C = 0.5;

export interface StoryViewDeps {
  scene: THREE.Scene;
  g: Game;
  w: WorldState;
  parent: HTMLElement;
  project: (v: THREE.Vector3) => { x: number; y: number; behind: boolean };
  save: () => void;
}

export class StoryView {
  readonly talk: Talk;
  private props = new THREE.Group();
  private sig = '';
  private tail: THREE.Object3D | null = null;
  private t = 0;
  /** The chapter being told (its anchor stays over its object). */
  private beat: StoryBeat | null = null;

  constructor(private d: StoryViewDeps) {
    this.talk = new Talk(d.parent, 'day');
    this.talk.autoHold = true;
    d.scene.add(this.props);
    this.build();
  }

  private get s() { return stories(people(this.d.w)); }
  private anchor(b: StoryBeat) {
    const r = objectById(b.at).rect;
    return new THREE.Vector3((r.x + r.w / 2) * C, b.at === 'desk' ? 1.5 : 1.9, (r.y + r.h / 2) * C);
  }

  /** Tell a chapter: what's there, then your pick, then the answer. */
  play(id: string) {
    const b = beatById(id), g = this.d.g;
    if (!b || g.phase !== 'day' || this.talk.asking || nextBeat(this.s, b.story)?.id !== b.id) return;
    this.beat = b;
    const s = this.s;
    this.talk.say('story', withCat(s, b.speaker), openingFor(s, b));
    this.talk.ask(b.choices.map(c => ({ text: withCat(s, c.text) })), i => this.pick(b, i));
  }

  private pick(b: StoryBeat, i: number) {
    const g = this.d.g, w = this.d.w, p = people(w), s = this.s;
    const c = choose(s, b, i, g.dayIndex);
    if (!c) return;
    // Jess likes a shed with a cat in it, but only so much: the stories together are worth PEOPLE.stories.trustCap
    const earned = BEATS.reduce((n, x) => { const k = s.progress[x.story]?.done.indexOf(x.id) ?? -1; return n + (k >= 0 ? x.choices.find(y => y.tag === s.progress[x.story]!.tags[k])?.trust ?? 0 : 0); }, 0);
    const gain = Math.max(0, Math.min(c.trust ?? 0, PEOPLE.stories.trustCap - (earned - (c.trust ?? 0))));
    if (gain) p.trust += gain;
    this.talk.say('story', withCat(s, b.speaker), withCat(s, c.reply));
    logEvent(w, withCat(s, c.log));
    this.beat = null;
    this.build();
    this.d.save();
  }

  /** The props the stories have put in the shed (rebuilt only when they change). */
  private build() {
    const pr = propsFor(this.s), sig = JSON.stringify(pr);
    if (sig === this.sig) return;
    this.sig = sig;
    for (const c of [...this.props.children]) removeAndDispose(c);
    this.tail = null;
    const skip = objectById('skip').rect, desk = objectById('desk');
    if (pr.catBed) { // an offcut bed, ply and rebated: on the dock beside the skip
      const bed = new THREE.Group();
      bed.add(boxAt(0.7, 0.12, 0.5, 0xc89b5f, 0, 0), boxAt(0.7, 0.14, 0.05, 0xb88a50, 0, 0.12, -0.225), boxAt(0.7, 0.14, 0.05, 0xb88a50, 0, 0.12, 0.225),
        boxAt(0.05, 0.14, 0.4, 0xb88a50, -0.325, 0.12, 0), boxAt(0.05, 0.14, 0.4, 0xb88a50, 0.325, 0.12, 0));
      bed.position.set((skip.x + skip.w / 2) * C - 0.9, 0, (skip.y + skip.h / 2) * C + 1.2);
      this.props.add(bed);
    }
    if (pr.cat) { // a ginger loaf: on the skip lid, or in her bed once she has one
      const cat = new THREE.Group();
      cat.add(boxAt(0.42, 0.2, 0.22, toon(0xd8802f), 0, 0), boxAt(0.18, 0.17, 0.17, toon(0xd8802f), 0.26, 0.1), boxAt(0.04, 0.07, 0.04, toon(0xd8802f), 0.3, 0.27, -0.06),
        boxAt(0.04, 0.07, 0.04, toon(0xd8802f), 0.3, 0.27, 0.06), boxAt(0.4, 0.03, 0.2, toon(0xb7651e), 0, 0.2));
      const tail = boxAt(0.3, 0.05, 0.05, toon(0xd8802f), -0.36, 0.02, 0);
      tail.geometry.translate(0.15, 0, 0); tail.position.x = -0.5; cat.add(tail); this.tail = tail;
      if (pr.catBed) cat.position.set((skip.x + skip.w / 2) * C - 0.9, 0.12, (skip.y + skip.h / 2) * C + 1.2);
      else cat.position.set((skip.x + skip.w / 2) * C, objectById('skip').height + 0.02, (skip.y + skip.h / 2) * C);
      this.props.add(cat);
    }
    if (pr.saucer) this.props.add(boxAt(0.22, 0.03, 0.22, 0xe9e4d6, (skip.x + skip.w / 2) * C + 0.9, 0, (skip.y + skip.h / 2) * C + 0.9));
    if (pr.sign) { // the bakery's thank-you: a small board on the office wall, an arrow-shaped nod to a very good sign
      this.props.add(boxAt(1.0, 0.36, 0.03, toon(0xb98b52), 4.6, 1.5, 19.53), boxAt(0.86, 0.06, 0.032, 0xf4efe0, 4.6, 1.64, 19.535), boxAt(0.56, 0.06, 0.032, 0xf4efe0, 4.46, 1.54, 19.535));
    }
    if (pr.docket) { // the odd docket on the desk
      const r = desk.rect;
      this.props.add(boxAt(0.3, 0.015, 0.22, 0xf4f4f0, (r.x + r.w / 2) * C - 0.5, desk.height, (r.y + r.h / 2) * C), boxAt(0.2, 0.016, 0.03, 0xc0281e, (r.x + r.w / 2) * C - 0.5, desk.height + 0.015, (r.y + r.h / 2) * C));
    }
  }

  update(dt: number) {
    this.t += dt;
    if (this.tail) this.tail.rotation.y = Math.sin(this.t * 2.2) * 0.5;
    this.build();
    const b = this.beat ?? null;
    if (b) {
      const at = this.d.project(this.anchor(b));
      this.talk.place('story', at.x, at.y, !at.behind);
    }
    const w = this.d.w;
    this.talk.update(dt, () => {
      if (!this.beat) return false;
      const r = objectById(this.beat.at).rect;
      return Math.hypot((r.x + r.w / 2) * C - w.px, (r.y + r.h / 2) * C - w.py) < WORLD.bubble.nearMetres;
    });
  }

  dispose() { this.talk.destroy(); removeAndDispose(this.props); }
}
