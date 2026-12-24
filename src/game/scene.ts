/** Draws the level and animates the events that the rules report. */
import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { DIRS, type Level } from '../core/level';
import type { Gag } from '../core/parser';
import { beam, carried, doorOpen, laserOn, type GameEvent, type State } from '../core/sim';
import type { Sound } from './audio';

const DOOR_COLOURS = { D: 0x35c9ff, F: 0xffb02e } as const;
const WALL_H = 0.6;

const mat = (color: number, extra: THREE.MeshStandardMaterialParameters = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.15, ...extra });
const glow = (color: number, intensity = 2) =>
  mat(color, { emissive: color, emissiveIntensity: intensity });

function box(w: number, h: number, d: number, m: THREE.Material, r = 0.05) {
  const mesh = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 3, h / 3, d / 3)), m);
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

const ease = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

interface Tween {
  t: number;
  dur: number;
  step: (k: number) => void;
  done: () => void;
}

interface Body {
  mesh: THREE.Object3D;
  body: RAPIER.RigidBody;
}

export class GameScene {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(30, 1, 0.1, 200);
  private composer: EffectComposer;
  private bloom: UnrealBloomPass;
  private sun = new THREE.DirectionalLight(0xfff1dc, 2.4);
  private board = new THREE.Group();
  private world!: RAPIER.World;
  private bodies: Body[] = [];
  private tweens: Tween[] = [];
  private clock = new THREE.Timer();
  private physicsDebt = 0;
  private level!: Level;
  private view!: State;
  private shake = 0;
  private time = 0;

  private robot = new THREE.Group();
  private torso = new THREE.Group();
  private head = new THREE.Group();
  private arms: THREE.Group[] = [];
  private eyes: THREE.Mesh[] = [];
  private robotBody!: RAPIER.RigidBody;
  private crates: THREE.Group[] = [];
  private doors: { mesh: THREE.Object3D; id: 'D' | 'F'; open: boolean }[] = [];
  private plates: { mesh: THREE.Object3D; x: number; y: number }[] = [];
  private pads: { mat: THREE.MeshStandardMaterial; x: number; y: number }[] = [];
  private beams: { core: THREE.Mesh; halo: THREE.Mesh }[] = [];

  private constructor(private host: HTMLElement, private sound: Sound) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    host.appendChild(this.renderer.domElement);
    this.scene.background = new THREE.Color(0x0b1020);
    this.scene.fog = new THREE.Fog(0x0b1020, 30, 60);
    this.scene.add(new THREE.HemisphereLight(0x9db8ff, 0x1a1030, 1.1), this.board);
    this.sun.position.set(-5, 12, 6);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const c = this.sun.shadow.camera;
    c.left = c.bottom = -9;
    c.right = c.top = 9;
    this.sun.shadow.bias = -0.0005;
    this.scene.add(this.sun);
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.4, 0.45, 0.9);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.buildRobot();
    new ResizeObserver(() => this.resize()).observe(host);
    this.renderer.setAnimationLoop(() => this.frame());
  }

  static async create(host: HTMLElement, sound: Sound) {
    await RAPIER.init();
    return new GameScene(host, sound);
  }

  // ---- building ----

  private buildRobot() {
    const shell = mat(0xd5daf0, { roughness: 0.35, metalness: 0.35 });
    const dark = mat(0x2b3050, { roughness: 0.7 });
    const accent = mat(0xff6b4a);
    for (const side of [-1, 1]) {
      const tread = box(0.17, 0.2, 0.66, dark, 0.09);
      tread.position.set(side * 0.27, 0.11, 0);
      this.torso.add(tread);
      const arm = new THREE.Group();
      const upper = box(0.09, 0.09, 0.4, accent);
      upper.position.z = -0.18;
      const hand = box(0.11, 0.16, 0.09, dark);
      hand.position.z = -0.39;
      arm.add(upper, hand);
      arm.position.set(side * 0.31, 0.42, 0);
      this.arms.push(arm);
      this.torso.add(arm);
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.055, 16, 12), glow(0x6cffd8, 1.6));
      eye.position.set(side * 0.1, 0.02, -0.2);
      this.eyes.push(eye);
      this.head.add(eye);
    }
    const chest = box(0.46, 0.34, 0.4, shell, 0.12);
    chest.position.y = 0.37;
    const badge = box(0.16, 0.08, 0.02, accent);
    badge.position.set(0, 0.38, -0.21);
    const skull = box(0.42, 0.27, 0.36, shell, 0.11);
    const visor = box(0.34, 0.15, 0.03, dark);
    visor.position.set(0, 0.01, -0.18);
    const stalk = box(0.025, 0.18, 0.025, dark);
    stalk.position.y = 0.21;
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.05, 12, 8), glow(0xff6b4a, 2.5));
    bulb.position.y = 0.32;
    this.head.add(skull, visor, stalk, bulb);
    this.head.position.y = 0.7;
    this.torso.add(chest, badge, this.head);
    this.robot.add(this.torso);
    this.robot.scale.setScalar(1.2);
  }

  private at(x: number, y: number, h = 0) {
    return new THREE.Vector3(x - (this.level.width - 1) / 2, h, y - (this.level.height - 1) / 2);
  }

  private fixed(x: number, y: number, z: number, hx: number, hy: number, hz: number) {
    this.world.createCollider(RAPIER.ColliderDesc.cuboid(hx, hy, hz).setTranslation(x, y, z));
  }

  private dynamic(mesh: THREE.Object3D, pos: THREE.Vector3, half: THREE.Vector3, restitution = 0.2) {
    const body = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic().setTranslation(pos.x, pos.y, pos.z).setCcdEnabled(true),
    );
    this.world.createCollider(
      RAPIER.ColliderDesc.cuboid(half.x, half.y, half.z).setRestitution(restitution).setFriction(0.8),
      body,
    );
    mesh.position.copy(pos);
    this.board.add(mesh);
    const entry = { mesh, body };
    this.bodies.push(entry);
    return entry;
  }

  private remove(entry: Body) {
    this.world.removeRigidBody(entry.body);
    this.board.remove(entry.mesh);
    this.bodies = this.bodies.filter((b) => b !== entry);
  }

  private makeCrate() {
    const g = new THREE.Group();
    g.add(box(0.62, 0.6, 0.62, mat(0xc98b4b, { roughness: 0.8 })));
    const trim = mat(0x7a4c24, { roughness: 0.8 });
    for (const y of [-0.24, 0.24]) {
      const band = box(0.66, 0.1, 0.66, trim);
      band.position.y = y;
      g.add(band);
    }
    const mark = box(0.22, 0.02, 0.22, glow(0xffd166, 0.5));
    mark.position.y = 0.31;
    g.add(mark);
    return g;
  }

  load(level: Level, state: State) {
    this.cancelTweens();
    this.level = level;
    this.view = state;
    this.board.clear();
    this.bodies = [];
    this.world?.free();
    this.world = new RAPIER.World({ x: 0, y: -12, z: 0 });
    this.crates = [];
    this.doors = [];
    this.plates = [];
    this.pads = [];
    this.beams = [];

    const tiles = [mat(0x2a3358, { roughness: 0.75 }), mat(0x313b66, { roughness: 0.75 })];
    const wall = mat(0x5661a8, { roughness: 0.5 });
    const cap = mat(0x8791e0, { roughness: 0.4 });
    for (let y = 0; y < level.height; y++) {
      for (let x = 0; x < level.width; x++) {
        const i = y * level.width + x;
        if (level.voids[i]) continue;
        const p = this.at(x, y);
        if (level.solid[i]) {
          const block = box(0.98, WALL_H, 0.98, wall, 0.08);
          block.position.set(p.x, WALL_H / 2 - 0.02, p.z);
          const top = box(0.82, 0.05, 0.82, cap, 0.02);
          top.position.set(p.x, WALL_H, p.z);
          this.board.add(block, top);
          this.fixed(p.x, WALL_H / 2, p.z, 0.49, WALL_H / 2, 0.49);
        } else {
          const tile = box(0.96, 0.2, 0.96, tiles[(x + y) % 2], 0.04);
          tile.position.set(p.x, -0.1, p.z);
          this.board.add(tile);
        }
      }
    }
    this.fixed(0, -0.6, 0, level.width / 2, 0.6, level.height / 2);

    for (const pad of level.pads) {
      const m = glow(0x46f08a, 1.2);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.045, 10, 40), m);
      ring.rotation.x = Math.PI / 2;
      ring.position.copy(this.at(pad.x, pad.y, 0.02));
      this.board.add(ring);
      this.pads.push({ mat: m, x: pad.x, y: pad.y });
    }
    for (const p of level.plates) {
      const plate = box(0.66, 0.08, 0.66, glow(DOOR_COLOURS[p.id], 0.6));
      plate.position.copy(this.at(p.x, p.y, 0.04));
      this.board.add(plate);
      this.plates.push({ mesh: plate, x: p.x, y: p.y });
    }
    for (const d of level.doors) {
      const panel = new THREE.Group();
      const slab = box(0.96, 0.8, 0.24, mat(0x394070, { metalness: 0.5 }));
      const stripe = box(0.9, 0.1, 0.27, glow(DOOR_COLOURS[d.id], 1.4));
      stripe.position.y = 0.2;
      panel.add(slab, stripe);
      // Turn the panel so it spans the gap between the two walls around it.
      const solidAt = (x: number, y: number) => level.solid[y * level.width + x];
      if (solidAt(d.x, d.y - 1) && solidAt(d.x, d.y + 1)) panel.rotation.y = Math.PI / 2;
      panel.position.copy(this.at(d.x, d.y, 0.4));
      this.board.add(panel);
      this.doors.push({ mesh: panel, id: d.id, open: false });
    }
    for (const l of level.lasers) {
      const d = DIRS[l.dir];
      const nozzle = box(0.34, 0.2, 0.34, mat(0x222640), 0.06);
      nozzle.position.copy(this.at(l.x + d.x * 0.45, l.y + d.y * 0.45, 0.45));
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.1, 12, 8), glow(0xff2d55, 2));
      eye.position.copy(this.at(l.x + d.x * 0.62, l.y + d.y * 0.62, 0.45));
      const beamMesh = (radius: number, opacity: number) => {
        const m = new THREE.Mesh(
          new THREE.CylinderGeometry(radius, radius, 1, 8, 1, true),
          new THREE.MeshBasicMaterial({
            color: 0xff2d55, transparent: true, opacity, depthWrite: false,
            blending: THREE.AdditiveBlending,
          }),
        );
        m.rotation.set(d.y ? Math.PI / 2 : 0, 0, d.x ? Math.PI / 2 : 0);
        this.board.add(m);
        return m;
      };
      this.board.add(nozzle, eye);
      this.beams.push({ core: beamMesh(0.025, 1), halo: beamMesh(0.09, 0.25) });
    }
    for (const c of state.crates) {
      const crate = this.makeCrate();
      crate.position.copy(this.at(c.x, c.y, 0.3));
      this.board.add(crate);
      this.crates.push(crate);
    }

    // Loose bolts that the robot can kick about.
    const nut = mat(0xaab4d8, { metalness: 0.8, roughness: 0.3 });
    let seed = level.width * 31 + level.height * 7 + level.crates.length;
    const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let n = 0; n < 14; n++) {
      const x = 1 + Math.floor(rand() * (level.width - 2));
      const y = 1 + Math.floor(rand() * (level.height - 2));
      if (level.solid[y * level.width + x]) continue;
      const p = this.at(x, y, 0.08);
      p.x += rand() * 0.7 - 0.35;
      p.z += rand() * 0.7 - 0.35;
      this.dynamic(box(0.1, 0.07, 0.1, nut, 0.02), p, new THREE.Vector3(0.05, 0.035, 0.05));
    }

    this.robotBody = this.world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased());
    this.world.createCollider(RAPIER.ColliderDesc.cylinder(0.3, 0.36), this.robotBody);
    this.robot.visible = true;
    this.robot.position.copy(this.at(state.x, state.y));
    this.robot.rotation.set(0, -state.dir * (Math.PI / 2), 0);
    this.board.add(this.robot);
    this.moveRobotBody();
    this.robotBody.setTranslation(this.robotBody.nextTranslation(), true);
    this.settleDoors(true);
    this.updateBeams();
    this.resize();
  }

  // ---- animation ----

  private tween(dur: number, step: (k: number) => void) {
    return new Promise<void>((done) => this.tweens.push({ t: 0, dur, step, done }));
  }

  /**
   * Abandons running animations. Their promises never settle, so a half-played command from the
   * previous level can't carry on and drop its crate into the new one.
   */
  private cancelTweens() {
    this.tweens = [];
    this.torso.position.set(0, 0, 0);
    this.torso.rotation.set(0, 0, 0);
    this.head.rotation.set(0, 0, 0);
    for (const arm of this.arms) arm.rotation.x = 0;
  }

  /** Plays one command's events in order. `after` is the state once it has finished. */
  async play(events: GameEvent[], after: State) {
    const before = this.view;
    // Track the picture step by step so doors and beams react mid-command.
    const shown: State = { ...before, crates: before.crates.map((c) => ({ ...c })) };
    this.view = shown;
    for (const e of events) {
      switch (e.type) {
        case 'move': {
          shown.x = e.x;
          shown.y = e.y;
          const from = this.robot.position.clone();
          const to = this.at(e.x, e.y);
          const lean = e.reverse ? 0.1 : -0.12;
          this.sound.step();
          await this.tween(0.28, (k) => {
            this.robot.position.lerpVectors(from, to, ease(k));
            this.torso.position.y = Math.sin(k * Math.PI) * 0.06;
            this.torso.rotation.x = Math.sin(k * Math.PI) * lean;
          });
          break;
        }
        case 'bump': {
          const from = this.robot.position.clone();
          const to = this.at(e.x, e.y).sub(from).multiplyScalar(0.22).add(from);
          await this.tween(0.14, (k) => this.robot.position.lerpVectors(from, to, k));
          this.sound.bump();
          this.shake = 0.25;
          await this.tween(0.22, (k) => this.robot.position.lerpVectors(to, from, ease(k)));
          break;
        }
        case 'turn': {
          shown.dir = e.dir;
          const from = this.robot.rotation.y;
          const to = -e.dir * (Math.PI / 2);
          this.sound.turn();
          await this.tween(0.3, (k) => (this.robot.rotation.y = from + (to - from) * ease(k)));
          break;
        }
        case 'pickup': {
          shown.carrying = true;
          shown.crates[e.index] = { x: -1, y: -1 };
          const crate = this.crates[e.index];
          const from = crate.position.clone();
          this.sound.pickup();
          await this.tween(0.45, (k) => {
            const to = this.carryPoint();
            crate.position.lerpVectors(from, to, ease(k));
            crate.position.y += Math.sin(k * Math.PI) * 0.35;
            for (const arm of this.arms) arm.rotation.x = 0.55 * ease(k);
          });
          break;
        }
        case 'drop': {
          shown.carrying = false;
          shown.crates[e.index] = { x: e.x, y: e.y };
          await this.dropCrate(e.index, e.x, e.y);
          break;
        }
        case 'fail':
          this.sound.fail();
          await this.gag('shrug');
          break;
        case 'wait':
          await this.tween(0.3, (k) => (this.head.rotation.z = Math.sin(k * Math.PI * 2) * 0.08));
          break;
        case 'tick':
          shown.tick = e.tick;
          this.sound.tick();
          this.settleDoors();
          this.updateBeams();
          break;
        case 'zap':
          await this.explode();
          break;
        case 'win':
          this.sound.win();
          this.confetti();
          await this.gag('dance');
          break;
      }
    }
    this.view = after;
    this.settleDoors();
    this.updateBeams();
  }

  private carryPoint() {
    const f = new THREE.Vector3(0, 0, -0.52).applyQuaternion(this.robot.quaternion);
    return this.robot.position.clone().add(f).setY(0.62);
  }

  /** The crate really falls, then settles square onto its tile. */
  private async dropCrate(index: number, x: number, y: number) {
    const crate = this.crates[index];
    const target = this.at(x, y, 0.3);
    const start = target.clone().setY(1.25);
    const from = crate.position.clone();
    await this.tween(0.22, (k) => {
      crate.position.lerpVectors(from, start, ease(k));
      for (const arm of this.arms) arm.rotation.x = 0.55 * (1 - k);
    });
    const entry = this.dynamic(crate, start, new THREE.Vector3(0.31, 0.3, 0.31), 0.25);
    entry.body.setAngvel({ x: Math.random() - 0.5, y: Math.random() - 0.5, z: Math.random() - 0.5 }, true);
    await this.tween(0.36, () => {});
    this.sound.drop();
    this.shake = 0.18;
    await this.tween(0.25, () => {});
    this.world.removeRigidBody(entry.body);
    this.bodies = this.bodies.filter((b) => b !== entry);
    const p = crate.position.clone();
    const q = crate.quaternion.clone();
    await this.tween(0.15, (k) => {
      crate.position.lerpVectors(p, target, k);
      crate.quaternion.slerpQuaternions(q, new THREE.Quaternion(), k);
    });
  }

  private async explode() {
    this.sound.zap();
    this.shake = 0.6;
    this.robot.visible = false;
    this.robotBody.setEnabled(false);
    const parts = [0xf2f4ff, 0xf2f4ff, 0x2b3050, 0x2b3050, 0xff6b4a, 0xff6b4a, 0x6cffd8];
    for (const [i, colour] of parts.entries()) {
      for (let n = 0; n < 2; n++) {
        const size = 0.1 + Math.random() * 0.14;
        const p = this.robot.position.clone();
        p.y = 0.2 + i * 0.09;
        p.x += Math.random() * 0.2 - 0.1;
        p.z += Math.random() * 0.2 - 0.1;
        const part = this.dynamic(
          box(size, size, size, mat(colour)), p, new THREE.Vector3(size / 2, size / 2, size / 2), 0.4,
        );
        part.body.setLinvel({ x: Math.random() * 4 - 2, y: 2 + Math.random() * 3, z: Math.random() * 4 - 2 }, true);
        part.body.setAngvel({ x: Math.random() * 12, y: Math.random() * 12, z: Math.random() * 12 }, true);
      }
    }
    await this.tween(1.1, () => {});
  }

  private confetti() {
    const colours = [0xff6b4a, 0xffd166, 0x46f08a, 0x35c9ff, 0xc77dff];
    const geo = new THREE.BoxGeometry(0.11, 0.02, 0.07);
    for (let n = 0; n < 70; n++) {
      const piece = new THREE.Mesh(geo, glow(colours[n % colours.length], 0.7));
      const p = this.robot.position.clone();
      p.y = 1.4 + Math.random() * 0.4;
      p.x += Math.random() * 0.6 - 0.3;
      p.z += Math.random() * 0.6 - 0.3;
      const entry = this.dynamic(piece, p, new THREE.Vector3(0.055, 0.01, 0.035), 0.3);
      entry.body.setLinearDamping(1.6);
      entry.body.setLinvel({ x: Math.random() * 6 - 3, y: 3 + Math.random() * 4, z: Math.random() * 6 - 3 }, true);
      entry.body.setAngvel({ x: Math.random() * 9, y: Math.random() * 9, z: Math.random() * 9 }, true);
      setTimeout(() => this.bodies.includes(entry) && this.remove(entry), 4000);
    }
  }

  /** What the robot does when the command made no sense. */
  async gag(kind: Gag) {
    const yaw = this.robot.rotation.y;
    const pos = this.robot.position.clone();
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(this.robot.quaternion);
    const restArm = this.view.carrying ? 0.55 : 0;
    const duration = { spin: 1, shrug: 0.8, nudge: 0.9, wiggle: 0.9, dance: 1.2, nod: 0.7 }[kind];
    await this.tween(duration, (k) => {
      const wave = Math.sin(k * Math.PI);
      if (kind === 'spin') this.robot.rotation.y = yaw + ease(k) * Math.PI * 4;
      if (kind === 'shrug') {
        for (const arm of this.arms) arm.rotation.x = restArm + wave * 1.3;
        this.head.rotation.z = wave * 0.3;
      }
      if (kind === 'nudge') this.robot.position.copy(pos).addScaledVector(fwd, wave * 0.04);
      if (kind === 'wiggle') this.torso.rotation.z = Math.sin(k * Math.PI * 8) * 0.18;
      if (kind === 'dance') {
        this.torso.position.y = Math.abs(Math.sin(k * Math.PI * 4)) * 0.25;
        this.robot.rotation.y = yaw + Math.sin(k * Math.PI * 4) * 0.6;
        this.arms.forEach((arm, i) => (arm.rotation.x = restArm + wave * (1 + Math.sin(k * 25 + i * 3))));
      }
      if (kind === 'nod') this.head.rotation.x = Math.sin(k * Math.PI * 4) * 0.3;
    });
    this.robot.rotation.y = yaw;
    this.robot.position.copy(pos);
    this.torso.position.set(0, 0, 0);
    this.torso.rotation.set(0, 0, 0);
    this.head.rotation.set(0, 0, 0);
    for (const arm of this.arms) arm.rotation.x = restArm;
  }

  private settleDoors(instant = false) {
    for (const door of this.doors) {
      const open = doorOpen(this.level, this.view, door.id);
      if (open === door.open && !instant) continue;
      door.open = open;
      const to = open ? -0.37 : 0.4;
      const from = door.mesh.position.y;
      if (instant) door.mesh.position.y = to;
      else {
        this.sound.door();
        void this.tween(0.25, (k) => (door.mesh.position.y = from + (to - from) * ease(k)));
      }
    }
  }

  private updateBeams() {
    this.level.lasers.forEach((l, i) => {
      const cells = beam(this.level, this.view, l);
      const d = DIRS[l.dir];
      const length = cells.length + 0.4;
      for (const mesh of [this.beams[i].core, this.beams[i].halo]) {
        mesh.scale.y = length;
        mesh.position.copy(this.at(l.x + d.x * (0.5 + length / 2), l.y + d.y * (0.5 + length / 2), 0.45));
      }
    });
  }

  // ---- frame ----

  private moveRobotBody() {
    const p = this.robot.position;
    this.robotBody?.setNextKinematicTranslation({ x: p.x, y: 0.3, z: p.z });
    this.robotBody?.setEnabled(this.robot.visible);
  }

  private frame() {
    this.clock.update();
    const dt = Math.min(this.clock.getDelta(), 0.05);
    this.time += dt;
    if (!this.level) return;
    for (const t of [...this.tweens]) {
      t.t += dt;
      const k = Math.min(1, t.t / t.dur);
      t.step(k);
      if (k === 1) {
        this.tweens.splice(this.tweens.indexOf(t), 1);
        t.done();
      }
    }
    this.moveRobotBody();
    this.physicsDebt += dt;
    while (this.physicsDebt >= 1 / 60) {
      this.world.step();
      this.physicsDebt -= 1 / 60;
    }
    for (const { mesh, body } of this.bodies) {
      mesh.position.copy(body.translation() as THREE.Vector3);
      mesh.quaternion.copy(body.rotation() as THREE.Quaternion);
    }

    // Idle life: bobbing, blinking, pulsing pads and lasers.
    this.head.position.y = 0.7 + Math.sin(this.time * 2.4) * 0.012;
    const blink = this.time % 3.7 < 0.12 ? 0.15 : 1;
    for (const eye of this.eyes) eye.scale.y = blink;
    if (this.view.carrying && !this.tweens.length) {
      const i = carried(this.view);
      if (i >= 0) {
        this.crates[i].position.copy(this.carryPoint());
        this.crates[i].rotation.y = this.robot.rotation.y;
        for (const arm of this.arms) arm.rotation.x = 0.55;
      }
    } else if (this.view.carrying) {
      const i = carried(this.view);
      if (i >= 0 && this.crates[i].position.y > 0.5) this.crates[i].position.copy(this.carryPoint());
    } else if (!this.tweens.length) {
      for (const arm of this.arms) arm.rotation.x = 0;
    }
    for (const pad of this.pads) {
      const full = this.view.crates.some((c) => c.x === pad.x && c.y === pad.y);
      pad.mat.emissiveIntensity = full ? 3 : 1 + Math.sin(this.time * 3) * 0.5;
    }
    for (const p of this.plates) {
      const down =
        (this.view.x === p.x && this.view.y === p.y) ||
        this.view.crates.some((c) => c.x === p.x && c.y === p.y);
      p.mesh.position.y = down ? 0.005 : 0.04;
    }
    this.level.lasers.forEach((l, i) => {
      const { core, halo } = this.beams[i];
      const on = laserOn(l, this.view.tick);
      // Lethal on the next tick: flicker faintly as a warning.
      const soon = !on && laserOn(l, this.view.tick + 1);
      (core.material as THREE.MeshBasicMaterial).opacity = on ? 1 : soon ? 0.25 + 0.2 * Math.sin(this.time * 18) : 0.07;
      (halo.material as THREE.MeshBasicMaterial).opacity = on ? 0.3 + 0.08 * Math.sin(this.time * 30) : 0;
    });

    this.shake = Math.max(0, this.shake - dt * 1.6);
    const base = this.camera.userData.base as THREE.Vector3;
    this.camera.position.copy(base);
    this.camera.position.x += (Math.random() - 0.5) * this.shake * 0.4;
    this.camera.position.y += (Math.random() - 0.5) * this.shake * 0.4;
    this.composer.render();
  }

  /** Fits the whole board into whatever space the layout gives the canvas. */
  private resize() {
    const w = this.host.clientWidth;
    const h = this.host.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h);
    this.composer.setSize(w, h);
    this.bloom.setSize(w / 2, h / 2);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    if (!this.level) return;
    const hw = this.level.width / 2;
    const hd = this.level.height / 2;
    const corners = [-hw, hw].flatMap((x) => [-hd, hd].flatMap((z) => [0, 1].map((y) => new THREE.Vector3(x, y, z))));
    // On a tall screen, look along the long side of the board so it appears bigger. Commands are
    // relative to the robot, so turning the camera does not change what "left" means.
    const azimuth = w < h && this.level.width > this.level.height ? -Math.PI / 2 : 0;
    const flat = Math.cos(1.02);
    const dir = new THREE.Vector3(Math.sin(azimuth) * flat, Math.sin(1.02), Math.cos(azimuth) * flat);
    let dist = 6;
    const v = new THREE.Vector3();
    for (; dist < 80; dist += 0.25) {
      this.camera.position.copy(dir).multiplyScalar(dist);
      this.camera.lookAt(0, 0, 0);
      this.camera.updateMatrixWorld();
      if (corners.every((c) => (v.copy(c).project(this.camera), Math.abs(v.x) < 0.97 && Math.abs(v.y) < 0.95))) break;
    }
    this.camera.userData.base = this.camera.position.clone();
  }

  /** Screen position above the robot's head, relative to the canvas. */
  robotScreen() {
    const v = this.robot.position.clone().setY(1.25).project(this.camera);
    return { x: ((v.x + 1) / 2) * this.host.clientWidth, y: ((1 - v.y) / 2) * this.host.clientHeight };
  }
}
