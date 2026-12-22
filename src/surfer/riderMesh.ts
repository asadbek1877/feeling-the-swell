import * as THREE from 'three';
import { cross } from '../core/vec';
import type { Vec3 } from '../ocean/waveField';
import { bankedFrame, type SurferController, type SurferPose } from './controller';
import { JOINTS, toWorld, type Frame, type Joint, type Joints } from './rider';

const SKIN = 0xd49a70, SHORTS = 0xf2b632, HAIR = 0x2a1c14;

/** Limbs: from joint, to joint, radius at both ends, colour. */
const LIMBS: [Joint, Joint, number, number][] = [
  ['shoulderL', 'elbowL', 0.05, SKIN], ['elbowL', 'handL', 0.042, SKIN],
  ['shoulderR', 'elbowR', 0.05, SKIN], ['elbowR', 'handR', 0.042, SKIN],
  ['hipL', 'kneeL', 0.085, SHORTS], ['kneeL', 'footL', 0.055, SKIN],
  ['hipR', 'kneeR', 0.085, SHORTS], ['kneeR', 'footR', 0.055, SKIN],
];

/** Simple jointed figure and board. The final character replaces it in M5. */
export class RiderMesh {
  readonly group = new THREE.Group();
  private readonly board = new THREE.Group();
  private readonly limbs: THREE.Mesh[] = [];
  private readonly torso: THREE.Mesh;
  private readonly pelvis: THREE.Mesh;
  private readonly neck: THREE.Mesh;
  private readonly head: THREE.Mesh;
  private readonly hair: THREE.Mesh;
  private readonly a = new THREE.Vector3();
  private readonly b = new THREE.Vector3();
  private readonly axis = new THREE.Vector3();
  private readonly basis = new THREE.Matrix4();

  constructor() {
    const mesh = (g: THREE.BufferGeometry, color: number) =>
      new THREE.Mesh(g, new THREE.MeshLambertMaterial({ color }));
    for (const [, , r, color] of LIMBS) {
      const m = mesh(new THREE.CapsuleGeometry(r, 1, 4, 10), color);
      this.limbs.push(m);
      this.group.add(m);
    }
    this.torso = mesh(new THREE.CapsuleGeometry(1, 1, 6, 14), SKIN);
    this.pelvis = mesh(new THREE.SphereGeometry(1, 14, 10), SHORTS);
    this.neck = mesh(new THREE.CapsuleGeometry(0.055, 1, 4, 10), SKIN);
    this.head = mesh(new THREE.SphereGeometry(0.115, 16, 12), SKIN);
    this.hair = mesh(new THREE.SphereGeometry(0.124, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), HAIR);
    this.group.add(this.torso, this.pelvis, this.neck, this.head, this.hair, this.board);

    const deck = mesh(new THREE.SphereGeometry(1, 28, 10), 0xf4efe6);
    deck.scale.set(0.25, 0.045, 0.95);
    deck.position.y = 0.05;
    const tip = mesh(new THREE.SphereGeometry(1, 20, 8), 0xe0452f);
    tip.scale.set(0.175, 0.047, 0.32);
    tip.position.set(0, 0.051, 0.655);
    const stripe = mesh(new THREE.BoxGeometry(0.03, 0.006, 1.2), 0x1c6e86);
    stripe.position.set(0, 0.096, -0.1);
    this.board.add(deck, tip, stripe);
    for (const x of [-0.12, 0, 0.12]) {
      const fin = mesh(new THREE.ConeGeometry(0.045, 0.13, 4), 0x1c6e86);
      fin.position.set(x, -0.03, x === 0 ? -0.78 : -0.66);
      fin.rotation.x = Math.PI + 0.35;
      fin.scale.x = 0.25;
      this.board.add(fin);
    }
    this.group.traverse((o) => (o.frustumCulled = false));
  }

  update(surfer: SurferController, pose: SurferPose, originX: number): void {
    const doll = surfer.ragdoll;
    let joints: Joints;
    let frame: Frame;
    if (doll) {
      joints = Object.fromEntries(JOINTS.map((j) => [j, doll.joints[j].p])) as Joints;
      frame = doll.board();
    } else {
      frame = bankedFrame(pose);
      joints = toWorld(surfer.joints, frame);
    }
    this.place(joints, frame, originX);
  }

  private place(j: Joints, f: Frame, originX: number): void {
    const set = (v: THREE.Vector3, p: Vec3) => v.set(p.x - originX, p.y, p.z);
    LIMBS.forEach(([from, to, r], i) => {
      const m = this.limbs[i];
      set(this.a, j[from]);
      set(this.b, j[to]);
      this.stretch(m, r);
    });
    const middle = (p: Vec3, q: Vec3) => ({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2, z: (p.z + q.z) / 2 });
    const chest = middle(j.shoulderL, j.shoulderR);
    const hips = middle(j.hipL, j.hipR);
    set(this.a, hips);
    set(this.b, chest);
    this.torso.position.lerpVectors(this.a, this.b, 0.52);
    // Wide across the shoulders, flat front to back.
    const long = this.b.clone().sub(this.a);
    const length = long.length() || 1;
    long.divideScalar(length);
    const across = new THREE.Vector3(j.shoulderL.x - j.shoulderR.x, j.shoulderL.y - j.shoulderR.y, j.shoulderL.z - j.shoulderR.z);
    across.addScaledVector(long, -across.dot(long)).normalize();
    const front = new THREE.Vector3().crossVectors(across, long);
    this.torso.quaternion.setFromRotationMatrix(this.basis.makeBasis(across, long, front));
    this.torso.scale.set(0.185, length / 2.15, 0.115);
    this.pelvis.position.copy(this.a);
    this.pelvis.quaternion.copy(this.torso.quaternion);
    this.pelvis.scale.set(0.175, 0.12, 0.125);
    this.a.copy(this.b);
    set(this.b, j.head);
    this.stretch(this.neck, 0.055);
    set(this.head.position, j.head);
    this.hair.position.copy(this.head.position);
    this.head.quaternion.copy(this.torso.quaternion);
    this.hair.quaternion.copy(this.torso.quaternion);

    const side = cross(f.normal, f.forward);
    this.basis.makeBasis(
      new THREE.Vector3(side.x, side.y, side.z),
      new THREE.Vector3(f.normal.x, f.normal.y, f.normal.z),
      new THREE.Vector3(f.forward.x, f.forward.y, f.forward.z),
    );
    this.board.quaternion.setFromRotationMatrix(this.basis);
    set(this.board.position, f.position);
  }

  /** Puts a unit capsule between points a and b. */
  private stretch(m: THREE.Mesh, r: number): void {
    this.axis.subVectors(this.b, this.a);
    const len = this.axis.length() || 1e-3;
    m.position.lerpVectors(this.a, this.b, 0.5);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), this.axis.divideScalar(len));
    m.scale.y = len / (1 + r);
  }
}
