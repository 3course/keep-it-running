// A sheet taken off the pallet can be put down anywhere (the chip, or X on a pad), lies there (overnight too) and is
// picked up from where it is; the pallet won't hand out another while it's on the floor.
import assert from 'node:assert/strict';
import { after, describe, it } from 'node:test';
import { frames, freshGame, labels, startBrowser, tapLabel, waitForLabel, walkTo } from './browser.mjs';

const env = await startBrowser();
after(() => env.close());

/** Ply on the pallet for the first job in the queue (day 1 starts with none until the truck's unloaded). */
const stockNext = game => game.eval(g => { const t = g.queued[0].type; g.stock[t] = 5; g.stockValue[t] = 5 * 20; return g.nextUp().material; });
const tapChip = game => game.page.evaluate(() => document.querySelector('#kir-hud .canchip').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })));
const chipText = game => game.page.evaluate(() => { const c = document.querySelector('#kir-hud .canchip'); return c.style.display === 'none' ? null : c.textContent; });

describe('the sheet, put down anywhere', () => {
  it('grab it, put it down with the chip away from the machine, walk off, pick it up again, load it', async () => {
    const game = await freshGame(env);
    try {
      await game.eval((g, w) => { w.tour = null; });
      const material = await stockNext(game);
      await walkTo(game, 'plyPallet');
      await tapLabel(game, `Grab sheet (${material})`);
      assert.equal(await chipText(game), 'Put the sheet down');
      await walkTo(game, 'phone');
      await tapChip(game);
      await frames(game);
      const down = await game.eval((g, w, s) => ({ carrying: w.carrying, at: w.sheetAt, you: { x: s.pos.x, z: s.pos.z }, mesh: !!s.sheetMesh, held: g.inHand !== null }));
      assert.equal(down.carrying, null, 'out of your hands');
      assert.ok(down.at && Math.hypot(down.at.x - down.you.x, down.at.z - down.you.z) < 0.8, 'at your feet');
      assert.ok(down.mesh, 'you can see it there');
      assert.ok(down.held, 'still the sheet off the pallet (the stock isn\'t touched)');
      assert.equal(await chipText(game), null);
      // the pallet won't give a second one while it's on the floor
      await walkTo(game, 'plyPallet');
      assert.ok(!(await labels(game)).some(l => l.startsWith('Grab')), 'no second sheet');
      // back to it, pick it up
      await game.eval((g, w, s, at) => s.walkToPoint(at.x, at.z), down.at);
      await waitForLabel(game, 'Pick up the sheet', 20_000);
      assert.equal((await tapLabel(game, 'Pick up the sheet')).said, 'Picked the sheet back up');
      assert.deepEqual(await game.eval((g, w) => [w.carrying, w.sheetAt ?? null]), ['sheet', null]);
      await walkTo(game, 'machine');
      assert.equal((await tapLabel(game, 'Load sheet')).said, 'Sheet on the bed');
    } finally { await game.close(); }
  });

  it('it stays where it is overnight', async () => {
    const game = await freshGame(env);
    try {
      await game.eval((g, w) => { w.tour = null; const t = g.queued[0].type; g.stock[t] = 5; g.stockValue[t] = 100; g.takeSheet(); w.sheetAt = { x: 5.25, z: 4.25 }; });
      await game.eval(g => { g.phase = 'daySummary'; g.nextDay(); });
      await frames(game, 10);
      assert.deepEqual(await game.eval((g, w) => [w.sheetAt, g.inHand !== null]), [{ x: 5.25, z: 4.25 }, true]);
    } finally { await game.close(); }
  });
});
