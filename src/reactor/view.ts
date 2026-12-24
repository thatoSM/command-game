/** Draws a round. Reads the state and never changes it. */
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { box, buildRobot, glow, mat } from './robot';
import { PILLARS, PILLAR_R, RULES, dist, type State, type Vec } from './sim';

const yaw = (d: Vec) => Math.atan2(-d.x, -d.z);
const TILT = 1.1;

function turnTo(o: THREE.Object3D, target: number, k: number) {
  const d = Math.atan2(Math.sin(target - o.rotation.y), Math.cos(target - o.rotation.y));
  o.rotation.y += d * k;
}

/** The controls, painted on the floor so there is no tutorial screen. */
function keysTexture() {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 192;
  const g = c.getContext('2d')!;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const key = (x: number, y: number, w: number, label: string) => {
    g.strokeStyle = '#8791e0';
    g.lineWidth = 6;
    g.beginPath();
    g.roundRect(x, y, w, 64, 12);
    g.stroke();
    g.fillStyle = '#e8ecff';
    g.font = 'bold 36px system-ui, sans-serif';
    g.fillText(label, x + w / 2, y + 34);
  };
  const caption = (x: number, text: string) => {
    g.fillStyle = '#b9c2ee';
    g.font = 'bold 32px system-ui, sans-serif';
    g.fillText(text, x, 172);
  };
  key(143, 14, 64, 'W');
  key(73, 84, 64, 'A');
  key(143, 84, 64, 'S');
  key(213, 84, 64, 'D');
  caption(175, 'MOVE');
  key(382, 84, 260, 'SPACE');
  caption(512, 'DASH');
  key(815, 84, 64, 'E');
  caption(847, 'GRAB · THROW');
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

export class View {
  private renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(30, 1, 0.1, 200);
  private base = new THREE.Vector3();
  private composer: EffectComposer;
  private bloom: UnrealBloomPass;
  private player = buildRobot();
  private hunter = buildRobot({ shell: 0x7a1530, dark: 0x14060c, accent: 0xff2d55, eye: 0xffe14d });
  private cores = new Map<number, THREE.Group>();
  private carried = this.makeCore();
  private reactor = glow(0x35c9ff, 0.8);
  private reactorLight = new THREE.PointLight(0x35c9ff, 4, 9);
  private segments: THREE.MeshStandardMaterial[] = [];
  private alarm = new THREE.HemisphereLight(0x9db8ff, 0x1a1030, 1.1);
  private lane: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private dashRing: THREE.Mesh;
  private ghosts: { mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>; life: number }[] = [];
  private sparks: { mesh: THREE.Mesh; v: THREE.Vector3; life: number }[] = [];
  private time = 0;
  shake = 0;

  constructor(private host: HTMLElement) {
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    host.appendChild(this.renderer.domElement);
    this.scene.background = new THREE.Color(0x0b1020);
    const sun = new THREE.DirectionalLight(0xfff1dc, 2.4);
    sun.position.set(-5, 14, 6);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.bias = -0.0005;
    const c = sun.shadow.camera;
    c.left = -13;
    c.right = 13;
    c.top = 9;
    c.bottom = -9;
    this.scene.add(this.alarm, sun);
    this.buildArena();
    this.player.root.scale.setScalar(1.35);
    this.hunter.root.scale.setScalar(1.65);
    for (const side of [-1, 1]) {
      const spike = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.32, 8), mat(0xff2d55));
      spike.position.set(side * 0.2, 0.22, 0);
      spike.rotation.z = -side * 0.5;
      this.hunter.head.add(spike);
    }
    this.lane = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(0, 0, -0.5),
      new THREE.MeshBasicMaterial({ color: 0xff2d55, transparent: true, depthWrite: false }),
    );
    this.dashRing = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.045, 8, 40).rotateX(Math.PI / 2), glow(0x6cffd8, 1.5));
    this.carried.visible = false;
    this.scene.add(this.player.root, this.hunter.root, this.lane, this.dashRing, this.carried);
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.38, 0.4, 0.9);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    new ResizeObserver(() => this.resize()).observe(host);
    this.resize();
  }

  private buildArena() {
    const w = RULES.halfW * 2;
    const d = RULES.halfD * 2;
    const tiles = [mat(0x2a3358, { roughness: 0.75 }), mat(0x313b66, { roughness: 0.75 })];
    for (let x = 0; x < w / 2; x++) {
      for (let z = 0; z < d / 2; z++) {
        const tile = box(1.96, 0.2, 1.96, tiles[(x + z) % 2], 0.04);
        tile.position.set(-RULES.halfW + 1 + x * 2, -0.1, -RULES.halfD + 1 + z * 2);
        tile.castShadow = false;
        this.scene.add(tile);
      }
    }
    const wall = mat(0x5661a8, { roughness: 0.5 });
    const strip = glow(0x8791e0, 0.9);
    for (const [x, z, bw, bd] of [
      [0, -RULES.halfD - 0.3, w + 1.2, 0.6], [0, RULES.halfD + 0.3, w + 1.2, 0.6],
      [-RULES.halfW - 0.3, 0, 0.6, d], [RULES.halfW + 0.3, 0, 0.6, d],
    ]) {
      const block = box(bw, 0.6, bd, wall, 0.1);
      block.position.set(x, 0.28, z);
      const top = box(bw * (bw > 1 ? 0.98 : 0.2), 0.04, bd * (bd > 1 ? 0.98 : 0.2), strip, 0.01);
      top.position.set(x, 0.6, z);
      this.scene.add(block, top);
    }
    for (const p of PILLARS) {
      const body = new THREE.Mesh(new THREE.CylinderGeometry(PILLAR_R * 0.92, PILLAR_R, 1.1, 24), wall);
      body.position.set(p.x, 0.55, p.z);
      body.castShadow = body.receiveShadow = true;
      const ring = new THREE.Mesh(new THREE.TorusGeometry(PILLAR_R * 0.7, 0.05, 8, 32).rotateX(Math.PI / 2), strip);
      ring.position.set(p.x, 1.12, p.z);
      this.scene.add(body, ring);
    }
    const shell = new THREE.Mesh(new THREE.CylinderGeometry(RULES.reactorR, RULES.reactorR + 0.1, 0.7, 40), mat(0x394070, { metalness: 0.6 }));
    shell.position.y = 0.35;
    shell.castShadow = shell.receiveShadow = true;
    const heart = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.62, 0.12, 32), this.reactor);
    heart.position.y = 0.74;
    const intake = new THREE.Mesh(new THREE.TorusGeometry(RULES.intakeR, 0.05, 8, 64).rotateX(Math.PI / 2), glow(0x46f08a, 1.1));
    intake.position.y = 0.03;
    this.reactorLight.position.y = 1.8;
    this.scene.add(shell, heart, intake, this.reactorLight);
    for (let i = 0; i < RULES.goal; i++) {
      const m = glow(0x46f08a, 0);
      const a = (i / RULES.goal) * Math.PI * 2;
      const seg = box(0.26, 0.08, 0.2, m, 0.03);
      seg.position.set(Math.sin(a) * 0.93, 0.73, -Math.cos(a) * 0.93);
      seg.rotation.y = -a;
      this.segments.push(m);
      this.scene.add(seg);
    }
    const keys = new THREE.Mesh(
      new THREE.PlaneGeometry(9, 9 * (192 / 1024)).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: keysTexture(), transparent: true, depthWrite: false, opacity: 0.85 }),
    );
    keys.position.set(0, 0.02, 5);
    this.scene.add(keys);
  }

  private makeCore() {
    const g = new THREE.Group();
    const gem = new THREE.Mesh(new THREE.IcosahedronGeometry(0.28), glow(0xffd166, 1.1));
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.04, 8, 32), glow(0xff9f1c, 1.2));
    ring.rotation.x = Math.PI / 2;
    g.add(gem, ring);
    return g;
  }

  burst(at: Vec, colour: number, count: number) {
    const geo = new THREE.BoxGeometry(0.13, 0.13, 0.13);
    const m = glow(colour, 1.6);
    for (let i = 0; i < count; i++) {
      const mesh = new THREE.Mesh(geo, m);
      mesh.position.set(at.x, 0.5, at.z);
      const a = Math.random() * Math.PI * 2;
      const s = 2 + Math.random() * 6;
      this.scene.add(mesh);
      this.sparks.push({ mesh, v: new THREE.Vector3(Math.cos(a) * s, 2 + Math.random() * 5, Math.sin(a) * s), life: 1 });
    }
  }

  reset() {
    for (const c of this.cores.values()) this.scene.remove(c);
    this.cores.clear();
    for (const s of this.sparks) this.scene.remove(s.mesh);
    for (const g of this.ghosts) this.scene.remove(g.mesh);
    this.sparks = [];
    this.ghosts = [];
    this.shake = 0;
  }

  draw(s: State, dt: number) {
    this.time += dt;
    const p = s.player;
    const h = s.hunter;
    const urgency = 1 - s.timeLeft / RULES.time;

    const dead = s.result === 'caught' || s.result === 'meltdown';
    this.player.root.visible = !dead && (p.safe === 0 || Math.floor(this.time * 14) % 2 === 0);
    this.player.root.position.set(p.x, 0, p.z);
    turnTo(this.player.root, yaw(p.face), Math.min(1, dt * 40));
    for (const arm of this.player.arms) arm.rotation.x = p.carrying ? 0.55 : 0;
    this.carried.visible = p.carrying && !dead;
    this.carried.position.set(p.x + p.face.x * 0.65, 0.65, p.z + p.face.z * 0.65);

    this.dashRing.position.set(p.x, 0.05, p.z);
    const ready = 1 - p.cooldown / RULES.dashCooldown;
    this.dashRing.visible = !dead;
    this.dashRing.scale.setScalar(ready >= 1 ? 1 : 0.35 + ready * 0.45);

    if (p.dash > 0) {
      const mesh = new THREE.Mesh(
        new THREE.CapsuleGeometry(0.3, 0.45),
        new THREE.MeshBasicMaterial({ color: 0x6cffd8, transparent: true, depthWrite: false }),
      );
      mesh.position.set(p.x, 0.55, p.z);
      this.scene.add(mesh);
      this.ghosts.push({ mesh, life: 1 });
    }
    for (const g of [...this.ghosts]) {
      g.life -= dt * 5;
      g.mesh.material.opacity = Math.max(0, g.life) * 0.35;
      if (g.life <= 0) {
        this.scene.remove(g.mesh);
        g.mesh.geometry.dispose();
        g.mesh.material.dispose();
        this.ghosts.splice(this.ghosts.indexOf(g), 1);
      }
    }

    this.hunter.root.position.set(h.x, h.mode === 'windup' ? 0.08 * Math.abs(Math.sin(this.time * 40)) : 0, h.z);
    const look = h.mode === 'windup' || h.mode === 'lunge' || h.mode === 'chase' ? h.dir : { x: p.x - h.x, z: p.z - h.z };
    if (h.mode === 'stun') this.hunter.root.rotation.y += dt * 14;
    else turnTo(this.hunter.root, yaw(look), Math.min(1, dt * 18));
    for (const arm of this.hunter.arms) arm.rotation.x = h.mode === 'windup' ? 1.2 : h.mode === 'lunge' ? 0.2 : 0;

    // The red lane is the warning: it follows you, then locks and turns solid.
    this.lane.visible = h.mode === 'windup' || h.mode === 'lunge';
    if (this.lane.visible) {
      this.lane.position.set(h.x, 0.035, h.z);
      this.lane.rotation.y = yaw(h.dir);
      const length = h.mode === 'lunge' ? RULES.lungeSpeed * h.timer + 0.6 : RULES.lungeSpeed * RULES.lungeTime + 0.6;
      this.lane.scale.set(RULES.hunterR * 2, 1, length);
      this.lane.material.opacity = h.mode === 'lunge' || h.timer <= 0.15 ? 0.6 : 0.25;
    }

    const seen = new Set<number>();
    for (const c of s.cores) {
      seen.add(c.id);
      let g = this.cores.get(c.id);
      if (!g) {
        g = this.makeCore();
        this.cores.set(c.id, g);
        this.scene.add(g);
      }
      g.position.set(c.x, 0.55 + Math.sin(this.time * 4 + c.id) * 0.12, c.z);
      g.rotation.y = this.time * 2;
      g.scale.setScalar(!p.carrying && dist(c, p) <= RULES.grabRange ? 1.35 : 1);
    }
    for (const [id, g] of this.cores) {
      if (seen.has(id)) continue;
      this.scene.remove(g);
      this.cores.delete(id);
    }

    for (const spark of [...this.sparks]) {
      spark.life -= dt;
      spark.v.y -= 14 * dt;
      spark.mesh.position.addScaledVector(spark.v, dt);
      if (spark.mesh.position.y < 0.07) {
        spark.mesh.position.y = 0.07;
        spark.v.multiplyScalar(0.6);
        spark.v.y *= -1;
      }
      if (spark.life < 0) {
        this.scene.remove(spark.mesh);
        this.sparks.splice(this.sparks.indexOf(spark), 1);
      }
    }

    // The whole room turns red and pulses faster as time runs out.
    const pulse = 0.5 + 0.5 * Math.sin(this.time * (3 + urgency * urgency * 14));
    const heat = Math.max(0, (urgency - 0.35) / 0.65);
    this.alarm.color.setHex(0x9db8ff).lerp(new THREE.Color(0xff3050), heat * pulse);
    const colour = new THREE.Color(0x35c9ff).lerp(new THREE.Color(0xff2d55), urgency);
    this.reactor.color.copy(colour);
    this.reactor.emissive.copy(colour);
    this.reactor.emissiveIntensity = 0.6 + pulse * (0.3 + urgency);
    this.reactorLight.color.copy(colour);
    this.segments.forEach((m, i) => (m.emissiveIntensity = i < s.delivered ? 1.8 : 0));

    this.shake = Math.max(0, this.shake - dt * 2.4);
    this.camera.position.copy(this.base);
    this.camera.position.x += (Math.random() - 0.5) * this.shake;
    this.camera.position.z += (Math.random() - 0.5) * this.shake;
    this.composer.render();
  }

  /** Fits the arena into the window, leaving a strip at the top for the clock. */
  private resize() {
    const w = this.host.clientWidth;
    const h = this.host.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h);
    this.composer.setSize(w, h);
    this.bloom.setSize(w / 2, h / 2);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    const corners = [-1, 1].flatMap((x) =>
      [-1, 1].flatMap((z) => [0, 1].map((y) => new THREE.Vector3(x * (RULES.halfW + 0.6), y, z * (RULES.halfD + 0.6)))),
    );
    const dir = new THREE.Vector3(0, Math.sin(TILT), Math.cos(TILT));
    const v = new THREE.Vector3();
    for (let distance = 10; distance < 200; distance += 0.25) {
      this.camera.position.copy(dir).multiplyScalar(distance);
      this.camera.lookAt(0, 0, 0);
      this.camera.updateMatrixWorld();
      if (corners.every((c) => (v.copy(c).project(this.camera), Math.abs(v.x) < 0.98 && v.y < 0.84 && v.y > -0.98))) break;
    }
    this.base.copy(this.camera.position);
  }
}
