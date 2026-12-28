import type { GrabKind } from '../character/characterAnimationController';
import type { BoardTrick } from '../character/boardPath';
import type { Vec3 } from '../ocean/oceanSimulation';

/** What the player wants, already turned from keys and camera into the world. */
export interface PlayerInput {
  /** Wanted direction on the horizontal plane, length 0..1. */
  moveX: number;
  moveZ: number;
  /** Raw stick: right and forward, -1..1. In the air: spin and flip. */
  right: number;
  ahead: number;
  /** Shift: faster everywhere; at the crest also over the wave. */
  sprint: boolean;
  /** Space: jump. */
  action: boolean;
  /** C: dive under a wave, or tuck low while riding one. */
  crouch: boolean;
  /** E, in the air: take hold of the board; the direction picks the grab. */
  grab: boolean;
  /** Q, in the air: a tap spins the board under the feet (with a direction: rolls or turns it), holding takes it in the hand. */
  board: boolean;
}

export const NO_INPUT: PlayerInput = {
  moveX: 0, moveZ: 0, right: 0, ahead: 0, sprint: false, action: false, crouch: false, grab: false, board: false,
};

export type PlayerMode = 'paddle' | 'dive' | 'ride' | 'air' | 'wipeout' | 'swim' | 'mount';
export type FallReason = 'balance' | 'closeout' | 'falls' | 'whitewater' | 'landing' | 'rock' | 'lip';
/** Bottom turn, turn on the open face, turn off the lip, turn back to the breaking part. */
export type TurnKind = 'bottom' | 'carve' | 'snap' | 'cutback';
export type LandingQuality = 'perfect' | 'clean' | 'sketchy';

export type PlayerEvent =
  | { type: 'stand' }
  | { type: 'takeoff'; height: number; kind: string }
  | { type: 'turn'; kind: TurnKind; power: number; open?: boolean }
  | { type: 'kickout'; seconds: number; distance: number; top: number }
  | { type: 'launch'; speed: number; height: number; over: boolean }
  | { type: 'land'; quality: LandingQuality; spin: number; flip: number; grab: number; grabKind: GrabKind; kicks: number; flips?: number; shoves?: number; hold: number; air: number; slam?: number; over?: boolean }
  | { type: 'wipeout'; reason: FallReason; height: number }
  | { type: 'board'; kind: BoardTrick }
  | { type: 'barrel'; seconds: number }
  | { type: 'dive' }
  | { type: 'surface'; passed: boolean }
  | { type: 'stroke'; side: -1 | 1; power: number }
  | { type: 'splash'; power: number; position: Vec3 }
  | { type: 'swim' }
  | { type: 'mounted' }
  | { type: 'spawn' };

/** Everything the renderer needs, interpolated between two physics steps. */
export interface PlayerPose {
  position: Vec3;
  forward: Vec3;
  normal: Vec3;
  velocity: Vec3;
  lean: number;
  /** 0 on water, 1 in the air */
  air: number;
  /** From the ballistic point to the board while the body turns about its middle. */
  offset: Vec3;
  /** Difference to the real board direction after a landing or a change of mode; fades out. */
  slantForward: Vec3;
  slantNormal: Vec3;
}
