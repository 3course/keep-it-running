// Side stories (src/people/stories.ts, src/world3d/storyView.ts) and the idle fidgets: the rules on their own (no
// browser), a tampered save, and a chapter played by hand in the shed with a thumb.
import assert from 'node:assert/strict';
import { after, describe, it } from 'node:test';
import { startBrowser, freshGame, walkTo, tapLabel, setTime, labels, steps } from './browser.mjs';

const env = await startBrowser();
after(() => env.close());
const S = await env.load('/src/people/stories.ts');
const { Game } = await env.load('/src/sim/Game.ts');
const { newWorld } = await env.load('/src/world/state.ts');
const { actionsFor } = await env.load('/src/world/interactables.ts');
const { parseSave, saveText } = await env.load('/src/world/save.ts');

/** Play every chapter of a story straight through, always taking choice `i`. */
function playOut(s, story, i, startDay) {
  let day = startDay;
  for (let b = S.nextBeat(s, story); b; b = S.nextBeat(s, story)) {
    while (!S.beatAt(s, b.at, day, 11 * 60)) day++;
    assert.ok(S.choose(s, b, Math.min(i, b.choices.length - 1), day));
  }
  return day;
}

describe('the rules', () => {
  it('nothing the first morning; one chapter a day, in working hours', () => {
    const s = S.newStories();
    assert.equal(S.beatAt(s, 'skip', 1, 11 * 60), null, 'the first morning is the walk-round');
    assert.equal(S.beatAt(s, 'skip', 3, 7 * 60), null, 'too early');
    assert.equal(S.beatAt(s, 'skip', 3, 17 * 60), null, 'too late');
    const b = S.beatAt(s, 'skip', 3, 11 * 60);
    assert.equal(b?.id, 'ginger1');
    S.choose(s, b, 0, 3);
    for (const at of ['skip', 'rollerDoor', 'desk']) assert.equal(S.beatAt(s, at, 3, 11 * 60), null, 'one a day');
  });
  it('each chapter waits its gap after the one before, and only the next one is on offer', () => {
    const s = S.newStories();
    S.choose(s, S.beatAt(s, 'skip', 3, 11 * 60), 0, 3);
    // (day 4 and 5 may belong to the other stories; the cat's second chapter isn't due before day 5)
    assert.equal(S.nextBeat(s, 'ginger').id, 'ginger2');
    assert.equal(S.beatAt(s, 'skip', 4, 11 * 60), null);
    // (the other stories take their turns: it's on offer on the first day from 5 that isn't theirs)
    let day = 5; while (!S.beatAt(s, 'skip', day, 11 * 60)) { assert.ok(day < 9, 'comes round within days'); day++; }
    assert.equal(S.beatAt(s, 'skip', day, 11 * 60).id, 'ginger2');
    assert.equal(S.choose(s, S.beatById('ginger3'), 0, 5), null, 'a later chapter can\'t be played early');
  });
  it('every chapter has words for every way you could have got there', () => {
    for (const b of S.BEATS) {
      if (b.chapter === 1) { assert.ok(b.open.any, `${b.id} opens`); continue; }
      const before = S.BEATS.find(x => x.story === b.story && x.chapter === b.chapter - 1);
      for (const c of before.choices) assert.ok(b.open[c.tag] || b.open.any, `${b.id} has an opening after "${c.tag}"`);
      assert.ok(b.choices.length >= 2 && b.choices.length <= 4);
    }
  });
  it('the cat\'s name sticks and the words use it; "the cat" when you don\'t name her', () => {
    const s = S.newStories();
    const day = playOut(s, 'ginger', 0, 3);
    assert.ok(day >= 8);
    assert.equal(s.catName, 'Sawdust');
    assert.match(S.withCat(s, 'Check on {cat}'), /Check on Sawdust/);
    const t = S.newStories();
    S.choose(t, S.beatById('ginger1'), 0, 3); S.choose(t, S.beatById('ginger2'), 3, 6);
    assert.equal(t.catName, null);
    assert.match(S.withCat(t, '{cat}'), /the cat/);
  });
  it('the props follow what you did', () => {
    const s = S.newStories();
    assert.deepEqual(Object.values(S.propsFor(s)).filter(Boolean), []);
    S.choose(s, S.beatById('ginger1'), 0, 3);
    assert.ok(S.propsFor(s).cat && S.propsFor(s).saucer);
    const t = S.newStories(); S.choose(t, S.beatById('ginger1'), 1, 3);
    assert.ok(!S.propsFor(t).cat, 'shooed: she isn\'t about');
    playOut(s, 'ginger', 0, 5); playOut(s, 'pappas', 0, 9);
    assert.ok(S.propsFor(s).catBed && S.propsFor(s).sign && !S.propsFor(s).saucer);
  });
  it('the three stories all finish well inside a lease (20 days), whatever you pick', () => {
    for (const pick of [0, 1, 2]) {
      const s = S.newStories(); let day = 1;
      for (let guard = 0; guard < 40 && STORY_LEFT(s); guard++) {
        day++;
        for (const at of ['skip', 'rollerDoor', 'desk']) { const b = S.beatAt(s, at, day, 11 * 60); if (b) S.choose(s, b, Math.min(pick, b.choices.length - 1), day); }
      }
      assert.ok(!STORY_LEFT(s), 'all nine chapters played');
      assert.ok(day <= 20, `done by day ${day}`);
    }
    function STORY_LEFT(s) { return S.STORY_IDS.some(id => S.nextBeat(s, id)); }
  });
});

describe('a save from somewhere else', () => {
  it('rubbish in the stories is cleaned; real progress survives a round trip', () => {
    const c = S.cleanStories({ lastBeatDay: -4, catName: '<img onerror=x>', progress: { ginger: { done: ['ginger2'], tags: ['kind'], lastDay: 'x' }, pappas: { done: ['pappas1', 'pappas2'], tags: ['nice', 'free'], lastDay: 9 }, __proto__: { x: 1 } }, fidgets: { machine: 3, '<b>': 5, phone: 'lots' } });
    assert.equal(c.lastBeatDay, 0); assert.equal(c.catName, null);
    assert.equal(c.progress.ginger, undefined, 'chapters out of order are dropped');
    assert.deepEqual(c.progress.pappas.tags, ['nice', 'free']);
    assert.deepEqual(c.fidgets, { machine: 3 });
    assert.deepEqual(S.cleanStories('nonsense'), S.newStories());
  });
  it('goes through the real save and load', () => {
    const g = new Game(5, 4), w = newWorld(g); w.tour = null;
    const s = S.stories((w.people = { ...(w.people ?? {}), ...require_people() }));
    S.choose(s, S.beatById('ginger1'), 0, 3); S.choose(s, S.beatById('ginger2'), 1, 6);
    const back = parseSave(saveText(g, w));
    assert.ok(back, 'plays on');
    assert.equal(back.world.people.stories.catName, 'Kerf');
    assert.deepEqual(back.world.people.stories.progress.ginger.tags, ['kind', 'named']);
    function require_people() { return { v: 1, trust: 0, fullTime: false, fullTimeDay: null, cakeDay: null, shownToday: [], lastFriend: null, nights: 0, usedThreads: [], topicHistory: [], ideaHistory: [], lastIdea: null, lastNight: null, gifts: [], pendingGifts: [], fridgeGifted: 0, keepsakes: [], cans: [], bagged: 0 }; }
  });
});

describe('fidgets', () => {
  it('only when there\'s nothing else to do at the object, and not again straight away', () => {
    const g = new Game(5, 4), w = newWorld(g); w.tour = null; g.minute = 11 * 60;
    const a = actionsFor('bitRack', g, w);
    assert.deepEqual(a.map(x => x.label), ['Rattle the bits']);
    assert.equal(a[0].auto, false, 'never on arrival');
    const line = a[0].run();
    assert.ok(typeof line === 'string' && line.length > 10);
    assert.deepEqual(actionsFor('bitRack', g, w), [], 'cooling down');
    g.minute += 60;
    assert.equal(actionsFor('bitRack', g, w).length, 1);
  });
  it('the tenth pat of the router has its own line; hands full or a fault on: no fiddling', () => {
    const g = new Game(5, 4), w = newWorld(g); w.tour = null; g.minute = 9 * 60;
    let said = '';
    for (let i = 0; i < 10; i++) { g.minute += 60; said = actionsFor('machine', g, w).find(x => x.label === 'Pat the router').run(); }
    assert.match(said, /chirps/);
    g.minute += 60; w.carrying = 'sheet';
    assert.ok(!actionsFor('machine', g, w).some(x => x.label === 'Pat the router'));
  });
  it('the ply pallet fidget is "Check the grain", and nothing is offered while a cut is running', () => {
    assert.equal(S.FIDGETS.plyPallet.label, 'Check the grain');
    const g = new Game(5, 4), w = newWorld(g); w.tour = null; g.minute = 11 * 60;
    assert.equal(actionsFor('bitRack', g, w).length, 1);
    g.machine = 'cutting';
    assert.deepEqual(actionsFor('bitRack', g, w), []);
  });
  it('the fridge only before it opens', () => {
    const g = new Game(5, 4), w = newWorld(g); w.tour = null; g.minute = 11 * 60;
    assert.deepEqual(actionsFor('fridge', g, w).map(x => x.label), ['Peek in the fridge']);
    g.minute = 15 * 60; assert.ok(!actionsFor('fridge', g, w).some(x => x.label === 'Peek in the fridge'));
  });
});

describe('in the shed', () => {
  it('a chapter at the skip: the label, the bubbles, your pick, the log, the cat', async () => {
    const game = await freshGame(env, 2);
    try {
      await game.eval((g, w) => { g.dayIndex = 3; g.day = 3; w.dayIndex = 3; w.tour = null; g.minute = 11 * 60; });
      await walkTo(game, 'skip');
      await tapLabel(game, 'Look at the cat on the skip');
      await game.page.waitForFunction(() => window.kirScene.storyView.talk.asking, null, { timeout: 5_000 });
      const opts = await game.eval((g, w, s) => s.storyView.talk.options);
      assert.deepEqual(opts, ['Put out a saucer of milk', 'Shoo her off', 'Leave her be']);
      await game.page.evaluate(() => document.querySelector('#kir-hud .replies.day button[data-i="0"]').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })));
      const st = await game.eval((g, w) => ({ s: w.people.stories, log: w.done[0], trust: w.people.trust }));
      assert.deepEqual(st.s.progress.ginger.tags, ['kind']);
      assert.equal(st.s.lastBeatDay, 3);
      assert.match(st.log, /saucer/);
      assert.equal(st.trust, 1);
      await steps(game, 10);
      assert.ok(!(await labels(game)).includes('Look at the cat on the skip'), 'one a day');
    } finally { await game.close(); }
  });
  it('a fiddle: tap it, it says something, it\'s gone for a while', async () => {
    const game = await freshGame(env, 2);
    try {
      await game.eval((g, w) => { g.dayIndex = 2; g.day = 2; w.dayIndex = 2; w.tour = null; });
      await setTime(game, 11);
      await walkTo(game, 'bitRack');
      await tapLabel(game, 'Rattle the bits');
      await steps(game, 5);
      assert.ok(!(await labels(game)).includes('Rattle the bits'));
    } finally { await game.close(); }
  });
});
