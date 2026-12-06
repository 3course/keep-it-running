// The robot arm in the shed (CONFIG.robotArm): bought, it loads, clamps and starts the cut by itself, the job lands on the
// bed as a normal running cut (then finishes, piles on the bed and waits for you), and it waits while you hold a sheet.
import assert from 'node:assert/strict';
import { after, describe, it } from 'node:test';
import { advance, freshGame, frames, startBrowser } from './browser.mjs';

const env = await startBrowser();
after(() => env.close());

const owned = game => game.eval((g, w) => {
  w.tour = null; g.upgrades.add('robotArm'); g.minute = 9 * 60;
  g.maybeFault = () => {}; g.maybeFire = () => {};
  for (const t of g.stock ? Object.keys(g.stock) : []) { g.stock[t] = 20; g.stockValue[t] = 20 * 60; }
});

describe('the arm in the shed', () => {
  it('starts a cut on its own; the bed shows a running job; it draws', async () => {
    const game = await freshGame(env, 2);
    await owned(game);
    await advance(game, 1);
    let st = await game.eval((g, w) => ({ machine: g.machine, arm: g.armLoading, bed: w.bed }));
    assert.deepEqual([st.machine, st.arm, st.bed], ['loading', true, 'empty'], 'the arm is mid-load: nothing on the bed yet');
    await advance(game, 4);
    st = await game.eval((g, w) => ({ machine: g.machine, bed: w.bed, clamps: w.clamps, job: w.bedJobId, cur: g.current?.id ?? null }));
    assert.equal(st.machine, 'cutting');
    assert.equal(st.bed, 'running');
    assert.equal(st.clamps, 4);
    assert.equal(st.job, st.cur);
    assert.ok(await game.eval((g, w, s) => s.robotArm.root?.visible ?? s.robotArm.built), 'the arm is built');
    await game.close();
  });
  it('waits while you carry a sheet or the bed has something on it, and goes when you let it', async () => {
    const game = await freshGame(env, 2);
    await owned(game);
    await game.eval((g, w) => { w.carrying = 'sheet'; });
    await frames(game); await advance(game, 3);
    assert.equal(await game.eval(g => g.machine), 'idle', 'held off by a sheet in your hands');
    await game.eval((g, w) => { w.carrying = null; });
    await frames(game); await advance(game, 1);
    assert.equal(await game.eval(g => g.machine), 'loading');
    await game.close();
  });
  it('a finished sheet clears the bed in the world and the boards wait for you; a full bed stops the arm', async () => {
    const game = await freshGame(env, 3);
    await owned(game);
    await advance(game, 400);
    const st = await game.eval((g, w) => ({ pile: g.bedPile, done: g.today.sheetsDone, bed: w.bed, machine: g.machine }));
    assert.ok(st.done >= 3, `cut several sheets (${st.done})`);
    assert.equal(st.pile, 3, 'the bed fills with finished boards and holds there');
    assert.equal(st.machine, 'idle', 'the arm stops at a full bed: carry them off');
    await game.close();
  });
});
