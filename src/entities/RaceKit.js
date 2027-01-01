import { BoxGeometry, Group, Mesh, MeshStandardMaterial } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { paint } from '@/tracks/CircuitModel.js';
import { lerp } from '@/utils/math.js';
import { createFormulaFlap, FORMULA_FLAP } from '@/vehicles/formulaShapes.js';

const CARBON = '#17191c';
const PLATE = '#23262b';
/** Where the wing stands on the body (m): behind the roof, over the hatch. */
const WING = { back: -1.78, base: 1.08 };
/** Angles of the flap: closed and open (radians). */
const FLAP = [-0.42, 0.02];

/** All the cars share the shapes of a wing of the same size, and the material. */
const shapes = new Map();
let material = null;

function getShapes({ width, height }) {
  const key = `${width} ${height}`;
  if (!shapes.has(key)) {
    const top = WING.base + height;
    const box = (w, h, d, x, y, z, color = CARBON) =>
      paint(new BoxGeometry(w, h, d).translate(x, y, z), color);
    const fixed = [
      // Main plane, end plates and two supports.
      box(width, 0.022, 0.24, 0, top, WING.back + 0.05),
      ...[-1, 1].map((side) =>
        box(0.018, 0.2, 0.42, (side * width) / 2, top + 0.02, WING.back - 0.02, PLATE),
      ),
      ...[-1, 1].map((side) =>
        box(0.03, height + 0.1, 0.14, side * 0.32, WING.base + height / 2 - 0.05, WING.back + 0.1),
      ),
      // Splitter with its winglets, skirts and diffuser.
      box(1.78, 0.022, 0.34, 0, 0.13, 1.98),
      ...[-1, 1].map((side) => box(0.02, 0.09, 0.3, side * 0.88, 0.17, 1.98, PLATE)),
      ...[-1, 1].map((side) => box(0.09, 0.03, 1.7, side * 0.88, 0.14, 0)),
      box(1.3, 0.03, 0.4, 0, 0.27, -1.9),
      ...[-0.45, -0.15, 0.15, 0.45].map((x) => box(0.015, 0.1, 0.4, x, 0.23, -1.9, PLATE)),
    ];
    const flap = box(width - 0.03, 0.016, 0.15, 0, 0, -0.075, PLATE);
    shapes.set(key, { fixed: mergeGeometries(fixed), flap, top });
  }
  return shapes.get(key);
}

/** What makes a race car out of a road car: rear wing with DRS, splitter, skirts and diffuser. */
export class RaceKit {
  root = new Group();
  #flap;

  /** `wing` is { width, height } in metres. */
  constructor(wing) {
    material ??= new MeshStandardMaterial({ vertexColors: true, roughness: 0.38, metalness: 0.25 });
    const { fixed, flap, top } = getShapes(wing);
    const body = new Mesh(fixed, material);
    this.#flap = new Mesh(flap, material);
    this.#flap.position.set(0, top + 0.035, WING.back - 0.07);
    this.root.add(body, this.#flap);
    for (const mesh of [body, this.#flap]) {
      mesh.castShadow = true;
      mesh.receiveShadow = true;
    }
    this.open = 0;
  }

  /** How far the DRS is open, from 0 to 1. */
  set open(share) {
    this.#flap.rotation.x = lerp(...FLAP, share);
  }
}

/** Angles of the flap of a single-seater: closed and open (radians). */
const FORMULA_ANGLES = [0.62, 0.05];
let formulaFlap = null;

/** The part of the rear wing of a single-seater that opens. The rest is in its shape. */
export class FormulaWing {
  root = new Group();

  /** `material` is the paint of the car. */
  constructor(material) {
    formulaFlap ??= createFormulaFlap();
    const flap = new Mesh(formulaFlap, material);
    flap.castShadow = true;
    flap.receiveShadow = true;
    this.root.add(flap);
    this.root.position.set(0, FORMULA_FLAP.y, FORMULA_FLAP.z);
    this.open = 0;
  }

  /** How far the DRS is open, from 0 to 1. */
  set open(share) {
    this.root.rotation.x = lerp(...FORMULA_ANGLES, share);
  }
}
