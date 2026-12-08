// The notepad: what needs doing now, what can wait, and today's sheets.
import { CONFIG } from '../config.js';
import { say } from '../input/prompts.js';
import type { Game } from '../sim/Game.js';
import { favourText, salOwed } from '../sim/neighbours.js';
import type { NeighbourId } from '../sim/types.js';
import { faultTarget, fixStep } from './fixes.js';
import type { ObjectId } from './layout.js';
import { HOOKS, hookThere, offcutsBagAt, onHook, type WorldState } from './state.js';

/** A to-do line. `targets`: where tapping it walks you (the nearest, if there are several). */
export interface TodoItem { key: string; text: string; targets: ObjectId[]; urgent: boolean }

/** The first-day walk-round, in order. Each ticks off when you get there. */
export const TOUR: { id: ObjectId; text: string }[] = [
  { id: 'phone', text: 'Open up the office' },
  { id: 'extractor', text: 'Switch the extractor on' },
  { id: 'bitRack', text: 'Check the bit rack' },
  { id: 'plyPallet', text: 'Grab a sheet' },
];

/** "11:30", or "tomorrow ~8:40" for a pickup on another day (absolute minutes). */
export function pickupTime(g: Game, abs: number): string {
  const day = Math.floor(abs / 1440), t = g.formatTime(abs - day * 1440);
  return day === g.dayIndex ? t : day === g.dayIndex + 1 ? `tomorrow ${t}` : `in ${day - g.dayIndex} days, ${t}`;
}

export const tourActive = (w: WorldState) => !!w.tour && !w.tour.cutStarted;

export function todoItems(g: Game, w: WorldState): TodoItem[] {
  if (g.phase !== 'day') return [];
  const now: TodoItem[] = [], later: TodoItem[] = [];
  const add = (urgent: boolean, key: string, text: string, targets: ObjectId | ObjectId[] = []) =>
    (urgent ? now : later).push({ key, text, targets: Array.isArray(targets) ? targets : [targets], urgent });

  // after a couple of beers this one goes right to the top
  if (g.needLoo) add(true, 'loo', g.looSlow > 0 ? `Need the loo (walking ${Math.round(g.looSlow * 100)}% slower)` : 'Need the loo', 'toilet');

  // the ply truck: it won't wait (and on the first day it's the first thing you do)
  const truck = g.truckOnApron;
  if (truck?.stage === 'waiting') add(true, 'ply-sign', `Sign for the ply truck (${Math.max(0, truck.signBy - g.minute)}m)`, 'rollerDoor');
  if (truck?.stage === 'unloading') {
    if (w.carrying === 'bundle') add(true, 'ply-stack', 'Stack the ply on the pallet', 'plyPallet');
    else add(true, 'ply-unload', `Unload the ply (${truck.bundles.length} bundle${truck.bundles.length > 1 ? 's' : ''} left)`, 'rollerDoor');
  }

  // Dennis on the line
  if (g.dennisRinging) add(true, 'dennis', `Phone's ringing (${CONFIG.dennis.name})`, 'phone');

  // (the rent and the bank are the notepad's header line, not a to-do)

  // the layout put the compressor on the extractor's circuit: the breaker
  if (g.powerTripped) add(true, 'breaker', "Power's tripped: reset the breaker", 'switchboard');

  // the morning after: a can on the router bed holds up the first cut; the rest want bagging for the refund
  const cans = w.people?.cans ?? [];
  if (cans.some(c => c.spot === 'bed')) add(true, 'bedcan', 'Can on the router bed from last night', 'machine');
  if (w.carrying === 'cans') add(true, 'cans-bag', `Cans in the refund bag by the roller door (${w.canCount ?? 0} in hand)`, 'fridge');
  else if (cans.length) add(false, 'cans', `Last night's empties: ${cans.length} about the place (${say('canTap')})`, 'fridge');

  // first day: the walk-round comes first, in order
  if (tourActive(w)) for (const t of TOUR) if (!w.tour!.visited.includes(t.id)) add(true, `tour-${t.id}`, t.text, t.id);

  // today's rare event: its tell, then what to do about it
  const r = g.rare;
  if (r && r.phase === 'tell') {
    if (r.id === 'council') add(true, 'rare-tell', 'Car door out front. Someone at the roller door?', 'rollerDoor');
    else if (r.id === 'bigJob') add(true, 'rare-tell', "Text from a builder: \"Ringing in a sec, big one\"", 'phone');
    else add(true, 'rare-tell', 'Reversing beeper on the apron. Close…');
  } else if (r && r.phase === 'live') {
    if (g.inspectorWaiting) add(true, 'council', `The council's here: stop the machine, show them round (${r.waitLeft}m)`, 'rollerDoor');
    else if (g.inspectorTouring) add(true, 'council', 'Walk the inspector round: stay with them');
    else if (g.dockBlocked && w.carrying !== 'debris') add(true, 'debris', `Clear the busted roller door (${r.tripsLeft} load${r.tripsLeft === 1 ? '' : 's'} to the skip)`, 'rollerDoor');
  }

  // more due today than there's time to cut: a nudge to turn work down (top of the "later" list; it's not a chore)
  if (g.overCommitted && g.minute < CONFIG.clock.endHour * 60) {
    add(false, 'board-full', `Board's full: ${g.dueToday} due today, time for about ${Math.floor(g.canCutToday)}`);
  }

  // a ringing phone goes on top of the rest: it's the one thing that won't wait
  for (const d of g.distractions) {
    if (d.kind === 'phone') add(true, `phone-${d.id}`, d.order ? "Phone's ringing (new order)" : "Phone's ringing", 'phone');
    else if (d.kind === 'bank') add(true, `bank-${d.id}`, "Phone's ringing (the bank)", 'phone');
  }
  if (g.fire) {
    // tapping it goes to the nearest extinguisher (on a hook, or wherever one was put down: the view handles that), then the exhaust
    const ext = HOOKS.filter(h => onHook(g, w, h.hook)).map(h => h.id);
    const down = Object.keys(w.extAt ?? {}).length > 0;
    add(true, 'fire', w.carrying === 'extinguisher' || (!ext.length && !down) ? 'Put out the exhaust fire' : 'Put out the exhaust fire (grab the extinguisher)',
      w.carrying === 'extinguisher' || (!ext.length && !down) ? 'exhaust' : ext.length ? ext : 'exhaust');
  }
  if (g.machineDown) add(true, 'down', 'Machine is cooked for today', 'machine');
  // the fault: wherever its next part happens (the extractor, the bit rack, the skip…), not just the machine
  if (g.fault) add(true, `fault-${g.fault.def.id}`, `Sort out the ${g.fault.def.name.toLowerCase()}`, faultTarget(g, w) ?? 'machine');
  for (const d of g.distractions) {
    if (d.kind === 'courier') add(true, `courier-${d.id}`, 'Sign for the delivery', 'rollerDoor');
    else if (d.kind === 'friend' && d.ask) add(true, `mate-${d.id}`, `${g.mateName(d)} wants a word`); // they come to you
  }
  if (w.bed === 'done') add(true, 'unload', 'Unload the machine', 'machine');
  if (w.bed === 'scrap' && !g.fault) add(true, 'scrap', 'Clear the scrap off the bed', 'machine');
  if (w.bed === 'placed') add(true, 'clamp', `Clamp the sheet (${w.clamps ?? 0}/${CONFIG.chore.clamp.clamps})`, 'machine');
  // the chores (CONFIG.chore): boards off the bed, the offcuts, the compressor
  if (g.bedPile > 0) add(g.bedFull, 'unload', g.bedFull ? `Bed's full: carry the boards off (${g.bedPile})` : `Carry the boards off the bed (${g.bedPile})`, 'machine');
  if (g.offcutPile > 0) add(true, 'offcut-pile', `Offcuts all over the floor (${g.offcutPile} load${g.offcutPile > 1 ? 's' : ''} to the skip)`, 'offcutBin');
  if (g.compressorDue) add(true, 'drain', 'The compressor hiss has dropped: drain it', 'compressor');
  if (w.bed === 'clamped' && g.machine === 'idle') add(true, 'start', 'Start the cut', 'machine');
  if (w.sheetAt && w.carrying === null) add(false, 'floor-sheet', 'Pick the sheet back up (it\'s on the floor)');
  switch (w.carrying) {
    case 'sheet': add(true, 'carry-sheet', 'Load the sheet', 'machine'); break;
    case 'cut': add(true, 'carry-cut', 'Stack the cut sheet', 'finishedPallet'); break;
    case 'scrap': add(true, 'carry-scrap', 'Bin the scrap', 'offcutBin'); break;
    case 'bag': if (!g.fault) add(true, 'carry-bag', 'Old bag to the skip', 'skip'); break; // mid-fix, the fault's line leads there
    case 'offcuts': add(true, 'carry-offcuts', 'Offcuts to the skip', 'skip'); break;
    case 'debris': add(true, 'carry-debris', 'Slats to the skip', 'skip'); break;
    case 'bit': if (fixStep(g.fault)?.needs !== 'bit') add(false, 'carry-bit', 'Put the bit back on the rack', 'bitRack'); break;
    case 'newBag': if (fixStep(g.fault)?.needs !== 'newBag') add(false, 'carry-newbag', 'Put the new bag back', 'bags'); break;
    case 'extinguisher': if (!g.fire) {
      const empty: ObjectId[] = HOOKS.filter(h => hookThere(g, h.hook) && !onHook(g, w, h.hook)).map(h => h.id);
      add(false, 'carry-ext', 'Hang the extinguisher back up (or put it down anywhere)', empty);
    } break;
  }

  const low = CONFIG.ui.swapHintBelow;
  if (g.wear.bit < low) add(false, 'bit', 'Swap the bit', 'bitRack');
  if (g.wear.filter < low) add(false, 'bag', 'Change the extractor bag', 'extractor');
  if (g.wear.spoilboard < low) add(false, 'spoilboard', 'New spoilboard', 'machine');
  if (w.oldBagWaiting) add(false, 'oldbag', 'Old bag out of the extractor', 'extractor');
  if (!g.offcutPile && g.offcutBin >= offcutsBagAt(g)) add(g.offcutBin >= 1, 'offcuts', g.offcutBin >= 1 ? 'Offcut bin is full: empty it' : 'Empty the offcut bin', 'offcutBin');
  // a pickup: the stack off the finished pallet, out through the roller door to the ute
  if (w.utePresent && w.carrying === 'stack') add(true, 'pickup', `Take the stack out to the ute (${g.sheetsHere})`, 'rollerDoor');
  else if (w.utePresent) add(true, 'pickup', `Ute's here for a pickup (${g.sheetsHere})`, 'finishedPallet');
  if (g.palletFull) add(true, 'palletfull', "Finished pallet's full: the bed can't be cleared till someone picks up", 'finishedPallet');
  // a visiting mate giving you a hand, or waiting on the beer you said you'd grab them
  if (w.mateHelp) add(false, 'matehelp', `${w.mateHelp.who}: ${w.mateHelp.word} (${w.mateHelp.n} of ${w.mateHelp.of})`);
  if (w.mateBeerFor) add(true, 'matebeer', g.heldCan ? `Give ${w.mateBeerFor} the beer` : `Grab ${w.mateBeerFor} a beer from the fridge`, 'fridge');
  // who's coming, and when (you texted them as the sheet came off; some text back running late)
  for (const p of g.pickups.filter(x => x.status === 'waiting')) {
    const who = w.pickupNames?.[p.id] ?? p.order;
    add(false, `pickup-${p.id}`, p.slipped ? `${who}: "running late, after lunch ok?" Now ~${pickupTime(g, p.dueAt)}` : `Texted ${who}, picking up ~${pickupTime(g, p.dueAt)}`, 'finishedPallet');
  }
  const tourGrab = tourActive(w) && !w.tour!.visited.includes('plyPallet');
  // what's next, named, whenever the bed's free: there's always something to start, a pickup or not
  const nextJob = g.nextUp();
  if (!tourGrab && w.bed === 'empty' && w.carrying === null && nextJob && !g.machineDown) add(!!w.utePresent, 'next', `Grab the next sheet: ${nextJob.name}`, 'plyPallet');
  // work on the board with no ply for it, and nothing for it on order
  const short = g.starvedTypes.filter(t => !g.deliveries.some(d => d.lines.some(l => l.type === t)));
  if (short.length) add(!g.nextUp(), 'orderply', `Order ply (out of ${short.map(t => g.stockWord(t)).join(', ')})`, 'desk'); // on the computer

  // (milestones are on Kerr's screen: progress, not a to-do)

  // last order call handled, board clear, nothing to do till 5
  if (g.canKnockOffEarly()) add(false, 'knock-early', `Knock off early (${g.formatTime()})`, 'rollerDoor');

  // favour ledger with the neighbours (one line each)
  if (CONFIG.neighbours.enabled) {
    const front = (id: NeighbourId) => `neighbour${id[0].toUpperCase()}${id.slice(1)}` as ObjectId;
    if (g.mickComplaintUntil) add(true, 'mick-dust', `Mick wants the extractor bag emptied by ${g.formatTime(g.mickComplaintUntil)}`, 'extractor');
    const owed = salOwed(g);
    if (owed.sheets) add(owed.due !== null && owed.due <= g.dayIndex, 'sal-debt', `You owe Sal ${owed.sheets} sheets or $${owed.cash} (by day ${owed.due})`, front('sal'));
    if (g.lentExtinguisherTo === 'sal') add(!!g.fire, 'sal-ext', `Sal has the wall extinguisher (back ${g.formatTime(Math.max(g.minute, g.extBackAt))})`, front('sal'));
    for (const id of ['sal', 'mick', 'priya'] as NeighbourId[]) {
      if (g.dayIndex >= CONFIG.neighbours.fromDay[id]) add(false, `nb-${id}`, favourText(g, id), front(id));
    }
    for (const d of g.distractions) {
      if (d.neighbour) add(true, `nbphone-${d.id}`, `${d.title}: ${d.line}`, 'phone');
    }
  }

  // voicemails sit under the main list: they'll wait, but not forever
  const callbacks: TodoItem[] = g.callbacks.map(c => ({
    key: `callback-${c.id}`, text: `Call back ${c.customer} (${Math.max(0, c.expiresMinute - g.minute)}m)`, targets: ['phone'], urgent: false,
  }));
  return [...now, ...later, ...callbacks];
}
