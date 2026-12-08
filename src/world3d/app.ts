// The walkable shed in Three.js. Drives the existing Game (src/sim) through its public methods —
// this file only decides where you are, what you see, and turns taps into Game calls.
// Portrait, one thumb: hold and drag on the lower half for the stick, tap a thing to walk to it and
// use it, hold on the exhaust unit (or its label) to spray. WASD + E on desktop.
import { pickupTime } from '../world/todo.js';
import type { FortuneKind } from '../world/leaseWeeks.js';
import * as THREE from 'three';
import { CONFIG } from '../config.js';
import type { Game } from '../sim/Game.js';
import { Hints } from '../ui/hints.js';
import { GesturePad } from '../ui/gesture.js';
import { Hud } from '../ui/hud.js';
import { track } from '../analytics.js';
import { actionsFor, inspectorActions, inspectorStatus, statusFor, uiHooks, uteActions, visitorActions, visitorStatus, type Action } from '../world/interactables.js';
import { CallCard } from '../ui/callCard.js';
import { NeighbourCard } from '../ui/neighbourCard.js';
import { faultTarget } from '../world/fixes.js';
import { COLS, MACHINE_SPOT, OBJECTS, ROLLER_TILES, ROWS, START_TILE, T, ZONES, objectById, solidCells, zoneAt, type ObjectId } from '../world/layout.js';
import { findPath, smooth, type P } from '../world/pathfind.js';
import { writeSave, clearSave, parseSave, saveText } from '../world/save.js';
import { absMinute, extPlace, HOOKS, hookThere, logEvent, onHook, startNewDay, type Hook, type WorldState } from '../world/state.js';
import { TOUR, todoItems, tourActive } from '../world/todo.js';
import { WORLD } from '../world/worldConfig.js';
import { boxAt, buildWorld, toonRamp, type BuiltWorld, type ObjectView } from './build.js';
import { dropSpot, moveAndSlide, type Box } from './collide.js';
import { Effects } from './effects.js';
import { Particles } from './particles.js';
import { ShedLighting } from './lighting.js';
import { Outline } from './outline.js';
import { VisitorWalker } from './visitor.js';
import { InspectorWalker } from './inspector.js';
import { PlayerView } from './player.js';
import { CutPathView } from './cutPath.js';
import { Reveal } from './reveal.js';
import { bedScale } from './piece.js';
import { JobCard } from '../ui/jobCard.js';
import { designById, designForJob, type Design } from '../designs/index.js';
import type { DayPeople, MadeEntry } from '../ui/summary.js';
import { friendById } from '../people/friends.js';
import type { FriendId } from '../people/dialogue/types.js';
import type { Job } from '../sim/types.js';
import { KnockOff } from './knockoff.js';
import { Tracing } from './tracing.js';
import { PeopleDay } from './peopleDay.js';
import { MateVisit } from './mateVisit.js';
import { Figure } from './figures.js';
import { friendLook, NAMED } from './looks.js';
import { Gratitude } from './gratitude.js';
import { BAG_SPOT, canOnBed } from '../world/cans.js';
import { LayoutEditor } from './layoutEditor.js';
import { DennisView } from './dennisView.js';
import { StoryView } from './storyView.js';
import { RobotArmView } from './robotArm.js';
import { Cafe } from './cafe.js';
import { dayHeading, dealWeek, fillRun, fireWobble, leaseDay, leaseLength, leaseOver, newLease, outcome, owedAfter, projectedCash, rentClockText, recordDay, rememberLease, runFacts } from '../world/lease.js';
import { LEASE_LINES } from '../people/lines/lease.js';
import { KerrView } from '../ui/kerr.js';
import { TitleScreen } from '../ui/title.js';
import { showSettings } from '../ui/settingsCard.js';
import { SETTINGS } from '../settings.js';
import { BUILD_TAG } from '../ui/clipboard.js';
import { holdSeconds } from '../ui/talk.js';
import { pruneSnapped, snapAll } from './pixelSnap.js';
import { Input } from '../input/input.js';
import { PadNav } from '../input/padNav.js';
import { rumble } from '../input/pad.js';
import { say, setPromptInput } from '../input/prompts.js';
import { kerrScreen } from '../world/kerr.js';
import { showLetter } from '../ui/letterCard.js';
import { recordDaily } from '../world/daily.js';
import { startOver } from '../world/save.js';
import type { Reckoning } from './knockoff.js';
import { DEFAULT_PLAN, applyPlan, clonePlan, effectsOf, fullPlan, measure, STATION_IDS, type Plan } from '../world/layoutPlan.js';
import { Sfx } from './sfx.js';
import type { DayFacts } from '../people/night.js';
import { people } from '../people/state.js';
import { PEOPLE } from '../people/config.js';
import { dennisJessDay } from '../sim/dennis.js';
import { GIFT_PHRASE } from '../people/lines/customers.js';
import { RingSound, ringOn } from './ring.js';
import { describeGpu, TIERS, type GpuInfo, type TierSettings } from './gpu.js';
import { perf } from './perf.js';
import { applyTextures, Sawdust, type SheetLooks } from './detail.js';
import { disposeChildren, disposeMaterial, disposeObject, removeAndDispose } from './dispose.js';
import { hideOverlay, showRendererFailure, showRestarting } from '../ui/failure.js';
import { Trail } from './trail.js';
import { getItem, getJson, isObject, KEYS, removeItem, setItem } from '../storage.js';

const C = WORLD.cell;
const angleDiff = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a));

/**
 * A label on screen. Its size (and its buttons' boxes inside it) is measured once when it's built, so placing it each
 * frame never forces a layout; `x`/`y` are where it was last put (its bottom centre), `shown` whether it's showing.
 */
interface LabelEntry {
  id: string; el: HTMLDivElement; anchor: THREE.Vector3;
  w: number; h: number; btns: { x: number; y: number; w: number; h: number }[];
  x: number; y: number; shown: boolean; css: string;
}

export class World3D {
  readonly renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();       // rebuilt from state if the GPU context is lost and comes back
  readonly camera: THREE.PerspectiveCamera;
  private built!: BuiltWorld;
  private player!: PlayerView;
  private effects!: Effects;
  particles: Particles | null = null;    // mid/high tiers (public for tests)
  lighting: ShedLighting | null = null;
  outline: Outline | null = null;        // high tier: the ink line pass
  private outlineDropped = false;        // the frame-rate guard turned it off; it stays off
  private lastFault: string | null = null;
  private wasCutting = false;
  private spindleAt = new THREE.Vector3();
  private drawSize = new THREE.Vector2();
  private hud: Hud;
  private sun!: THREE.DirectionalLight;
  private tier: TierSettings;
  // the viewport in CSS px: the canvas fills it, the render is 1/3 of it, the HUD lays out in it
  private vw: number = WORLD.view.width;
  private vh: number = WORLD.view.height;
  private coverLeft = 0;           // px on the left covered by the pinned notepad (landscape)
  // renderer health
  private started = false;         // a frame has rendered
  private failed = false;          // the failure card is up; the loop has stopped
  private contextLost = false;
  private pausedBeforeLoss = false;
  private lostTimer = 0;
  private raycaster = new THREE.Raycaster();
  private solid = new Set<number>();

  // movement
  private pos = { x: 0, z: 0 };
  private vel = { x: 0, z: 0 };
  private path: P[] | null = null;
  private pathIdx = 0;
  private goal: P[] = [];
  /** Where we're walking to; `want`: the notepad line tapped, whose action runs on arrival. */
  private pending: { id: ObjectId; act: boolean; highlight: boolean; want?: string } | null = null;
  private stuck = { t: 0, x: 0, z: 0, replans: 0 };
  private keys = new Set<string>();
  /** Keyboard and gamepad, polled once a frame (touch keeps its own handlers); public for tests. */
  input!: Input;
  /** The pad's focus ring over the DOM (cards, menus, prompts); public for tests. */
  padNav!: PadNav;
  /** What's rumbled already (a fire's id, a fault, the ute clip), so each rumbles once. */
  /** The wall extinguisher's lent to a neighbour (last frame). */
  private extLent = false;
  private rumbled: { fire: number; fault: object | null; ute: boolean } = { fire: -1, fault: null, ute: false };
  private ptr: { id: number; x0: number; y0: number; t0: number; stickable: boolean; active: boolean } | null = null;
  private stickVec = { x: 0, y: 0 };
  private labelPressed = false;  // a finger is down on a label: don't move or rebuild them under it
  private labelPressedAt = 0;
  /** Every action done, for tests and debugging: what was tapped and what it said. */
  readonly actionLog: { label: string; said: string; t: number }[] = [];
  // The spray can be held two ways at once (the label and the exhaust mesh); each hold is keyed to its own
  // finger so one lifting never leaks the other's flag. Only the holding finger aims, only its lift lets go.
  private labelHoldId: number | null = null;
  private objectHoldId: number | null = null;
  private get labelHold() { return this.labelHoldId !== null; }
  private get objectHold() { return this.objectHoldId !== null; }
  private get holdId(): number | null { return this.labelHoldId ?? this.objectHoldId; }
  private thumb = { x: 0, y: 0 };       // where the last finger is (logical px): aims the extinguisher
  private sprayHeld = false;             // the trigger was down last frame
  private flareUntil = 0;                // the flames jump while a let-go fire flares back
  private aimEl!: HTMLDivElement;        // the aim mark over your thumb
  private sprayRing!: HTMLDivElement;    // how far through putting it out, round the glow

  // camera
  private camYaw = 0;
  private camLook = new THREE.Vector3();
  private camTarget = new THREE.Vector3(); // scratch for updateCamera (per frame: no allocating)
  private lead = { x: 0, z: 0 };
  private camScale = 1; // pulls back a little outside

  // clock, labels, debug
  private paused = false;
  private acc = 0;
  private last = 0;
  private labelSig = '';
  private labelEls: LabelEntry[] = [];
  private debug = new THREE.Group();
  private debugLabels: { el: HTMLDivElement; at: THREE.Vector3 }[] = [];
  private time = 0;
  private hints = new Hints();
  /** The one-thumb gesture card for hands-on jobs (public for tests); `gestureAt`: the thing it's for (walk away and it closes). */
  gesture!: GesturePad;
  /** The yes/no card for an order call you've picked up (public for tests). */
  /** An order call you've picked up, filling in on the notepad as they describe it. */
  callCard!: CallCard;
  neighbourCard!: NeighbourCard;
  private gestureAt: string | null = null;
  private ring = new RingSound();
  private flashRing!: THREE.Group;
  private flash: { id: ObjectId; t: number } | null = null;
  private trail!: Trail;
  private trailPath: P[] | null = null;   // the walk the trail was laid for (a notepad line)
  private guideFor: ObjectId | null = null; // first day: the tour stop the trail points at
  private guideT = 0;
  private signEls: HTMLDivElement[] = [];
  private spillLevel = 0;
  private shrugsSeen = 0;
  private bubbleT = 0;
  private bubbleText = '';
  // beer: cans put down around the shed, the one we're walking over to, sips seen
  private canMeshes = new Map<number, THREE.Group>();
  /** Extinguishers put down somewhere (not on a hook, not in your hands), and the one you're walking over to pick up. */
  private extMeshes = new Map<Hook, THREE.Group>();
  private pendingExt: Hook | null = null;
  private pendingSheet = false;
  private sheetMesh: THREE.Group | null = null;
  /** The fire whose start has been written in the day log (with where the extinguisher was). */
  private fireLogged = 0;
  private pendingCan: number | null = null;
  private sipsSeen = 0;
  /** The visiting mate's walking (where they go is Game's call). Public for tests. */
  visitor: VisitorWalker;
  /** The council inspector's walking (a rare event). Public for tests. */
  inspector: InspectorWalker;
  private rareSeen: { key: string; at: number } | null = null; // last rare-event phase seen, and when its cue last played
  // designs (src/designs): the toolpath on the bed, the reveal when a sheet comes off, the card when a job lands
  /** The job's real toolpath on the sheet; the router head follows it. Public for tests. */
  cutView!: CutPathView;
  /** The finished-piece reveal (public for tests). */
  reveal!: Reveal;
  /** The new-job card with the customer's sketch (public for tests). */
  jobCard!: JobCard;
  private cutShown = { job: -1, t: 0 }; // how far through the toolpath the head's shown (it only goes forward)
  private skipEl!: HTMLDivElement;
  /** Knock-off beers at 5 (public for tests). */
  knockoff!: KnockOff;
  /** After-hours tracing at the router (public for tests). */
  tracing!: Tracing;
  /** The part-timer, customers at pickup, gifts at the door (public for tests). */
  peopleDay!: PeopleDay;
  /** A visiting mate past "flat out": the yarn, the hand, the beer (src/world3d/mateVisit.ts). */
  mateVisit!: MateVisit;
  /** The time scale (Game.scaleFor): when you last moved, and until when a snap back to 1x holds the event's pointer and sound. */
  private lastMovedAt = 0;
  private snapHoldUntil = 0;
  /** A new game's first morning: the cafe intro to start once the scene's built, and what comes after it (the letter). */
  private introPending = false;
  private afterIntro: (() => void) | null = null;
  /** Kerr, on the office computer (the clock stops while it's up). */
  kerr!: KerrView;
  /** What people have left in the shed: gifts, keepsakes, the morning's cans (public for tests). */
  gratitude!: Gratitude;
  /** The cafe before work (public for tests). */
  cafe!: Cafe;
  /** Dennis the accountant, in the shed (public for tests). */
  dennisView!: DennisView;
  storyView!: StoryView;
  robotArm!: RobotArmView;
  /** Layout mode (public for tests). */
  layoutEditor!: LayoutEditor;
  /** The day the "move anything round?" offer last went up. */
  private layoutOffered = -1;
  get plan(): Plan { return fullPlan(this.w.layout); }
  /** The plan, the same object until it changes (views compare by reference). */
  private planCache: { src: unknown; plan: Plan } = { src: null, plan: DEFAULT_PLAN };
  private get planNow(): Plan { if (this.planCache.src !== this.w.layout) this.planCache = { src: this.w.layout, plan: this.plan }; return this.planCache.plan; }
  /** A morning can (or the refund bag) we're walking over to. */
  private pendingMorning: { can: number } | { bag: true } | null = null;
  readonly sfx = new Sfx();
  private hemi!: THREE.HemisphereLight;

  /** `gpu`: what the device can do (gpu.ts); it picks the render tier. Throws if WebGL can't start at all. */
  constructor(private container: HTMLElement, private g: Game, public w: WorldState, resumePaused: boolean, readonly gpu: GpuInfo, readonly mode: 'lease' | 'daily' = 'lease', title: { summary: string | null } | null = null) {
    this.tier = TIERS[gpu.tier];
    this.renderer = new THREE.WebGLRenderer({ antialias: this.tier.antialias, powerPreference: this.tier.powerPreference });
    this.renderer.setPixelRatio(1);
    this.vw = window.innerWidth; this.vh = window.innerHeight;
    // the tier's resolution (or ?res=), as a multiple of the original 1/3; frames are timed against the tier's target
    this.resMult = gpu.resOverride ?? this.tier.resMult;
    perf.tier = gpu.tier; perf.targetMs = this.tier.targetMs;
    this.renderer.setSize(Math.round(this.vw * this.renderScale), Math.round(this.vh * this.renderScale), false);
    this.renderer.shadowMap.enabled = this.tier.shadows;
    this.renderer.shadowMap.type = this.tier.shadowType;
    // a shader that won't compile is a dead view, not just a console message
    this.renderer.debug.onShaderError = (gl, program) => this.fail(`shader program failed to link: ${gl.getProgramInfoLog(program) || 'no log'}`);
    const canvas = this.renderer.domElement;
    Object.assign(canvas.style, { position: 'fixed', left: '0', top: '0', width: '100dvw', height: '100dvh', imageRendering: 'pixelated', touchAction: 'none' });
    container.appendChild(canvas);
    canvas.addEventListener('webglcontextlost', e => this.onContextLost(e));
    canvas.addEventListener('webglcontextrestored', () => this.onContextRestored());

    this.camera = new THREE.PerspectiveCamera(WORLD.fov, this.vw / this.vh, 0.1, 120);
    // the factory as you've laid it out (saved), measured: Game times its walks by it; the world walks them itself
    applyPlan(this.plan);
    this.g.layout = effectsOf(measure(this.plan));
    this.g.worldWalks = true;
    this.g.servesWalkIns = true; // walk-ins wait at the roller door for your answer
    this.g.servesPickups = true; // a customer's ute waits at the roller door for you to carry the stack out
    this.solid = solidCells(); // solid objects and the big clutter
    this.visitor = new VisitorWalker(this.walkable);
    this.inspector = new InspectorWalker(this.walkable);
    this.buildScene();

    this.pos = { x: w.px, z: w.py };
    // a save from an older layout can leave you inside a wall: put you back somewhere sensible
    if (!this.walkable(Math.floor(this.pos.x / C), Math.floor(this.pos.z / C))) {
      const spot = w.tour ? START_TILE : MACHINE_SPOT;
      this.pos = { x: (spot.x + 0.5) * C, z: (spot.y + 0.5) * C };
    }
    this.camLook.set(this.pos.x, 0.6, this.pos.z);
    this.paused = resumePaused;

    this.hud = new Hud(canvas, {
      goTo: (targets, key) => {
        this.hints.mark('notepad');
        this.hints.mark('drag'); // a walk's a walk: the notepad got you there
        if (key === 'knock-early' && this.g.knockOffEarly()) { this.save(); return; }
        // a fire with the extinguisher not in your hands: go to the nearest one, wherever it is (a hook or the floor)
        if (key === 'fire' && this.w.carrying !== 'extinguisher') { const e = this.nearestExt(); if (e?.down) { this.walkToPoint(e.x, e.z); this.pendingExt = e.h; return; } }
        this.goToNearest(targets, key);
      },
      putCanDown: () => this.hudPutDown(),
      toggleMute: () => { this.ring.setMuted(!this.ring.muted); return this.ring.muted; },
      togglePause: () => this.setPaused(!this.paused),
      settings: () => this.openSettings(),
      restartDay: () => this.restartDay(),
      quit: () => this.quitToTitle(),
      layout: () => this.enterLayout(),
      resetLayout: () => this.commitLayout(clonePlan(DEFAULT_PLAN), 0),
    });
    // a tap puts a bubble away (the mate's answer buttons stay till you choose)
    const tapAway = (el: HTMLElement, f: () => void) => { el.style.pointerEvents = 'auto'; el.style.cursor = 'pointer'; el.addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); f(); }); };
    tapAway(this.hud.bubble, () => { this.bubbleT = 0; });
    tapAway(this.hud.mateBubble, () => { this.mateBubbleAway = this.hud.mateBubble.textContent; });
    this.gesture = new GesturePad(this.hud.labels.parentElement!);
    this.callCard = new CallCard(this.hud.labels.parentElement!);
    this.neighbourCard = new NeighbourCard(this.hud.labels.parentElement!);
    uiHooks.neighbourCard = () => this.neighbourCard.sync(this.g, i => { this.g.neighbourPick(i); this.save(); });
    // answered: the call is a job card (who, the sketch, the details as they tell you, due bottom-right), then Accept /
    // Decline inside it. The job card stays quiet when those sheets land (the call already showed them).
    uiHooks.orderCard = (d, offer, take, decline) => {
      const g = this.g, j = offer.jobs[0], n = offer.jobs.length, t = CONFIG.jobs.types.find(x => x.id === j.type) ?? CONFIG.jobs.types[0]; // offers are generated from types, but don't crash the call card on a stale one
      const total = offer.jobs.reduce((s, x) => s + x.price, 0), lo = Math.min(...offer.jobs.map(x => x.price)), hi = Math.max(...offer.jobs.map(x => x.price));
      this.callCard.show(d.id, {
        who: `${d.customer ?? 'A customer'}${d.big ? ' · the big job' : ''}`, job: j, rush: offer.kind === 'rush', due: g.dueLabel(j),
        lines: [`${t.name}: ${n} × ${t.material}`, `${lo === hi ? `$${lo}` : `$${lo}–${hi}`} each, $${total} all up`],
      }, WORLD.callLineMs, !!decline.highlight, () => { this.jobCard.quiet(); this.runAction(take); }, () => this.runAction(decline));
    };
    this.jobCard = new JobCard(this.hud.labels.parentElement!);
    if (resumePaused) this.jobCard.prime(g); // a resumed game: those jobs arrived last session
    this.skipEl = document.createElement('div'); this.skipEl.className = 'revealskip'; this.skipEl.textContent = say('skip');
    Object.assign(this.skipEl.style, { position: 'absolute', left: '50%', bottom: 'calc(110px + max(env(safe-area-inset-bottom, 0px), var(--tvy, 0px)))', transform: 'translateX(-50%)',
      padding: '4px 12px', borderRadius: '14px', background: 'rgba(20,17,15,.6)', color: '#efe6d8', font: 'calc(max(14px, var(--fmin, 0px)) * var(--s, 1)) sans-serif', pointerEvents: 'none', display: 'none', zIndex: '6' });
    this.hud.labels.parentElement!.appendChild(this.skipEl);
    this.makeKnockOff();
    // the Lease: its letter on the first day (the rent's on the notepad from now on)
    if (mode === 'lease') {
      this.w.lease ??= newLease(g);
      const l = this.w.lease;
      if (!l.letterRead && leaseDay(l, g) === 1) {
        const f = { ...runFacts(l, g, people(this.w)), landlord: LEASE_LINES.landlord };
        const letter = [...LEASE_LINES.letter];
        if (l.carried) letter.splice(2, 0, LEASE_LINES.letterCarried);
        const show = () => showLetter(this.hud.labels.parentElement!, `From ${LEASE_LINES.landlord}`, letter.map(x => fillRun(x, { ...f, carried: `$${(l.carried ?? 0).toLocaleString('en-AU')}` })), () => { l.letterRead = true; this.save(); });
        // a new game's first morning starts at the cafe across the road (?intro=0 skips it): the letter's on the bench when you get in
        const w = this.w, introDue = g.dayIndex === 1 && !!w.tour && !w.tour.cutStarted && !w.tour.visited.length && !w.introDone
          && new URLSearchParams(location.search).get('intro') !== '0';
        if (introDue) { this.introPending = true; this.afterIntro = show; } else show();
      }
    }
    this.aimEl = document.createElement('div'); this.aimEl.className = 'aim';
    this.sprayRing = document.createElement('div'); this.sprayRing.className = 'sprayring';
    this.hud.labels.append(this.aimEl, this.sprayRing);
    this.hud.setPaused(this.paused);
    this.hud.setMuted(this.ring.muted);
    if (gpu.tier === 'low' || gpu.tier === 'bare') this.hud.setTagNote(`${gpu.tier === 'bare' ? 'safe, no shadows' : 'safe'} (${gpu.why})`);
    else if (gpu.resOverride !== null) this.hud.setTagNote(`res ×${gpu.resOverride}`);
    this.buildDebugLabels();
    uiHooks.orderPly = () => this.hud.showPlyOrder(this.g, (t, n) => { if (this.g.orderPly(t, n)) { this.player.hop(); this.save(); } });
    this.kerr = new KerrView(this.hud.labels.parentElement!);
    uiHooks.kerr = () => this.kerr.open(kerrScreen(this.g, this.w), { orderPly: () => uiHooks.orderPly(), close: () => {} });
    this.buildSigns();
    this.input = new Input();
    // a pad going away mid-game pauses it (pick it up again, or carry on by touch)
    // prompts and hints follow the input in use (touch, keyboard or pad)
    this.input.onKind(k => { setPromptInput(k, this.input.family); this.labelSig = ''; this.skipEl.textContent = say('skip'); });
    this.input.onDisconnect = () => { if (!this.title && this.g.phase === 'day' && !this.paused) { this.setPaused(true); this.hud.toastNow('Controller disconnected: paused'); } };
    this.padNav = new PadNav(this.input, {
      canvas,
      inWorld: () => !this.title && !this.paused && this.g.phase === 'day' && !this.knockoff.inScene && !this.cafe.active && !this.layoutEditor.active
        && !this.tracing.active && !this.reveal.active && !this.hud.summaryShowing && !this.kerr.showing,
      tapToAdvance: () => this.knockoff.inScene || this.cafe.active || this.reveal.active,
      advance: () => {
        if (this.reveal.active) { this.reveal.skip(); this.skipEl.style.display = 'none'; return; }
        // a tap anywhere hurries the line along (the speech bubbles listen on the window)
        this.padNav.tapAt(document.body, innerWidth / 2, innerHeight / 2);
      },
      canvasScene: () => this.layoutEditor.active || this.tracing.drawing || this.knockoff.lsg.playing,
      playerScreen: () => { const p = this.project(new THREE.Vector3(this.pos.x, 1.2, this.pos.z)); return p.behind ? null : p; },
      pause: () => { if (!this.title) this.setPaused(!this.paused); },
      showLog: () => this.hud.showLog(),
      notepad: open => { if (open) this.hud.open(); else this.hud.close(); },
      carry: () => {
        if (this.w.carrying === 'extinguisher' || this.w.carrying === 'sheet' || this.g.heldCan) { this.hudPutDown(); return true; }
        // what's at hand to pick up (or put back): the label that says so
        const b = Array.from(this.hud.labels.querySelectorAll<HTMLButtonElement>('button')).find(x => /^(Pick up|Grab|Put)/.test(x.textContent ?? ''));
        if (!b) return false;
        const r = b.getBoundingClientRect();
        this.padNav.tapAt(b, r.left + r.width / 2, r.top + r.height / 2);
        return true;
      },
      back: () => { if (this.reveal.active) { this.reveal.skip(); this.skipEl.style.display = 'none'; return true; } return false; },
    }, this.hud.labels.parentElement!);

    this.fit();
    window.addEventListener('resize', () => this.fit());
    document.fonts?.addEventListener?.('loadingdone', () => { this.labelSizesStale = true; this.mateBubbleSize.key = ''; });
    window.visualViewport?.addEventListener('resize', () => this.fit());
    screen.orientation?.addEventListener?.('change', () => this.fit());
    this.bindInput(canvas);
    document.addEventListener('visibilitychange', () => { if (document.hidden) { this.setPaused(true); this.save(); } });
    window.addEventListener('pagehide', () => this.save());
    (window as unknown as { kirScene: World3D }).kirScene = this;
    if (title) this.showTitle(title.summary); else this.snapFirstMorning();
    requestAnimationFrame(t => this.frame(t));
  }

  // ---------- the title screen ----------

  /** The landing screen, over a slow shot of the shed from the street. The clock's stopped and nothing is saved until you choose. */
  private title: TitleScreen | null = null;
  /** Reloading onto a save we've just put back (Restart day) or wiped: the page's own last save (pagehide) mustn't undo it. */
  private leaving = false;
  private titleT = 0;

  private showTitle(summary: string | null) {
    this.paused = true; this.acc = 0;
    this.hud.setPaused(false);        // (no pause card: the title is the pause)
    this.hud.setHudVisible(false);
    this.coverCards(true);
    this.title = new TitleScreen(this.hud.labels.parentElement!, {
      summary, version: BUILD_TAG,
      onContinue: () => this.leaveTitle(),
      onNew: () => this.newGameFromTitle(summary !== null),
      onSettings: () => this.openSettings(),
    });
  }

  /** The day-one letter (and any other card up at load) waits behind the title, and is there again when you carry on. */
  private coverCards(on: boolean) {
    this.hud.labels.parentElement!.querySelectorAll<HTMLElement>('.lettercard, .jobcard, .callcard').forEach(e => { e.style.visibility = on ? 'hidden' : ''; });
  }

  /** On to the game: the save as you left it (clock running), or a new game's first morning. */
  private leaveTitle() {
    this.title?.remove(); this.title = null;
    this.coverCards(false);
    this.hud.setHudVisible(true);
    this.snapFirstMorning();
    this.setPaused(false);
  }

  private newGameFromTitle(hadSave: boolean) {
    if (!hadSave) { this.leaveTitle(); return; }   // (the new game's already built: this one has no save to lose)
    setItem(KEYS.boot, 'new', 'session'); // (blocked: the title shows again: pick New game)
    clearSave();
    this.leaving = true;
    location.reload();
  }

  /** The settings card, from the title or the pause card. Graphics apply on a reload (to the title: Continue picks up the save). */
  openSettings() {
    showSettings(this.hud.labels.parentElement!, {
      close: () => {},
      graphicsChanged: () => { this.save(); setItem(KEYS.boot, 'resume', 'session'); location.reload(); },
      resetSave: () => { clearSave(); removeItem(KEYS.daystart); this.leaving = true; location.reload(); },
    });
  }

  /** The title's shot: from the street, a slow sweep along the front of the shed (reduce motion: held still). */
  private applyTitleCamera(dt: number) {
    if (!this.title) return;
    const S = WORLD.titleShot;
    if (!SETTINGS.reduceMotion) this.titleT += dt;
    const sw = Math.sin(this.titleT * 2 * Math.PI / S.sweepSeconds) * S.sweepMetres;
    this.camera.position.set(S.from.x, S.from.y, S.from.z + sw);
    this.camera.lookAt(S.look.x, S.look.y, S.look.z + sw * 0.6);
  }

  /**
   * Fill the viewport, any shape. The render is always 1/3 of it, upscaled with chunky pixels. Portrait keeps
   * the vertical field of view; landscape locks the horizontal one instead, so the shed doesn't shrink.
   */
  private fit() {
    const aw = Math.max(1, window.innerWidth), ah = Math.max(1, window.innerHeight);
    this.vw = aw; this.vh = ah;
    const rw = Math.round(aw * this.renderScale), rh = Math.round(ah * this.renderScale);
    this.renderer.setSize(rw, rh, false);
    this.outline?.setSize(rw, rh);
    perf.size = `${rw}×${rh}`; perf.resMult = this.resMult;
    const aspect = aw / ah;
    this.camera.aspect = aspect;
    this.camera.fov = aspect <= 1 ? WORLD.fov
      : THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(WORLD.landscapeHFov) / 2) / aspect));
    this.camera.updateProjectionMatrix();
    this.hud?.layout(aw, ah);
    this.coverLeft = -1; // re-apply the view offset next frame
    this.labelSizesStale = true; // the type scales with the screen
  }

  /** In landscape the notepad sits pinned on the left: centre the view on the part of the screen that's left. */
  private updateViewOffset() {
    const cover = this.hud.coverLeft;
    if (cover === this.coverLeft) return;
    this.coverLeft = cover;
    if (cover > 0) this.camera.setViewOffset(this.vw, this.vh, -cover / 2, 0, this.vw, this.vh);
    else this.camera.clearViewOffset();
  }

  // ---------- input ----------

  /**
   * A card that wants the finger is up (a gesture card like the signature pad, the order card, the notepad, a HUD modal):
   * the world's input layer (the stick and tap-to-walk) ignores every touch until it's gone. Public for tests.
   */
  get uiBlocking(): boolean {
    return this.gesture?.active != null || !!this.callCard?.showing || !!this.hud?.modalOpen;
  }

  /** Drop a stick or tap in progress (a card opened under it). */
  private dropPointer() {
    if (!this.ptr) return;
    this.ptr = null;
    this.stickVec = { x: 0, y: 0 };
    this.hud.hideStick();
  }

  private bindInput(canvas: HTMLCanvasElement) {
    // (a pad's press is a synthetic pointer: there's nothing to capture, and it's routed here anyway)
    const capture = (e: PointerEvent) => { try { canvas.setPointerCapture(e.pointerId); } catch { /* not a real pointer */ } };
    canvas.addEventListener('pointerdown', e => {
      if (this.uiBlocking) { this.dropPointer(); return; } // the card has the finger, not the world
      this.ring.unlock(); // audio may only start after a gesture
      this.sfx.unlock();
      if (this.reveal.active) { this.reveal.skip(); this.skipEl.style.display = 'none'; e.preventDefault(); return; } // a tap skips the reveal, and only that
      if (this.layoutEditor.active) { capture(e); this.layoutEditor.pointer('down', e); return; } // shoving things round
      if (this.tracing.active) { capture(e); this.tracing.pointer('down', e); return; } // after-hours: your finger's the pencil
      if (this.knockoff.inScene || this.cafe.active) return; // the bubbles take the taps
      if (this.paused || this.g.phase !== 'day') return;
      capture(e);
      const L = this.hud.toLogical(e.clientX, e.clientY);
      const hit = this.pick(L.x, L.y);
      if ((hit === 'exhaust' || hit === 'duct') && this.canSpray()) { this.objectHoldId = e.pointerId; return; }
      // the first finger down is the stick (or the tap): a second one doesn't take it over or tap
      if (this.ptr) return;
      // a drag anywhere is the stick; a quick tap uses whatever's under it
      this.ptr = { id: e.pointerId, x0: L.x, y0: L.y, t0: performance.now(), stickable: true, active: false };
    });
    canvas.addEventListener('pointermove', e => {
      if (this.layoutEditor.active) { this.layoutEditor.pointer('move', e); return; }
      if (this.tracing.active) { this.tracing.pointer('move', e); return; }
      if (this.uiBlocking) { this.dropPointer(); return; }
      const p = this.ptr;
      if (!p || p.id !== e.pointerId) return;
      const L = this.hud.toLogical(e.clientX, e.clientY);
      const dx = L.x - p.x0, dy = L.y - p.y0, d = Math.hypot(dx, dy);
      if (p.stickable && !p.active && d > WORLD.stickDeadzone) { p.active = true; this.stopWalking(); this.hints.mark('drag'); }
      if (p.active) {
        const k = Math.min(1, d / WORLD.stickRadius);
        this.stickVec = d > 0 ? { x: dx / d * k, y: dy / d * k } : { x: 0, y: 0 };
        const r = Math.min(d, WORLD.stickRadius);
        this.hud.showStick(p.x0, p.y0, d > 0 ? dx / d * r : 0, d > 0 ? dy / d * r : 0);
      }
    });
    const up = (e: PointerEvent) => {
      if (this.layoutEditor.active) this.layoutEditor.pointer('up', e);
      if (this.tracing.active) this.tracing.pointer('up', e);
      if (this.objectHoldId === e.pointerId) this.objectHoldId = null;
      if (this.uiBlocking) { this.dropPointer(); return; } // no tap-to-walk through a card
      const p = this.ptr;
      if (!p || p.id !== e.pointerId) return;
      const L = this.hud.toLogical(e.clientX, e.clientY);
      // a lift is a tap; a cancel (the system took the touch: a swipe from the edge, a call coming in) is not
      if (e.type === 'pointerup' && !p.active && performance.now() - p.t0 < WORLD.tapMaxMs && Math.hypot(L.x - p.x0, L.y - p.y0) < WORLD.tapMaxMove) this.tap(L.x, L.y);
      this.ptr = null;
      this.stickVec = { x: 0, y: 0 };
      this.hud.hideStick();
    };
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
    // the stick's finger is gone without an up (the browser took it back): drop it, so the next touch is a fresh one
    canvas.addEventListener('lostpointercapture', e => { if (this.ptr?.id === e.pointerId) this.dropPointer(); });
    // the aim follows the spraying finger only, once one's holding
    const track = (e: PointerEvent) => { if (this.holdId !== null && e.pointerId !== this.holdId) return; this.thumb = this.hud.toLogical(e.clientX, e.clientY); };
    window.addEventListener('pointerdown', track, true);
    window.addEventListener('pointermove', track, true);
    const release = (e: PointerEvent) => {
      // each hold lets go only on its own finger's lift; another finger lifting doesn't stop the spray
      if (this.labelHoldId === e.pointerId) this.labelHoldId = null;
      if (this.objectHoldId === e.pointerId) this.objectHoldId = null;
      if (this.holdId === null && this.labelPressed) { this.labelPressed = false; this.labelSig = ''; } // rebuild now the finger's off
    };
    window.addEventListener('pointerup', release);
    window.addEventListener('pointercancel', release);
    window.addEventListener('keydown', e => {
      this.ring.unlock();
      const k = e.key.toLowerCase();
      if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) this.hints.mark('drag');
      if (k === '`') { this.debug.visible = !this.debug.visible; this.debugLabels.forEach(d => { d.el.style.display = this.debug.visible ? 'block' : 'none'; }); }
      if (k === ' ' && !this.title) { this.setPaused(!this.paused); e.preventDefault(); } // not behind the title: its clock's stopped for real
      this.keys.add(k);
    });
    window.addEventListener('keyup', e => this.keys.delete(e.key.toLowerCase()));
    // focus gone (Alt-Tab, another window): the keyups will never come, so let go of everything held
    window.addEventListener('blur', () => { this.keys.clear(); });
  }

  private ndc(lx: number, ly: number) { return new THREE.Vector2(lx / this.vw * 2 - 1, -(ly / this.vh * 2 - 1)); }

  /** A can on the floor under a logical-px point (they're small: a generous invisible hit box each). */
  private pickCan(lx: number, ly: number): number | null {
    this.raycaster.setFromCamera(this.ndc(lx, ly), this.camera);
    const hit = this.raycaster.intersectObjects([...this.canMeshes.values()], true)[0];
    let o: THREE.Object3D | null = hit?.object ?? null;
    while (o && o.userData.canId === undefined) o = o.parent;
    return o ? (o.userData.canId as number) : null;
  }

  private pick(lx: number, ly: number): ObjectId | null {
    this.raycaster.setFromCamera(this.ndc(lx, ly), this.camera);
    // every visible object along the ray, nearest hit first
    const hits: { id: ObjectId; dist: number }[] = [];
    for (const h of this.raycaster.intersectObjects(this.built.pickables, true)) {
      let o: THREE.Object3D | null = h.object, visible = true;
      for (let p: THREE.Object3D | null = o; p; p = p.parent) if (!p.visible) visible = false;
      if (!visible) continue;
      while (o && !o.userData.objectId) o = o.parent;
      if (o && !hits.some(x => x.id === o!.userData.objectId)) hits.push({ id: o.userData.objectId as ObjectId, dist: h.distance });
    }
    if (!hits.length) return null;
    // small things next to big ones (the extinguisher by the roller door): prefer the smallest one close behind the first hit
    const area = (id: ObjectId) => { const r = objectById(id).rect; return r.w * r.h; };
    return hits.filter(x => x.dist - hits[0].dist < 1.5).sort((a, b) => area(a.id) - area(b.id))[0].id;
  }

  private tap(lx: number, ly: number) {
    // tapping gets you about too: "Drag anywhere to walk" is learnt either way (left unmarked, it held back every hint
    // after it, the fault and gesture ones included, for anyone who only ever tapped)
    this.hints.mark('drag');
    this.raycaster.setFromCamera(this.ndc(lx, ly), this.camera);
    const morning = this.gratitude.hit(this.raycaster);
    if (morning) {
      const at = 'bag' in morning ? BAG_SPOT : people(this.w).cans.find(c => c.id === morning.can);
      if (at) { this.player.hop(); this.walkToPoint(at.x, at.z); this.pendingMorning = morning; return; }
    }
    const ext = this.pickExt(lx, ly);
    if (ext !== null) {
      const spot = this.w.extAt![ext]!;
      this.player.hop();
      this.walkToPoint(spot.x, spot.z);
      this.pendingExt = ext;
      return;
    }
    if (this.pickSheet(lx, ly) && this.w.sheetAt) {
      this.player.hop();
      this.walkToPoint(this.w.sheetAt.x, this.w.sheetAt.z);
      this.pendingSheet = true;
      return;
    }
    const can = this.pickCan(lx, ly);
    if (can !== null) {
      const spot = this.w.canSpots![can];
      this.player.hop();
      this.walkToPoint(spot.x, spot.z);
      this.pendingCan = can;
      return;
    }
    const id = this.pick(lx, ly);
    if (id) { this.player.hop(); this.goTo(id, true); return; }
    this.raycaster.setFromCamera(this.ndc(lx, ly), this.camera);
    const hit = new THREE.Vector3();
    if (this.raycaster.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), hit)) this.walkToPoint(hit.x, hit.z);
  }

  // ---------- frame ----------

  /** Internal render resolution as a multiple of WORLD.renderScale: the tier's, or ?res=; stepped down if frames are slow. */
  private resMult = 1;
  /** Sheet materials by job type, when the tier has textures. */
  private looks: SheetLooks | null = null;
  /** Sawdust building up round the router and extractor (decals tier). Public for tests. */
  sawdust: Sawdust | null = null;
  private get renderScale() { return WORLD.renderScale * this.resMult; }
  private lastFrameAt = 0;
  private slowChecks = 0;

  /**
   * Hold the tier's frame rate: every couple of seconds look at the median frame time; slow twice running and the
   * resolution steps down (never below the original 1/3, never when ?res= is set). Logged for "Copy details".
   */
  private holdFrameRate(now: number) {
    if (this.lastFrameAt) perf.add(now - this.lastFrameAt);
    this.lastFrameAt = now;
    if (this.gpu.resOverride !== null || this.paused || document.hidden) return;
    const r = perf.recent;
    if (r.frames < 120) return;
    if (r.median > this.tier.targetMs * 1.2) {
      if (++this.slowChecks < 2) { perf.reset(); return; }
      const next = Math.max(1, Math.round(this.resMult * 0.8 * 100) / 100);
      if (next < this.resMult) {
        perf.stepDowns.push(`×${this.resMult.toFixed(2)}→×${next.toFixed(2)} at ${r.median.toFixed(1)} ms`);
        console.info(`[Keep It Running] frames at ${r.median.toFixed(1)} ms (target ${this.tier.targetMs.toFixed(1)}): resolution ×${this.resMult} → ×${next}`);
        this.resMult = next;
        this.fit();
      } else if (this.outline) {
        // already at the base resolution and still slow: the ink line's the next thing to go
        perf.stepDowns.push(`outline off at ${r.median.toFixed(1)} ms`);
        console.info(`[Keep It Running] frames at ${r.median.toFixed(1)} ms at base resolution: outline off`);
        this.outline.dispose();
        this.outline = null;
        this.outlineDropped = true;
      }
    }
    this.slowChecks = 0;
    perf.reset();
  }

  /**
   * Tests only: with `manualFrames` on, the view stops stepping itself and `stepFrames` drives it, a fixed `dt` of game
   * time a frame, so a test waits a number of frames, not a number of real seconds (slow frames under a loaded run
   * can't change what happens).
   */
  manualFrames = false;
  stepFrames(n: number, dt = 0.05) {
    // every frame exactly `dt`, the first one included (step() takes 16 ms when `last` is 0, as after the last call)
    let t = performance.now();
    this.last = t;
    for (let i = 0; i < n; i++) {
      this.skipDraw = i < n - 1; // draw the last one only
      t += dt * 1000;
      this.step(t);
    }
    this.skipDraw = false;
    this.last = 0; // the next real frame starts afresh (16 ms), not from this made-up clock
  }
  private skipDraw = false;

  private frame(now: number) {
    if (this.failed) {
      // the failure card is up: the view's stopped, but a pad can still press its buttons (Copy details, Reload)
      if (this.input && this.padNav) { this.input.poll(1 / 60); this.padNav.update(1 / 60); requestAnimationFrame(t => this.frame(t)); }
      return;
    }
    requestAnimationFrame(t => this.frame(t));
    if (this.manualFrames) { this.last = 0; return; }
    this.holdFrameRate(now);
    if (this.contextLost) { this.last = now; return; } // clock stopped until the view's back
    try {
      this.step(now);
    } catch (e) {
      // the first frame failing means the view never started; later, log it and keep the game going
      if (!this.started) this.fail(e);
      else console.error('[Keep It Running] frame error', e);
      return;
    }
    if (!this.started) {
      this.started = true;
      if (this.renderer.getContext().isContextLost()) this.fail('the WebGL context was lost during the first frame');
      else console.info(`[Keep It Running] 3D view running · tier ${this.gpu.tier} (${this.gpu.why}) · ${this.gpu.renderer}`);
    }
  }

  private step(now: number) {
    const dtMs = this.last ? now - this.last : 16;
    this.last = now;
    const dt = Math.max(0, Math.min(0.05, dtMs / 1000));
    this.time += dt;
    const g = this.g, w = this.w;
    // keyboard and pad, then the focus ring over whatever's on screen
    this.input.poll(dt);
    this.padNav.update(dt);
    this.rumbleFor(g);

    // end of day / week screens
    if (g.phase === 'daySummary' || g.phase === 'weekSummary') {
      if (!this.hud.summaryShowing) this.showSummary();
    }
    if (w.dayIndex !== g.dayIndex && g.phase === 'day') {
      startNewDay(w, g);
      this.snapDay(); this.hud.setRestartable(this.mode !== 'daily');
      this.pos = { x: w.px, z: w.py }; this.vel = { x: 0, z: 0 }; this.stopWalking();
      this.save();
    }
    // 5pm: no overtime any more — a mate at the roller door, and a choice: a beer, or home
    if (g.phase === 'endOfDayPrompt') this.knockoff.atFive();

    this.updateSpray();
    // first day: the clock waits at 7:00 while you walk round, until the first cut starts
    g.signing = this.gesture.drawing; // the driver waits while the pen's moving
    g.fireHold = tourActive(w); // no fire until the walk-round's done and the first cut's on
    // the time scale, from the state: 0 behind a full screen, 1x while anything's on, fast when nothing is
    const moving = !!this.path || Math.hypot(this.vel.x, this.vel.z) > 0.05;
    if (moving) this.lastMovedAt = this.time;
    const was = g.timeScale;
    g.timeScale = g.scaleFor({
      held: this.cafe.active || this.kerr.showing || this.hud.summaryShowing || this.layoutEditor.active,
      moving, stillMs: (this.time - this.lastMovedAt) * 1000,
      pending: todoItems(g, w).some(i => i.urgent || i.key === 'next'),
    });
    if (was > 1 && g.timeScale === 1 && !moving) this.snapHoldUntil = this.time + CONFIG.clock.snapHoldMs / 1000; // something came up
    if (g.phase === 'day' && !this.paused && !tourActive(w) && !this.layoutEditor.active && !this.cafe.holdsClock && !this.kerr.showing) {
      this.acc += Math.min(dtMs, CONFIG.clock.realMsPerGameMinute * 5) * g.timeScale;
      let ticked = false;
      while (this.acc >= CONFIG.clock.realMsPerGameMinute && g.phase === 'day') {
        this.acc -= CONFIG.clock.realMsPerGameMinute;
        g.tick();
        ticked = true;
        // fast, and something's just happened: back to 1x this minute (and hold its pointer and sound a moment)
        if (g.timeScale > 1 && g.happening) { g.timeScale = 1; this.acc = 0; this.snapHoldUntil = this.time + CONFIG.clock.snapHoldMs / 1000; break; }
      }
      if (ticked) { this.syncWorld(); this.save(); }
    }
    this.syncWorld();
    const before = { x: this.pos.x, z: this.pos.z };
    this.move(dt);
    // metres walked today (the summary shows it: a bad layout is legible)
    const stepped = Math.hypot(this.pos.x - before.x, this.pos.z - before.z);
    if (stepped < 1 && g.phase === 'day') this.w.walkedToday = (this.w.walkedToday ?? 0) + stepped;
    this.updateVisitor(dt);
    this.updateRare(dt);
    this.updateTour();
    this.updateTrail(dt);
    this.updateViewOffset();
    this.updateCamera(dt);
    // the knock-off shot takes the camera, then the bed for an after-hours trace, then a reveal; then the bubbles are
    // placed by where it really is
    this.knockoff.applyCamera(this.camera, this.camLook, dt);
    this.tracing.applyCamera(this.camera, dt);
    this.layoutEditor.applyCamera(this.camera, dt);
    this.cafe.applyCamera(this.camera, dt);
    this.applyTitleCamera(dt);
    if (this.reveal.active && !this.reveal.update(this.paused ? 0 : dt, this.camera, this.camLook)) this.skipEl.style.display = 'none';
    this.camera.updateMatrixWorld();
    this.knockoff.update(dt, this.paused);
    this.tracing.update(this.paused ? 0 : dt);
    this.peopleDay.update(dt, this.paused || this.knockoff.inScene || this.layoutEditor.active);
    this.mateVisit.update(dt, this.paused || this.knockoff.inScene || this.layoutEditor.active);
    this.layoutEditor.update();
    this.dennisView.update(this.paused || this.knockoff.inScene ? 0 : dt);
    this.storyView.update(this.paused || this.knockoff.inScene ? 0 : dt);
    this.robotArm.update(this.paused || this.knockoff.inScene ? 0 : dt);
    this.offerLayout();
    if (this.introPending && this.cafe && !this.title) {
      this.introPending = false;
      const seen = getItem(KEYS.introSeen) === '1';
      this.cafe.intro(seen);
    }
    this.cafe.offer();
    this.cafe.update(dt, this.paused);
    // the Lease's week-3 wobble, set off on its day; a dealt week, on its first morning
    const lease = this.w.lease;
    if (lease && g.phase === 'day') {
      const pickLine = (k: FortuneKind) => LEASE_LINES.weeks[k][g.dayIndex % LEASE_LINES.weeks[k].length];
      const k = dealWeek(lease, g, pickLine);
      if (k) { logEvent(this.w, pickLine(k)); this.save(); }
    }
    if (lease && g.phase === 'day' && fireWobble(lease, g, people(this.w))) {
      const f = { ...runFacts(lease, g, people(this.w)), landlord: LEASE_LINES.landlord };
      logEvent(this.w, fillRun(LEASE_LINES.wobbles[lease.wobble.kind][g.dayIndex % LEASE_LINES.wobbles[lease.wobble.kind].length], f));
      this.save();
    }
    this.gratitude.update(people(this.w), this.g.dayIndex, this.planNow);
    // the wall extinguisher next door: off its bracket while Sal has it, back on it when he returns it
    const lent = this.g.lentExtinguisherTo !== null;
    if (lent !== this.extLent) {
      this.extLent = lent;
      if (lent) w.hooks.wall = false;
      else if (!w.hooks.wall && !w.extAt?.wall && !(w.carrying === 'extinguisher' && w.extinguisherFrom === 'wall')) w.hooks.wall = true;
      this.save();
    }
    // a neighbour on the phone or over the fence: their card (drawn only when what it says changes)
    this.neighbourCard.sync(this.g, i => { this.g.neighbourPick(i); this.save(); });
    this.updateVisuals(dt);
    // a gesture card closes if you walk off from what it's for, or the day stops
    if (this.gesture.active && (this.paused || this.g.phase !== 'day'
      || (this.gestureAt && OBJECTS.some(o => o.id === this.gestureAt) && !this.inRange(this.gestureAt as ObjectId)))) { this.gesture.close(); this.gestureAt = null; }
    // the call goes if they ring off (or the day's over); walk away from the phone and you've hung up (a decline)
    if (this.callCard.showing && (this.paused || this.g.phase !== 'day' || !this.g.distractions.some(d => d.id === this.callCard.callId))) this.callCard.close();
    else if (this.callCard.showing && !this.inRange('phone')) this.callCard.hangUp();
    this.updateLabels();
    this.keepCardsOffPrompts();
    this.updatePointers();
    this.updateSigns(dt);
    this.updateBubble(dt);
    this.updateMateBubble();
    this.updateRing();
    // (new jobs show once you're in the shed, and never over a prompt: a card that would cover one waits)
    this.jobCard.update(g, g.phase === 'day' && !this.paused && !this.hud.summaryShowing && !this.reveal.active && !this.cafe?.active && !this.jobCardOverPrompt && !this.hud.isOpen); // (nor over the open notepad)
    if (!this.hud.summaryShowing) {
      this.hud.update(g, todoItems(g, w), w.done, this.padHead(), g.timeScale > 1);
      // the first fault: follow the pointer to where it is (cleared on getting there); the first gesture card (cleared doing one)
      if (g.fault && this.inRange(faultTarget(g, w) ?? 'machine')) this.hints.mark('fault');
      const hint = this.hints.current ?? (this.gesture.active ? this.hints.when('gesture') : g.fault ? this.hints.when('fault') : null);
      this.hud.showHint(g.phase === 'day' && !this.paused && !this.hud.isOpen ? hint : null);
    }
    if (this.skipDraw) return;
    // people on whole render pixels for this frame (and back after: nothing else sees the rounding)
    const unsnap = snapAll(this.scene, this.camera, this.renderer);
    if (this.outline) this.outline.render(this.renderer, this.scene, this.camera);
    else this.renderer.render(this.scene, this.camera);
    unsnap();
  }

  // ---------- renderer health ----------

  /** Everything in the 3D scene, built from the shed's data and the current state. Run again after a lost context. */
  private buildScene() {
    this.built = buildWorld(this.scene, this.tier.pointLights);
    this.dressNpcs();
    this.outline?.dispose(); this.outline = null;
    if (this.tier.detail.outline && !this.outlineDropped) {
      const size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
      this.outline = new Outline(size.x, size.y);
    }
    // the tier's extra detail, on top of the plain world (the low tier gets none of it)
    this.looks = this.tier.detail.textures ? applyTextures(this.built, this.built.grid) : null;
    this.sawdust = this.tier.detail.decals ? new Sawdust(this.scene) : null;

    // light from the upper left, soft warm fill
    const hemi = this.hemi = new THREE.HemisphereLight(0xfff1dc, 0x7a6a52, 1.4);
    this.scene.add(hemi);
    this.sun = new THREE.DirectionalLight(0xfff0d8, 2.6);
    this.sun.castShadow = this.tier.shadows;
    this.sun.shadow.mapSize.set(this.tier.shadowMapSize, this.tier.shadowMapSize);
    const sc = this.sun.shadow.camera;
    sc.left = -14; sc.right = 14; sc.top = 14; sc.bottom = -14; sc.near = 1; sc.far = 50;
    this.sun.shadow.bias = -0.0015;
    this.scene.add(this.sun, this.sun.target);
    const lit = this.tier.detail.lighting, door = this.built.objects.get('rollerDoor')!.def.rect;
    this.lighting = lit ? new ShedLighting(this.scene, lit, { x: door.x * WORLD.cell, z0: door.y * WORLD.cell, z1: (door.y + door.h) * WORLD.cell }, hemi, this.sun) : null;

    this.player = new PlayerView(this.scene);
    this.player.yaw = Math.atan2(-this.w.fx, -this.w.fy);
    const ex = this.built.objects.get('exhaust')!;
    this.effects = new Effects(this.scene, new THREE.Vector3(ex.centre.x, ex.def.height + 0.15, ex.centre.z), this.tier.pointLights);
    const lvl = this.tier.detail.particles;
    this.particles = lvl ? new Particles(this.scene, new THREE.Vector3(ex.centre.x, ex.def.height + 0.15, ex.centre.z), lvl) : null;
    this.lastFault = this.g.fault?.def.id ?? null; this.wasCutting = this.g.machine === 'cutting';
    // the job's toolpath on the sheet, and the reveal: no extra light or particles on the tiers without them (low, ?safe)
    const sheet = this.built.objects.get('machine')!.parts.sheet as THREE.Mesh;
    const sp = (sheet.geometry as THREE.BoxGeometry).parameters;
    this.cutView = new CutPathView(sheet, sp.width, sp.depth, sp.height / 2);
    this.cutShown = { job: -1, t: 0 };
    this.reveal?.dispose();
    this.reveal = new Reveal(this.scene, { rich: this.tier.detail.textures, light: this.tier.pointLights, particles: this.tier.detail.particles > 0 });
    this.buildDebug();
    this.buildFlashRing();
    this.trail = new Trail(this.scene);
    this.gratitude = new Gratitude(this.scene, this.tier.detail.textures);
    this.trailPath = null; this.guideFor = null;
    this.canMeshes.clear(); this.extMeshes.clear(); this.sheetMesh = null; // (the old ones went with the old scene)
    this.labelSig = '';
  }

  /** Give up on the 3D view: save, stop the loop, and put the details where they can be copied. */
  private fail(error: unknown) {
    if (this.failed) return;
    this.failed = true;
    try { this.save(); } catch { /* the save is best-effort here */ }
    const msg = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
    showRendererFailure(describeGpu(this.gpu, msg), this.started ? 'The 3D view stopped on this device' : undefined);
  }

  private onContextLost(e: Event) {
    e.preventDefault(); // ask for it back
    if (!this.started) { this.fail('the WebGL context was lost while starting (the GPU process may have crashed)'); return; }
    if (this.contextLost || this.failed) return;
    this.contextLost = true;
    this.pausedBeforeLoss = this.paused;
    this.setPaused(true); // saves
    showRestarting();
    console.warn('[Keep It Running] WebGL context lost; waiting for it to come back');
    this.lostTimer = window.setTimeout(() => {
      if (this.contextLost) { this.contextLost = false; this.fail("the WebGL context was lost and didn't come back within 10 s"); }
    }, 10000);
  }

  /** The GPU's back: three re-creates its own GL state; we rebuild the scene from state and carry on. */
  private onContextRestored() {
    if (!this.contextLost || this.failed) return;
    window.clearTimeout(this.lostTimer);
    try {
      this.scene = new THREE.Scene();
      this.buildScene();
      this.makeKnockOff();
      pruneSnapped(this.scene); // the lost scene's figures would otherwise stay registered (and reachable) forever
    } catch (e) { this.contextLost = false; this.fail(e); return; }
    this.contextLost = false;
    this.last = 0;
    hideOverlay();
    this.setPaused(this.pausedBeforeLoss);
    console.info('[Keep It Running] WebGL context restored; scene rebuilt');
  }

  private lastTracked = '';

  /** The summary's being loaded (its chunk is lazy): don't start it again every frame meanwhile (each would re-render it,
   * swapping its buttons under a press). */
  private summaryPending = false;
  private showSummary() {
    if (this.summaryPending) return;
    this.summaryPending = true;
    void this.showSummaryAsync().finally(() => { this.summaryPending = false; });
  }

  private async showSummaryAsync() {
    this.save();
    const gt = this.g, key = `${gt.dayIndex}-${gt.phase}`;
    if (key !== this.lastTracked) { // the summary can re-render (purchases, resume); count each day/week once per page load
      this.lastTracked = key;
      const d = gt.today;
      const margin = d.revenue > 0 ? Math.round(((d.revenue - d.costs) / d.revenue) * 100) : 0;
      track(gt.phase === 'weekSummary' ? 'week_complete' : 'day_complete', { day: d.day, day_index: gt.dayIndex, cash: Math.round(gt.cash), revenue: Math.round(d.revenue), margin_pct: margin, in_debt: gt.cash < 0 });
    }
    this.hud.hidePlyOrder();
    this.hud.setHudVisible(false);
    const g = this.g;
    const done = () => { this.save(); this.hud.hideSummary(); this.hud.setHudVisible(true); };
    const l = this.w.lease;
    if (l && gt.phase === 'daySummary') recordDay(l, g);
    const { renderDaySummary, renderWeekSummary } = await import('../ui/summary.js');
    const weekend = l && !leaseOver(l, g) && leaseDay(l, g) < leaseLength()
      ? (next: () => void) => { void import('../ui/weekend.js').then(({ renderWeekend }) => renderWeekend(this.hud.showSummary(), {
          week: Math.ceil(leaseDay(l, g) / CONFIG.week.days), pieces: () => people(this.w).keepsakes,
          sell: (k, price) => { const p = people(this.w); p.keepsakes = p.keepsakes.filter(x => x !== k); g.marketSale(price); l.sold.push({ name: k.design.name, price, dayIndex: g.dayIndex }); this.save(); },
          fill: t => fillRun(t, { ...runFacts(l, g, people(this.w)), landlord: LEASE_LINES.landlord }), monday: () => { next(); },
        })); }
      : undefined;
    const week = () => renderWeekSummary(this.hud.showSummary(), g, done, weekend, l ? 'Friday. Payday.' : 'Week closed');
    if (g.phase === 'weekSummary') { week(); return; }
    if (this.mode === 'daily') { const { renderDailyCard } = await import('../ui/dailyCard.js'); renderDailyCard(this.hud.showSummary(), recordDaily(g, this.w)); return; }
    renderDaySummary(this.hud.showSummary(), g, () => { this.save(); if (g.phase === 'weekSummary') week(); else done(); }, () => this.save(), () => this.hints.reset(), this.madeToday(), this.dayPeople());
  }

  /** Today's finished pieces for the summary's gallery: one entry per design, in the order first made, with its "after". */
  madeToday(): MadeEntry[] {
    const out = new Map<string, MadeEntry>();
    for (const m of this.w.made ?? []) {
      const d = designById(m.design);
      if (!d) continue;
      const e = out.get(d.id);
      if (e) e.count++;
      else out.set(d.id, { design: d, count: 1, after: this.reveal.thumbnail(this.renderer, d) });
    }
    return [...out.values()];
  }

  /** Pickups, in the shed: each new one is a text (a line on the notepad: "Texted Sam, picking up ~11:30"), a slip is
   * their reply, and a ute left waiting at the roller door honks. Names come off the job's design, kept in the save. */
  private pickupNews() {
    const g = this.g, w = this.w, names = (w.pickupNames ??= {});
    // the map rides in the save, so names whose pickups Game has already dropped (3 days of done) go too
    for (const id of Object.keys(names)) if (!g.pickups.some(p => p.id === Number(id))) delete names[Number(id)];
    for (const p of g.pickups) {
      if (names[p.id]) continue;
      const j = g.jobs.find(x => x.id === p.jobs[0]);
      names[p.id] = j ? designForJob(j).customer.replace(/[,(].*$/, '').trim() : p.order;
      logEvent(w, `Texted ${names[p.id]}, picking up ~${pickupTime(g, p.dueAt)}`);
    }
    const now = absMinute(g);
    for (const p of g.pickupsHere) {
      const waited = now - (p.hereAt ?? now);
      const last = this.honked.get(p.id);
      if (waited >= CONFIG.pickup.honkAfterMinutes && (last === undefined || now - last >= 10)) {
        this.honked.set(p.id, now); this.sfx.honk(); this.say('🛻 Beep beep!');
        if (this.honked.size > 40) for (const k of this.honked.keys()) { if (this.honked.size <= 40) break; this.honked.delete(k); } // long-gone utes
      }
    }
  }
  private honked = new Map<number, number>(); // pickup → when it last honked (absolute minute): again every ten

  /** The Lease's line in the summary, and on day 20 (once it's been reckoned) the ending card. */
  private leaseSummary(): DayPeople['lease'] {
    const l = this.w.lease, g = this.g;
    if (!l || leaseDay(l, g) > leaseLength()) return undefined;
    const base = { day: leaseDay(l, g), of: leaseLength(), rent: l.rentDue, cash: Math.round(projectedCash(g)) };
    if (!l.ending || base.day !== base.of) return base;
    const p = people(this.w), f = runFacts(l, g, p), L = g.dennis.bets.filter(b => b.status === 'won' || b.status === 'lost');
    return { ...base, ending: {
      short: l.ending === 'short',
      headline: (l.owed ? LEASE_LINES.endings[l.ending].headlineRide : undefined) ?? LEASE_LINES.endings[l.ending].headline,
      lines: [`Rent ${f.rent} · in the bank ${f.cash}.${l.owed ? ` $${l.owed.toLocaleString('en-AU')} rides to the next lease.` : ''}`, `Best day: ${f.best} (${f.bestAmount}). Worst: ${f.worst} (${f.worstAmount}).`,
        `${PEOPLE.partTimer.name}: ${p.fullTime ? 'full time' : 'part time'}. Gifts on the walls: ${f.gifts}. Favourite piece: ${f.piece}.`,
        L.length ? `${CONFIG.dennis.name}: ${f.won} of ${f.total} came good (${f.net}).` : `${CONFIG.dennis.name} never got a yes.`],
      again: () => startOver(g.cash, g.dayIndex),
    } };
  }

  /**
   * Walking today, and the minutes the layout cost against the one it was built with: the shoving at the start of the
   * day, plus each load, stack, pickup and bundle's walk being longer (or shorter) than it was.
   */
  walkingToday(): { metres: number; layoutMinutes: number } {
    const g = this.g, d = g.today, now = measure(this.plan), was = measure(DEFAULT_PLAN), mpm = CONFIG.layout.metresPerMinute;
    const sheets = d.sheetsDone + d.sheetsScrapped;
    const extra = sheets * (2 * (now.load - was.load) + 2 * (now.stack - was.stack) + CONFIG.layout.pickupsPerStack * 2 * (now.pickup - was.pickup))
      + d.trucks * 3 * 2 * (now.delivery - was.delivery);
    return { metres: Math.round(this.w.walkedToday ?? 0), layoutMinutes: Math.round((d.layoutMinutes ?? 0) + extra / mpm) };
  }

  /** The mate's line that's been tapped away (his answer buttons stay). */
  private mateBubbleAway: string | null = null;
  private mateBubbleSize = { key: '', w: 0, h: 0 };
  /** A job card where it shows would cover a prompt (a label's buttons): it waits till they're clear. */
  private jobCardOverPrompt = false;
  /**
   * Never a card over an active prompt. The job card (passive news) waits while it would cover a label's buttons; the
   * call card is the prompt while you're on the phone, so any label it would cover is hidden till you've answered.
   */
  private keepCardsOffPrompts() {
    type R = { left: number; top: number; right: number; bottom: number };
    const over = (a: R, b: R) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
    // the cards are measured only when they (or the screen) change; the labels' boxes come from their cached sizes
    const screen = `${this.vw}|${this.vh}|${this.hud.coverLeft}`;
    const jobKey = `${this.jobCard.layoutKey}|${screen}`;
    if (jobKey !== this.jobCardRect.key) this.jobCardRect = { key: jobKey, r: this.jobCard.rect() };
    const callKey = this.callCard.showing ? `${this.callCard.layoutKey}|${screen}` : '';
    if (callKey !== this.callCardRect.key) this.callCardRect = { key: callKey, r: callKey ? this.callCard.el.getBoundingClientRect() : null };
    const card = this.jobCardRect.r, call = this.callCardRect.r;
    const box = (l: LabelEntry) => ({ left: l.x - l.w / 2, top: l.y - l.h, right: l.x + l.w / 2, bottom: l.y });
    this.jobCardOverPrompt = this.labelEls.some(l => l.shown && l.btns.some(b => {
      const x = l.x - l.w / 2 + b.x, y = l.y - l.h + b.y;
      return over(card, { left: x, top: y, right: x + b.w, bottom: y + b.h });
    }));
    for (const l of this.labelEls) {
      const vis = call && l.shown && over(call, box(l)) ? 'hidden' : '';
      if (l.el.style.visibility !== vis) l.el.style.visibility = vis;
    }
  }
  private jobCardRect: { key: string; r: DOMRect } = { key: '', r: new DOMRect() };
  private callCardRect: { key: string; r: DOMRect | null } = { key: '', r: null };
  /** Labels need measuring again (the screen or the type size changed, a font came in, a button's text changed). */
  private labelSizesStale = false;

  /** Measure every label once, all reads together (one layout), with each one showing so it has a size. */
  private measureLabels(ls: LabelEntry[]) {
    for (const l of ls) { l.el.style.display = 'flex'; l.css = ''; } // (placed again, and hidden again if it was, after)
    for (const l of ls) {
      l.w = l.el.offsetWidth; l.h = l.el.offsetHeight;
      l.btns = [...l.el.querySelectorAll('button')].map(b => ({ x: b.offsetLeft, y: b.offsetTop, w: b.offsetWidth, h: b.offsetHeight }));
    }
  }

  /**
   * Nearby labels never sit on each other: from the bottom of the screen up, a label that overlaps one already placed
   * goes up above it (`WORLD.labelGap` between), or under it when there's no room above. Same inputs, same result, so
   * nothing jitters frame to frame.
   */
  private spreadLabels(ls: LabelEntry[]) {
    const gap = WORLD.labelGap, placed: LabelEntry[] = [];
    const order = ls.map((l, i) => ({ l, i })).sort((a, b) => b.l.y - a.l.y || a.i - b.i).map(o => o.l);
    for (const l of order) {
      const minY = Math.max(l.h + 8, 70), maxY = this.vh - 10;
      for (let tries = 0; tries <= placed.length; tries++) {
        const hit = placed.find(q => Math.abs(l.x - q.x) < (l.w + q.w) / 2 && l.y > q.y - q.h - gap && l.y - l.h - gap < q.y);
        if (!hit) break;
        const up = hit.y - hit.h - gap;
        l.y = up >= minY ? up : Math.min(maxY, hit.y + gap + l.h);
      }
      placed.push(l);
    }
  }

  /** The notepad's rent clock: "rent due in 17 days", "rent due today" (nothing in the daily). */
  rentClock(): string { return rentClockText(this.g, this.w.lease); }

  /** The notepad's header: one day count ("Mon, week 1"), the rent clock, and the bank and the rent on one line under it. */
  padHead(): { title: string; sub: string } {
    const g = this.g, l = this.w.lease;
    const title = [dayHeading(g, l), g.timeScale > 1 ? 'waiting…' : ''].filter(Boolean).join(' · ');
    const bank = `$${Math.round(g.cash).toLocaleString('en-AU')} in the bank`;
    return { title, sub: l ? `${bank} · $${l.rentDue.toLocaleString('en-AU')} rent due day ${leaseLength()}` : bank };
  }

  /**
   * Day 20's cash as the day will end. The reckoning's at 5pm, but endDay (after it) still settles the served walk-ins,
   * the overdraft fee and Dennis's router day: so the ending's worked out on a copy of the game knocked off to the day
   * summary — the cash the summary and the ending card then show (projectedCash: less the week's overheads).
   */
  private cashAtClose(): number {
    const g = this.g;
    if (g.phase !== 'endOfDayPrompt') return projectedCash(g);
    const copy = parseSave(saveText(g, this.w))?.game;
    if (!copy) return projectedCash(g);
    copy.phase = g.phase; // (a save keeps the phase; this is to be sure the copy can knock off)
    copy.knockOff();
    return projectedCash(copy);
  }

  /** Day 20 of the Lease, at 5: the reckoning — everyone who's part of the shed, the outcome read off the save. */
  reckoning(): Reckoning | null {
    const l = this.w.lease, g = this.g;
    if (!l || leaseDay(l, g) !== leaseLength()) return null;
    const p = people(this.w), cash = this.cashAtClose(), ending = outcome(cash, l.rentDue), owed = owedAfter(cash, l.rentDue);
    const f = { ...runFacts(l, g, p), landlord: LEASE_LINES.landlord, owed: `$${owed.toLocaleString('en-AU')}` };
    const E = LEASE_LINES.endings[ending], pick = (xs: string[], k: number) => fillRun(xs[(g.seed + k) % xs.length], f);
    const ride = owed > 0;
    const flying = ending === 'flying';
    // flying: she goes full time on the spot (if she wasn't already), and Dennis turns up with a spreadsheet
    const onTheSpot = flying && !p.fullTime;
    if (onTheSpot) { p.fullTime = true; p.fullTimeDay = g.dayIndex; }
    const who: Reckoning['people'] = ['eggby', 'courtney', 'tim'];
    if (p.fullTime || p.trust > 0) who.push('jess');
    if (flying || g.dennis.bets.some(b => b.status === 'won' || b.status === 'lost' || b.status === 'open')) who.push('dennis');
    const name = (id: string) => (id === 'jess' ? PEOPLE.partTimer.name : id === 'dennis' ? CONFIG.dennis.name : friendById(id as FriendId).name);
    const lines: Reckoning['lines'] = [{ who: 'you', name: 'You', text: pick(ride && E.youRide ? E.youRide : E.you, 0) }];
    const expr = ending === 'short' ? 'misty' : ending === 'scraped' ? 'laughing' : 'animated';
    who.forEach((id, i) => lines.push({ who: id, name: name(id), text: pick(id === 'jess' && onTheSpot ? LEASE_LINES.jessOnTheSpot : E.byPerson[id], i + 1), expr: id === 'jess' && onTheSpot ? 'misty' : expr }));
    lines.push({ who: 'landlord', name: `📄 ${LEASE_LINES.landlord}`, text: pick(ride && E.landlordRide ? E.landlordRide : E.landlord, 9) });
    l.ending = ending; l.owed = owed;
    rememberLease({ n: l.n, seed: l.seed, ending, cash: Math.round(cash), rentDue: l.rentDue, owed, piece: f.piece, jessFullTime: p.fullTime, gifts: p.gifts.length, when: new Date().toISOString().slice(0, 10) });
    this.save();
    return { people: who, lines };
  }

  /** The people side of today's summary: last night (if there was one tonight) and what got cut after hours. */
  dayPeople(): DayPeople {
    const p = people(this.w), dayIndex = this.g.dayIndex, ln = p.lastNight;
    const names = (ids: string[]) => ids.map(id => (id === 'you' ? 'You' : friendById(id as FriendId).name)).join(' and ');
    return {
      lastNight: ln && ln.dayIndex === dayIndex ? { who: `You and ${names(ln.who)}`, beers: ln.beers, quote: ln.quote, quoteBy: ln.quoteBy, dontAsk: !!ln.lsg } : null,
      walking: this.walkingToday(),
      lease: this.leaseSummary(),
      afterHours: p.keepsakes.filter(k => k.dayIndex === dayIndex).map(k => ({
        design: k.design, count: 1, after: this.reveal.thumbnail(this.renderer, k.design),
        tag: `${k.suggestedBy === 'you' ? 'Your idea' : `${names([k.suggestedBy])}'s idea`}, ${k.beers} beer${k.beers === 1 ? '' : 's'} deep${k.accuracy < 0.6 ? ', gloriously wonky' : ''}`,
      })),
    };
  }

  /** A sheet's come off the machine: it goes in today's gallery, and (in the day, unpaused) the reveal plays. */
  private pieceDone(job: Job) {
    const d = designForJob(job), w = this.w;
    (w.made ??= []).push({ job: job.id, design: d.id });
    if (this.paused || this.g.phase !== 'day') return;
    this.startReveal(d);
  }

  /** Play the reveal for `d` off the bed (public so tests can run one). */
  startReveal(d: Design) {
    const sheet = this.built.objects.get('machine')!.parts.sheet as THREE.Mesh;
    const sp = (sheet.geometry as THREE.BoxGeometry).parameters;
    this.reveal.start(d, sheet, sp.height / 2, bedScale(d, sp.width, sp.depth), this.camera);
    this.skipEl.style.display = 'block';
  }

  // ---------- layout ----------

  enterLayout() {
    if (this.layoutEditor.active || this.knockoff.active || this.g.phase !== 'day') return;
    this.stopWalking();
    this.layoutOffered = this.g.dayIndex; // asked and answered
    this.hud.setHudVisible(false);
    this.layoutEditor.enter(this.plan);
  }

  /** A new layout: into the save, the shed rebuilt round it, Game told what it costs. */
  commitLayout(plan: Plan, minutes: number) {
    this.w.layout = clonePlan(plan);
    this.w.layoutDay = this.g.dayIndex;
    applyPlan(plan);
    this.g.layout = effectsOf(measure(plan));
    this.rebuildWorld();
    if (minutes > 0) this.g.layoutShuffle(minutes);
    logEvent(this.w, minutes ? `Moved things round (${minutes} min of shoving)` : 'Moved things round');
    this.save();
  }

  /** The people in the shed are Figures (legs, faces, looks): the council inspector now, and whichever mate's in, when he comes. */
  private dressNpcs() {
    const ins = this.built.inspector;
    ins.clear();
    this.inspectorFig = new Figure(NAMED.inspector, { snap: false }); // (the group's snapped: it's the one that's moved and turned)
    this.inspectorFig.setSeated(false); this.inspectorFig.can.visible = false;
    ins.add(this.inspectorFig.root);
    const board = boxAt(0.22, 0.3, 0.03, 0x8a6a40, 0.22, 0.55, -0.12); board.rotation.x = -0.4; ins.add(board); // the clipboard
    this.built.mate.clear(); this.shedMate = null; this.shedMateId = null;
  }
  private inspectorFig!: Figure;
  private insLast = { x: 0, z: 0 };
  /** The mate who's in, as a Figure in the shed (rebuilt if it's a different mate). */
  private shedMate: Figure | null = null;
  private shedMateId: string | null = null;

  private rebuildWorld() {
    const old = this.scene, oldLooks = this.looks;
    this.scene = new THREE.Scene();
    this.buildScene();
    this.makeKnockOff();
    // the old scene's GPU resources: everything still in it (what moved to the new scene is out of it by now), its
    // sun's shadow map with it, and the sheet looks (some only go on a sheet now and then). Shared ones stay (dispose.ts).
    disposeObject(old);
    if (oldLooks) for (const m of [...Object.values(oldLooks.byType), oldLooks.scrap, oldLooks.plywood]) disposeMaterial(m);
    pruneSnapped(this.scene); // drop the old scene's figure roots from the snap registry, or the whole old graph stays reachable
    this.solid = solidCells();
    this.visitor = new VisitorWalker(this.walkable);
    this.inspector = new InspectorWalker(this.walkable);
    if (!this.walkable(Math.floor(this.pos.x / C), Math.floor(this.pos.z / C))) this.pos = { x: (MACHINE_SPOT.x + 0.5) * C, z: (MACHINE_SPOT.y + 0.5) * C };
    this.labelSig = '';
  }

  /** Start of each day (after the first walk-round): a chip under the clock, "Move anything round?" — tap it for layout mode. */
  private layoutChip: HTMLButtonElement | null = null;
  private offerLayout() {
    const g = this.g, ed = this.layoutEditor;
    const open = g.phase === 'day' && !tourActive(this.w) && !this.paused && !ed.active && !this.cafe?.active && g.minute < CONFIG.clock.startHour * 60 + 30 && !g.current
      && g.dayIndex > 1 && this.layoutOffered !== g.dayIndex;
    if (open && !this.layoutChip) {
      const b = this.layoutChip = document.createElement('button');
      b.className = 'layoutchip'; b.textContent = 'Move anything round?';
      Object.assign(b.style, { position: 'absolute', right: 'calc(10px + max(env(safe-area-inset-right, 0px), var(--tvx, 0px)))', top: 'calc(118px + max(env(safe-area-inset-top, 0px), var(--tvy, 0px)))', zIndex: '5', // (under the prompts)
        font: "calc(max(14px, var(--fmin, 0px)) * var(--s, 1)) 'Courier New', monospace", padding: '6px 10px', background: '#fff1c9', color: '#14110f', border: '2px solid #14110f', borderRadius: '12px', pointerEvents: 'auto' });
      b.addEventListener('pointerdown', e => { e.stopPropagation(); e.preventDefault(); this.enterLayout(); });
      this.hud.labels.parentElement!.appendChild(b);
    } else if (!open && this.layoutChip) { this.layoutChip.remove(); this.layoutChip = null; }
  }

  private makeKnockOff() {
    this.knockoff?.destroy();
    this.knockoff = new KnockOff({
      scene: this.scene, g: this.g, w: this.w, pointLights: this.tier.pointLights, talkParent: this.hud.labels.parentElement!,
      project: v => this.project(v), setHud: v => this.hud.setHudVisible(v), hidePlayer: () => {},
      lights: { hemi: this.hemi, sun: this.sun, lighting: this.lighting }, sfx: this.sfx,
      facts: () => this.dayFacts(),
      cut: (design, by, beers, done) => this.tracing.start(design, by, beers, done),
      knockOff: () => { this.g.knockOff(); },
      save: () => this.save(),
      canvas: this.renderer.domElement, rich: this.tier.detail.particles > 0 && !!this.tier.detail.lighting,
      designs: () => [...new Set((this.w.made ?? []).map(m => m.design))],
      groupNight: () => !!this.w.lease && this.g.day === CONFIG.week.days,
      reckoning: () => this.reckoning(),
    });
    const m = this.built.objects.get('machine')!, sheet = m.parts.sheet as THREE.Mesh;
    const sp = (sheet.geometry as THREE.BoxGeometry).parameters;
    this.tracing?.dispose();
    this.tracing = new Tracing({
      g: this.g, w: this.w, camera: this.camera, canvas: this.renderer.domElement, scene: this.scene, sheet,
      bed: { w: sp.width, d: sp.depth, top: sp.height / 2 }, cutView: this.cutView, reveal: this.reveal, talk: this.knockoff.talk,
      gather: on => this.knockoff.gather(on, m.group), sayAs: (who, text) => this.knockoff.sayAs(who, text), save: () => this.save(),
      thumb: d => this.reveal.thumbnail(this.renderer, d),
    });
    this.layoutEditor?.exit(); this.layoutEditor?.destroy();
    this.layoutEditor = new LayoutEditor({
      scene: this.scene, camera: this.camera, canvas: this.renderer.domElement, parent: this.hud.labels.parentElement!,
      hide: on => { for (const id of STATION_IDS) { const v = this.built.objects.get(id as ObjectId); if (v) v.group.visible = !on; } },
      project: v => this.project(v), commit: (plan, minutes) => this.commitLayout(plan, minutes), free: () => this.g.dayIndex <= 1,
      closed: () => this.hud.setHudVisible(true),
    });
    this.cafe?.dispose();
    this.cafe = new Cafe({ scene: this.scene, g: this.g, w: this.w, parent: this.hud.labels.parentElement!, project: v => this.project(v),
      setHud: on => this.hud.setHudVisible(on), sfx: this.sfx, jessIn: () => this.jessIn,
      arrive: () => { this.pos = { x: 6.5 * C, z: 16.5 * C }; this.vel = { x: 0, z: 0 }; this.stopWalking(); }, save: () => this.save(),
      introDone: () => { const f = this.afterIntro; this.afterIntro = null; f?.(); } });
    this.dennisView?.dispose();
    this.dennisView = new DennisView({ scene: this.scene, g: this.g, w: this.w, parent: this.hud.labels.parentElement!, project: v => this.project(v), save: () => this.save() });
    uiHooks.dennis = () => this.dennisView.pitch();
    uiHooks.ledger = () => this.dennisView.showLedger();
    this.robotArm?.dispose();
    this.robotArm = new RobotArmView(this.scene, this.g);
    this.storyView?.dispose();
    this.storyView = new StoryView({ scene: this.scene, g: this.g, w: this.w, parent: this.hud.labels.parentElement!, project: v => this.project(v), save: () => this.save() });
    uiHooks.story = id => this.storyView.play(id);
    this.mateVisit?.dispose();
    this.mateVisit = new MateVisit({
      g: this.g, w: this.w, parent: this.hud.labels.parentElement!, walker: this.visitor, save: () => this.save(),
      mateAt: () => this.project(this.built.mate.position.clone().setY(2.0)), youAt: () => this.project(new THREE.Vector3(this.pos.x, 2.0, this.pos.z)),
    });
    uiHooks.mateChat = id => this.mateVisit.startChat(id);
    uiHooks.mateHelp = id => this.mateVisit.startHelp(id);
    uiHooks.mateBeer = id => this.mateVisit.waitForBeer(id);
    uiHooks.mateAfterTwo = id => this.mateVisit.afterTwo(id);
    uiHooks.mateGive = id => this.mateVisit.give(id);
    this.peopleDay?.dispose();
    this.peopleDay = new PeopleDay({
      scene: this.scene, g: this.g, w: this.w, parent: this.hud.labels.parentElement!, walkable: this.walkable,
      project: v => this.project(v), player: () => this.pos, sfx: this.sfx, thumb: d => this.reveal.thumbnail(this.renderer, d),
      ute: () => (this.built.vehicles.ute.visible ? this.built.vehicles.ute.position : null), save: () => this.save(), plan: () => this.planNow,
    });
  }

  /** What happened today, for the knock-off chat. */
  dayFacts(): DayFacts {
    const g = this.g, w = this.w, p = people(w), d = g.today;
    const made = (w.made ?? []).map(m => designById(m.design)).filter((x): x is Design => !!x);
    const gift = [...p.gifts].reverse().find(x => x.dayIndex === g.dayIndex);
    return {
      sheets: d.sheetsDone, late: d.sheetsLate, scrapped: d.sheetsScrapped, fires: d.firesSpot,
      designs: made.map(x => x.name), customers: made.map(x => x.customer.replace(/[,(].*$/, '').trim()),
      gift: gift ? { phrase: GIFT_PHRASE[gift.kind], from: gift.from } : null,
      jess: PEOPLE.partTimer.name, jessIn: this.jessIn, fullTimeToday: p.fullTimeDay === g.dayIndex,
      keepsake: p.keepsakes.length ? p.keepsakes[p.keepsakes.length - 1].design.name.toLowerCase() : null,
      quiet: g.fortuneNow?.walkIns === 0,
    };
  }

  /** Is the part-timer in today? (Her days at first; every day once she's full time.) */
  get jessIn() {
    const p = people(this.w);
    return p.fullTime || (PEOPLE.partTimer.days as readonly number[]).includes(this.g.day) || dennisJessDay(this.g);
  }


  /** Keep the physical shed in step with what the economy just did. */
  private syncWorld() {
    const g = this.g, w = this.w;
    // the robot arm (CONFIG.robotArm): it waits while you've a sheet in your hands or anything's on the bed, and when
    // it's let go of the sheet and clamped it, the job is on the bed like any other
    g.armHold = w.bed !== 'empty' || w.carrying === 'sheet' || !!w.sheetAt || canOnBed(w.people);
    if (g.current?.status === 'cutting' && w.bed === 'empty' && !g.armLoading && g.machine !== 'loading') {
      w.bed = 'running'; w.bedJobId = g.current.id; w.clamps = CONFIG.chore.clamp.clamps;
      if (w.tour && !w.tour.cutStarted) { w.tour.cutStarted = true; this.save(); }
    }
    if (w.bed === 'running') {
      const job = g.jobs.find(j => j.id === w.bedJobId);
      if (!job) w.bed = 'scrap';
      else if (job.status === 'done') { this.pieceDone(job); w.bed = CONFIG.chores ? 'empty' : 'done'; w.clamps = 0; } // its boards join the pile at the bed's end
      else if (job.status === 'scrapped' && !g.fault) w.bed = 'scrap';
    }
    if (w.watchingSwap && g.replacing?.key !== w.watchingSwap) {
      if (w.watchingSwap === 'filter') w.oldBagWaiting = true;
      w.watchingSwap = null;
    }
    // the walk back with the extinguisher is a real walk now, not Game's timer
    if (g.fireResponse?.step === 'returning') g.fireResponse = null;
    const t = absMinute(g);
    if (w.toiletUntil !== null && t >= w.toiletUntil) w.toiletUntil = null;
    if (w.rollerUpUntil !== null && t >= w.rollerUpUntil && !this.onRollerTiles()) w.rollerUpUntil = null;
    // the customer's ute is out the front only when it's actually there (Game.pickups); you text them as a sheet's done
    w.utePresent = g.pickupsHere.length > 0;
    this.pickupNews();
    // stock news from the economy goes on the notepad: "4 sheets of formply left", "Out of MDF."
    const today = g.log.filter(l => l.dayIndex === g.dayIndex);
    for (const l of today.slice(w.newsSeen ?? 0)) {
      if (/^(\d+ sheets? of .+ left|Out of .+|Fumbled: .+|.+ grabbed a beer from the fridge|Finished the beer)\.$/.test(l.text)) {
        logEvent(w, l.text.replace(/\. Again\.$/, ' — again').replace(/\.$/, ''));
      }
      if (l.text.startsWith('Fumbled: ')) this.player.stumble();
      if (l.text.startsWith('Yuck')) this.say('Yuck. Warm.');
    }
    w.newsSeen = today.length;
    // the roller door stays up while you're carrying ply in from the truck
    if (g.truckOnApron?.stage === 'unloading') w.rollerUpUntil = Math.max(w.rollerUpUntil ?? 0, t + 2);
    // …and while you carry a pickup out to the ute
    // (it goes up on its own when you've the stack in your arms and a ute's waiting: no separate step)
    if (w.carrying === 'stack' && w.utePresent) w.rollerUpUntil = Math.max(w.rollerUpUntil ?? 0, t + 2);
    if ((w.shrugs ?? 0) !== this.shrugsSeen) { this.shrugsSeen = w.shrugs ?? 0; this.player.shrug(); this.say('None left'); }
    if (g.sips !== this.sipsSeen) { this.sipsSeen = g.sips; this.player.sip(); }
    if (w.tour && !w.tour.cutStarted && w.bed === 'running') { w.tour.cutStarted = true; this.save(); } // the day proper starts now
  }

  /** First-day tour: each stop ticks off when you get there. */
  private updateTour() {
    const w = this.w;
    if (!tourActive(w) || this.paused) return;
    for (const t of TOUR) {
      if (w.tour!.visited.includes(t.id) || !this.inRange(t.id)) continue;
      w.tour!.visited.push(t.id);
      logEvent(w, `✓ ${t.text}`);
      this.save();
    }
  }

  private canSpray() { return this.w.carrying === 'extinguisher' && !!this.g.fire && this.inRange('exhaust') && !this.paused && this.g.phase === 'day'; }

  /** The glow at the top of the exhaust unit, on screen (logical px). */
  sprayTarget() {
    const ex = this.built.objects.get('exhaust')!;
    const p = this.project(new THREE.Vector3(ex.centre.x, ex.def.height + 0.3, ex.centre.z));
    return { x: p.x, y: p.y, above: WORLD.sprayAimAbove * this.hud.unit, radius: WORLD.sprayAimRadius * this.hud.unit };
  }

  /**
   * Game puts a fire out only while its fire response is at the duct and spraying is held. With a thumb: hold the
   * label (or the unit) and drag so the aim mark above your thumb sits on the glow; it only counts while it's on.
   * Let go before it's out and it flares back up (Game.sprayLetGo). Desktop E sprays straight at it.
   */
  private updateSpray() {
    const g = this.g;
    const can = this.canSpray();
    const thumbDown = (this.labelHold || this.objectHold) && can;
    const want = can && (thumbDown || this.keys.has('e'));
    const t = this.sprayTarget();
    const aim = { x: this.thumb.x, y: this.thumb.y - t.above };
    const onTarget = thumbDown ? Math.hypot(aim.x - t.x, aim.y - t.y) <= t.radius : want;
    if (want) {
      if (g.fireResponse?.step !== 'atDuct') g.fireResponse = { step: 'atDuct', remaining: 0 };
      if (g.spraying !== onTarget) g.setSpraying(onTarget);
    } else {
      if (this.sprayHeld && g.fire && g.sprayLetGo()) { this.flareUntil = this.time + WORLD.sprayFlareSeconds; logEvent(this.w, 'Let go too soon: it flared back up'); }
      if (g.fireResponse?.step === 'atDuct') g.fireResponse = null;
      if (g.spraying) g.setSpraying(false);
    }
    this.sprayHeld = want && !!g.fire;
    // the aim mark, and a ring round the glow filling as it goes out
    this.aimEl.style.display = thumbDown ? 'block' : 'none';
    this.aimEl.classList.toggle('on', onTarget);
    if (thumbDown) { this.aimEl.style.left = `${aim.x}px`; this.aimEl.style.top = `${aim.y}px`; }
    const f = g.fire;
    this.sprayRing.style.display = can && f ? 'block' : 'none';
    if (can && f) {
      this.sprayRing.style.left = `${t.x}px`; this.sprayRing.style.top = `${t.y}px`;
      this.sprayRing.style.width = this.sprayRing.style.height = `${t.radius * 2}px`;
      this.sprayRing.style.setProperty('--p', String(Math.min(1, f.sprayed / CONFIG.fire.sprayMinutes[f.stage])));
    }
  }

  // ---------- movement ----------

  private walkable = (x: number, y: number): boolean => {
    if (x < 0 || y < 0 || x >= COLS || y >= ROWS) return false;
    const t = this.built.grid[y][x];
    if (t === T.WALL) return false;
    if (t === T.ROLLER && this.w.rollerUpUntil === null) return false;
    return !this.solid.has(y * COLS + x);
  };

  private boxes(): Box[] {
    return this.w.rollerUpUntil === null ? [...this.built.collisionBoxes, this.built.rollerBox] : this.built.collisionBoxes;
  }

  private move(dt: number) {
    const g = this.g, w = this.w;
    const frozen = this.paused || g.phase !== 'day' || this.kerr?.showing || this.knockoff?.inScene || this.layoutEditor?.active || this.cafe?.active || g.busy !== null || w.toiletUntil !== null || this.hud.summaryShowing;
    let tx = 0, tz = 0;
    if (!frozen) {
      // screen-relative input (keyboard or stick) → world, using the camera's yaw
      // the keyboard or a pad walks while the shed has the input (not while a card or the notepad has the focus, or A is
      // steering something); a touch stick otherwise
      const walkIn = (this.padNav.layer === 'world' || this.padNav.layer === null) && !this.padNav.pressing;
      let { x: sx, y: sy } = walkIn ? this.input.move() : { x: 0, y: 0 };
      if (!sx && !sy) { sx = this.stickVec.x; sy = this.stickVec.y; }
      if (sx || sy) {
        this.stopWalking();
        const fwd = { x: -Math.sin(this.camYaw), z: -Math.cos(this.camYaw) }, right = { x: Math.cos(this.camYaw), z: -Math.sin(this.camYaw) };
        tx = (right.x * sx - fwd.x * sy) * this.maxSpeed;
        tz = (right.z * sx - fwd.z * sy) * this.maxSpeed;
      } else if (this.path) {
        const t = this.followPath();
        tx = t.x; tz = t.z;
      }
    }
    const k = Math.min(1, WORLD.accel * dt);
    this.vel.x += (tx - this.vel.x) * k;
    this.vel.z += (tz - this.vel.z) * k;
    if (frozen) this.vel = { x: 0, z: 0 };
    const r = moveAndSlide(this.pos.x, this.pos.z, this.vel.x * dt, this.vel.z * dt, WORLD.playerRadius, this.boxes());
    if (r.hitX) this.vel.x *= 0.3;
    if (r.hitZ) this.vel.z *= 0.3;
    this.pos.x = r.x; this.pos.z = r.z;

    if (!frozen && this.pendingMorning) this.morningArrive();
    if (!frozen && this.pendingExt !== null) {
      const spot = this.w.extAt?.[this.pendingExt];
      if (!spot) this.pendingExt = null;
      else if (Math.hypot(spot.x - this.pos.x, spot.z - this.pos.z) <= WORLD.interactRange + 0.2) {
        const act = this.extActions(this.pendingExt)[0];
        this.pendingExt = null;
        this.stopWalking();
        if (act) this.doAction(act);
      }
    }
    if (!frozen && this.pendingSheet) {
      const spot = this.w.sheetAt;
      if (!spot) this.pendingSheet = false;
      else if (Math.hypot(spot.x - this.pos.x, spot.z - this.pos.z) <= WORLD.interactRange + 0.2) {
        const act = this.sheetActions()[0];
        this.pendingSheet = false;
        this.stopWalking();
        if (act) this.doAction(act);
      }
    }
    if (!frozen && this.pendingCan !== null) {
      const spot = this.w.canSpots?.[this.pendingCan];
      if (!spot) this.pendingCan = null;
      else if (Math.hypot(spot.x - this.pos.x, spot.z - this.pos.z) <= WORLD.interactRange + 0.2) {
        const act = this.canActions(this.pendingCan)[0];
        this.stopWalking();
        if (act) this.doAction(act);
      }
    }
    if (!frozen && this.pending && this.inRange(this.pending.id)) {
      const { id, act, highlight, want } = this.pending;
      this.stopWalking();
      if (highlight) this.flash = { id, t: 0 };
      if (act) {
        const actions = actionsFor(id, g, w);
        const wanted = want ? actions.find(a => a.key === want && a.run) : undefined;
        const runnable = actions.filter(a => a.run && a.auto !== false);
        if (wanted) this.doAction(wanted, id);
        else if (runnable.length === 1) this.doAction(runnable[0], id);
      }
    }
    const sp = Math.hypot(this.vel.x, this.vel.z);
    if (sp > 0.1) { w.fx = this.vel.x / sp; w.fy = this.vel.z / sp; }
    w.px = this.pos.x; w.py = this.pos.z;
  }

  /** Target velocity toward the next waypoint. */
  private followPath(): { x: number; z: number } {
    const p = this.path!;
    const wp = { x: (p[this.pathIdx].x + 0.5) * C, z: (p[this.pathIdx].y + 0.5) * C };
    const dx = wp.x - this.pos.x, dz = wp.z - this.pos.z, d = Math.hypot(dx, dz);
    const final = this.pathIdx === p.length - 1;
    if (d < (final ? 0.08 : 0.25)) {
      this.pathIdx++;
      if (this.pathIdx >= p.length) { this.path = null; if (this.pending && !this.inRange(this.pending.id)) this.pending = null; return { x: 0, z: 0 }; }
      return this.followPath();
    }
    // stuck on a corner: replan from here, then give up
    if (this.time - this.stuck.t > 0.5) {
      if (Math.hypot(this.pos.x - this.stuck.x, this.pos.z - this.stuck.z) < 0.05) {
        if (this.stuck.replans++ < 2) this.replan(); else { this.stopWalking(); return { x: 0, z: 0 }; }
      }
      this.stuck.t = this.time; this.stuck.x = this.pos.x; this.stuck.z = this.pos.z;
    }
    const s = this.maxSpeed * (final ? Math.min(1, d / 0.6 + 0.3) : 1);
    return { x: dx / d * s, z: dz / d * s };
  }

  private stopWalking() { this.path = null; this.pending = null; this.pendingCan = null; this.pendingExt = null; this.pendingSheet = false; this.pendingMorning = null; }

  /** Beside a morning can (pick it up, a few at a time) or the refund bag (in they go; a full bag's the deposit back). */
  private morningArrive() {
    const m = this.pendingMorning!, p = people(this.w), w = this.w;
    const at = 'bag' in m ? BAG_SPOT : p.cans.find(c => c.id === m.can);
    if (!at) { this.pendingMorning = null; return; }
    const reach = 'spot' in at && at.spot !== 'floor' ? 2.4 : WORLD.interactRange + 0.45; // up on things: reach over
    if (Math.hypot(at.x - this.pos.x, at.z - this.pos.z) > reach) return;
    this.stopWalking();
    if ('bag' in m) {
      if (w.carrying !== 'cans' || !w.canCount) { this.say('Cans for refund'); return; }
      p.bagged += w.canCount;
      logEvent(w, `${w.canCount} can${w.canCount > 1 ? 's' : ''} in the refund bag`);
      w.carrying = null; w.canCount = 0;
      while (p.bagged >= PEOPLE.cans.bag) {
        p.bagged -= PEOPLE.cans.bag;
        this.g.refundCans(PEOPLE.cans.bag);
        logEvent(w, `Full bag of cans: $${(PEOPLE.cans.bag * CONFIG.beer.canRefund).toFixed(2)} back`);
      }
      this.player.hop();
    } else {
      if (w.carrying !== null && !(w.carrying === 'cans' && (w.canCount ?? 0) < PEOPLE.cans.carry)) { this.say('Hands full'); return; }
      p.cans = p.cans.filter(c => c.id !== m.can);
      w.carrying = 'cans'; w.canCount = (w.canCount ?? 0) + 1;
      this.player.hop();
    }
    this.save();
  }
  /** Top walking speed now: beer and a full bladder both slow you down. */
  private get maxSpeed() { return WORLD.maxSpeed * this.g.walkMult() * (this.inOffcuts() ? WORLD.offcutPileWalkMult : 1); }
  /** Wading through a spilled heap of offcuts round the bin. */
  private inOffcuts() {
    if (this.g.offcutPile <= 0) return false;
    const b = this.built.objects.get('offcutBin')!.centre;
    return Math.hypot(this.pos.x - b.x, this.pos.z - b.z) <= WORLD.offcutPileReach;
  }
  private cell(): P { return { x: Math.floor(this.pos.x / C), y: Math.floor(this.pos.z / C) }; }

  private planTo(goals: P[]): boolean {
    this.goal = goals;
    const found = findPath(COLS, ROWS, this.walkable, this.cell(), goals);
    if (!found) return false;
    this.path = smooth(this.walkable, found);
    this.pathIdx = this.path.length > 1 ? 1 : 0;
    this.stuck = { t: this.time, x: this.pos.x, z: this.pos.z, replans: 0 };
    return true;
  }
  private replan() { const p = this.pending; if (!this.planTo(this.goal)) this.stopWalking(); this.pending = p; }

  /** Walk to an object and, if there's exactly one obvious thing to do there, do it. */
  goTo(id: ObjectId, act: boolean, highlight = false, want?: string) {
    if (this.paused || this.g.phase !== 'day') return;
    if (id === 'duct') id = 'exhaust'; // the fire is at the exhaust unit end of the duct
    this.trailPath = null;
    this.pending = { id, act, highlight, want };
    if (this.inRange(id)) return; // move() picks it up this frame
    const r = objectById(id).rect, ring: P[] = [];
    for (let y = r.y - 1; y <= r.y + r.h; y++) for (let x = r.x - 1; x <= r.x + r.w; x++) {
      if (x < r.x || x >= r.x + r.w || y < r.y || y >= r.y + r.h) ring.push({ x, y });
    }
    if (!this.planTo(ring)) this.pending = null;
  }

  /** A notepad line: walk to the nearest of its objects (by walking distance), act, and flash it on arrival. */
  goToNearest(targets: ObjectId[], want?: string) {
    if (!targets.length) return;
    let best = targets[0], bestLen = Infinity;
    if (targets.length > 1) for (const id of targets) {
      if (this.inRange(id)) { best = id; break; }
      const r = objectById(id).rect, ring: P[] = [];
      for (let y = r.y - 1; y <= r.y + r.h; y++) for (let x = r.x - 1; x <= r.x + r.w; x++) {
        if (x < r.x || x >= r.x + r.w || y < r.y || y >= r.y + r.h) ring.push({ x, y });
      }
      const p = findPath(COLS, ROWS, this.walkable, this.cell(), ring);
      const len = p ? p.length : Infinity;
      if (len < bestLen) { bestLen = len; best = id; }
    }
    this.goTo(best, true, true, want);
    if (this.path) this.layTrail(); // show the way
  }

  private walkToPoint(wx: number, wz: number) {
    this.pending = null;
    const tx = Math.floor(wx / C), ty = Math.floor(wz / C);
    let best: P | null = null, bd = Infinity;
    for (let y = ty - 3; y <= ty + 3; y++) for (let x = tx - 3; x <= tx + 3; x++) {
      if (!this.walkable(x, y)) continue;
      const d = Math.hypot(x - tx, y - ty);
      if (d < bd) { bd = d; best = { x, y }; }
    }
    if (best) this.planTo([best]);
  }

  inRange(id: ObjectId): boolean {
    const b = this.built.objects.get(id)!.box;
    const cx = THREE.MathUtils.clamp(this.pos.x, b.minX, b.maxX), cz = THREE.MathUtils.clamp(this.pos.z, b.minZ, b.maxZ);
    return Math.hypot(this.pos.x - cx, this.pos.z - cz) <= WORLD.interactRange;
  }

  private onRollerTiles() {
    const c = this.cell();
    return ROLLER_TILES.some(r => Math.abs(r.x - c.x) + Math.abs(r.y - c.y) <= 1); // on or right next to the door
  }

  // ---------- actions and labels ----------

  /**
   * Do an action and always answer it: a hop, and a line in the notepad's recent events. A hands-on one opens its
   * gesture first and happens when that's done (a beer can spoil it: then it's done again). `at`: what it's on.
   */
  private doAction(a: Action, at?: string) {
    if (this.paused || this.g.phase !== 'day' || !a.run) return;
    if (a.twoHands && this.g.heldCan) this.putCanDown();
    if (a.gesture) {
      this.gestureAt = at ?? null;
      this.gesture.open(a.gesture, choice => { this.gestureAt = null; this.hints.mark('gesture'); this.runAction(a, choice); }, () => this.g.gestureFumbled(a.label.toLowerCase()),
        () => { this.gestureAt = null; this.labelSig = ''; }, a.onTap && (n => { a.onTap!(n); this.labelSig = ''; }));
      return;
    }
    this.runAction(a);
  }

  private runAction(a: Action, choice?: number) {
    if (this.paused || this.g.phase !== 'day' || !a.run) return;
    const before = todoItems(this.g, this.w);
    const said = a.run(choice) || a.done || a.label;
    this.player.hop();
    this.hints.mark('interact');
    this.actionLog.push({ label: a.label, said, t: this.time });
    if (this.actionLog.length > 400) this.actionLog.splice(0, this.actionLog.length - 400); // tests/debug read the tail; it rides along on real sessions
    const after = new Set(todoItems(this.g, this.w).map(i => i.key));
    // a line that vanished because of this action is done — except "grab the next sheet", which just hides while your hands are full
    let crossed = 0;
    for (const i of before) if (!after.has(i.key) && (i.key !== 'next' || this.w.carrying === 'sheet')) { logEvent(this.w, `✓ ${i.text}`); crossed++; }
    // nothing on the list to cross off: say what happened instead
    if (!crossed) logEvent(this.w, said);
    this.labelSig = '';
    this.save();
  }

  private project(v: THREE.Vector3) {
    const p = v.clone().project(this.camera);
    return { x: (p.x + 1) / 2 * this.vw, y: (1 - p.y) / 2 * this.vh, behind: p.z > 1 };
  }

  private updateLabels() {
    const g = this.g, w = this.w;
    const live = !this.paused && g.phase === 'day' && !this.hud.plyShowing && !this.kerr.showing; // (no prompts over the ply order or Kerr)
    const near = live ? OBJECTS.filter(o => o.id !== 'duct' && this.inRange(o.id)) : [];
    const entries: { id: string; anchor: THREE.Vector3; acts: Action[]; status: string | null }[] = near.map(o => {
      const v = this.built.objects.get(o.id)!;
      return { id: o.id as string, anchor: new THREE.Vector3(v.centre.x, o.height + 0.35, v.centre.z), acts: actionsFor(o.id, g, w), status: statusFor(o.id, g, w) };
    });
    // extinguishers put down within reach
    for (const h of live ? HOOKS.map(x => x.hook) : []) {
      const p = extPlace(g, w, h);
      if (p.at !== 'down' || Math.hypot(p.x - this.pos.x, p.z - this.pos.z) > WORLD.interactRange + 0.2) continue;
      entries.push({ id: `ext-${h}`, anchor: new THREE.Vector3(p.x, 0.85, p.z), acts: this.extActions(h), status: 'Extinguisher' });
    }
    // the sheet on the floor within reach
    if (live && w.sheetAt && Math.hypot(w.sheetAt.x - this.pos.x, w.sheetAt.z - this.pos.z) <= WORLD.interactRange + 0.2) {
      entries.push({ id: 'floor-sheet', anchor: new THREE.Vector3(w.sheetAt.x, 0.55, w.sheetAt.z), acts: this.sheetActions(), status: 'Sheet' });
    }
    // cans on the floor within reach
    for (const c of live ? g.cans : []) {
      const spot = w.canSpots?.[c.id];
      if (c.held || !spot || Math.hypot(spot.x - this.pos.x, spot.z - this.pos.z) > WORLD.interactRange + 0.2) continue;
      const status = c.fill > 0 ? `Beer · ${Math.round(c.fill * 100)}% left${c.warm ? ' · warm' : ''}` : 'Empty can';
      entries.push({ id: `can-${c.id}`, anchor: new THREE.Vector3(spot.x, 0.55, spot.z), acts: this.canActions(c.id), status });
    }
    // last night's cans and the refund bag, the morning after: a tap on them walks you over; a pad or keys get a prompt
    // when you're beside them (touch play has no new labels)
    if (live && this.input.kind !== 'touch') {
      const p = people(this.w);
      for (const c of p.cans) {
        const reach = c.spot !== 'floor' ? 2.4 : WORLD.interactRange + 0.45;
        if (Math.hypot(c.x - this.pos.x, c.z - this.pos.z) > reach) continue;
        entries.push({ id: `mcan-${c.id}`, anchor: new THREE.Vector3(c.x, 1.1, c.z), acts: [{ label: 'Pick up the can', done: 'Picked up a can', run: () => { this.pendingMorning = { can: c.id }; this.morningArrive(); } }], status: null });
      }
      if (w.carrying === 'cans' && (w.canCount ?? 0) > 0 && Math.hypot(BAG_SPOT.x - this.pos.x, BAG_SPOT.z - this.pos.z) <= WORLD.interactRange + 0.45) {
        entries.push({ id: 'refundbag', anchor: new THREE.Vector3(BAG_SPOT.x, 1.0, BAG_SPOT.z), acts: [{ label: 'Cans in the refund bag', done: 'Cans in the refund bag', run: () => { this.pendingMorning = { bag: true }; this.morningArrive(); } }], status: null });
      }
    }
    // the visiting mate, when they're beside you
    const mate = live ? g.distractions.find(d => d.kind === 'friend') : undefined;
    if (mate && Math.hypot(this.visitor.x - this.pos.x, this.visitor.z - this.pos.z) <= WORLD.visitorTalkRange) {
      entries.push({ id: `visitor-${mate.id}`, anchor: new THREE.Vector3(this.visitor.x, 1.75, this.visitor.z), acts: this.mateVisit.holding ? [] : visitorActions(g, mate), status: visitorStatus(g, mate) });
    }
    // the council inspector, when you're beside them
    if (live && this.inspector.visible && Math.hypot(this.inspector.x - this.pos.x, this.inspector.z - this.pos.z) <= WORLD.visitorTalkRange) {
      entries.push({ id: 'inspector', anchor: new THREE.Vector3(this.inspector.x, 1.75, this.inspector.z), acts: inspectorActions(g), status: inspectorStatus(g) });
    }
    // the customer's ute, when you've carried the stack out to it
    const ute = this.built.vehicles.ute;
    if (live && ute.visible && w.carrying === 'stack' && Math.hypot(ute.position.x - this.pos.x, ute.position.z - this.pos.z) <= WORLD.uteReach) {
      // handing the stack over: the customer sees what they got
      const acts = uteActions(g, w).map(a => ({ ...a, run: (c?: number) => { const before = w.finishedStack + (w.carryCount ?? 0); const r = a.run?.(c); this.peopleDay.pickup(Math.max(1, before - w.finishedStack)); return r; } }));
      entries.push({ id: 'ute', anchor: new THREE.Vector3(ute.position.x, 1.9, ute.position.z), acts, status: null });
    }
    const shown = entries.filter(e => e.acts.length || e.status);
    const sig = JSON.stringify(shown.map(e => [e.id, e.acts.map(a => [a.label, !!a.highlight]), e.status, g.spraying]));
    // (never under a thumb that's holding the trigger: the button it pressed has to stay put)
    if (sig !== this.labelSig && !this.labelHold && !(this.labelPressed && this.time - this.labelPressedAt < 2)) {
      this.labelSig = sig;
      for (const l of this.labelEls) l.el.remove();
      this.labelEls = [];
      for (const { id, anchor, acts, status } of shown) {
        const el = document.createElement('div');
        el.className = 'lbl';
        for (const a of acts) {
          const b = document.createElement('button');
          const held = a.hold && g.spraying;
          b.textContent = held ? 'Spraying…' : a.label;
          if (a.hold) b.className = held ? 'held' : 'hold';
          else if (a.highlight) b.className = 'hot';
          b.addEventListener('pointerdown', e => {
            e.preventDefault(); e.stopPropagation();
            this.labelPressed = true; this.labelPressedAt = this.time;
            if (a.hold) { this.labelHoldId = e.pointerId; return; }
            this.doAction(a, id);
            // the label ticks: it stays put (and isn't rebuilt) until the finger lifts
            b.classList.add('tick');
            b.textContent = `✓ ${a.label}`;
            this.labelSizesStale = true; // (its text changed: measured again once the labels move)
          });
          el.appendChild(b);
        }
        if (status) { const s = document.createElement('div'); s.className = 'status'; s.textContent = status; el.appendChild(s); }
        this.hud.labels.appendChild(el);
        this.labelEls.push({ id, el, anchor, w: 0, h: 0, btns: [], x: NaN, y: NaN, shown: false, css: '' });
      }
      this.measureLabels(this.labelEls);
      this.labelSizesStale = false;
    }
    // labels hold still under a finger (a lost pointerup can't freeze them for good)
    if (this.labelPressed && this.time - this.labelPressedAt < 2) return;
    this.labelPressed = false;
    if (this.labelSizesStale) { this.measureLabels(this.labelEls); this.labelSizesStale = false; }
    for (const l of this.labelEls) {
      const p = this.project(l.anchor);
      const half = l.w / 2 + 4; // keep the whole label on screen, however long it is
      l.x = Math.max(this.coverLeft + half, Math.min(this.vw - half, p.x));
      l.y = Math.max(l.h + 8, 70, Math.min(this.vh - 10, p.y)); // the whole stack on screen, short screens too
      l.shown = !p.behind;
    }
    this.spreadLabels(this.labelEls.filter(l => l.shown));
    for (const l of this.labelEls) {
      const css = l.shown ? `${l.x}|${l.y}` : 'none';
      if (css === l.css) continue;
      l.css = css;
      l.el.style.display = l.shown ? 'flex' : 'none';
      if (l.shown) { l.el.style.left = `${l.x}px`; l.el.style.top = `${l.y}px`; }
    }
    for (const d of this.debugLabels) { const p = this.project(d.at); d.el.style.left = `${p.x}px`; d.el.style.top = `${p.y}px`; }
  }

  // ---------- camera and visuals ----------

  private updateCamera(dt: number) {
    const c = this.cell();
    const zone = zoneAt(c.x, c.y);
    const targetYaw = THREE.MathUtils.degToRad(zone?.yawDeg ?? 0);
    this.camYaw += angleDiff(this.camYaw, targetYaw) * Math.min(1, WORLD.camYawLerp * dt);
    const kl = Math.min(1, 2 * dt);
    this.lead.x += (this.vel.x / WORLD.maxSpeed * WORLD.camLead - this.lead.x) * kl;
    this.lead.z += (this.vel.z / WORLD.maxSpeed * WORLD.camLead - this.lead.z) * kl;
    this.camTarget.set(this.pos.x + this.lead.x, 0.6, this.pos.z + this.lead.z);
    this.camLook.lerp(this.camTarget, Math.min(1, WORLD.camLerp * dt));
    // outside reads bigger than inside: pull back a touch in the yard
    this.camScale += ((zone?.outside ? WORLD.camYardPullback : 1) - this.camScale) * Math.min(1, 1.5 * dt);
    const pitch = THREE.MathUtils.degToRad(WORLD.camPitchDeg), dist = WORLD.camDistance * this.camScale;
    const horiz = dist * Math.cos(pitch), height = dist * Math.sin(pitch);
    this.camera.position.set(this.camLook.x + Math.sin(this.camYaw) * horiz, this.camLook.y + height, this.camLook.z + Math.cos(this.camYaw) * horiz);
    this.camera.lookAt(this.camLook);
    // the sun follows so the shadow map covers what's on screen
    this.sun.position.set(this.camLook.x - 7, 14, this.camLook.z - 6);
    this.sun.target.position.set(this.camLook.x, 0, this.camLook.z);

    // walls and tall things between the camera and the player go see-through
    const dir = { x: Math.sin(this.camYaw), z: Math.cos(this.camYaw) };
    for (const f of this.built.fadeables) {
      const cx = (f.box.minX + f.box.maxX) / 2 - this.pos.x, cz = (f.box.minZ + f.box.maxZ) / 2 - this.pos.z;
      const half = Math.max(f.box.maxX - f.box.minX, f.box.maxZ - f.box.minZ) / 2;
      const along = cx * dir.x + cz * dir.z, lateral = Math.abs(cx * dir.z - cz * dir.x);
      const between = along + half > 0.3 && along - half < WORLD.wallFadeDistance && lateral < 1.6 + half;
      const want = between ? 0.18 : 1;
      for (const m of f.mats) {
        m.opacity += (want - m.opacity) * Math.min(1, 8 * dt);
        m.depthWrite = m.opacity > 0.9;
      }
    }
  }

  private updateVisuals(dt: number) {
    const g = this.g, w = this.w, o = (id: ObjectId) => this.built.objects.get(id)! as ObjectView;

    // machine bed
    const m = o('machine'), mp = m.parts;
    const onBed = w.bed !== 'empty';
    mp.sheet.visible = onBed || this.reveal.active || this.tracing.showSheet; // the cut sheet stays put while the piece lifts out of it
    if (this.looks) {
      // the sheet on the bed looks like what it is: formply, MDF or acrylic (or ruined)
      const job = g.current ?? (g.inHand !== null ? g.jobs.find(j => j.id === g.inHand) : undefined) ?? g.nextUp();
      (mp.sheet as THREE.Mesh).material = this.tracing.active ? this.looks.byType[this.tracing.sheetType]
        : w.bed === 'scrap' ? this.looks.scrap : job ? this.looks.byType[job.type] : this.looks.plywood;
    } else ((mp.sheet as THREE.Mesh).material as THREE.MeshToonMaterial).color.setHex(w.bed === 'scrap' ? 0x9a5a4a : 0xd6bc8a);
    // the clamps that went on (all four once it's clamped), the finished boards piled at the end
    const clampsOn = w.bed === 'clamped' ? 4 : w.bed === 'placed' || w.bed === 'running' || w.bed === 'scrap' ? (w.clamps ?? 4) : w.bed === 'done' ? 4 : 0;
    mp.clamps.children.forEach((c, i) => { c.visible = i < clampsOn; });
    mp.pile.children.forEach((b, i) => { b.visible = i < g.bedPile; });
    // a ruined sheet shows how: slid off square with a wobbling cut (clamps), or lifted at one end (the vacuum)
    const bedJob = w.bed === 'scrap' && w.bedJobId !== null ? g.jobs.find(j => j.id === w.bedJobId) : undefined;
    const how = bedJob?.ruinedBy;
    mp.sheet.position.z = how === 'shift' ? 0.28 : 0;
    mp.sheet.rotation.set(how === 'lift' ? 0.12 : 0, how === 'shift' ? 0.09 : 0, 0);
    // the job's toolpath, cut as far as it's got; the head follows it (the old progress bar is retired)
    mp.cut.visible = false;
    const pathT = this.updateCutPath(dt);
    const head = mp.gantry.children[1];
    const running = pathT !== null && (w.bed === 'running' || this.tracing.cutting);
    const k = Math.min(1, (running ? 14 : 4) * dt);
    // parked off the end of the bed while the piece lifts out, so it isn't in the shot
    const gx = running ? this.cutView.head.x : this.reveal.active ? this.cutView.bedW / 2 + 0.05 : 0;
    mp.gantry.position.x += (gx - mp.gantry.position.x) * (this.reveal.active ? Math.min(1, 10 * dt) : k);
    mp.gantry.position.z = 0;
    // tracing from above: the beam and legs would hide the sheet; the spindle head stays to follow the cut
    mp.gantry.children.forEach((c, i) => { c.visible = i === 1 || !this.tracing.active; });
    head.position.z += ((running ? this.cutView.head.y + mp.sheet.position.z : 0) - head.position.z) * k;
    mp.light.visible = !!g.fault && Math.sin(this.time * 9) > 0;

    // extractor bag swells; dust on the floor once it's past the fire threshold
    const fill = 1 - g.wear.filter;
    const bag = o('extractor').parts.bag as THREE.Mesh;
    bag.scale.setScalar(0.6 + fill * 0.9);
    (bag.material as THREE.MeshToonMaterial).color.setHex(fill > CONFIG.fire.bagFullAbove ? 0xe2cf8a : 0xd4cba6);
    const level = fill > CONFIG.fire.bagFullAbove ? Math.ceil((fill - CONFIG.fire.bagFullAbove) / (1 - CONFIG.fire.bagFullAbove) * 4) : 0;
    this.built.dust.forEach((d, i) => { d.visible = i < level * 10; });
    // sawdust round the machines: builds up as the bag fills, gone when it's changed
    this.sawdust?.update(1 - g.wear.filter);

    // pallets, bin
    // ply stock: one stack per line, a sheet of height per sheet on the pallet
    o('plyPallet').parts.stocks.children.forEach((stack, col) => {
      const n = g.stock[CONFIG.jobs.types[col].id];
      stack.children.forEach((s, i) => { s.visible = i < n; });
    });
    o('finishedPallet').parts.stack.children.forEach((s, i) => { s.visible = i < w.finishedStack && w.carrying !== 'stack'; }); // in your arms on the way to the ute
    const binFill = o('offcutBin').parts.fill;
    binFill.scale.y = Math.max(0.001, g.offcutBin);
    const heap = o('offcutBin').parts.heap;
    heap.visible = g.offcutPile > 0;
    heap.children.forEach((p, i) => { p.visible = i < g.offcutPile; });
    // extinguishers on their hooks
    for (const h of HOOKS) {
      o(h.id).group.visible = hookThere(g, h.hook);
      o(h.id).parts.can.visible = onHook(g, w, h.hook);
    }
    // phone jiggles while it rings
    const ringing = g.distractions.some(d => d.kind === 'phone' || d.kind === 'bank') || g.dennisRinging;
    const hs = o('phone').parts.handset;
    hs.rotation.z = ringing ? Math.sin(this.time * 40) * 0.2 : 0;
    hs.position.y = (hs.userData.baseY as number) + (ringing ? Math.abs(Math.sin(this.time * 20)) * 0.04 : 0);
    o('fridge').parts.glow.visible = g.fridgeOpen;
    // roller door rolls up into the lintel
    const door = o('rollerDoor').parts.door;
    const open = w.rollerUpUntil !== null ? 1 : 0;
    const cur = (door.userData.open as number | undefined) ?? 0;
    const next = cur + (open - cur) * Math.min(1, 3 * dt);
    door.userData.open = next;
    door.scale.y = 1 - next * 0.92; door.position.y = next * WORLD.lintel * 0.9;
    // a ute's clipped it (a rare event): the door hangs crooked and the busted slats pile up inside
    door.rotation.z = g.dockBlocked ? 0.12 : 0;
    this.built.debris.visible = g.dockBlocked || w.carrying === 'debris';
    this.built.debris.children.forEach((stack, i) => { stack.visible = g.dockBlocked && i < (g.rare!.tripsLeft ?? 0); });
    // milestones: the spark arrestor on the extractor, the second bit rack
    o('extractor').parts.arrestor.visible = g.hasMilestone('sparkArrestor');
    o('bitRack').parts.second.visible = g.hasMilestone('secondBitRack');
    // exhaust fan spins while cutting
    if (g.machine === 'cutting') o('exhaust').parts.fan.rotation.y += dt * 12;

    // vehicles and the mate
    const plyTruck = g.truckOnApron;
    const courier = !!plyTruck || g.distractions.some(d => d.kind === 'courier');
    this.built.vehicles.truck.visible = courier;
    const bundles = this.built.vehicles.truck.userData.bundles as THREE.Group;
    const onTray = plyTruck ? (plyTruck.stage === 'waiting' ? 3 : plyTruck.bundles.length - (w.carrying === 'bundle' ? 1 : 0)) : 0;
    bundles.children.forEach((b, i) => { b.visible = i < onTray; });
    // the ute that's about to clip the door (a rare event): backing up the apron toward it through the tell
    const ute = this.built.vehicles.ute;
    ute.userData.home ??= ute.position.clone();
    const reversing = g.rare?.id === 'uteClip' && g.rare.phase === 'tell';
    if (reversing) {
      const tell = Math.ceil(CONFIG.rareEvent.events.find(e => e.id === 'uteClip')!.tell.seconds * 1000 / CONFIG.clock.realMsPerGameMinute);
      const k = THREE.MathUtils.clamp(1 - (g.rare!.at - g.minute) / tell, 0, 1);
      const home = ute.userData.home as THREE.Vector3, door = o('rollerDoor').centre;
      ute.position.set(THREE.MathUtils.lerp(home.x, door.x + 2.2, k), 0, THREE.MathUtils.lerp(home.z, door.z, k));
      ute.rotation.y = Math.PI / 2;
    } else { ute.position.copy(ute.userData.home as THREE.Vector3); ute.rotation.y = 0; }
    ute.visible = reversing || (!courier && w.utePresent);
    // the council inspector
    const ins = this.built.inspector;
    ins.visible = this.inspector.visible;
    ins.position.set(this.inspector.x, 0, this.inspector.z);
    ins.rotation.y = this.inspector.facing;
    if (ins.visible) {
      const f = this.inspectorFig;
      f.walking = Math.hypot(this.inspector.x - this.insLast.x, this.inspector.z - this.insLast.z) > 1e-4;
      this.insLast = { x: this.inspector.x, z: this.inspector.z };
      f.update(this.paused ? 0 : dt);
    }
    const mate = g.distractions.find(d => d.kind === 'friend');
    this.built.mate.visible = !!mate;
    if (mate) {
      const v = this.visitor;
      this.built.mate.position.set(v.x, 0, v.z);
      // facing where they're going; when they've stopped to talk to you, facing you
      const talking = (!!mate.ask || mate.engaged) && !v.walking;
      this.built.mate.rotation.y = talking ? Math.atan2(-(this.pos.x - v.x), -(this.pos.z - v.z)) + Math.sin(this.time * 2) * 0.15 : v.facing;
      // each mate always looks the same: his own shirt, build, hair (src/world3d/looks.ts)
      if (this.shedMateId !== (mate.mate ?? '')) {
        this.shedMate?.dispose(); disposeChildren(this.built.mate);
        this.shedMate = new Figure(friendLook(mate.mate ?? 'eggby'), { snap: false });
        this.shedMate.setSeated(false);
        this.built.mate.add(this.shedMate.root);
        this.shedMateId = mate.mate ?? '';
      }
      const f = this.shedMate!;
      f.walking = v.walking; f.can.visible = (mate.beers ?? 0) > 0;
      if (mate.engaged) f.talking = 1.2;
      f.update(this.paused ? 0 : dt);
    } else if (this.shedMate) { this.shedMate.dispose(); this.shedMate = null; this.shedMateId = null; } // gone: made afresh when he's back

    // fire and smoke
    const fire = g.fire;
    const smoke: 0 | 1 | 2 = fire ? 1 : g.machineDown ? 2 : 0;
    const flames: 0 | 1 | 2 = fire ? (fire.stage === 'duct' ? 2 : fire.lesson || fire.minutes >= CONFIG.fire.smokeOnlyMinutes ? 1 : 0) : 0;
    const nozzle = g.spraying ? new THREE.Vector3(this.pos.x + w.fx * 0.3, 0.7, this.pos.z + w.fy * 0.3) : null;
    // a fire let go too soon jumps up for a moment
    this.effects.update(dt, smoke, flames === 1 && this.time < this.flareUntil ? 2 : flames, nozzle);
    this.lighting?.update(dt, (o('rollerDoor').parts.door.userData.open as number | undefined) ?? 0, flames, this.camera, this.pos);
    if (this.particles) {
      // sparks when a bit-related fault starts (the bit's chipping or let go), a puff when a cut starts
      const faultId = g.fault?.def.id ?? null;
      const bitBreak = faultId !== null && faultId !== this.lastFault && g.fault!.def.consumable === 'bit';
      const cutting = g.machine === 'cutting';
      const head = mp.gantry.children[1];
      head.getWorldPosition(this.spindleAt); this.spindleAt.y -= 0.15;
      this.renderer.getDrawingBufferSize(this.drawSize);
      this.particles.update(dt, { flames, bitBreak, cutStart: cutting && !this.wasCutting, cutting, spindle: this.spindleAt }, this.drawSize.y / 2);
      this.lastFault = faultId; this.wasCutting = cutting;
    }

    this.updateFlash(dt);

    // player
    this.player.setCarry(w.carrying);
    const held = g.heldCan;
    this.player.setCan(held ? (held.fill > 0 ? 'full' : 'empty') : null);
    this.updateCans();
    this.updateExts();
    this.updateSheet();
    this.logFireStart();
    this.hud.setCanChip(g.phase !== 'day' ? null : w.carrying === 'extinguisher' ? 'Put the extinguisher down'
      : w.carrying === 'sheet' ? 'Put the sheet down'
      : held ? (held.fill > 0 ? 'Put the beer down' : 'Put the empty down') : null, w.carrying === 'sheet' ? 'sheet' : 'can');
    this.player.setVisible(w.toiletUntil === null && !this.knockoff.inScene && !this.title);
    this.player.update(dt, this.pos.x, this.pos.z, this.vel.x, this.vel.z);
  }

  /** The toolpath for the sheet on the bed, cut up to where the job's got (smooth between game minutes). Null: no path showing. */
  private updateCutPath(_dt: number): number | null {
    const g = this.g, w = this.w;
    if (this.tracing.active) return this.tracing.cutting ? 1 : null; // the after-hours trace drives the path itself
    if (this.reveal.active) { this.cutView.update(1); return 1; }
    const job = (w.bed === 'running' || w.bed === 'done' || w.bed === 'scrap') && w.bedJobId !== null ? g.jobs.find(j => j.id === w.bedJobId) : undefined;
    this.cutView.set(job ? designForJob(job) : null);
    if (!job) return null;
    let t = w.bed === 'done' || job.status === 'done' ? 1 : job.progress / job.cutMinutes;
    // between ticks, carry on at a minute per minute while it's cutting
    if (w.bed === 'running' && g.machine === 'cutting' && !this.paused) t = Math.min((job.progress + 1) / job.cutMinutes, t + Math.min(1, this.acc / CONFIG.clock.realMsPerGameMinute) / job.cutMinutes);
    if (this.cutShown.job === job.id) t = Math.max(this.cutShown.t, t);
    this.cutShown = { job: job.id, t };
    this.cutView.update(t);
    return t;
  }

  private buildDebug() {
    const visible = this.debug.visible && this.started; // keep the overlay's state across a rebuild
    this.debug = new THREE.Group();
    const pts: number[] = [];
    const rect = (x0: number, z0: number, x1: number, z1: number) => {
      const y = 0.05;
      pts.push(x0, y, z0, x1, y, z0, x1, y, z0, x1, y, z1, x1, y, z1, x0, y, z1, x0, y, z1, x0, y, z0);
    };
    for (const z of ZONES) rect(z.rect.x * C, z.rect.y * C, (z.rect.x + z.rect.w) * C, (z.rect.y + z.rect.h) * C);
    const zoneGeo = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    this.debug.add(new THREE.LineSegments(zoneGeo, new THREE.LineBasicMaterial({ color: 0x00e5ff })));
    pts.length = 0;
    const r = WORLD.interactRange;
    for (const o of OBJECTS) rect(o.rect.x * C - r, o.rect.y * C - r, (o.rect.x + o.rect.w) * C + r, (o.rect.y + o.rect.h) * C + r);
    const rangeGeo = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    this.debug.add(new THREE.LineSegments(rangeGeo, new THREE.LineBasicMaterial({ color: 0xff3bd4 })));
    this.debug.visible = visible;
    this.scene.add(this.debug);
  }

  /** Zone names for the debug overlay (DOM, made once). */
  private buildDebugLabels() {
    for (const z of ZONES) {
      const el = document.createElement('div');
      el.textContent = z.name;
      Object.assign(el.style, { position: 'absolute', transform: 'translate(-50%,-50%)', font: 'calc(max(11px, var(--fmin, 0px)) * var(--s, 1)) monospace', color: '#00e5ff', background: '#000a', padding: '1px 3px', display: 'none' });
      this.hud.labels.appendChild(el);
      this.debugLabels.push({ el, at: new THREE.Vector3((z.rect.x + z.rect.w / 2) * C, 0.1, (z.rect.y + z.rect.h / 2) * C) });
    }
  }

  // ---------- wayfinding ----------

  /** A yellow frame on the floor around whatever you just walked to from the notepad. */
  private buildFlashRing() {
    this.flashRing = new THREE.Group();
    const mat = new THREE.MeshBasicMaterial({ color: 0xffd34d, transparent: true, opacity: 0, depthWrite: false });
    for (let i = 0; i < 4; i++) this.flashRing.add(new THREE.Mesh(new THREE.BoxGeometry(1, 0.04, 1), mat));
    this.flashRing.visible = false;
    this.scene.add(this.flashRing);
  }

  private updateFlash(dt: number) {
    const f = this.flash;
    if (!f) return;
    f.t += dt;
    const v = this.built.objects.get(f.id)!;
    const k = f.t / 1.2;
    if (k >= 1) { this.flash = null; this.flashRing.visible = false; v.group.scale.set(1, 1, 1); return; }
    const m = 0.18 + k * 0.25, b = v.box, w = b.maxX - b.minX + m * 2, d = b.maxZ - b.minZ + m * 2, t = 0.1;
    const [n, s, e, wst] = this.flashRing.children as THREE.Mesh[];
    n.scale.set(w, 1, t); n.position.set(0, 0, -d / 2);
    s.scale.set(w, 1, t); s.position.set(0, 0, d / 2);
    e.scale.set(t, 1, d); e.position.set(w / 2, 0, 0);
    wst.scale.set(t, 1, d); wst.position.set(-w / 2, 0, 0);
    this.flashRing.position.set((b.minX + b.maxX) / 2, 0.03, (b.minZ + b.maxZ) / 2);
    this.flashRing.visible = true;
    (n.material as THREE.MeshBasicMaterial).opacity = 1 - k;
    const bounce = Math.sin(Math.min(1, f.t / 0.35) * Math.PI) * 0.1;
    v.group.scale.set(1 + bounce * 0.4, 1 + bounce, 1 + bounce * 0.4);
  }

  /** Dotted path along the walk we just planned (a notepad line was tapped). */
  private layTrail() {
    const p = this.path!;
    this.trail.set([{ x: this.pos.x, z: this.pos.z }, ...p.slice(this.pathIdx).map(c => ({ x: (c.x + 0.5) * C, z: (c.y + 0.5) * C }))]);
    this.trailPath = p;
  }

  /**
   * The notepad trail follows the walk (re-laid if it replans) and fades when the walk ends. On the
   * first day, when no walk is on, a trail points at the next tour stop and keeps up as you wander.
   */
  private updateTrail(dt: number) {
    if (this.trailPath) {
      if (!this.path) { this.trail.clear(); this.trailPath = null; }
      else if (this.path !== this.trailPath) this.layTrail();
    } else if (tourActive(this.w) && !this.paused && this.g.phase === 'day') {
      const next = TOUR.find(t => !this.w.tour!.visited.includes(t.id))?.id ?? null;
      this.guideT -= dt;
      const stale = next !== this.guideFor || (this.guideT <= 0 && (!this.trail.active || this.trail.offBy(this.pos.x, this.pos.z) > 1.2));
      if (next && stale) {
        this.guideFor = next; this.guideT = 0.6;
        const r = objectById(next).rect, ring: P[] = [];
        for (let y = r.y - 1; y <= r.y + r.h; y++) for (let x = r.x - 1; x <= r.x + r.w; x++) {
          if (x < r.x || x >= r.x + r.w || y < r.y || y >= r.y + r.h) ring.push({ x, y });
        }
        const found = this.inRange(next) ? null : findPath(COLS, ROWS, this.walkable, this.cell(), ring);
        if (found) this.trail.set([{ x: this.pos.x, z: this.pos.z }, ...smooth(this.walkable, found).slice(1).map(c => ({ x: (c.x + 0.5) * C, z: (c.y + 0.5) * C }))]);
        else this.trail.clear();
      }
    } else if (this.guideFor) { this.guideFor = null; this.trail.clear(); }
    this.trail.update(dt, this.pos.x, this.pos.z);
  }

  private say(text: string) { this.bubbleText = text; this.bubbleT = holdSeconds(text); }

  /** What you can do with a can lying about: pick it up, if your hands are free. */
  private canActions(id: number): Action[] {
    const g = this.g, w = this.w, c = g.cans.find(x => x.id === id);
    if (!c || c.held || g.heldCan || w.carrying !== null) return [];
    return [{ label: c.fill > 0 ? 'Pick up the beer' : 'Pick up the empty', done: c.fill > 0 ? 'Picked the beer back up' : 'Picked up an empty', run: () => {
      if (!g.pickUpCan(id)) return "Can't pick it up";
      delete w.canSpots![id];
    } }];
  }

  /** The can in your hand goes down at your feet, a little in front. */
  /** A short rumble on the pad when a fire starts, the bit goes, or the ute clips the door (Settings can turn it off). */
  private rumbleFor(g: Game) {
    const r = this.rumbled;
    const on = SETTINGS.rumble && this.input.kind === 'pad';
    if (g.fire && g.fire.id !== r.fire) { r.fire = g.fire.id; if (on) rumble(0.8, 0.5, 450); }
    // (no bit snaps in the game: the bit's fault is 'chipping', a dull or wrong bit)
    if (g.fault && g.fault !== r.fault) { r.fault = g.fault; if (on && g.fault.def.id === 'chipping') rumble(0.5, 0.9, 300); }
    const ute = g.dockBlocked;
    if (ute && !r.ute && on) rumble(1, 0.6, 600);
    r.ute = ute;
  }

  /** The can chip, or X on a pad: put down what's in your hands where you stand. */
  private hudPutDown() {
    if (this.w.carrying === 'extinguisher') { this.putExtDown(); this.player.hop(); logEvent(this.w, 'Put the extinguisher down'); this.save(); return; }
    if (this.w.carrying === 'sheet') { this.putSheetDown(); this.player.hop(); logEvent(this.w, 'Put the sheet down'); this.save(); return; }
    if (this.g.heldCan) { this.putCanDown(); this.player.hop(); logEvent(this.w, 'Put the can down'); this.save(); }
  }

  private putCanDown() {
    const c = this.g.putDownCan();
    if (!c) return;
    const w = this.w, side = (c.id % 3 - 1) * 0.12;
    (w.canSpots ??= {})[c.id] = this.dropAt(this.pos.x + w.fx * 0.3 - w.fy * side, this.pos.z + w.fy * 0.3 + w.fx * side, WORLD.dropRadius.can);
  }

  /** Where a thing put down at (tx, tz) lands: there, or nearer your feet if that's in a wall or a machine. */
  private dropAt(tx: number, tz: number, r: number) {
    return dropSpot(this.pos.x, this.pos.z, tx, tz, r, this.boxes(), (x, z) => this.walkable(Math.floor(x / C), Math.floor(z / C)));
  }

  // ---------- the extinguisher, carried like a can (playtest 1) ----------

  /** Pick up an extinguisher that's been put down, if your hands are free (a can in them goes down first). */
  private extActions(h: Hook): Action[] {
    const g = this.g, w = this.w;
    if (extPlace(g, w, h).at !== 'down' || w.carrying !== null || !g.canAct) return [];
    return [{ label: 'Pick up the extinguisher', twoHands: true, done: 'Picked up the extinguisher', run: () => {
      if (!w.extAt?.[h] || w.carrying !== null) return "Can't pick it up";
      delete w.extAt[h]; w.carrying = 'extinguisher'; w.extinguisherFrom = h;
    } }];
  }

  /** The extinguisher in your hands goes down at your feet, a little in front; it stays there till you pick it up. */
  private putExtDown() {
    const w = this.w;
    if (w.carrying !== 'extinguisher' || !w.extinguisherFrom) return;
    (w.extAt ??= {})[w.extinguisherFrom] = this.dropAt(this.pos.x + w.fx * 0.35, this.pos.z + w.fy * 0.35, WORLD.dropRadius.extinguisher);
    w.carrying = null; w.extinguisherFrom = null;
  }

  // ---------- the sheet, put down anywhere ----------

  /** The sheet in your hands goes down on the floor a little in front of you (still the one taken off the pallet). */
  private putSheetDown() {
    const w = this.w;
    if (w.carrying !== 'sheet') return;
    w.sheetAt = this.dropAt(this.pos.x + w.fx * 0.5, this.pos.z + w.fy * 0.5, WORLD.dropRadius.sheet);
    w.carrying = null;
  }

  /** Pick the sheet back up off the floor, if your hands are free (a can in them goes down first). */
  private sheetActions(): Action[] {
    const w = this.w;
    if (!w.sheetAt || w.carrying !== null || !this.g.canAct) return [];
    return [{ label: 'Pick up the sheet', twoHands: true, done: 'Picked the sheet back up', run: () => {
      if (!w.sheetAt || w.carrying !== null) return "Can't pick it up";
      w.sheetAt = null; w.carrying = 'sheet';
    } }];
  }

  private updateSheet() {
    const at = this.w.sheetAt;
    if (!at) { if (this.sheetMesh) { removeAndDispose(this.sheetMesh); this.sheetMesh = null; } return; }
    if (!this.sheetMesh) {
      const m = new THREE.Group();
      const board = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.04, 0.6), new THREE.MeshToonMaterial({ color: 0xc9a56a, gradientMap: toonRamp() })); board.position.y = 0.03; board.castShadow = true;
      const hitbox = new THREE.Mesh(new THREE.BoxGeometry(1, 0.5, 0.8), new THREE.MeshBasicMaterial({ visible: false })); hitbox.position.y = 0.2;
      m.add(board, hitbox);
      m.userData.isSheet = true;
      this.scene.add(m);
      this.sheetMesh = m;
    }
    this.sheetMesh.position.set(at.x, 0, at.z);
  }

  private pickSheet(lx: number, ly: number): boolean {
    if (!this.sheetMesh) return false;
    this.raycaster.setFromCamera(this.ndc(lx, ly), this.camera);
    return this.raycaster.intersectObject(this.sheetMesh, true).length > 0;
  }

  // updatePointers asks for the nearest extinguisher every frame of a fire; the answer only moves when you do
  // (or an extinguisher does), and each ask is a pathfind per hook — cached on (your cell, where the extinguishers are).
  private extCache: { key: string; val: { h: Hook; x: number; z: number; down: boolean } | null } | null = null;
  private nearestExtCached() {
    const c = this.cell();
    const key = `${c.x},${c.y}|${JSON.stringify(this.w.extAt ?? {})}|${JSON.stringify(this.w.hooks)}`;
    if (this.extCache?.key !== key) this.extCache = { key, val: this.nearestExt() };
    return this.extCache.val;
  }

  /** The nearest extinguisher you could grab (on a hook or put down), by the walk there. */
  private nearestExt(): { h: Hook; x: number; z: number; down: boolean } | null {
    const g = this.g, w = this.w;
    let best: { h: Hook; x: number; z: number; down: boolean } | null = null, bestLen = Infinity;
    for (const { hook: h, id } of HOOKS) {
      const p = extPlace(g, w, h);
      let at: { x: number; z: number } | null = null;
      if (p.at === 'down') at = p;
      else if (p.at === 'hook') { const v = this.built.objects.get(id)!; at = { x: v.centre.x, z: v.centre.z }; }
      if (!at) continue;
      const tx = Math.floor(at.x / C), ty = Math.floor(at.z / C), ring: P[] = [];
      for (let y = ty - 2; y <= ty + 2; y++) for (let x = tx - 2; x <= tx + 2; x++) ring.push({ x, y });
      const path = findPath(COLS, ROWS, this.walkable, this.cell(), ring);
      const len = path ? path.length : Infinity;
      if (len < bestLen) { bestLen = len; best = { h, x: at.x, z: at.z, down: p.at === 'down' }; }
    }
    return best;
  }

  /** Where an extinguisher is, in words, for the day log. */
  private extWords(h: Hook): string {
    const p = extPlace(this.g, this.w, h);
    if (p.at === 'held') return 'in your hands';
    const spot = p.at === 'down' ? { x: p.x, z: p.z } : (() => { const v = this.built.objects.get(HOOKS.find(x => x.hook === h)!.id)!; return { x: v.centre.x, z: v.centre.z }; })();
    const cx = Math.floor(spot.x / C), cy = Math.floor(spot.z / C), zone = zoneAt(cx, cy)?.name ?? 'outside';
    // the nearest thing with a name, if it's close
    let near: string | null = null, nd = 2.5;
    for (const o of OBJECTS) {
      if (o.id === 'extinguisher' || o.id === 'exhaustExtinguisher' || o.id === 'spareExtinguisher' || o.id === 'duct') continue;
      const v = this.built.objects.get(o.id); if (!v || !v.group.visible) continue;
      const d = Math.hypot(v.centre.x - spot.x, v.centre.z - spot.z);
      if (d < nd) { nd = d; near = o.name.toLowerCase(); }
    }
    const where = `${zone.toLowerCase()}${near ? `, by the ${near}` : ''}`;
    return p.at === 'hook' ? `on its hook (${where})` : `on the floor (${where})`;
  }

  /** A fire's just started: the day log says where the extinguisher was (each one in the shed). */
  private logFireStart() {
    const g = this.g, f = g.phase === 'day' ? g.fire : null;
    if (!f || f.id === this.fireLogged) return;
    this.fireLogged = f.id;
    const kit = HOOKS.filter(x => extPlace(g, this.w, x.hook).at !== 'none').map(x => `${x.hook === 'wall' ? 'extinguisher' : 'exhaust extinguisher'} ${this.extWords(x.hook)}`);
    g.worldLog(`Fire in the exhaust (bag ${Math.round((1 - g.wear.filter) * 100)}% full). ${kit.length ? kit.join('; ') : 'No extinguisher to hand'}.`, 'bad');
  }

  /** A mesh per extinguisher that's been put down (tap it to walk over and pick it up). */
  private updateExts() {
    const g = this.g, w = this.w;
    const down = new Map(HOOKS.map(x => [x.hook, extPlace(g, w, x.hook)] as const).filter(([, p]) => p.at === 'down') as [Hook, { at: 'down'; x: number; z: number }][]);
    for (const [h, m] of this.extMeshes) if (!down.has(h)) { removeAndDispose(m); this.extMeshes.delete(h); }
    for (const [h, p] of down) {
      let m = this.extMeshes.get(h);
      if (!m) {
        m = new THREE.Group();
        const red = new THREE.MeshToonMaterial({ color: 0xc0281e, gradientMap: toonRamp() });
        const body = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.5, 10), red); body.position.y = 0.25; body.castShadow = true;
        const head = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 0.16), new THREE.MeshToonMaterial({ color: 0x2a2a2e, gradientMap: toonRamp() })); head.position.set(0, 0.54, 0.03);
        const hitbox = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.8, 0.6), new THREE.MeshBasicMaterial({ visible: false })); hitbox.position.y = 0.35;
        m.add(body, head, hitbox);
        m.userData.extHook = h;
        this.scene.add(m);
        this.extMeshes.set(h, m);
      }
      m.position.set(p.x, 0, p.z);
    }
  }

  private pickExt(lx: number, ly: number): Hook | null {
    if (!this.extMeshes.size) return null;
    this.raycaster.setFromCamera(this.ndc(lx, ly), this.camera);
    const hit = this.raycaster.intersectObjects([...this.extMeshes.values()], true)[0];
    let o: THREE.Object3D | null = hit?.object ?? null;
    while (o && o.userData.extHook === undefined) o = o.parent;
    return o ? (o.userData.extHook as Hook) : null;
  }

  /** A mesh per can that's been put down: standing if there's beer in it, on its side when it's empty. */
  private updateCans() {
    const g = this.g, w = this.w;
    const down = new Map(g.cans.filter(c => !c.held && w.canSpots?.[c.id]).map(c => [c.id, c]));
    for (const [id, m] of this.canMeshes) if (!down.has(id)) { removeAndDispose(m); this.canMeshes.delete(id); }
    for (const [id, c] of down) {
      let m = this.canMeshes.get(id);
      if (!m) {
        m = new THREE.Group();
        const body = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.15, 8), new THREE.MeshToonMaterial({ color: 0xc0281e, gradientMap: toonRamp() }));
        body.castShadow = true;
        const hitbox = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 0.5), new THREE.MeshBasicMaterial({ visible: false }));
        hitbox.position.y = 0.2;
        m.add(body, hitbox);
        m.userData.canId = id;
        this.scene.add(m);
        this.canMeshes.set(id, m);
      }
      const spot = w.canSpots![id];
      const body = m.children[0] as THREE.Mesh;
      const empty = c.fill <= 0;
      body.rotation.z = empty ? Math.PI / 2 : 0;
      body.position.y = empty ? 0.06 : 0.075;
      (body.material as THREE.MeshToonMaterial).color.setHex(empty ? 0x8a6a62 : c.warm ? 0xb05a3a : 0xc0281e);
      m.position.set(spot.x, 0, spot.z);
    }
  }

  /** "None left" over your head after reaching for ply that isn't there. */
  private updateBubble(dt: number) {
    this.bubbleT = Math.max(0, this.bubbleT - (this.paused ? 0 : dt));
    const b = this.hud.bubble;
    if (this.bubbleT <= 0) { b.style.display = 'none'; return; }
    const p = this.project(new THREE.Vector3(this.pos.x, 1.35, this.pos.z));
    b.textContent = this.bubbleText;
    b.style.display = 'block';
    b.style.left = `${p.x.toFixed(1)}px`; b.style.top = `${p.y.toFixed(1)}px`;
  }

  /** What the visiting mate's come up to say, over their head until you answer (or they give up and start yarning). */
  private updateMateBubble() {
    const g = this.g, b = this.hud.mateBubble;
    const mate = g.phase === 'day' ? g.distractions.find(d => d.kind === 'friend') : undefined;
    const text = mate?.ask?.text;
    if (!text) this.mateBubbleAway = null;
    if (!text || this.paused || text === this.mateBubbleAway) { b.style.display = 'none'; return; }
    const p = this.project(this.built.mate.position.clone().setY(1.4));
    if (b.textContent !== text) b.textContent = text;
    const display = p.behind ? 'none' : 'block';
    if (b.style.display !== display) b.style.display = display;
    // its size is measured when its words (or the screen) change, not every frame
    const sz = this.mateBubbleSize, key = `${text}|${this.vw}|${this.vh}`;
    if (!p.behind && sz.key !== key) { sz.key = key; sz.w = b.offsetWidth; sz.h = b.offsetHeight; }
    // keep the whole bubble on screen, even when the mate's at the edge (their pointer shows where)
    const half = sz.w / 2 + 6;
    const x = Math.max(this.coverLeft + half, Math.min(this.vw - half, p.x));
    let y = Math.max(sz.h + 80, Math.min(this.vh - 20, p.y)); // (its bottom: the bubble hangs up from here)
    // his answer buttons are up: the bubble clears the stack — above it, or under it if there's no room above
    const lbl = this.labelEls.find(l => l.id === `visitor-${mate!.id}`);
    if (lbl && lbl.shown && lbl.btns.length) {
      const stackBottom = lbl.y, stackTop = stackBottom - lbl.h;
      y = stackTop - 8 >= sz.h + 80 ? Math.min(y, stackTop - 8) : Math.max(y, stackBottom + 8 + sz.h);
    }
    b.style.left = `${x.toFixed(1)}px`; b.style.top = `${y.toFixed(1)}px`;
  }

  /** Walk the visiting mate: Game says where they want to be; they keep out of your way. */
  private updateVisitor(dt: number) {
    const mate = this.g.phase === 'day' ? this.g.distractions.find(d => d.kind === 'friend') : undefined;
    let route: { x: number; z: number }[] = [];
    if (this.path) route = this.path.slice(this.pathIdx).map(t => ({ x: (t.x + 0.5) * C, z: (t.y + 0.5) * C }));
    else if (Math.hypot(this.vel.x, this.vel.z) > 0.3) route = [{ x: this.pos.x + this.vel.x * 0.6, z: this.pos.z + this.vel.z * 0.6 }]; // on the stick: just ahead
    // his beer's in your hand: he comes over for it rather than wandering off
    this.visitor.comeOver = !!mate && this.mateVisit.beerFor === mate.id && (this.g.heldCan?.fill ?? 0) >= 1;
    this.visitor.update(this.paused ? 0 : dt, this.time, mate, { x: this.pos.x, z: this.pos.z, route });
  }

  /** Crisp lettering over each doorway's sign (the 3D sign is only a few pixels at this resolution). */
  private buildSigns() {
    for (const d of this.built.doorways) {
      const el = document.createElement('div');
      el.className = 'sign';
      el.textContent = d.def.sign;
      el.style.display = 'none';
      this.hud.labels.appendChild(el);
      this.signEls.push(el);
    }
  }

  /** Signs show when they're on screen and near you; the office door glows while the phone rings. */
  private updateSigns(dt: number) {
    const show = this.g.phase === 'day' && !this.hud.summaryShowing && !this.hud.modalOpen && !this.kerr.showing && !this.callCard.showing; // (never over a card)
    this.built.doorways.forEach((d, i) => {
      const el = this.signEls[i];
      const p = this.project(d.signAt);
      const near = Math.hypot(d.signAt.x - this.pos.x, d.signAt.z - this.pos.z) < 11;
      const vis = show && near && !p.behind && p.x > this.coverLeft + 40 && p.x < this.vw - 10 && p.y > 60 && p.y < this.vh - 10; // (never over the pinned notepad)
      el.style.display = vis ? 'block' : 'none';
      if (vis) { el.style.left = `${p.x.toFixed(1)}px`; el.style.top = `${p.y.toFixed(1)}px`; }
    });
    const ringing = this.g.phase === 'day' && (this.g.distractions.some(d => d.kind === 'phone' || d.kind === 'bank') || this.g.dennisRinging);
    this.spillLevel += ((ringing ? 1 : 0) - this.spillLevel) * Math.min(1, 3 * dt);
    for (const d of this.built.doorways) {
      if (!d.spill) continue;
      const k = this.spillLevel * (ringOn(this.time) ? 1 : 0.8);
      d.spill.mesh.visible = k > 0.01;
      d.spill.mat.opacity = k * 0.9;
      if (d.spill.lamp) d.spill.lamp.intensity = k * 10;
    }
  }

  /** Small icons on the screen edge pointing at problems you can't see. */
  private updatePointers() {
    const g = this.g, w = this.w;
    const list: { key: string; icon: string; x: number; y: number; angle: number; ring: boolean }[] = [];
    if (this.time < this.snapHoldUntil) return; // just snapped back to 1x: a beat before the pointers move
    if (g.phase === 'day' && !this.paused && !this.hud.summaryShowing) {
      const at = (id: ObjectId) => { const v = this.built.objects.get(id)!; return new THREE.Vector3(v.centre.x, v.def.height, v.centre.z); };
      const problems: { key: string; icon: string; pos: THREE.Vector3; ring?: boolean }[] = [];
      if (g.distractions.some(d => d.kind === 'phone' || d.kind === 'bank')) problems.push({ key: 'phone', icon: '📞', pos: at('phone'), ring: true });
      if (g.fire) problems.push({ key: 'fire', icon: '🔥', pos: at('exhaust') });
      if (g.fire && w.carrying !== 'extinguisher') { const e = this.nearestExtCached(); if (e) problems.push({ key: 'ext', icon: '🧯', pos: new THREE.Vector3(e.x, 0.6, e.z), ring: true }); }
      // a fault points where it needs you next: the extractor, the bit rack, the skip — not just the machine
      const ft = faultTarget(g, w);
      if (ft) problems.push({ key: 'fault', icon: '🔧', pos: at(ft) });
      if (g.truckOnApron || g.distractions.some(d => d.kind === 'courier')) problems.push({ key: 'truck', icon: '🚚', pos: this.built.vehicles.truck.position.clone().setY(1.5) });
      else if (w.utePresent) problems.push({ key: 'ute', icon: '🛻', pos: this.built.vehicles.ute.position.clone().setY(1.2) });
      if (g.distractions.some(d => d.kind === 'friend' && d.ask)) problems.push({ key: 'mate', icon: '🙋', pos: this.built.mate.position.clone().setY(1) });
      // today's rare event: its tell, then where it's waiting for you
      const r = g.rare;
      if (r?.phase === 'tell') problems.push({ key: 'rare', icon: r.id === 'council' ? '📋' : r.id === 'bigJob' ? '💼' : '🛻', pos: at(r.id === 'bigJob' ? 'phone' : 'rollerDoor'), ring: true });
      else if (g.inspectorWaiting) problems.push({ key: 'rare', icon: '📋', pos: this.built.inspector.position.clone().setY(1.2) });
      else if (g.dockBlocked) problems.push({ key: 'rare', icon: '🚧', pos: at('rollerDoor') });
      const left = Math.max(0, this.coverLeft), u = this.hud.unit;
      // (inside the TV safe area in landscape: 5% of each edge)
      const tv = this.hud.tvSafe;
      const cx = (left + this.vw) / 2, cy = this.vh / 2, minX = left + 26 * u + (left ? 0 : tv.x), maxX = this.vw - 26 * u - tv.x, minY = 130 * u + tv.y, maxY = this.vh - 70 * u - tv.y;
      for (const pb of problems) {
        const p = pb.pos.clone().project(this.camera);
        let sx = (p.x + 1) / 2 * this.vw, sy = (1 - p.y) / 2 * this.vh;
        const behind = p.z > 1;
        if (!behind && sx > left + 16 && sx < this.vw - 16 && sy > 70 && sy < this.vh - 16) continue; // on screen: no pointer
        let dx = sx - cx, dy = sy - cy;
        if (behind) { dx = -dx; dy = -dy; }
        if (!dx && !dy) dy = 1;
        // slide out from the centre along that direction until we hit the inset edge
        const k = Math.min(dx > 0 ? (maxX - cx) / dx : dx < 0 ? (minX - cx) / dx : Infinity, dy > 0 ? (maxY - cy) / dy : dy < 0 ? (minY - cy) / dy : Infinity);
        sx = cx + dx * k; sy = cy + dy * k;
        list.push({ key: pb.key, icon: pb.icon, x: sx, y: sy, angle: Math.atan2(dy, dx), ring: !!pb.ring && ringOn(this.time) });
      }
    }
    this.hud.setPointers(list);
  }

  /**
   * Today's rare event, in the shed: the inspector on foot (the walk-round counts while you're with them), the wall
   * extinguisher's state for the inspection, and the cues — heard every couple of seconds through the tell, and once
   * as it lands (a crunch for the ute).
   */
  private updateRare(dt: number) {
    const g = this.g, w = this.w;
    g.extinguisherAway = w.hooks.wall === false;
    this.inspector.update(this.paused ? 0 : dt, g, { x: this.pos.x, z: this.pos.z });
    const r = g.phase === 'day' && !this.paused ? g.rare : null;
    const key = r ? `${r.id}:${r.phase}` : '';
    if (!r || (r.phase !== 'tell' && r.phase !== 'live')) { this.rareSeen = r ? { key, at: this.time } : null; return; }
    const landed = r.phase === 'live' && this.rareSeen?.key !== key;
    const kind = r.id === 'council' ? 'knock' : r.id === 'bigJob' ? 'buzz' : 'beeper';
    const every = r.id === 'uteClip' ? 1 : 2.5;
    let play: 'knock' | 'buzz' | 'beeper' | 'crunch' | null = null;
    if (landed) play = r.id === 'uteClip' ? 'crunch' : r.id === 'council' ? 'knock' : null;
    else if (r.phase === 'tell' && (this.rareSeen?.key !== key || this.time - this.rareSeen.at >= every)) play = kind;
    if (this.rareSeen?.key !== key || play) this.rareSeen = { key, at: this.time };
    if (!play) return;
    const src = this.built.objects.get(r.id === 'bigJob' ? 'phone' : 'rollerDoor')!.centre;
    const dx = src.x - this.pos.x, dz = src.z - this.pos.z, dist = Math.hypot(dx, dz) || 1;
    const pan = (dx * Math.cos(this.camYaw) - dz * Math.sin(this.camYaw)) / dist;
    this.ring.cue(play, pan, THREE.MathUtils.clamp(1 - dist / 32, 0.15, 1));
  }

  /** The phone, heard from where you are: panned toward the office, quieter further away. */
  private updateRing() {
    const g = this.g;
    const ringing = g.phase === 'day' && !this.paused && !this.hud.summaryShowing && (g.distractions.some(d => d.kind === 'phone' || d.kind === 'bank') || g.dennisRinging);
    const ph = this.built.objects.get('phone')!.centre;
    const dx = ph.x - this.pos.x, dz = ph.z - this.pos.z, dist = Math.hypot(dx, dz) || 1;
    const right = { x: Math.cos(this.camYaw), z: -Math.sin(this.camYaw) };
    const pan = (dx * right.x + dz * right.z) / dist;
    const volume = THREE.MathUtils.clamp(1 - dist / 32, 0.12, 1);
    this.ring.update(ringing && this.time >= this.snapHoldUntil, this.time, pan, volume * SETTINGS.sound); // (a beat after a snap back to 1x)
    // the compressor, hissing away: its pitch drops as water builds up in the tank
    const h = WORLD.hiss, cp = this.built.objects.get('compressor')!.centre;
    const cx = cp.x - this.pos.x, cz = cp.z - this.pos.z, cd = Math.hypot(cx, cz) || 1;
    const freq = g.compressorDue ? h.due : h.high - h.perSheet * g.compressorSheets;
    const live = g.phase === 'day' && !this.paused && !this.hud.summaryShowing;
    this.ring.hiss(freq, live ? h.volume * THREE.MathUtils.clamp(1 - cd / h.reach, 0.1, 1) : 0, (cx * right.x + cz * right.z) / cd);
  }
  /** For tests: the compressor's hiss now. */
  get hissNow() { return this.ring.hissNow; }
  get sound() { return this.ring.state; }

  // ---------- pause and save ----------

  setPaused(p: boolean) {
    this.paused = p;
    this.hud?.setPaused(p);
    this.acc = 0;
    if (p) { this.labelHoldId = this.objectHoldId = null; this.stopWalking(); this.stickVec = { x: 0, y: 0 }; this.hud?.hideStick(); }
    this.labelSig = '';
    this.save();
  }
  get isPaused() { return this.paused; }

  // ---------- restart day, quit ----------

  /** This morning, kept: the save as it was when the day opened (only the lease keeps days; the daily is one day, replayed from its seed). */
  private snapDay() {
    if (this.mode === 'daily') return;
    writeSave(this.g, this.w);
    const raw = getItem(KEYS.save); if (raw) setItem(KEYS.daystart, JSON.stringify({ day: this.g.dayIndex, seed: this.g.seed, raw })); // (blocked: no restart)
  }
  /** A game starting at the day's open (not one loaded mid-day) has a morning to go back to. */
  private snapFirstMorning() {
    if (this.mode !== 'daily' && !this.daySnap() && this.g.minute <= CONFIG.clock.startHour * 60) this.snapDay();
    this.hud.setRestartable(this.mode !== 'daily' && !!this.daySnap());
  }
  private daySnap(): string | null {
    const s = getJson(KEYS.daystart, isObject); return s && s.day === this.g.dayIndex && s.seed === this.g.seed && typeof s.raw === 'string' ? s.raw : null;
  }

  /** Back to this morning: the day-start save comes back and the page reloads onto it (no title). */
  private restartDay() {
    const raw = this.daySnap(); if (!raw) return;
    if (!setItem(KEYS.save, raw)) return; setItem(KEYS.boot, 'resume', 'session');
    this.leaving = true;
    location.reload();
  }

  /** Out to the title: saved as it stands, the clock stopped. */
  private quitToTitle() {
    this.save();
    if (this.mode === 'daily') location.search = ''; else location.reload();
  }
  private save() { if (this.mode !== 'daily' && !this.title && !this.leaving) writeSave(this.g, this.w); } // the daily keeps nothing but its result; the title saves nothing (a game you haven't started isn't one to Continue)

  // ---------- test hooks (window.kirScene) ----------

  /** CSS-pixel screen position of a world point. */
  screenOfPoint(x: number, y: number, z: number) {
    const p = this.project(new THREE.Vector3(x, y, z));
    return { x: p.x, y: p.y }; // the canvas fills the viewport: its px are CSS px
  }
  screenOf(id: ObjectId) { const v = this.built.objects.get(id)!; return this.screenOfPoint(v.centre.x, v.def.height * 0.6, v.centre.z); }
  onScreen(id: ObjectId) {
    const v = this.built.objects.get(id)!, p = this.project(new THREE.Vector3(v.centre.x, v.def.height * 0.6, v.centre.z));
    return !p.behind && p.x > 20 && p.x < this.vw - 20 && p.y > 90 && p.y < this.vh - 20;
  }
  labelScreens() {
    return [...this.hud.labels.querySelectorAll<HTMLButtonElement>('.lbl button')].map(b => {
      const r = b.getBoundingClientRect();
      return { text: b.textContent ?? '', x: r.left + r.width / 2, y: r.top + r.height / 2 };
    });
  }
  pressLabel(text: string) {
    const b = [...this.hud.labels.querySelectorAll<HTMLButtonElement>('.lbl button')].find(x => x.textContent === text);
    if (!b) return false;
    b.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    window.dispatchEvent(new PointerEvent('pointerup'));
    return true;
  }
  get playerPos() { return { x: this.pos.x, z: this.pos.z, tile: this.cell(), zone: zoneAt(this.cell().x, this.cell().y)?.name ?? null }; }
  get walking() { return !!this.path; }
}
