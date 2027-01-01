import { BoxGeometry, Mesh, MeshStandardMaterial } from 'three';
import { Entity } from '@/core/Entity.js';
import { DEFAULT_CAR } from '@/entities/Car.js';
import { CarModel } from '@/entities/CarModel.js';
import { lerpAngle } from '@/utils/math.js';
import { getCarShape } from '@/vehicles/carShapes.js';

const COLOR = 'pearlWhite';
/** Flashes per second. */
const FLASHES = 2.6;

const REST = { spins: [0, 0, 0, 0], bumps: [0, 0, 0, 0], steerAngle: 0 };

/** Drives in front of the field when the race is neutralised, see CircuitRules.js. It can't be hit. */
export class SafetyCar extends Entity {
  #model = new CarModel({
    color: COLOR,
    axleDistance: DEFAULT_CAR.axleDistance,
    spotlights: false,
  });
  #lamps = [];
  #time = 0;
  #heading = 0;
  #rules;
  #layout;

  constructor(rules, layout) {
    super();
    this.#rules = rules;
    this.#layout = layout;
    this.object3D.add(this.#model.root);
    for (const side of [-1, 1]) {
      const lamp = new Mesh(
        new BoxGeometry(0.42, 0.1, 0.2),
        new MeshStandardMaterial({ color: '#ff9c1a', emissive: '#ff8a00' }),
      );
      lamp.position.set(side * 0.24, 1.5, -0.1);
      this.object3D.add(lamp);
      this.#lamps.push(lamp);
    }
    this.object3D.visible = false;
  }

  /** Of the box around it, in metres. */
  get size() {
    return getCarShape(DEFAULT_CAR.shape).size;
  }

  setReflections(texture) {
    this.#model.setReflections(texture);
  }

  setCamera({ position }) {
    this.#model.setDistance(this.position.distanceTo(position));
  }

  update(dt) {
    const { safetyCar } = this.#rules;
    const wasShown = this.object3D.visible;
    this.object3D.visible = Boolean(safetyCar) && !safetyCar.isGone;
    if (!this.object3D.visible) return;
    this.#time += dt;
    const { at, side, speed } = safetyCar;
    const { x, z, heading } = this.#layout.placeAt(at, side);
    this.position.set(x, this.#layout.heightAt({ x, z }), z);
    this.#heading = wasShown ? lerpAngle(this.#heading, heading, Math.min(dt * 6, 1)) : heading;
    this.quaternion.setFromAxisAngle(this.object3D.up, this.#heading);
    const spin = speed / DEFAULT_CAR.wheelRadius;
    this.#model.update(dt, {
      ...REST,
      spins: [spin, spin, spin, spin],
      heave: 0,
      pitch: 0,
      roll: 0,
      shaking: 0,
      braking: false,
      brakeHeat: { front: 0, rear: 0 },
    });
    this.#lamps.forEach(({ material }, i) => {
      const isOn = Math.floor(this.#time * FLASHES * 2 + i) % 2 === 0;
      material.emissiveIntensity = isOn ? 9 : 0.2;
    });
    if (!wasShown) this.savePrevious();
  }
}
