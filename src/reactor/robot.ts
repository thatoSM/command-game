/** Command's robot model, recolourable so the hunter can be built from the same parts. */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

export const mat = (color: number, extra: THREE.MeshStandardMaterialParameters = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.15, ...extra });
export const glow = (color: number, intensity = 2) =>
  mat(color, { emissive: color, emissiveIntensity: intensity });

export function box(w: number, h: number, d: number, m: THREE.Material, r = 0.05) {
  const mesh = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 3, h / 3, d / 3)), m);
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

export function buildRobot(colours = { shell: 0xd5daf0, dark: 0x2b3050, accent: 0xff6b4a, eye: 0x6cffd8 }) {
  const shell = mat(colours.shell, { roughness: 0.35, metalness: 0.35 });
  const dark = mat(colours.dark, { roughness: 0.7 });
  const accent = mat(colours.accent);
  const root = new THREE.Group();
  const head = new THREE.Group();
  const arms: THREE.Group[] = [];
  for (const side of [-1, 1]) {
    const tread = box(0.17, 0.2, 0.66, dark, 0.09);
    tread.position.set(side * 0.27, 0.11, 0);
    const arm = new THREE.Group();
    const upper = box(0.09, 0.09, 0.4, accent);
    upper.position.z = -0.18;
    const hand = box(0.11, 0.16, 0.09, dark);
    hand.position.z = -0.39;
    arm.add(upper, hand);
    arm.position.set(side * 0.31, 0.42, 0);
    arms.push(arm);
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.055, 16, 12), glow(colours.eye, 1.6));
    eye.position.set(side * 0.1, 0.02, -0.2);
    head.add(eye);
    root.add(tread, arm);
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
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.05, 12, 8), glow(colours.accent, 2.5));
  bulb.position.y = 0.32;
  head.add(skull, visor, stalk, bulb);
  head.position.y = 0.7;
  root.add(chest, badge, head);
  return { root, head, arms };
}
