// Side stories: three small arcs, three chapters each, that play out over days at objects you already walk past.
// A chapter is a moment at one object ("Look at the cat", "Hear Mrs Pappas out") with a line, two or three things you
// can say or do, and an answer. What you choose is remembered (tags, the cat's name) and shapes the next chapter's words.
// Pure data and rules: no Three.js, no DOM, nothing the balance sim calls. The view is src/world3d/storyView.ts, the
// state is `PeopleState.stories`. Rewards are small and soft (Jess's trust, a prop in the shed, a line in the log);
// none of it touches the money.
import type { ObjectId } from '../world/layout.js';
import { PEOPLE } from './config.js';
import type { PeopleState } from './state.js';

export type StoryId = 'ginger' | 'pappas' | 'docket';
export const STORY_IDS: readonly StoryId[] = ['ginger', 'pappas', 'docket'];

export interface StoryChoice {
  text: string;
  /** What's said back (or what happens). {cat} is the cat's name once she has one. */
  reply: string;
  /** Remembered, and read by later chapters. */
  tag: string;
  /** The line it leaves in the notepad's recent events. */
  log: string;
  /** Jess's trust (people.trust) goes up by this much. */
  trust?: number;
  /** Naming the cat: this choice's text is her name. */
  name?: string;
}

export interface StoryBeat {
  id: string;
  story: StoryId;
  chapter: 1 | 2 | 3;
  at: ObjectId;
  /** The label on the object. */
  label: string;
  /** Who's speaking over the object (a name, or an emoji and a name). */
  speaker: string;
  /** Earliest day (Game.dayIndex) for chapter 1; chapters 2 and 3 come this many days after the one before. */
  day: number;
  /** One opening line per mood: the line for the tag you chose last chapter (or `any`). */
  open: Record<string, string>;
  choices: StoryChoice[];
}

export const BEATS: readonly StoryBeat[] = [
  // ---------- the ginger cat, on the skip ----------
  { id: 'ginger1', story: 'ginger', chapter: 1, at: 'skip', label: 'Look at the cat on the skip', speaker: '🐈 Ginger cat', day: 3,
    open: { any: 'A scrawny ginger cat is sitting on the skip lid, watching you carry offcuts like she is checking your work.' },
    choices: [
      { text: 'Put out a saucer of milk', tag: 'kind', trust: 1, reply: 'She sniffs it, then drinks the lot, never once breaking eye contact.', log: 'Put a saucer out for the cat on the skip' },
      { text: 'Shoo her off', tag: 'shoo', reply: 'She leaves at the speed of someone who was going anyway, and looks back from the fence.', log: 'Shooed the cat off the skip' },
      { text: 'Leave her be', tag: 'leave', reply: 'Neither of you blinks. She stays. You have both made your point.', log: 'Left the cat on the skip' },
    ] },
  { id: 'ginger2', story: 'ginger', chapter: 2, at: 'skip', label: 'The cat is back', speaker: '🐈 Ginger cat', day: 2,
    open: {
      kind: 'The ginger cat is back on the skip, sitting exactly where the saucer was. She is waiting for the service you now provide.',
      shoo: 'The ginger cat is on the neighbour\'s fence, pretending she is not watching your skip.',
      leave: 'The ginger cat is back on the skip lid. It is apparently her skip now. You just work here.',
    },
    choices: [
      { text: 'Call her Sawdust', name: 'Sawdust', tag: 'named', trust: 1, reply: '"Sawdust." She flicks an ear. Neither a yes nor a no, which is the most anyone gets from a cat.', log: 'The skip cat is now called Sawdust' },
      { text: 'Call her Kerf', name: 'Kerf', tag: 'named', trust: 1, reply: '"Kerf." She considers this for a while and lets it stand. It is the width of the cut, after all.', log: 'The skip cat is now called Kerf' },
      { text: 'Call her Router', name: 'Router', tag: 'named', trust: 1, reply: '"Router." She yawns at it, which in cat is a full-throated endorsement.', log: 'The skip cat is now called Router' },
      { text: 'Don\'t name her', name: 'the cat', tag: 'nameless', reply: 'Fine. She is just "the cat". She seems fine with this. She has never needed you.', log: 'Still calling the skip cat "the cat"' },
    ] },
  { id: 'ginger3', story: 'ginger', chapter: 3, at: 'skip', label: 'Check on {cat}', speaker: '🐈 {cat}', day: 3,
    open: {
      named: '{cat} has moved a cardboard box off the skip into the sun by the racks, and is sitting in it like she signed the lease herself.',
      nameless: 'The cat has moved a cardboard box into the sun by the racks and is sitting in it like she signed the lease herself.',
    },
    choices: [
      { text: 'Build her a ply bed from offcuts', tag: 'bed', trust: 2, reply: 'Three offcuts and a rebated base. She walks around it twice, inspecting the joinery, then gets in and goes to sleep. High praise.', log: 'Built the cat a proper bed from offcuts' },
      { text: 'Take her to the vet for a check', tag: 'vet', trust: 1, reply: 'Chipped, healthy, and, the vet says, "clearly somebody\'s". She is back on your skip by two, unbothered.', log: 'The cat\'s had her check-up. Perfect health.' },
    ] },

  // ---------- Mrs Pappas, from the bakery next door ----------
  { id: 'pappas1', story: 'pappas', chapter: 1, at: 'rollerDoor', label: 'Hear Mrs Pappas out', speaker: 'Mrs Pappas', day: 4,
    open: { any: 'Mrs Pappas from the bakery is at the roller door with her arms folded. "Sawdust in my sourdough," she says. "I can taste it. My regulars can taste it."' },
    choices: [
      { text: 'Promise to keep the door shut on cuts', tag: 'nice', trust: 1, reply: '"That is all I ask." Her arms unfold by about forty percent.', log: 'Promised Mrs Pappas the door stays shut on cuts' },
      { text: 'Say it\'s a factory, it makes dust', tag: 'firm', reply: '"Hm," she says, in a way that will be remembered by both of you for the rest of the lease.', log: 'Told Mrs Pappas it is a factory' },
    ] },
  { id: 'pappas2', story: 'pappas', chapter: 2, at: 'rollerDoor', label: 'Mrs Pappas is back', speaker: 'Mrs Pappas', day: 3,
    open: {
      nice: 'Mrs Pappas is at the roller door again, but her arms are down. "I have been thinking. A sign for the shop. Letters, in wood. You do that, yes?"',
      firm: 'Mrs Pappas is back, arms folded, with a rolled-up piece of paper. "You make letters. In wood. I want a sign. Do not make a speech."',
    },
    choices: [
      { text: 'Do it free, it\'s the neighbourly thing', tag: 'free', trust: 1, reply: '"Hm." She looks at you for some time. "Good." She is writing it down somewhere, you can tell.', log: 'Said yes to a free sign for the bakery' },
      { text: 'Mates\' rates, for a sign', tag: 'rates', reply: '"Fair." She does not smile, but she nods, which from her is a hug.', log: 'Quoted Mrs Pappas mates\' rates on a sign' },
    ] },
  { id: 'pappas3', story: 'pappas', chapter: 3, at: 'rollerDoor', label: 'Mrs Pappas has something for you', speaker: 'Mrs Pappas', day: 3,
    open: {
      free: 'Mrs Pappas is at the door with a tray, still warm. "The sign is up. People take photos of it. This is for the factory. You do not argue with this."',
      rates: 'Mrs Pappas is at the door with a paper bag. "The sign is up. Customers ask about it. One pastry. Do not get used to it."',
    },
    choices: [
      { text: 'Share it round the factory', tag: 'share', trust: 2, reply: 'It lasts four minutes. "Tell nobody I said this," she says, "but it is a good sign." You will be telling everybody.', log: 'The bakery sign is up. Pastries for everyone.' },
      { text: 'Keep it for knock-off', tag: 'keep', trust: 1, reply: 'She nods slowly, like she respects the discipline. It is still warm at five. You were not entirely disciplined.', log: 'Saved Mrs Pappas\'s pastry for knock-off' },
    ] },

  // ---------- the wrong docket, on the desk ----------
  { id: 'docket1', story: 'docket', chapter: 1, at: 'desk', label: 'Look at the odd docket', speaker: '🧾 Docket', day: 5,
    open: { any: 'A courier docket on the desk, addressed to "M. Tran, Unit 7". There is no Unit 7. There is no M. Tran. It has your street on it though, in confident biro.' },
    choices: [
      { text: 'Pin it on the board in case', tag: 'pinned', reply: 'It goes up beside the invoices, looking out of place, like a guest at the wrong wedding.', log: 'Pinned the odd docket on the board' },
      { text: 'Ring the number on it', tag: 'rang', trust: 1, reply: 'It rings out to a voicemail that says only "Hi, it\'s Mai, leave it with me." You leave a message. You do not know why.', log: 'Rang the number on the odd docket. Voicemail.' },
    ] },
  { id: 'docket2', story: 'docket', chapter: 2, at: 'desk', label: 'Another docket', speaker: '🧾 Docket', day: 2,
    open: {
      pinned: 'A second docket on the desk, same handwriting, same courier. M. Tran, Unit 7. The first one on the board looks smug about it.',
      rang: 'Another docket, same handwriting. M. Tran, Unit 7. Your voicemail message to Mai has not been returned, but the courier has clearly been busy.',
    },
    choices: [
      { text: 'Walk both across the road to the cafe', tag: 'delivered', trust: 1, reply: 'You leave it on the cafe counter. Mai looks at it for a moment, then at you, then at the ceiling. "Oh no," she says. "Oh no, no, no."', log: 'Took the odd dockets across to the cafe' },
      { text: 'Bin them, somebody will ring', tag: 'binned', reply: 'In the bin. Peace. For the moment. The bin feels judged.', log: 'Binned the odd dockets' },
    ] },
  { id: 'docket3', story: 'docket', chapter: 3, at: 'desk', label: 'Mai is on the line', speaker: '☕ Mai', day: 3,
    open: {
      delivered: 'Mai rings. "I moved the espresso machine order to your address by mistake, my phone autofilled it. Thank you for bringing it over. I owe you a coffee. Several."',
      binned: 'Mai rings, sounding stricken. "Did a parcel come? My phone autofilled the wrong address. The delivery guy said he left three. THREE. Did you bin them?"',
    },
    choices: [
      { text: '"No worries, they\'re here for you"', tag: 'sorted', trust: 1, reply: 'A pause, then a delighted exhale. "I am buying you coffee every day this week." She is not, but the sentiment sticks.', log: 'Mai got her espresso parts. She owes you coffee.' },
      { text: '"Check the skip, sorry"', tag: 'skip', reply: 'She does. It is a mess, but the part was in a plastic bag and it is fine. She says the word "cheers" with real force.', log: 'Mai dug her parcel out of the skip. Cheers, she said.' },
    ] },
];

const byId = new Map(BEATS.map(b => [b.id, b]));
export const beatById = (id: string) => byId.get(id);

// ---------- state ----------

export interface StoryProgress {
  /** Chapters done (beat ids), in order. */
  done: string[];
  /** The tag chosen at each chapter, in order (the next chapter's words follow the last). */
  tags: string[];
  /** The day (Game.dayIndex) of the last chapter. */
  lastDay: number;
}

export interface StoriesState {
  progress: Partial<Record<StoryId, StoryProgress>>;
  /** The day a chapter last played (one a day, across every story). */
  lastBeatDay: number;
  /** The skip cat's name once she has one. */
  catName: string | null;
  /** Taps on idle things (src/world/fidgets.ts), by object id, and the game minute each was last fiddled with. */
  fidgets: Record<string, number>;
  fidgetAt: Record<string, number>;
}

export function newStories(): StoriesState {
  return { progress: {}, lastBeatDay: 0, catName: null, fidgets: {}, fidgetAt: {} };
}

/** The stories on a people state, made if it's an older save that hasn't got them. */
export function stories(p: PeopleState): StoriesState {
  return (p.stories ??= newStories());
}

/** A save's stories, checked: every field the right kind of thing, tags and ids ones that exist, no more than fits. */
export function cleanStories(raw: unknown): StoriesState {
  const out = newStories();
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return out;
  const r = raw as Record<string, unknown>;
  const int = (v: unknown, lo: number, hi: number, d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.floor(v))) : d);
  out.lastBeatDay = int(r.lastBeatDay, 0, 100_000, 0);
  if (typeof r.catName === 'string') {
    const names = new Set(BEATS.flatMap(b => b.choices.map(c => c.name)).filter((n): n is string => !!n));
    out.catName = names.has(r.catName) ? r.catName : null;
  }
  const prog = r.progress;
  if (typeof prog === 'object' && prog !== null && !Array.isArray(prog)) {
    for (const id of STORY_IDS) {
      const p = (prog as Record<string, unknown>)[id];
      if (typeof p !== 'object' || p === null) continue;
      const q = p as Record<string, unknown>;
      const chapters = BEATS.filter(b => b.story === id).sort((a, b) => a.chapter - b.chapter);
      const done: string[] = [], tags: string[] = [];
      const rawDone = Array.isArray(q.done) ? q.done : [], rawTags = Array.isArray(q.tags) ? q.tags : [];
      for (let i = 0; i < chapters.length && i < rawDone.length; i++) {
        const tag = rawTags[i];
        if (rawDone[i] !== chapters[i].id || typeof tag !== 'string' || !chapters[i].choices.some(c => c.tag === tag)) break; // in order, real choices only
        done.push(chapters[i].id); tags.push(tag);
      }
      if (done.length) out.progress[id] = { done, tags, lastDay: int(q.lastDay, 0, 100_000, 0) };
    }
  }
  for (const key of ['fidgets', 'fidgetAt'] as const) {
    const m = r[key];
    if (typeof m !== 'object' || m === null || Array.isArray(m)) continue;
    for (const [k, v] of Object.entries(m)) if (/^[a-zA-Z]{1,24}$/.test(k) && typeof v === 'number' && Number.isFinite(v)) out[key][k] = int(v, 0, 10_000_000, 0);
  }
  return out;
}

// ---------- rules ----------

/** The next chapter of a story, if any are left. */
export function nextBeat(s: StoriesState, story: StoryId): StoryBeat | null {
  const n = s.progress[story]?.done.length ?? 0;
  return BEATS.find(b => b.story === story && b.chapter === n + 1) ?? null;
}

/** Is this chapter due on this day? (Chapter 1 from its day; the rest `day` days after the chapter before.) */
function due(s: StoriesState, b: StoryBeat, dayIndex: number): boolean {
  if (b.chapter === 1) return dayIndex >= b.day;
  return dayIndex >= (s.progress[b.story]?.lastDay ?? 0) + b.day;
}

/**
 * The chapter on offer at this object right now: one a day across all the stories, in the working hours, never the first
 * morning (the walk-round) and only when nothing else has your hands full of trouble. Stories take turns by the day, so
 * two due on the same day don't both wait on the same object forever.
 */
export function beatAt(s: StoriesState, at: ObjectId, dayIndex: number, minute: number): StoryBeat | null {
  const S = PEOPLE.stories;
  if (dayIndex <= 1 || s.lastBeatDay === dayIndex) return null;
  if (minute < S.fromHour * 60 || minute >= S.toHour * 60) return null;
  const order = STORY_IDS.map((_, i) => STORY_IDS[(i + dayIndex) % STORY_IDS.length]);
  const first = order.map(id => nextBeat(s, id)).find((b): b is StoryBeat => !!b && due(s, b, dayIndex));
  return first && first.at === at ? first : null;
}

/** The words the chapter opens with, given what you chose last (and the cat's name). */
export function openingFor(s: StoriesState, b: StoryBeat): string {
  const tags = s.progress[b.story]?.tags ?? [];
  const last = tags[tags.length - 1];
  const line = (last && b.open[last]) || b.open.any || Object.values(b.open)[0];
  return withCat(s, line);
}

/** {cat} → her name, or "the cat". */
export function withCat(s: StoriesState, text: string): string {
  return text.replace(/\{cat\}/g, s.catName ?? 'the cat');
}

/** Choose: the chapter's done, the tag and name are remembered. Returns the choice (or null if it isn't on offer). */
export function choose(s: StoriesState, b: StoryBeat, i: number, dayIndex: number): StoryChoice | null {
  const c = b.choices[i];
  if (!c || nextBeat(s, b.story)?.id !== b.id) return null;
  const p = (s.progress[b.story] ??= { done: [], tags: [], lastDay: 0 });
  p.done.push(b.id); p.tags.push(c.tag); p.lastDay = dayIndex;
  s.lastBeatDay = dayIndex;
  if (c.name) s.catName = c.name === 'the cat' ? null : c.name;
  return c;
}

/** Which props the stories have put in the shed (the view draws them). */
export interface StoryProps { cat: boolean; saucer: boolean; catBed: boolean; sign: boolean; docket: boolean }
export function propsFor(s: StoriesState): StoryProps {
  const t = (id: StoryId) => s.progress[id]?.tags ?? [];
  const g = t('ginger'), p = t('pappas'), d = t('docket');
  return {
    cat: (g.length >= 1 && g[0] !== 'shoo') || g.length >= 2,
    saucer: g[0] === 'kind' && g.length < 3,
    catBed: g[2] === 'bed',
    sign: p.length >= 3,
    docket: d.length >= 1 && d[0] === 'pinned' && d.length < 3,
  };
}

// ---------- idle fidgets ----------

/** Things to do with an idle object, and what it does back. The last line is the Nth tap's own. */
export const FIDGETS: Partial<Record<ObjectId, { label: string; lines: string[]; easter: { at: number; line: string } }>> = {
  machine: { label: 'Pat the router', easter: { at: 10, line: 'The router chirps. It has never done that. You back away slowly, but fondly.' },
    lines: ['You pat it. It hums, because it is warm and hums are free.', 'Good girl. She has cut six thousand circles for strangers.', 'Not a mark on her. Mostly.', 'You wipe a thumbprint off the housing. She looks better. She knows it.'] },
  bitRack: { label: 'Rattle the bits', easter: { at: 8, line: 'You line them up by size, left to right. This will last about a day.' },
    lines: ['A neat row of tiny tungsten opinions.', 'Every one of these is sharper than you.', 'You hold one to the light. It looks like a very small knife that went to uni.'] },
  extractor: { label: 'Thump the extractor', easter: { at: 10, line: 'It thumps back. Once. From inside. You decide not to follow that up.' },
    lines: ['It breathes in. It breathes out. It has never once been thanked.', 'A deep, satisfied roar. Dust bunnies are being sorted by merit.', 'You knock twice. It does not knock back, which is good.'] },
  compressor: { label: 'Listen to the compressor', easter: { at: 8, line: 'Seven hisses, one sigh. You are fairly sure that was a sigh.' },
    lines: ['Tsss. A very small tyre is being told a secret.', 'It rumbles. It ticks while it cools. It knows things.', 'You put your hand on the tank. Warm. Like a kettle that has been through a lot.'] },
  plyPallet: { label: 'Check the grain', easter: { at: 8, line: 'Birch, dead straight, not a knot in the whole sheet. You almost feel bad cutting it.' },
    lines: ['Straight grain, tight rings. Somebody in a mill did this right.', 'You run a thumb along the edge. Clean. No voids. Good ply.', 'The top sheet has a nice figure. It will be a circle by lunch.'] },
  finishedPallet: { label: 'Square up the stack', easter: { at: 10, line: 'Perfectly square. For one second the whole shed is in order.' },
    lines: ['You nudge a corner flush. That is the entire job.', 'A tidy stack is a customer\'s first impression.', 'Square. Mostly. Customers will not notice. You will.'] },
  phone: { label: 'Check the phone is working', easter: { at: 8, line: 'A dial tone. It is the loneliest, most beautiful sound in the building.' },
    lines: ['Dial tone. Good. Nobody has called, which is also fine.', 'You lift the handset and put it down again. Reassuring.', 'It could ring any second. It is thinking about it.'] },
  fridge: { label: 'Peek in the fridge', easter: { at: 6, line: 'Still shut till two. You know. The fridge knows. Nobody speaks of it.' },
    lines: ['Still shut. You can hear it humming with intent.', 'A closed fridge is a promise made to afternoon you.', 'Through the door, faintly, the clink of cans doing nothing.'] },
};
