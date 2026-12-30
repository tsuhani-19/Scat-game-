import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { clone } from "three/addons/utils/SkeletonUtils.js";
import { BASE } from "./base.ts";
import { DECK, buildBoard } from "./board.ts";
import { Face, blow, humanise, looseHair } from "./human.ts";
import { LOOKS, type Person, type SkaterId } from "./skaters.ts";
import { growHair, loadHairdo, type Hairdo } from "./strands.ts";
import { Expression, dress } from "./woman.ts";
import type { Trick } from "./tricks.ts";

/*
 * The player. The body is a real rigged human model (Microsoft Rocketbox, MIT
 * licence, see public/skaters). The riding is not a recording: every joint is
 * posed here each frame. The feet are put where the board is and the knees and
 * hips follow, so the shoes stay planted whatever the rest of the body does.
 *
 * Joint angles are in the body's own axes: x is to the skater's left, y is up
 * and z is forwards. So a positive x rotation swings a hanging leg backwards.
 * They ride left foot first, so the body faces the right-hand side of the road.
 */

const SIZE = 0.0104; // Models are in centimetres.
const TAU = Math.PI * 2;
const JOINTS = [
  "Pelvis", "Spine1", "Spine2", "Neck", "Head",
  "L_Thigh", "L_Calf", "L_Foot", "R_Thigh", "R_Calf", "R_Foot",
  "L_Clavicle", "L_UpperArm", "L_Forearm", "L_Hand",
  "R_Clavicle", "R_UpperArm", "R_Forearm", "R_Hand",
] as const;
type Joint = (typeof JOINTS)[number];

interface Bone {
  bone: THREE.Object3D;
  rest: THREE.Quaternion;
  parent: THREE.Quaternion;
  parentInverse: THREE.Quaternion;
}

/** What is needed to bend a leg so its foot lands on a given spot. */
interface Leg {
  thigh: Bone;
  calf: Bone;
  foot: Bone;
  upper: number;
  lower: number;
  /** Height of the ankle above the sole. */
  ankle: number;
  /** Resting directions of thigh and shin, as inverse rotations. */
  upperRest: THREE.Matrix4;
  lowerRest: THREE.Matrix4;
}

/** The same for an arm, so a hand can be put on the road. */
interface Arm {
  upper: Bone;
  lower: Bone;
  upperLength: number;
  lowerLength: number;
  upperRest: THREE.Matrix4;
  lowerRest: THREE.Matrix4;
}

interface Body {
  model: THREE.Group;
  bones: Record<Joint, Bone>;
  legs: { L: Leg; R: Leg };
  arms: { L: Arm; R: Arm };
  /** Points that may touch the ground after a fall: the soles and the seat. */
  feet: THREE.Object3D[];
  seat: THREE.Object3D;
  helmet: THREE.Object3D;
  /** Presses loose hair flat under a helmet. */
  press: (on: boolean) => void;
  face: Pick<Face, "update">;
  /** Moves what blows in the wind. */
  flutter: (time: number, wind: number) => void;
  board: THREE.Group;
}

export interface Motion {
  /** Steering, -1 to 1. */
  lateral: number;
  /** Leaning into a bend in the road, -1 to 1. */
  carve: number;
  /** Skidding the board sideways round a corner, -1 to 1. */
  slide: number;
  /** Progress of a kick against the road, 0 to 1. */
  push: number;
  /** 0 to 1 while sitting low with a hand on the road to slow down. */
  brake: number;
  /** 0 on the ground, up to 1 at the top of a jump. */
  air: number;
  /** How far through the jump, 0 to 1. */
  flight: number;
  trick: Trick | null;
  /** Progress of the trick, 0 to 1. */
  turn: number;
  /** 0 to 1 while flying high off a ramp. */
  soar: number;
  /** 0 to 1 while the turbo is on. */
  turbo: number;
  /** How fast the air goes past, about 0 to 2. */
  wind: number;
  /** 0 facing the traffic, 1 facing the camera. */
  facing: number;
}

const mix = THREE.MathUtils.lerp;
const smooth = THREE.MathUtils.smoothstep;
/** Rises from 0 to 1 and back between two moments. */
const bump = (p: number, from: number, to: number) =>
  p <= from || p >= to ? 0 : Math.sin(((p - from) / (to - from)) * Math.PI) ** 2;
/** Where each foot stands along the board. Forwards is positive. */
const FRONT_FOOT = 0.27;
const BACK_FOOT = -0.27;

/** How far the board swings round in a full drift, in radians. */
export const SWING = 1.12;

export class Skater {
  readonly root = new THREE.Group();
  /** Turns the board and the rider together. */
  private readonly rig = new THREE.Group();
  /** Turns only the rider, who stands side-on. */
  private readonly turn = new THREE.Group();
  /** Holds the board. Its origin is on the ground between the wheels. */
  private readonly deck = new THREE.Group();
  private readonly bodies = new Map<string, Promise<Body>>();
  private body: Body | null = null;
  private wanted = "";
  private helmetOn = false;
  private clock = 0;
  private gale = 0;
  /** Which way the board points, apart from any somersault. */
  private yaw = 0;
  /** How firmly the back hand holds the board. */
  private grip = 0;
  private fallFrom = 0;
  private fallYaw = 0;
  private fallHeight = 0;
  private readonly tail = new THREE.Object3D();
  private readonly euler = new THREE.Euler();
  private readonly q = new THREE.Quaternion();
  private readonly v = new THREE.Vector3();

  /** A "guest" is another player: drawn a little more simply, and the wind on this player is not theirs. */
  private readonly guest: boolean;

  constructor(private readonly detail: Detail = "own") {
    this.guest = detail === "guest";
    this.root.add(this.rig);
    this.rig.add(this.turn, this.deck);
    this.tail.position.set(0, 0.03, 0.4);
    this.deck.add(this.tail);
  }

  /** Swaps in another person. Each model is only downloaded once. */
  async wear(person: Person) {
    this.wanted = person.id;
    let loading = this.bodies.get(person.id);
    if (!loading) {
      loading = loadBody(person, this.detail);
      this.bodies.set(person.id, loading);
      // Let a failed download be tried again.
      loading.catch(() => this.bodies.delete(person.id));
    }
    const body = await loading;
    if (this.wanted !== person.id) return;
    if (this.body) {
      this.turn.remove(this.body.model);
      this.deck.remove(this.body.board);
    }
    this.body = body;
    this.turn.add(body.model);
    this.deck.add(body.board);
    this.setHelmet(this.helmetOn);
  }

  setHelmet(on: boolean) {
    this.helmetOn = on;
    if (!this.body) return;
    this.body.helmet.visible = on;
    this.body.press(on);
  }

  reset() {
    this.root.rotation.set(0, 0, 0);
    this.root.position.set(0, 0, 0);
    this.rig.rotation.set(0, 0, 0);
    this.rig.position.set(0, 0, 0);
    this.grip = 0;
    this.root.visible = true;
    this.setHelmet(false);
  }

  /** Frees what belongs to this rider alone. Models are shared. */
  dispose() {
    this.root.removeFromParent();
    this.root.traverse((o) => { if (o instanceof THREE.SkinnedMesh) o.skeleton.dispose(); });
  }

  /** World position of the tail of the board, for sparks. */
  heel(target: THREE.Vector3) {
    return this.tail.getWorldPosition(target);
  }

  private set(joint: Joint, x: number, y = 0, z = 0) {
    if (!this.body) return;
    const { bone, rest, parent, parentInverse } = this.body.bones[joint];
    this.q.setFromEuler(this.euler.set(x, y, z));
    bone.quaternion.copy(parentInverse).multiply(this.q).multiply(parent).multiply(rest);
  }

  /**
   * Bends an elbow. The arms are modelled reaching out and down, so the hinge
   * runs across that slant, not along x.
   */
  private elbow(side: 1 | -1, angle: number) {
    if (!this.body) return;
    const { bone, rest, parent, parentInverse } = this.body.bones[side === 1 ? "L_Forearm" : "R_Forearm"];
    this.q.setFromAxisAngle(this.v.set(-Math.SQRT1_2, -side * Math.SQRT1_2, 0), angle);
    bone.quaternion.copy(parentInverse).multiply(this.q).multiply(parent).multiply(rest);
  }

  /** Points a bone a given way in the body's axes, whatever its parents are doing. */
  private aim({ bone, rest, parent, parentInverse }: Bone, wanted: THREE.Quaternion) {
    if (!bone.parent) return;
    const body = this.turn.getWorldQuaternion(new THREE.Quaternion()).invert();
    const above = body.multiply(bone.parent.getWorldQuaternion(new THREE.Quaternion())).multiply(parentInverse);
    bone.quaternion.copy(parentInverse).multiply(above.invert()).multiply(wanted).multiply(parent).multiply(rest);
    bone.updateWorldMatrix(false, false);
  }

  /**
   * Bends a leg so the sole rests at `sole` (in the rig: x right, y up, z
   * backwards), with the toes turned by `yaw` and the shoe tilted with the board.
   * `amount` blends it in from where it was.
   */
  private plant(leg: Leg, sole: THREE.Vector3, yaw: number, tilt: THREE.Quaternion, amount = 1) {
    if (amount <= 0) return;
    const joints = [leg.thigh.bone, leg.calf.bone, leg.foot.bone];
    const before = amount < 1 ? joints.map((bone) => bone.quaternion.clone()) : [];
    // Everything below is in the body's own axes.
    const toBody = this.turn.quaternion.clone().invert();
    const shoe = toBody
      .clone()
      .multiply(tilt)
      .multiply(this.turn.quaternion)
      .multiply(new THREE.Quaternion().setFromAxisAngle(UP, yaw));
    // The ankle sits above the heel, so stand the middle of the shoe on the spot.
    const ankle = sole.clone().applyQuaternion(toBody).add(new THREE.Vector3(0, leg.ankle, -0.06).applyQuaternion(shoe));
    leg.thigh.bone.parent?.updateWorldMatrix(true, false);
    leg.thigh.bone.updateWorldMatrix(false, false);
    const hip = this.turn.worldToLocal(leg.thigh.bone.getWorldPosition(new THREE.Vector3()));

    const line = ankle.clone().sub(hip);
    const reach = Math.min(line.length(), (leg.upper + leg.lower) * 0.995);
    line.normalize();
    // Knees bend towards the toes, and a little outwards.
    const knee = new THREE.Vector3(0, 0, 1).applyQuaternion(shoe);
    knee.z += 0.6;
    knee.addScaledVector(line, -knee.dot(line)).normalize();
    const cos = THREE.MathUtils.clamp((leg.upper ** 2 + reach ** 2 - leg.lower ** 2) / (2 * leg.upper * reach), -1, 1);
    const thigh = line.clone().multiplyScalar(cos).addScaledVector(knee, Math.sqrt(1 - cos * cos));
    const shin = line.clone().multiplyScalar(reach).addScaledVector(thigh, -leg.upper).normalize();
    const hinge = new THREE.Vector3().crossVectors(knee, line).normalize();

    this.aim(leg.thigh, this.q.setFromRotationMatrix(frame(thigh, hinge).multiply(leg.upperRest)).clone());
    leg.calf.bone.updateWorldMatrix(false, false);
    this.aim(leg.calf, this.q.setFromRotationMatrix(frame(shin, hinge).multiply(leg.lowerRest)).clone());
    this.aim(leg.foot, shoe);
    before.forEach((loose, i) => joints[i].quaternion.slerpQuaternions(loose, joints[i].quaternion.clone(), amount));
  }

  /** Turns the board and rider about the middle of the rider, not their wheels. */
  private somersault(turn: THREE.Quaternion, yaw: number) {
    this.rig.quaternion.copy(turn).multiply(this.q.setFromAxisAngle(UP, yaw));
    this.rig.position.copy(MIDDLE).sub(this.v.copy(MIDDLE).applyQuaternion(turn));
  }

  /** Bends an arm so its hand reaches `spot` (in the rig). `amount` blends it in from where it was. */
  private reach(arm: Arm, spot: THREE.Vector3, amount: number) {
    if (amount <= 0) return;
    const before = [arm.upper.bone.quaternion.clone(), arm.lower.bone.quaternion.clone()];
    const hand = spot.clone().applyQuaternion(this.turn.quaternion.clone().invert());
    arm.upper.bone.parent?.updateWorldMatrix(true, false);
    arm.upper.bone.updateWorldMatrix(false, false);
    const shoulder = this.turn.worldToLocal(arm.upper.bone.getWorldPosition(new THREE.Vector3()));
    const line = hand.sub(shoulder);
    const { upperLength: a, lowerLength: b } = arm;
    const far = THREE.MathUtils.clamp(line.length(), Math.abs(a - b) + 0.02, (a + b) * 0.985);
    line.normalize();
    // Elbows bend backwards.
    const elbow = new THREE.Vector3(0, 0.25, -1);
    elbow.addScaledVector(line, -elbow.dot(line)).normalize();
    const cos = THREE.MathUtils.clamp((a * a + far * far - b * b) / (2 * a * far), -1, 1);
    const upper = line.clone().multiplyScalar(cos).addScaledVector(elbow, Math.sqrt(1 - cos * cos));
    const lower = line.clone().multiplyScalar(far).addScaledVector(upper, -a).normalize();
    const hinge = new THREE.Vector3().crossVectors(elbow, line).normalize();
    this.aim(arm.upper, new THREE.Quaternion().setFromRotationMatrix(frame(upper, hinge).multiply(arm.upperRest)));
    this.aim(arm.lower, new THREE.Quaternion().setFromRotationMatrix(frame(lower, hinge).multiply(arm.lowerRest)));
    arm.upper.bone.quaternion.slerpQuaternions(before[0], arm.upper.bone.quaternion.clone(), amount);
    arm.lower.bone.quaternion.slerpQuaternions(before[1], arm.lower.bone.quaternion.clone(), amount);
  }

  /** After a fall, lowers or raises the body until something rests on the ground. */
  private settle(sitting: number) {
    if (!this.body) return;
    const { model, feet, seat } = this.body;
    model.position.y = 0;
    this.turn.updateWorldMatrix(true, true);
    let low = Infinity;
    for (const foot of feet) low = Math.min(low, this.turn.worldToLocal(foot.getWorldPosition(this.v)).y);
    if (sitting > 0) {
      const bottom = this.turn.worldToLocal(seat.getWorldPosition(this.v)).y;
      low = mix(low, Math.min(low, bottom), sitting);
    }
    model.position.y = -low;
  }

  ride(dt: number, m: Motion) {
    if (!this.body) return;
    const { model, board, legs, arms } = this.body;
    const { turbo, flight, carve, brake } = m;
    this.clock += dt;
    if (!this.guest) blow(dt, m.wind);
    this.gale += (m.wind - this.gale) * Math.min(1, dt * 3);
    this.body.flutter(this.clock, Math.min(1, this.gale));
    this.body.face.update(dt, Math.min(1, m.push > 0 ? 0.5 : 0) + turbo * 0.6 + m.air * 0.5 + Math.abs(m.slide) * 0.6, -m.lateral - carve * 0.5);
    const flying = m.air > 0 || flight > 0;
    const tuck = Math.min(1, m.air * 1.6);
    const slide = Math.abs(m.slide);
    const steer = m.lateral;
    const kick = flying ? 0 : m.push;
    // How far the back foot is off the board, over one kick.
    const off = smooth(kick, 0.02, 0.24) * (1 - smooth(kick, 0.76, 0.98));

    // Rolling along, they weave gently from edge to edge.
    const weave = Math.sin(this.clock * 1.5) * (1 - off) * (1 - tuck) * (1 - slide) * (1 - turbo) * (1 - brake) * (1 - Math.abs(carve));
    // The whole rider leans into bends, right over in a corner.
    const lean = THREE.MathUtils.clamp(steer * 0.24 + carve * 0.36 * (1 - slide) + m.slide * 0.5 + weave * 0.06, -0.62, 0.62);
    const heading = -steer * 0.3 - carve * 0.14 * (1 - slide) - m.slide * (SWING + Math.sin(this.clock * 11) * 0.07) + weave * 0.16;
    this.root.rotation.z = -lean * (1 - tuck * 0.5);
    const { trick } = m;
    const through = trick ? smooth(m.turn, 0, 1) * TAU : 0;
    // Holds a pose through the middle of a trick.
    const pose = trick ? smooth(m.turn, 0, 0.3) * (1 - smooth(m.turn, 0.72, 1)) : 0;
    const superman = trick?.pose === "superman" ? pose : 0;
    const airwalk = trick?.pose === "airwalk" ? pose : 0;
    const free = Math.max(superman, airwalk);
    const flipping = trick?.flip ? pose : 0;
    this.yaw = heading * (1 - m.facing) + Math.PI * m.facing + (trick?.spin ?? 0) * through;
    const over = new THREE.Quaternion().setFromAxisAngle(this.v.set(1, 0, trick?.tilt ?? 0).normalize(), (trick?.flip ?? 0) * through);
    // Flying flat out, chest down, with the board held out in front.
    const prone = new THREE.Quaternion().setFromAxisAngle(RIGHT, superman * -1.3);
    this.somersault(over.clone().multiply(prone), this.yaw);

    // The board: nose up as it pops, level at the top, then flat to land.
    const pop = bump(flight, 0, 0.45) * 0.55 - bump(flight, 0.4, 1) * 0.14;
    const flip = (trick?.roll ?? 0) * through;
    const shove = (trick?.shove ?? 0) * through;
    const loose = trick?.roll || trick?.shove ? Math.sin(m.turn * Math.PI) : 0;
    const pitch = pop * (1 - loose) * (1 - turbo * 0.5);
    // Its wheels stay flat on the road while the rider leans over it.
    const upright = over.multiply(this.q.setFromAxisAngle(UP, this.yaw));
    const level = this.rig.quaternion.clone().invert().multiply(this.root.quaternion.clone().invert()).multiply(upright);
    this.deck.quaternion.copy(level).multiply(this.q.setFromAxisAngle(RIGHT, pitch));
    this.deck.position.set(0, Math.sin(Math.max(0, pitch)) * 0.24, 0);
    const stand = DECK + this.deck.position.y;
    if (superman > 0) this.deck.position.lerp(this.v.set(0, 1.72, -0.42), superman);
    if (airwalk > 0) {
      this.deck.position.lerp(this.v.set(0.24, 0.86, -0.46), airwalk);
      this.deck.quaternion.multiply(this.q.setFromAxisAngle(RIGHT, airwalk * 0.7));
    }
    board.rotation.set(0, shove, flip, "YXZ");
    board.position.y = loose * -0.04;
    // The trucks let the deck tilt towards the turn.
    board.children[0].rotation.z = -(steer * 0.1 + carve * 0.1) + weave * 0.05;

    // The rider stands side-on, and turns to face the road for a kick.
    const open = mix(off * 0.85 + turbo * 0.34 + brake * 0.2, 1.5, superman) + airwalk * 0.5;
    this.turn.rotation.y = Math.PI / 2 + open;
    // High in the air the back hand takes hold of the board.
    const grab = m.soar * (trick?.roll || trick?.shove || free > 0 ? 0 : 1);
    this.grip = THREE.MathUtils.damp(this.grip, grab, 12, dt);
    const breathe = Math.sin(this.clock * 1.9) * 0.008;
    const crouch = mix(Math.min(
      0.58,
      0.13 + tuck * 0.26 + bump(flight, 0.86, 1.2) * 0.12 + turbo * 0.32 + slide * 0.32 + Math.abs(steer) * 0.07 +
        Math.abs(carve) * 0.12 * (1 - slide) + off * 0.05 + brake * 0.42 + breathe + this.grip * 0.22 + flipping * 0.16,
    ), 0.02, free);
    // Over the front foot while kicking, over the back one while braking.
    const weight = off * 0.21 + turbo * 0.04 - brake * 0.05 + pop * -0.08;
    // Hips hang to the inside of a turn.
    const across = off * 0.03 - 0.05 - turbo * 0.05 + m.slide * 0.13 + carve * 0.05 - brake * 0.1;
    const hips = this.v.set(across, 0, -weight).applyQuaternion(this.turn.quaternion.clone().invert());
    model.position.set(hips.x, stand - crouch, hips.z);

    // Look where the board is going: the twist is shared from the hips up.
    const look = (1.28 - open * 0.92 + m.facing * 0.1) * (1 - superman);
    // On their toes they fold forwards; on their heels they sit back.
    const toes = Math.max(0, m.slide);
    const heels = Math.max(0, -m.slide);
    const bend = 0.16 + turbo * 0.86 + toes * 0.62 + heels * 0.42 + Math.abs(carve) * 0.12 + tuck * 0.24 + off * 0.26 + brake * 0.42 + this.grip * 0.34 + flipping * 0.2 - free * 0.55;
    this.set("Pelvis", bend * 0.35, look * 0.08, -off * 0.05);
    this.set("Spine1", bend * 0.4, look * 0.17, turbo * 0.08);
    this.set("Spine2", bend * 0.35, look * 0.19, turbo * 0.08);
    this.set("Neck", -bend * 0.42 - superman * 0.45, look * 0.26 - steer * 0.1);
    // The head stays level however far the body leans.
    this.set("Head", -bend * 0.5 - superman * 0.4, look * 0.32 - steer * 0.16 - carve * 0.14, lean * 0.3);

    // Arms out for balance. L leads, R trails.
    const wave = Math.sin(this.clock * 1.9 + 1) * 0.04;
    const swing = Math.sin(kick * TAU) * off;
    for (const side of [1, -1] as const) {
      const arm = side === 1 ? "L" : "R";
      const lead = side === 1 ? 1 : 0;
      const out =
        -0.5 + wave * side + tuck * 0.66 + slide * (lead ? 0.75 : 0.2) + Math.abs(steer) * 0.32 + Math.abs(carve) * 0.34 - off * 0.2 +
        brake * (lead ? 0.5 : 0.1) + turbo * (lead ? 0 : -0.15) + this.grip * (lead ? 0.75 : 0) + airwalk * (lead ? 0 : 0.7);
      this.set(`${arm}_Clavicle`, 0, 0, side * (tuck * 0.1 + Math.abs(carve) * 0.05));
      this.set(`${arm}_UpperArm`, -0.14 - bend * 0.5 + side * swing * 0.65 + turbo * 1.05, 0, side * out);
      this.elbow(side, mix(0.55, 0.26, Math.max(tuck, slide)) + off * 0.25 + turbo * 0.25 * (1 - lead));
      this.set(`${arm}_Hand`, 0, 0, side * -0.08);
    }

    // Feet next, onto wherever the board has ended up.
    this.turn.updateMatrixWorld(true);
    const tilt = this.deck.quaternion;
    const spot = (along: number) =>
      new THREE.Vector3(0, DECK + loose * 0.13, -along).applyQuaternion(tilt).add(this.deck.position);
    if (free > 0) {
      // Legs trail straight behind, or stride through the air.
      const stride = Math.sin(m.turn * TAU) * 0.35;
      this.set("L_Thigh", mix(0.12, -0.75 - stride, airwalk), 0, 0.07);
      this.set("R_Thigh", mix(0.2, 0.6 + stride, airwalk), 0, -0.07);
      this.set("L_Calf", mix(0.18, 0.5, airwalk));
      this.set("R_Calf", mix(0.42, 0.75, airwalk));
      this.set("L_Foot", 0.5);
      this.set("R_Foot", 0.5);
    }
    this.plant(legs.L, spot(FRONT_FOOT + tuck * 0.02), 0.5 + off * 0.34 - open, tilt, 1 - free);

    const back = spot(BACK_FOOT);
    if (off > 0) {
      // Down beside the board in front, sweep back along the road, and return.
      const sweep = smooth(kick, 0.2, 0.68);
      const ground = new THREE.Vector3(0.27, bump(kick, 0.62, 0.98) * 0.2 + (1 - smooth(kick, 0.1, 0.26)) * 0.2, 0);
      ground.z = mix(-0.3, 0.52, sweep);
      back.lerp(ground, off);
    }
    const backToes = mix(-0.04 + turbo * 0.2, 1.4 - open, off);
    this.q.setFromAxisAngle(RIGHT, -bump(kick, 0.5, 0.95) * 0.7);
    this.plant(legs.R, back, backToes, off > 0 ? this.q.clone() : tilt, 1 - free);

    // A gloved hand on the road, to pivot round a corner or to drag to a stop.
    const down = smooth(Math.max(slide * 1.1 - 0.1, brake), 0.2, 0.9) * (1 - tuck);
    if (down > 0) {
      this.turn.updateMatrixWorld(true);
      const inside = m.slide < -0.1 ? -1 : 1;
      // The road is level, but the rider is leaning, so find it in their terms.
      const target = new THREE.Vector3(inside * mix(0.46, 0.52, slide), 0, mix(0.34, 0.12, slide));
      target.applyAxisAngle(FORWARD, lean).y += 0.07;
      this.reach(arms.R, target, down);
    }
    if (free > 0 || this.grip > 0.01) {
      this.turn.updateMatrixWorld(true);
      const edge = (across: number, along: number) =>
        new THREE.Vector3(across, DECK, -along).applyQuaternion(tilt).add(this.deck.position);
      if (superman > 0) {
        this.reach(arms.L, edge(-0.12, -0.05), superman);
        this.reach(arms.R, edge(0.12, -0.05), superman);
      }
      if (airwalk > 0) this.reach(arms.L, edge(0, 0.36), airwalk);
      this.reach(arms.R, edge(0.12, -0.04), this.grip * (1 - free));
    }
  }

  /**
   * Is thrown through the air head over heels, bounces, and ends up sitting on
   * the road, facing the camera. `t` is seconds since impact, `side` the way
   * to fall. A trip goes forwards, a collision knocks the skater back.
   */
  tumble(t: number, side: -1 | 1, trip: boolean) {
    if (!this.body) return;
    if (t < 0.02) {
      this.fallFrom = this.root.position.x;
      this.fallHeight = this.root.position.y;
      // Hand any turn of the rig over to the body, and let go of the board.
      const yaw = this.turn.rotation.y + this.yaw;
      this.fallYaw = Math.atan2(Math.sin(yaw), Math.cos(yaw));
    }
    const fly = Math.min(1, t / FLIGHT);
    const flail = Math.sin(fly * Math.PI);
    // Sits up as they slide to a stop.
    const ease = smooth(t, FLIGHT * 0.62, FLIGHT * 1.3);
    const slid = 1 - (1 - Math.min(1, t / (FLIGHT * 1.5))) ** 2;
    const over = this.q.setFromAxisAngle(this.v.set(1, 0, side * 0.35).normalize(), smooth(fly, 0, 0.96) * TAU * (trip ? -1 : 1)).clone();
    this.somersault(over, 0);
    this.body.model.position.set(0, this.body.model.position.y, 0);
    this.root.rotation.set(0, 0, flail * side * -0.2);
    const bounce = bump(t, FLIGHT, FLIGHT * 1.32) * 0.16;
    this.root.position.set(
      this.fallFrom + slid * side * (trip ? 0.25 : 1.5),
      flail * (trip ? 1 : 1.55) + bounce + this.fallHeight * (1 - fly),
      slid * (trip ? -1.5 : 0.9),
    );
    this.turn.rotation.y = mix(this.fallYaw, -0.85 * side, ease);

    // The board shoots up, spinning, and clatters down on its side.
    const thrown = Math.min(1, t / (FLIGHT * 1.35));
    const away = 1 - (1 - thrown) ** 2;
    this.rig.updateWorldMatrix(true, false);
    this.deck.position.copy(this.rig.worldToLocal(
      this.v.set(this.fallFrom - side * away * 0.5, 4 * 2 * thrown * (1 - thrown) + away * 0.1, away * -1.9),
    ));
    this.deck.quaternion.copy(this.rig.getWorldQuaternion(new THREE.Quaternion()).invert())
      .multiply(this.q.setFromAxisAngle(UP, away * side * (TAU + 2.3)));
    this.body.board.rotation.set(0, 0, away * (Math.PI * 3.5 + 0.12));

    // Then a dazed little shake of the head.
    const still = t - FLIGHT * 1.35;
    const daze = still > 0 ? Math.sin(still * 7) * Math.exp(-still * 1.1) : 0;
    this.set("Pelvis", ease * -0.3);
    this.set("Spine1", mix(0.3, 0.16, ease));
    this.set("Spine2", mix(0.2, 0.2, ease));
    this.set("Neck", 0.12 * ease, daze * 0.3);
    this.set("Head", 0.16 * ease, daze * 0.35, daze * 0.12);
    for (const s of [1, -1] as const) {
      const leg = s === 1 ? "L" : "R";
      const bent = s === side ? 1 : 0;
      // Arms and legs fly about, each in its own time.
      const kick = flail * (1 - ease) * Math.sin(t * 13 + s * 1.7);
      this.set(`${leg}_Thigh`, mix(-0.5, -1.35 - bent * 0.35, ease) - flail * 0.3 + kick * 0.7, 0, s * (0.08 + ease * 0.06 + flail * 0.22));
      this.set(`${leg}_Calf`, mix(0.8, 0.28 + bent * 1.05, ease) + kick * 0.35);
      this.set(`${leg}_Foot`, ease * -0.1);
      this.set(`${leg}_Clavicle`, 0);
      this.set(`${leg}_UpperArm`, ease * 0.72 - flail * 1.1 - kick * 0.8, 0, s * (-0.5 + flail * 1.4 + ease * 0.12));
      this.elbow(s, 0.2 + flail * 0.5);
      this.set(`${leg}_Hand`, -0.5 * ease);
    }
    this.settle(ease);
  }
}

/** How far loose hair stands out, and where loose cloth starts and ends, in centimetres. */
const LOOSE: Partial<Record<SkaterId, { hair: number; loose: [number, number] }>> = {
  arjun: { hair: 1.15, loose: [12, 62] },
  // Under a cap.
  kabir: { hair: 0, loose: [12, 62] },
};

/** People as downloaded, at rest. Everyone riding as the same person shares one. */
const people = new Map<SkaterId, Promise<THREE.Group>>();
function loadPerson(id: SkaterId) {
  let loading = people.get(id);
  if (!loading) {
    loading = new GLTFLoader().loadAsync(`${BASE}/skaters/${id}.glb`).then(({ scene }) => scene);
    people.set(id, loading);
    // Let a failed download be tried again.
    loading.catch(() => people.delete(id));
  }
  return loading;
}

const hairdos = new Map<SkaterId, Promise<Hairdo>>();
function loadHair(id: SkaterId) {
  let loading = hairdos.get(id);
  if (!loading) {
    loading = loadHairdo(`${BASE}/skaters/${id}.hair`);
    hairdos.set(id, loading);
    loading.catch(() => hairdos.delete(id));
  }
  return loading;
}

/** How many hairs are drawn: close up, on the player's own skater, and on other players. */
export type Detail = "close" | "own" | "guest";
const HAIRS: Record<Detail, [strands: number, points: number]> = { close: [14000, 18], own: [5000, 10], guest: [1800, 8] };

async function loadBody(person: Person, detail: Detail): Promise<Body> {
  const guest = detail === "guest";
  const look = person.id in LOOKS ? LOOKS[person.id as keyof typeof LOOKS] : null;
  const [original, board, hairdo] = await Promise.all([loadPerson(person.id), buildBoard(), look && loadHair(person.id)]);
  const scene = clone(original);
  scene.updateMatrixWorld(true);
  const dressed = look && dress(scene, look);
  const curls: [THREE.Object3D, THREE.Quaternion][] = [];
  scene.traverse((o) => {
    if (look || !(o instanceof THREE.Mesh)) return;
    o.castShadow = true;
    o.receiveShadow = true;
    // Its bounds are for the resting pose, so it could vanish near the edges.
    o.frustumCulled = false;
    const material = o.material as THREE.MeshStandardMaterial;
    for (const map of [material.map, material.normalMap]) if (map) map.anisotropy = 8;
    // Strands of hair, with soft ends.
    if (material.alphaTest > 0) material.alphaToCoverage = true;
  });
  // Fingers are modelled straight out; let them curl as a relaxed hand does.
  scene.traverse((o) => {
    const [, side] = /Bip01_([LR])_Finger[1-4]/.exec(o.name) ?? [];
    if (!side || !o.parent) return;
    const parent = o.parent.getWorldQuaternion(new THREE.Quaternion());
    const curl = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, side === "L" ? -1 : 1), 0.32);
    curls.push([o, parent.clone().invert().multiply(curl).multiply(parent).multiply(o.quaternion)]);
  });

  const bones = {} as Record<Joint, Bone>;
  for (const joint of JOINTS) {
    const bone = scene.getObjectByName(`Bip01_${joint}`);
    if (!bone?.parent) throw new Error(`${person.id} has no ${joint} bone`);
    const parent = bone.parent.getWorldQuaternion(new THREE.Quaternion());
    bones[joint] = { bone, rest: bone.quaternion.clone(), parent, parentInverse: parent.clone().invert() };
  }

  const at = (joint: Joint) => bones[joint].bone.getWorldPosition(new THREE.Vector3());
  /** Fixes something to a bone, given where it sits on the resting body. */
  const wear = (joint: Joint, thing: THREE.Object3D, x: number, y: number, z: number) => {
    thing.position.set(x, y, z);
    thing.updateMatrixWorld(true);
    bones[joint].bone.attach(thing);
    return thing;
  };

  const feet: THREE.Object3D[] = [];
  for (const joint of ["L_Foot", "R_Foot"] as const) {
    const ankle = at(joint);
    for (const z of [-6, 16]) feet.push(wear(joint, new THREE.Object3D(), ankle.x, 0, ankle.z + z));
  }
  const leg = (side: "L" | "R"): Leg => {
    const [hip, knee, ankle] = [at(`${side}_Thigh`), at(`${side}_Calf`), at(`${side}_Foot`)];
    const upper = knee.clone().sub(hip);
    const lower = ankle.clone().sub(knee);
    const rest = (way: THREE.Vector3) => frame(way.clone().normalize(), new THREE.Vector3(1, 0, 0)).transpose();
    return {
      thigh: bones[`${side}_Thigh`],
      calf: bones[`${side}_Calf`],
      foot: bones[`${side}_Foot`],
      upper: upper.length() * SIZE,
      lower: lower.length() * SIZE,
      ankle: ankle.y * SIZE,
      upperRest: rest(upper),
      lowerRest: rest(lower),
    };
  };
  const arm = (side: "L" | "R"): Arm => {
    const [shoulder, elbow, hand] = [at(`${side}_UpperArm`), at(`${side}_Forearm`), at(`${side}_Hand`)];
    const upper = elbow.clone().sub(shoulder);
    const lower = hand.clone().sub(elbow);
    // The same hinge as elbow() uses.
    const hinge = new THREE.Vector3(-1, side === "L" ? -1 : 1, 0).normalize();
    const rest = (way: THREE.Vector3) => frame(way.clone().normalize(), hinge).transpose();
    return {
      upper: bones[`${side}_UpperArm`],
      lower: bones[`${side}_Forearm`],
      upperLength: upper.length() * SIZE,
      lowerLength: lower.length() * SIZE,
      upperRest: rest(upper),
      lowerRest: rest(lower),
    };
  };
  const head = at("Head");
  const brow = scene.getObjectByName("Bip01_LInnerEyebrow")?.getWorldPosition(new THREE.Vector3()).y ?? head.y + 11;
  const skull = skullAbove(scene, brow + 1);
  const helmet = wear("Head", skateHelmet(skull), skull.x, brow + 1, skull.z);
  helmet.visible = false;

  let flutter: Body["flutter"] = () => {};
  let press: Body["press"] = (on) => { hair.visible = !on; };
  const face = look ? new Expression(scene) : new Face(scene);
  let hair: THREE.Object3D = new THREE.Group();
  const skins: THREE.SkinnedMesh[] = [];
  if (look && hairdo && dressed) {
    const [strands, points] = HAIRS[detail];
    const grown = growHair(hairdo, new THREE.Vector3(0, head.y + 5, head.z - 0.3), { strands, points, color: look.hair });
    hair = wear("Head", grown.mesh, 0, 0, 0);
    flutter = (time, wind) => {
      grown.update(time, wind);
      dressed.time.value = time;
      dressed.wind.value = wind;
    };
    press = (on) => grown.coverFrom(on ? brow + 1 : 1e6, skull);
  } else scene.traverse((o) => { if (o instanceof THREE.SkinnedMesh) skins.push(o); });
  for (const mesh of skins) {
    // The same places in the model's own axes, where z is up and the face looks towards -y.
    const joint = mesh.skeleton.bones.indexOf(bones.Head.bone as THREE.Bone);
    const own = new THREE.Vector3().setFromMatrixPosition(mesh.skeleton.boneInverses[joint].clone().invert());
    const place = { head: own, brow: own.z + brow - head.y, hair: 0, loose: [12, 62] as [number, number], ...LOOSE[person.id] };
    const material = mesh.material as THREE.MeshStandardMaterial;
    if (material.name === "head" && !guest) {
      hair = looseHair(mesh, place);
      mesh.parent?.add(hair);
    }
    humanise(material, place);
  }
  const hips = at("Pelvis");
  const seat = wear("Pelvis", new THREE.Object3D(), hips.x, hips.y - 13, hips.z - 6);

  // Measured while the model is still at rest and full size.
  const legs = { L: leg("L"), R: leg("R") };
  const arms = { L: arm("L"), R: arm("R") };
  for (const [finger, bent] of curls) finger.quaternion.copy(bent);
  const model = new THREE.Group();
  model.add(scene);
  model.scale.setScalar(SIZE);
  return {
    model, bones, feet, seat, helmet, press, face, flutter,
    legs, arms, board,
  };
}

/** Seconds in the air after a crash. */
const FLIGHT = 0.78;
/** What a somersault turns about: the middle of someone crouching on the board. */
const MIDDLE = new THREE.Vector3(0, 0.78, 0);
const UP = new THREE.Vector3(0, 1, 0);
const RIGHT = new THREE.Vector3(1, 0, 0);
const FORWARD = new THREE.Vector3(0, 0, 1);

/** Axes along a bone, across its hinge, and square to both. */
function frame(along: THREE.Vector3, hinge: THREE.Vector3) {
  const across = hinge.clone().addScaledVector(along, -hinge.dot(along)).normalize();
  return new THREE.Matrix4().makeBasis(along, across, new THREE.Vector3().crossVectors(along, across));
}

const shell = (color: number, roughness = 0.45) => new THREE.MeshStandardMaterial({ color, roughness });

interface Skull { x: number; z: number; wide: number; high: number; deep: number }

/** Size of the head and hair above a height, on the resting body. */
function skullAbove(scene: THREE.Object3D, floor: number): Skull {
  const across: number[] = [];
  const along: number[] = [];
  const points: THREE.Vector3[] = [];
  let top = floor;
  const v = new THREE.Vector3();
  scene.traverse((o) => {
    if (!(o instanceof THREE.SkinnedMesh)) return;
    const count = o.geometry.getAttribute("position").count;
    for (let i = 0; i < count; i++) {
      o.getVertexPosition(i, v).applyMatrix4(o.matrixWorld);
      if (v.y < floor) continue;
      across.push(v.x);
      along.push(v.z);
      points.push(v.clone());
      top = Math.max(top, v.y);
    }
  });
  across.sort((a, b) => a - b);
  along.sort((a, b) => a - b);
  // A ponytail or a cap's brim may stick out; the head itself may not.
  const part = (list: number[], share: number) => list[Math.floor((list.length - 1) * share)];
  const [left, right, back, front] = [part(across, 0.01), part(across, 0.99), part(along, 0.03), part(along, 0.97)];
  const [x, z, wide, deep, high] = [(left + right) / 2, (back + front) / 2, (right - left) / 2, (front - back) / 2, top - floor];
  // A box fits inside a dome only if the dome is a little bigger, so swell it until the hair is in.
  const out = across.map((_, i) => Math.hypot((points[i].x - x) / wide, (points[i].y - floor) / high, (points[i].z - z) / deep)).sort((a, b) => a - b);
  const grow = THREE.MathUtils.clamp(part(out, 0.985), 1, 1.16);
  return { x, z, wide: wide * grow, deep: deep * grow, high: high * grow };
}

/** A skate helmet, in the model's own centimetres, with its front edge just above the brow. */
function skateHelmet({ wide, high, deep }: Skull) {
  const helmet = new THREE.Group();
  const [rx, ry, rz] = [wide + 1.7, high + 1.6, deep + 1.9];
  // Lower round the ears and the back of the head than over the brow.
  const drop = (angle: number) => 5.4 * (0.5 - 0.5 * Math.cos(angle)) ** 0.8;
  const at = (angle: number, up: number, grow = 1) => {
    const round = Math.cos((up * Math.PI) / 2) ** 0.86;
    return new THREE.Vector3(Math.sin(angle) * rx * round * grow, Math.sin((up * Math.PI) / 2) * ry - drop(angle) * (1 - up) ** 2, Math.cos(angle) * rz * round * grow);
  };
  const dome = new THREE.PlaneGeometry(1, 1, 40, 16);
  const [position, uv] = [dome.getAttribute("position"), dome.getAttribute("uv")];
  for (let i = 0; i < position.count; i++) {
    const p = at(uv.getX(i) * TAU, uv.getY(i));
    position.setXYZ(i, p.x, p.y, p.z);
  }
  dome.computeVertexNormals();
  const outer = new THREE.Mesh(dome, shell(0xb84a17, 0.32));
  (outer.material as THREE.Material).side = THREE.DoubleSide;
  outer.castShadow = true;
  const dark = shell(0x1b1b20, 0.7);
  const edge = Array.from({ length: 32 }, (_, i) => at((i / 32) * TAU, 0));
  helmet.add(outer, new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(edge, true), 64, 0.55, 8, true), dark));
  // Vents, sunk into the top.
  const vent = new THREE.SphereGeometry(1, 12, 8);
  for (const [angle, up] of [[0.35, 0.62], [-0.35, 0.62], [0.95, 0.68], [-0.95, 0.68], [Math.PI - 0.4, 0.6], [Math.PI + 0.4, 0.6]]) {
    const hole = new THREE.Mesh(vent, dark);
    hole.position.copy(at(angle, up, 0.995));
    hole.lookAt(hole.position.clone().multiply(new THREE.Vector3(2, 3, 2)));
    hole.scale.set(0.95, 1.9, 0.3);
    helmet.add(hole);
  }
  return helmet;
}
