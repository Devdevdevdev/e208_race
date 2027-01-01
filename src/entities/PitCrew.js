import {
  BoxGeometry,
  CylinderGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  SphereGeometry,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Entity } from '@/core/Entity.js';
import { PIT_STATES } from '@/circuit/PitStopSystem.js';
import { getCarColor } from '@/vehicles/CarColorSystem.js';
import { getCompound } from '@/vehicles/TyreModel.js';
import { paint } from '@/tracks/CircuitModel.js';
import { clamp, smoothstep } from '@/utils/math.js';

/**
 * Places of the mechanics around the car: at the wheels of an axle, and with the jack and the sign, this far
 * from its ends (m).
 */
const PLACES = [
  { x: 1.55, axle: 1 },
  { x: -1.55, axle: 1 },
  { x: 1.55, axle: -1 },
  { x: -1.55, axle: -1 },
  { x: 0, end: -0.75 },
  { x: 0.5, end: 1.1, sign: true },
];
/** They wait this much further from the car (m). */
const WAIT = 1.7;
/** Seconds that the crew takes to be there, and to get out of the way. */
const STEP = 0.35;
/** Crews that can be seen at once: one for each car that is stopped. */
const CREWS = 5;

let figure = null;
let sharedMaterial = null;

/** A mechanic on one knee, with a helmet: about 1.1 m. */
function getFigure() {
  if (figure) return figure;
  const suit = '#f2f2ee';
  const dark = '#24272c';
  figure = mergeGeometries([
    paint(new BoxGeometry(0.42, 0.5, 0.26).translate(0, 0.72, 0), suit),
    paint(new BoxGeometry(0.16, 0.42, 0.17).translate(-0.12, 0.24, 0.12), dark),
    paint(new BoxGeometry(0.16, 0.18, 0.46).translate(0.12, 0.1, -0.1), dark),
    paint(new BoxGeometry(0.12, 0.12, 0.5).translate(-0.24, 0.82, 0.24), suit),
    paint(new BoxGeometry(0.12, 0.12, 0.5).translate(0.24, 0.82, 0.24), suit),
    paint(new SphereGeometry(0.17, 10, 8).translate(0, 1.13, 0.02), '#ffffff'),
  ]);
  return figure;
}

/** One crew: six mechanics, and the tyres that they fit. */
class Crew {
  root = new Group();
  #people = [];
  #tyres = [];
  #suits;
  #marks;

  constructor() {
    sharedMaterial ??= {
      rubber: new MeshStandardMaterial({ color: '#17181a', roughness: 0.85 }),
      sign: new MeshStandardMaterial({ color: '#d8432e', roughness: 0.6 }),
    };
    this.#suits = new MeshStandardMaterial({ vertexColors: true, roughness: 0.8 });
    this.#marks = new MeshStandardMaterial({ color: '#ffffff', roughness: 0.6 });
    for (const place of PLACES) {
      const person = new Mesh(getFigure(), this.#suits);
      person.castShadow = true;
      person.rotation.y = Math.atan2(-place.x, -(place.axle ?? place.end * 4));
      this.root.add(person);
      this.#people.push({ person, place });
      if (place.sign) {
        const sign = new Mesh(new BoxGeometry(0.5, 0.5, 0.03), sharedMaterial.sign);
        sign.position.set(0, 1.25, 0.6);
        person.add(sign);
      }
      if (!place.axle) continue;
      const tyre = new Group();
      const rubber = new Mesh(new CylinderGeometry(0.325, 0.325, 0.24, 20), sharedMaterial.rubber);
      const mark = new Mesh(new CylinderGeometry(0.27, 0.27, 0.245, 20, 1, true), this.#marks);
      tyre.add(rubber, mark);
      tyre.rotation.z = Math.PI / 2;
      this.root.add(tyre);
      this.#tyres.push({ tyre, place });
    }
    this.root.visible = false;
  }

  show(car, { left, duration, request }) {
    const { root } = this;
    root.visible = true;
    root.position.copy(car.position);
    root.rotation.y = car.heading;
    const { compound } = request ?? car.config.setup;
    this.#suits.color.set(getCarColor(car.paint).hex).lerp(this.#marks.color.set('#ffffff'), 0.45);
    this.#marks.color.set(getCompound(compound).color ?? '#ffffff');

    const done = duration - left;
    const near = smoothstep(done, 0, STEP) * smoothstep(left, 0, STEP);
    const share = clamp(done / duration, 0, 1);
    const { axleDistance } = car.config;
    const getZ = ({ axle, end }) =>
      axle ? axle * (axleDistance + 0.05) : end + (Math.sign(end) * car.size.length) / 2;
    this.#people.forEach(({ person, place }, i) => {
      const z = getZ(place);
      const away = 1 + ((1 - near) * WAIT) / Math.hypot(place.x, z);
      person.position.set(place.x * away, 0, z * away);
      // They work: small, quick moves.
      person.rotation.x = 0.1 + Math.sin(done * 17 + i * 1.7) * 0.05 * near;
      person.position.y = Math.abs(Math.sin(done * 9 + i)) * 0.03 * near;
    });
    // Old tyres go away in the first half, and new ones come in the second.
    const gone = Math.sin(Math.PI * clamp(share, 0, 1));
    for (const { tyre, place } of this.#tyres) {
      const side = Math.sign(place.x);
      tyre.position.set(side * (0.95 + gone * 1.1), 0.33 + gone * 0.25, getZ(place) + 0.35 * gone);
      tyre.visible = near > 0.5;
    }
  }
}

/** The mechanics around every car that is stopped at its box. */
export class PitCrew extends Entity {
  #race;
  #crews = Array.from({ length: CREWS }, () => new Crew());

  constructor(race) {
    super();
    this.#race = race;
    for (const { root } of this.#crews) this.object3D.add(root);
  }

  update() {
    const stopped = this.#race.entries.filter(({ pit }) => pit.state === PIT_STATES.BOX);
    // The player's first.
    stopped.sort((a, b) => b.isPlayer - a.isPlayer);
    this.#crews.forEach((crew, i) => {
      const entry = stopped[i];
      if (entry) crew.show(entry.car, entry.pit);
      else crew.root.visible = false;
    });
  }
}
