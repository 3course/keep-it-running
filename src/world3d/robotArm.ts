// The robot loading arm (upgrade 'robotArm', CONFIG.robotArm): a yellow two-link arm on the router's back corner. While
// Game has it loading (g.armLoading) it swings to the ply pallet, lifts a sheet, lays it on the bed, clamps it and goes
// back to rest; the sheet on the bed appears when it lets go (App.syncWorld adopts the job then). Plain boxes, one yaw and
// two pitch joints solved by hand (a planar two-link reach); rebuilt never, disposed with the scene.
import * as THREE from 'three';
import type { Game } from '../sim/Game.js';
import { objectById } from '../world/layout.js';
import { WORLD } from '../world/worldConfig.js';
import { boxAt, toon } from './build.js';
import { removeAndDispose } from './dispose.js';

const C = WORLD.cell;
const L1 = 1.7, L2 = 1.7;
const YELLOW = 0xf2b705, DARK = 0x2b2e33, SHEET = 0xd9bd8a;

type P = { x: number; y: number; z: number };
const lerp = (a: P, b: P, t: number): P => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t });

export class RobotArmView {
  private root = new THREE.Group();
  private built = false;
  private yaw!: THREE.Group; private shoulder!: THREE.Group; private elbow!: THREE.Group; private wrist!: THREE.Group;
  private carried!: THREE.Mesh; private clamps: THREE.Mesh[] = [];
  private base = new THREE.Vector3();
  private cur: P = { x: 0, y: 2, z: 0 };
  private total = 0; private t = 0; private clampJob: number | null = null;

  constructor(private scene: THREE.Scene, private g: Game) { scene.add(this.root); }

  private build() {
    this.built = true;
    const m = objectById('machine'), r = m.rect;
    this.base.set(r.x * C + 0.6, m.height, r.y * C + 0.6);
    this.root.position.copy(this.base);
    this.root.add(boxAt(0.6, 0.3, 0.6, DARK, 0, 0), boxAt(0.4, 0.45, 0.4, YELLOW, 0, 0.3));
    this.yaw = new THREE.Group(); this.yaw.position.y = 0.75; this.root.add(this.yaw);
    this.yaw.add(boxAt(0.34, 0.34, 0.34, DARK, 0, -0.17));
    this.shoulder = new THREE.Group(); this.yaw.add(this.shoulder);
    this.shoulder.add(boxAt(0.24, 0.24, L1, YELLOW, 0, -0.12, L1 / 2));
    this.elbow = new THREE.Group(); this.elbow.position.z = L1; this.shoulder.add(this.elbow);
    this.elbow.add(boxAt(0.3, 0.3, 0.3, DARK, 0, -0.15), boxAt(0.2, 0.2, L2, YELLOW, 0, -0.1, L2 / 2));
    this.wrist = new THREE.Group(); this.wrist.position.z = L2; this.elbow.add(this.wrist);
    this.wrist.add(boxAt(0.14, 0.3, 0.14, DARK, 0, -0.3), boxAt(0.9, 0.06, 0.6, DARK, 0, -0.36)); // the vacuum pad
    this.carried = boxAt(1.2, 0.04, 0.6, SHEET, 0, -0.42) as THREE.Mesh; this.carried.visible = false; this.wrist.add(this.carried);
    // four clamps at the bed's corners, shown once the arm has put them on
    const bx = (r.x + r.w / 2) * C, bz = (r.y + r.h / 2) * C;
    for (const [dx, dz] of [[-1.3, -0.7], [1.3, -0.7], [-1.3, 0.7], [1.3, 0.7]]) {
      const c = boxAt(0.22, 0.14, 0.22, toon(0xc0281e), bx + dx - this.base.x, m.height - this.base.y + 0.02, bz + dz - this.base.z) as THREE.Mesh;
      c.visible = false; this.clamps.push(c); this.root.add(c);
    }
  }

  /** The wrist target (world) for how far through the load we are. */
  private target(t: number): P {
    const p = objectById('plyPallet').rect, m = objectById('machine').rect;
    const px = (p.x + p.w / 2) * C, pz = (p.y + p.h / 2) * C, bx = (m.x + m.w / 2) * C, bz = (m.y + m.h / 2) * C;
    const rest: P = { x: this.base.x + 0.9, y: 1.9, z: this.base.z + 0.5 };
    const aP: P = { x: px, y: 1.2, z: pz }, dP: P = { x: px, y: 0.62, z: pz };
    const aB: P = { x: bx, y: 1.7, z: bz }, dB: P = { x: bx, y: 1.22, z: bz };
    const keys: [number, P][] = [[0, rest], [0.2, aP], [0.32, dP], [0.45, aP], [0.65, aB], [0.78, dB], [0.88, aB], [1, rest]];
    for (let i = 1; i < keys.length; i++) if (t <= keys[i][0]) return lerp(keys[i - 1][1], keys[i][1], (t - keys[i - 1][0]) / (keys[i][0] - keys[i - 1][0]));
    return rest;
  }

  private reach(target: P) {
    const sx = this.base.x, sy = this.base.y + 0.75, sz = this.base.z;
    const dx = target.x - sx, dz = target.z - sz;
    this.yaw.rotation.y = Math.atan2(dx, dz);
    const rr = Math.hypot(dx, dz), v = target.y + 0.45 - sy; // (the pad hangs ~0.45 below the wrist)
    const d = Math.min(L1 + L2 - 0.02, Math.max(Math.abs(L1 - L2) + 0.2, Math.hypot(rr, v)));
    const a = Math.atan2(v, rr);
    const t1 = a + Math.acos(Math.min(1, Math.max(-1, (L1 * L1 + d * d - L2 * L2) / (2 * L1 * d))));
    const t2 = -(Math.PI - Math.acos(Math.min(1, Math.max(-1, (L1 * L1 + L2 * L2 - d * d) / (2 * L1 * L2)))));
    this.shoulder.rotation.x = -t1;
    this.elbow.rotation.x = -t2;
    this.wrist.rotation.x = t1 + t2;
  }

  update(dt: number) {
    const g = this.g, owned = g.upgrades.has('robotArm');
    this.root.visible = owned;
    if (!owned) return;
    if (!this.built) { this.build(); this.cur = this.target(0); }
    this.t += dt;
    let prog = 0;
    if (g.armLoading && g.machine === 'loading') {
      this.total = Math.max(this.total, g.loadingRemaining);
      prog = this.total > 0 ? 1 - g.loadingRemaining / this.total : 0;
      this.clampJob = g.current?.id ?? null;
    } else { this.total = 0; }
    const loading = g.armLoading && g.machine === 'loading';
    const goal = loading ? this.target(prog) : { ...this.target(0), y: 1.9 + Math.sin(this.t * 1.3) * 0.04 };
    const k = Math.min(1, dt * (loading ? 9 : 3));
    this.cur = lerp(this.cur, goal, k);
    this.reach(this.cur);
    this.carried.visible = loading && prog > 0.3 && prog < 0.78;
    const cutting = !!g.current && g.clampJobActive(this.clampJob);
    for (const c of this.clamps) c.visible = (loading && prog > 0.84) || cutting;
  }

  dispose() { this.scene.remove(this.root); removeAndDispose(this.root); }
}
