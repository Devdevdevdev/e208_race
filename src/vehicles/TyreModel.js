import { clamp, lerp, smoothstep } from '@/utils/math.js';

/** Load and pressure that the coefficients were measured at: N, bar. */
const NOMINAL_LOAD = 3500;
const NOMINAL_PRESSURE = 2;
/** Friction on asphalt that the stiffnesses are for: less friction also means a softer curve. */
const NOMINAL_GRIP = 1.6;

/**
 * Coefficients of the Magic Formula 6.1 (Pacejka), with their usual names, for each axle. Peaks (PDX1
 * and PDY1) are 1: the grip of the car and of the surface multiply them.
 * - PC, PD, PE, PK: shape, peak, curvature and stiffness; X is along the wheel, and Y across it
 * - PV, PKY6: camber thrust; PP: effect of the pressure; RB, RC: what one direction takes from the other
 */
const TYRES = {
  front: {
    PCX1: 1.5,
    PDX1: 1,
    PDX2: -0.07,
    PDX3: 8,
    PEX1: 0.1,
    PKX1: 26,
    PKX2: -1,
    PKX3: 0.12,
    PPX1: -0.35,
    PPX2: 0.1,
    PPX3: 0,
    PPX4: -0.55,
    PCY1: 1.35,
    PDY1: 1,
    PDY2: -0.13,
    PDY3: 18,
    PEY1: -0.35,
    PKY1: 27,
    PKY2: 1.9,
    PKY3: 0.6,
    PKY4: 2,
    PKY5: 0.5,
    PKY6: 0.95,
    PKY7: -0.1,
    PVY3: 0.3,
    PVY4: -0.05,
    PPY1: 0.35,
    PPY2: 0.6,
    PPY3: 0,
    PPY4: -0.55,
    PPY5: -0.3,
    RBX1: 10,
    RBX2: 9,
    RBX3: 0,
    RCX1: 1.02,
    RBY1: 9.5,
    RBY2: 8,
    RCY1: 1.02,
  },
};
/** The same tyre at the back, on a wider part of the rim: a little stiffer, so that it follows sooner. */
TYRES.rear = { ...TYRES.front, PKY1: 30, PDY2: -0.11, RBY1: 9 };

/**
 * How the curves change with what is under the tyre. A hard road gives a sharp peak at a small slip;
 * loose ground a round one at a large slip, that hardly falls: the tyre digs in and pushes a bank.
 * - slip: how much more the tyre has to slip than on asphalt for its best grip, which divides PKX1 and PKY1
 * - shape: multiplies PCX1 and PCY1; curve: added to PEX1 and PEY1
 * - pressure: the best one when warm (bar)
 * - heat, wear: how much of the work of the tyre warms it, and wears it out
 */
export const SURFACE_CURVES = {
  asphalt: { slip: 1, shape: 1, curve: 0, pressure: 2.2, heat: 0.62, wear: 1 },
  dirt: { slip: 1.35, shape: 0.88, curve: -0.1, pressure: 2, heat: 0.42, wear: 0.32 },
  gravel: { slip: 1.75, shape: 0.82, curve: -0.2, pressure: 1.9, heat: 0.36, wear: 0.4 },
  mud: { slip: 1.9, shape: 0.79, curve: -0.3, pressure: 1.7, heat: 0.3, wear: 0.12 },
  snow: { slip: 1.7, shape: 0.82, curve: -0.1, pressure: 2, heat: 0.34, wear: 0.1 },
  grass: { slip: 1.6, shape: 0.84, curve: 0, pressure: 1.9, heat: 0.3, wear: 0.12 },
  water: { slip: 1.3, shape: 0.9, curve: 0, pressure: 2.3, heat: 0.2, wear: 0.05 },
};

/**
 * Rubber. `window` has the temperatures (°C) between which it grips best; `grip` multiplies the grip on
 * hard and on loose ground; `wear` how quickly it goes.
 */
export const COMPOUNDS = {
  soft: { name: 'Soft', window: [45, 85], grip: { hard: 1.01, loose: 1.03 }, wear: 1.7 },
  medium: { name: 'Medium', window: [55, 100], grip: { hard: 1.01, loose: 1.01 }, wear: 1 },
  hard: { name: 'Hard', window: [70, 120], grip: { hard: 1.03, loose: 0.98 }, wear: 0.55 },
};

/**
 * Tyres of circuits, on top of what COMPOUNDS have:
 * - water: grip on a dry, a damp (40%) and a wet road, compared with a tyre for all roads
 * - cold: share of the grip when cold; heat: how quickly they warm up; blanket: °C when they are fitted
 * - short, color: how they are marked
 */
export const CIRCUIT_COMPOUNDS = {
  slickSoft: {
    name: 'Soft slick',
    short: 'S',
    color: '#e8413a',
    window: [85, 105],
    grip: { hard: 1.16, loose: 0.72 },
    wear: 1.75,
    water: [1, 0.76, 0.5],
    cold: 0.84,
    heat: 1.28,
    blanket: 62,
  },
  slickMedium: {
    name: 'Medium slick',
    short: 'M',
    color: '#f2c230',
    window: [85, 105],
    grip: { hard: 1.13, loose: 0.72 },
    wear: 1.05,
    water: [1, 0.76, 0.5],
    cold: 0.82,
    heat: 1.18,
    blanket: 62,
  },
  slickHard: {
    name: 'Hard slick',
    short: 'H',
    color: '#eceff1',
    window: [85, 105],
    grip: { hard: 1.1, loose: 0.7 },
    wear: 0.66,
    water: [1, 0.74, 0.48],
    cold: 0.8,
    heat: 1.1,
    blanket: 62,
  },
  inter: {
    name: 'Intermediate',
    short: 'I',
    color: '#3fbf5a',
    window: [55, 90],
    grip: { hard: 1.02, loose: 0.9 },
    wear: 1.5,
    water: [0.96, 1.08, 1.1],
    cold: 0.9,
    heat: 1.2,
    blanket: 50,
  },
  wet: {
    name: 'Wet',
    short: 'W',
    color: '#3f8fe8',
    window: [40, 75],
    grip: { hard: 1, loose: 0.95 },
    wear: 1.9,
    water: [0.9, 1.03, 1.26],
    cold: 0.94,
    heat: 1.2,
    blanket: 40,
  },
};
const ALL_COMPOUNDS = { ...COMPOUNDS, ...CIRCUIT_COMPOUNDS };
export const getCompound = (id) => ALL_COMPOUNDS[id];

/** Water at which a road is damp, see `water` above. */
const DAMP = 0.4;
/** Speeds at which a tyre without grooves starts to float on a wet road, and at which it does (m/s). */
const AQUAPLANING = [28, 62];
const FLOATING_LOSS = 0.35;

/** What water does to the grip of a compound, on top of what it does to the road. */
export function getWaterGrip({ water: levels, name }, water, speed = 0) {
  if (!levels || water <= 0) return levels?.[0] ?? 1;
  const [dry, damp, wet] = levels;
  const share =
    water < DAMP ? lerp(dry, damp, water / DAMP) : lerp(damp, wet, (water - DAMP) / (1 - DAMP));
  const floats = name === 'Wet' ? 0.3 : 1;
  const floating = smoothstep(speed, ...AQUAPLANING) * smoothstep(water, 0.45, 1) * floats;
  return share * (1 - FLOATING_LOSS * floating);
}

/**
 * Slicks that slide while cold tear into grains, which wear off once they are warm. Those that are far
 * too hot get blisters, for good. Joules of sliding for the first, seconds for the second.
 */
const GRAINING = { work: 500_000, loss: 0.07, clean: 0.03 };
const BLISTERS = { over: 16, time: 150, loss: 0.09 };

/** Share of the grip left when cold (20 °C) and when overheated by OVERHEATED degrees. */
const COLD_GRIP = 0.94;
const HOT_GRIP = 0.85;
const OVERHEATED = 50;
/** Share of the grip lost by a tyre that is worn out. */
const WORN_LOSS = 0.16;

/** Tyres are kept warm before they are fitted (°C). */
const START_TEMPERATURE = 40;
/** Smallest speed to compare a slip with, or a car that stops would shake (m/s). */
const MIN_SPEED = 2.5;
/** Metres that a tyre rolls before it has built up 63% of its force: along, and across. */
const RELAXATION = { along: 0.12, across: 0.35 };

/** Heat: J to warm the tread by 1 °C, and W lost for each °C, standing still and for each m/s. */
const HEAT_CAPACITY = 1500;
const COOLING = 16;
const COOLING_WIND = 0.75;
/** Share of the work of sliding, and of the load that rolls, which warms the tread. */
const SLIDING_HEAT = 0.42;
const ROLLING_HEAT = 0.011;
/** Work of sliding that wears a medium tyre out on asphalt (J). */
const LIFE = 9e6;
/**
 * Slicks: how much more they warm up when they roll, and how the heat leaves them faster and faster above a
 * temperature difference (°C). Their thicker tread takes more to warm, and wears less for the same work.
 */
const SLICK = { sliding: 0.72, flexing: 2.2, difference: 70, power: 1.2, mass: 2.4, wear: 0.11 };

/** Result of the last call to getForces, to not create an object 40,000 times a second. */
const forces = { along: 0, across: 0, stiffness: 0 };

const magic = (B, C, D, E, slip) => {
  const x = B * slip;
  return D * Math.sin(C * Math.atan(x - E * (x - Math.atan(x))));
};

/**
 * The Magic Formula: forces of a tyre in its own directions (N).
 * - load (N); pressure (bar); camber (rad): positive when the top leans to the right
 * - slipRatio: how much faster than the ground the tread goes, as a share
 * - slipAngle (rad): positive when it slides to the right. `across` then pushes to the left
 * - gripAlong, gripAcross: highest friction in each direction
 *
 * Also gives `stiffness`: how the force along changes with the slip ratio.
 */
function getForces(tyre, curve, wheel, gripAlong, gripAcross) {
  const { load, slipRatio, slipAngle, camber } = wheel;
  const dfz = (load - NOMINAL_LOAD) / NOMINAL_LOAD;
  const dpi = (wheel.pressure - curve.pressure) / NOMINAL_PRESSURE;
  const camber2 = camber * camber;
  const stiffness = gripAcross / NOMINAL_GRIP / curve.slip;

  // Along the wheel, when it doesn't slide sideways.
  const Cx = tyre.PCX1 * curve.shape;
  const Dx =
    (tyre.PDX1 + tyre.PDX2 * dfz) *
    (1 + tyre.PPX3 * dpi + tyre.PPX4 * dpi * dpi) *
    (1 - tyre.PDX3 * camber2) *
    load *
    gripAlong;
  const Kx =
    load *
    (tyre.PKX1 + tyre.PKX2 * dfz) *
    Math.exp(tyre.PKX3 * dfz) *
    (1 + tyre.PPX1 * dpi + tyre.PPX2 * dpi * dpi) *
    stiffness;
  const Bx = Kx / (Cx * Dx);
  const along = magic(Bx, Cx, Dx, tyre.PEX1 + curve.curve, slipRatio);

  // Across it, when it rolls freely. Camber shifts the curve, and adds a thrust.
  const Cy = tyre.PCY1 * curve.shape;
  const Dy =
    (tyre.PDY1 + tyre.PDY2 * dfz) *
    (1 + tyre.PPY3 * dpi + tyre.PPY4 * dpi * dpi) *
    (1 - tyre.PDY3 * camber2) *
    load *
    gripAcross;
  const Ky =
    tyre.PKY1 *
    NOMINAL_LOAD *
    (1 + tyre.PPY1 * dpi) *
    (1 - tyre.PKY3 * Math.abs(camber)) *
    Math.sin(
      tyre.PKY4 *
        Math.atan(
          load / NOMINAL_LOAD / ((tyre.PKY2 + tyre.PKY5 * camber2) * (1 + tyre.PPY2 * dpi)),
        ),
    ) *
    stiffness;
  const thrust = load * (tyre.PVY3 + tyre.PVY4 * dfz) * camber * gripAcross;
  const camberStiffness = load * (tyre.PKY6 + tyre.PKY7 * dfz) * (1 + tyre.PPY5 * dpi);
  const shift = (camberStiffness * camber * gripAcross - thrust) / Ky;
  const By = Ky / (Cy * Dy);
  const across = magic(By, Cy, Dy, tyre.PEY1 + curve.curve, shift - slipAngle) + thrust;

  // Both at once: each takes some of the other. Large slips are normal on loose ground.
  const angle = slipAngle / curve.slip;
  const ratio = slipRatio / curve.slip;
  const Bxa = (tyre.RBX1 + tyre.RBX3 * camber2) * Math.cos(Math.atan(tyre.RBX2 * ratio));
  const Byk = tyre.RBY1 * Math.cos(Math.atan(tyre.RBY2 * angle));
  const alongLeft = Math.max(Math.cos(tyre.RCX1 * Math.atan(Bxa * angle)), 0.03);
  const acrossLeft = Math.max(Math.cos(tyre.RCY1 * Math.atan(Byk * ratio)), 0.03);

  forces.along = along * alongLeft;
  forces.across = across * acrossLeft;
  forces.stiffness = Kx * alongLeft;
  return forces;
}

const isLoose = (surface) => surface.tyre !== 'asphalt';

/** Slips at which a tyre gets 97% of its best force on a surface: { ratio, angle (rad) }. */
export function getBestSlip(surface, tyreGrip) {
  const key = `${surface.tyre} ${(surface.grip * tyreGrip).toFixed(2)}`;
  if (!bestSlips.has(key)) bestSlips.set(key, findBestSlip(surface, tyreGrip));
  return bestSlips.get(key);
}
const bestSlips = new Map();

function findBestSlip(surface, tyreGrip) {
  const curve = SURFACE_CURVES[surface.tyre];
  const grip = surface.grip * tyreGrip;
  const wheel = {
    load: NOMINAL_LOAD,
    slipRatio: 0,
    slipAngle: 0,
    camber: 0,
    pressure: curve.pressure,
  };
  const find = (slip, force) => {
    const values = Array.from({ length: 121 }, (_, i) => {
      wheel.slipRatio = 0;
      wheel.slipAngle = 0;
      wheel[slip] = i * 0.005;
      return Math.abs(getForces(TYRES.front, curve, wheel, grip, grip)[force]);
    });
    return values.findIndex((value) => value >= Math.max(...values) * 0.97) * 0.005;
  };
  return { ratio: find('slipRatio', 'along'), angle: find('slipAngle', 'across') };
}

/**
 * Points of a warm front tyre's curves on a surface, for the setup screen: { slip, along, across } as
 * shares of the load, with `slip` both as a ratio and as an angle in radians.
 */
export function getTyreCurve(surface, { tyreGrip, traction, compound, pressure, end }) {
  const curve = SURFACE_CURVES[surface.tyre];
  const grip =
    surface.grip * tyreGrip * getCompound(compound).grip[isLoose(surface) ? 'loose' : 'hard'];
  const wheel = { load: NOMINAL_LOAD, slipRatio: 0, slipAngle: 0, camber: 0, pressure };
  return Array.from({ length: 41 }, (_, i) => {
    const slip = (i / 40) * end;
    wheel.slipRatio = slip;
    wheel.slipAngle = 0;
    const along = getForces(TYRES.front, curve, wheel, grip * traction, grip).along / NOMINAL_LOAD;
    wheel.slipRatio = 0;
    wheel.slipAngle = slip;
    const across = -getForces(TYRES.front, curve, wheel, grip, grip).across / NOMINAL_LOAD;
    return { slip, along, across };
  });
}

/** Share of its grip that a tyre has at a temperature (°C). */
export function getHeatGrip({ window: [low, high], cold = COLD_GRIP }, temperature) {
  if (temperature < low) return lerp(cold, 1, smoothstep(temperature, 20, low));
  return lerp(1, HOT_GRIP, smoothstep(temperature, high, high + OVERHEATED));
}

/** One tyre on its wheel: what it does, how warm it is and what is left of it. */
export class Tyre {
  /** N */
  load = NOMINAL_LOAD;
  /** Of the wheel, in radians per second. */
  spin = 0;
  /** Slips as the tread feels them, which takes a moment. See getForces. */
  slipRatio = 0;
  slipAngle = 0;
  camber = 0;
  /** N, in the directions of the wheel: forward, and to the right. */
  along = 0;
  across = 0;
  /** Slip compared with the one that grips best: above 1, it slides. */
  use = 0;
  /** Speed of the tread over the ground (m/s). */
  sliding = 0;
  /** °C */
  temperature = START_TEMPERATURE;
  /** From 0 (new) to 1 (worn out). */
  wear = 0;
  /** bar, now that it is warm */
  pressure = NOMINAL_PRESSURE;
  /** From 0 to 1, for slicks: see GRAINING. */
  graining = 0;
  blisters = 0;

  #coefficients;
  #coldPressure = NOMINAL_PRESSURE;
  #compound = COMPOUNDS.medium;
  /** Joules since the last call to updateHeat. */
  #work = 0;
  /** Multiplies the wear, for short races. */
  #wearRate = 1;

  constructor(axle) {
    this.#coefficients = TYRES[axle];
  }

  /** `pressure` is that of the setup: in a cold tyre. */
  configure({ pressure, compound, wearRate = 1 }) {
    this.#coldPressure = pressure;
    this.#compound = ALL_COMPOUNDS[compound];
    this.#wearRate = wearRate;
    this.#updatePressure();
  }

  /** A new tyre, warmed up to `temperature` (°C). */
  renew(temperature = this.#compound.blanket ?? START_TEMPERATURE) {
    this.wear = 0;
    this.graining = 0;
    this.blisters = 0;
    this.temperature = temperature;
    this.#work = 0;
    this.#updatePressure();
  }

  get compound() {
    return this.#compound;
  }

  /** Share of its grip that is left, for its temperature and its age. */
  get condition() {
    return (
      getHeatGrip(this.#compound, this.temperature) *
      (1 - WORN_LOSS * this.wear ** 2) *
      (1 - GRAINING.loss * this.graining - BLISTERS.loss * this.blisters)
    );
  }

  /** On its wheels again: it doesn't turn, but it is still warm and worn. */
  stop() {
    this.spin = 0;
    this.slipRatio = 0;
    this.slipAngle = 0;
    this.along = 0;
    this.across = 0;
    this.use = 0;
    this.sliding = 0;
  }

  /**
   * Forces when the wheel goes `forward` and slides `sideways` (m/s) for `dt` seconds. `grip` has the
   * friction of the car's tyres on this surface, along and across; `adhesion` multiplies them. Returns how
   * the force along changes with the spin of the wheel.
   */
  roll(dt, { forward, sideways, radius, surface, grip, best, adhesion = 1 }) {
    const speed = Math.max(Math.abs(forward), MIN_SPEED);
    const tread = this.spin * radius;
    const ratio = clamp((tread - forward) / speed, -3, 3);
    const angle = Math.atan2(sideways, speed);
    // The tread bends before it pushes.
    const travel = (Math.abs(forward) + MIN_SPEED) * dt;
    const alongShare = 1 - Math.exp(-travel / RELAXATION.along);
    const acrossShare = 1 - Math.exp(-travel / RELAXATION.across);
    this.slipRatio += (ratio - this.slipRatio) * alongShare;
    this.slipAngle += (angle - this.slipAngle) * acrossShare;

    const { load } = this;
    if (load < 1) {
      this.along = 0;
      this.across = 0;
      this.use = 0;
      this.sliding = 0;
      return 0;
    }
    const rubber =
      this.#compound.grip[isLoose(surface) ? 'loose' : 'hard'] * this.condition * adhesion;
    const curve = SURFACE_CURVES[surface.tyre];
    const result = getForces(
      this.#coefficients,
      curve,
      this,
      grip.along * rubber,
      grip.across * rubber,
    );
    this.along = result.along;
    this.across = result.across;
    this.use = Math.hypot(this.slipRatio / best.ratio, this.slipAngle / best.angle);
    this.sliding = Math.hypot(tread - forward, sideways);

    const slide = Math.abs(this.along * (tread - forward)) + Math.abs(this.across * sideways);
    this.#work += slide * dt;
    return (result.stiffness * alongShare * radius) / speed;
  }

  /** Call once per update. `air` is the temperature outside (°C), `speed` that of the car. */
  updateHeat(dt, { speed, surface, air, water = 0 }) {
    const { heat, wear } = SURFACE_CURVES[surface.tyre];
    const { window, heat: warming = 1 } = this.#compound;
    const isCircuit = Boolean(this.#compound.water);
    const flexing = ROLLING_HEAT * this.load * speed * dt * (isCircuit ? SLICK.flexing : 1);
    const sliding = SLIDING_HEAT * this.#work * (isCircuit ? SLICK.sliding : 1);
    const gained = (sliding + flexing) * heat * warming;
    let cooling = (COOLING + COOLING_WIND * speed) * (1 + 1.2 * water);
    if (isCircuit) {
      cooling *= (Math.max(this.temperature - air, 0) / SLICK.difference) ** SLICK.power;
    }
    const lost = cooling * (this.temperature - air) * dt;
    const capacity = HEAT_CAPACITY * (isCircuit ? SLICK.mass : 1);
    this.temperature = clamp(this.temperature + (gained - lost) / capacity, air, 180);
    const overheating = 1 + 2 * smoothstep(this.temperature, window[1], window[1] + OVERHEATED);
    const life = isCircuit ? LIFE / SLICK.wear : LIFE;
    const used = (this.#work / life) * wear * this.#compound.wear * overheating * this.#wearRate;
    if (isCircuit) this.#age(dt, window);
    this.wear = Math.min(this.wear + used, 1);
    this.#work = 0;
    this.#updatePressure();
  }

  /** Grains and blisters of the tyres of circuits. */
  #age(dt, [low, high]) {
    const cold = smoothstep(low - this.temperature, 8, 30);
    const torn = (this.#work / GRAINING.work) * cold;
    const cleaned = GRAINING.clean * (1 - cold) * dt;
    this.graining = clamp(this.graining + torn - cleaned, 0, 1);
    if (this.temperature > high + BLISTERS.over) {
      this.blisters = Math.min(this.blisters + dt / BLISTERS.time, 1);
    }
  }

  /** The air inside expands with the heat. */
  #updatePressure() {
    this.pressure = (this.#coldPressure + 1) * ((this.temperature + 273) / 293) ** 0.75 - 1;
  }
}
