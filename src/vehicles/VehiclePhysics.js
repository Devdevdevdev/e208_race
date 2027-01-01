import { clamp, degToRad, lerp, moveTowards, smoothstep } from '@/utils/math.js';
import { ElectricDrivetrain } from '@/vehicles/ElectricDrivetrain.js';
import { Suspension } from '@/vehicles/Suspension.js';
import { getAeroForces } from '@/vehicles/AeroModel.js';
import { BrakeDiscs } from '@/vehicles/BrakeSystem.js';
import { getBestSlip, getWaterGrip, Tyre } from '@/vehicles/TyreModel.js';

const GRAVITY = 9.81;
/** Each update is split in this many steps: wheels change speed quickly. */
const STEPS = 4;

/** Resistance of the wheels to a change of spin (kg m²): the front ones also turn the motor. */
const WHEEL_INERTIA = { front: 2.4, rear: 1.1 };
/** Height of the car's centre of mass at a ride height of 0 (m): the battery is in the floor. */
const MASS_HEIGHT = 0.31;
/** Room between the wheels and the bump stops at a ride height of 0 (m). */
const STOP_ROOM = -0.075;

/** Below this forward speed (m/s), the brake pedal reverses and the throttle stops braking. */
const DIRECTION_CHANGE_SPEED = 0.5;
/** Without any pedal, the brakes hold a car that is slower than this (m/s), with this share. */
const HOLD_SPEED = 2;
const HOLD_BRAKE = 0.12;

/** Share of the spoiler's drag and downforce left when it opens. */
const OPEN_SPOILER = 0.25;
/** Air (kg/m³), and what each part adds: surface times drag, and times downforce (m²). */
const AIR = 1.2;
const AERO = {
  body: { drag: 0.62 },
  diffuser: { drag: 0.02, down: 0.4 },
  splitter: { drag: 0.13, down: 1.3 },
  spoiler: { drag: 0.32, down: 1.9 },
};
/**
 * Drag and downforce at a speed in m/s: { drag, front, rear } in N. `opening` is that of the active
 * spoiler, from 0 to 1.
 */
export function getDownforce(setup, speed, opening = 0) {
  const front = setup.splitter / 10;
  const rear = (setup.spoiler / 10) * lerp(1, OPEN_SPOILER, opening);
  const { body, diffuser, splitter, spoiler } = AERO;
  const push = 0.5 * AIR * speed * speed;
  return {
    drag: push * (body.drag + diffuser.drag + splitter.drag * front + spoiler.drag * rear),
    front: push * (splitter.down * front + diffuser.down * 0.3),
    rear: push * (spoiler.down * rear + diffuser.down * 0.7),
  };
}

/** How fast the active spoiler moves (per second). */
const SPOILER_SPEED = 3;
/** The active spoiler opens above this speed (m/s), and when turning less than this (g). */
const SPOILER_OPENS = { speed: 22, turning: 0.25 };

/** Slip over the best one at which the traction control and the anti-lock brakes act. */
const TRACTION_SLIP = 1;
const TRACTION_GAIN = 2;
const LOCK_SLIP = 1.05;
const LOCK_GAIN = 2.5;
/** Share of that slip which is always allowed, even when turning as hard as possible. */
const LOCK_TURNING = 0.4;

/**
 * Torque vectoring: braking one front wheel turns the car. Torque for each rad/s of rotation missing
 * (Nm), and the most it can do. STABILITY does the same against a spin.
 */
const VECTORING = { gain: 2600, most: 1100 };
const STABILITY = { gain: 2200, most: 900, margin: 0.18 };
/**
 * The handbrake also turns the car by itself, or it would take too long with a keyboard: rad/s² with
 * the grip of dry asphalt, down to nothing once the car slides at this angle (rad).
 */
const HANDBRAKE_TURN = { push: 3.4, angle: degToRad(40), minSpeed: 5 };
/** Share of the grip that the driver can count on for turning. */
const TURNING_GRIP = 0.95;

/** Limited-slip differential: torque for each rad/s between its wheels (Nm). */
const DIFFERENTIAL_GAIN = 160;
/** Launch control: only below this speed (m/s). */
const LAUNCH_SPEED = 16;

/** °C outside, where nothing says otherwise. */
const MILD = 18;

/** Bumps of rough ground: height (m), and length of the waves (rad/m) along x and z. */
const BUMP_HEIGHT = 0.018;
const WAVES = [
  [1.31, 0.57, 0.45],
  [-0.83, 1.73, 0.35],
  [2.61, -1.97, 0.2],
];

/** Height of the bumps of a rough ground at a place, from -1 to 1. */
function getBump(x, z) {
  let height = 0;
  for (const [alongX, alongZ, share] of WAVES) height += share * Math.sin(x * alongX + z * alongZ);
  return height;
}

const sum = ([a, b]) => a + b;

/**
 * How a car moves on the ground. Each of its four tyres has its own load, slip and temperature; the
 * suspension shares the weight between them; the motor drives the front ones, and the brakes hold them
 * all. Nothing tells the car to understeer or to slide: it comes from the tyres.
 *
 * Some help makes it possible to drive with a keyboard: traction control, anti-lock brakes, torque
 * vectoring, a hand against spins and a handbrake that turns the car. The setup can turn down the first
 * three.
 *
 * Wheels are in this order: front left, front right, rear left, rear right.
 */
export class VehiclePhysics {
  tyres = [new Tyre('front'), new Tyre('front'), new Tyre('rear'), new Tyre('rear')];
  suspension = new Suspension();
  drivetrain = new ElectricDrivetrain();
  /** What is under each wheel. */
  surfaces = [];
  /** Height of the bumps under each wheel (m). */
  bumps = [0, 0, 0, 0];
  /** From 0 (closed) to 1 (open). */
  spoiler = 0;
  /** N */
  drag = 0;
  downforce = [0, 0];
  /** Torque of the brakes on each wheel (Nm), and what the torque vectoring added to it. */
  brakes = [0, 0, 0, 0];
  vectoring = [0, 0];
  /** Acceleration felt by the driver, in g: forward, and to the right. */
  acceleration = { forward: 0, side: 0 };

  #config;
  #places;
  /** Grip and best slip on each surface. */
  #grips = new Map();
  /** On circuits, what rubber, bits of it and water do to the grip of each tyre, and the water there. */
  adhesion = [1, 1, 1, 1];
  water = [0, 0, 0, 0];
  /** Carbon brakes, or null. */
  discs = null;
  #bumpSpeeds = [0, 0, 0, 0];
  /** m/s */
  #speed = 0;
  /** How much the front wheels lean for each radian that they turn. */
  #caster = 0;
  #forward = [0, 0];
  #side = [0, 0];
  #ground = {
    bumps: this.bumps,
    bumpSpeeds: this.#bumpSpeeds,
    forward: this.#forward,
    side: this.#side,
    downforce: this.downforce,
    isFlying: false,
  };

  /** `wheels` has their places from the middle of the car: x to the left, z to the front. */
  constructor(config, wheels) {
    this.#config = config;
    this.#places = wheels.map(({ x, z }) => ({ x, z: z - config.massOffset }));
    this.configure();
  }

  /** Takes a change of the configuration or of the setup into account. */
  configure() {
    const config = this.#config;
    const { setup } = config;
    this.#grips.clear();
    this.#caster = Math.sin(degToRad(setup.caster ?? 0));
    const ride = setup.rideHeight / 1000;
    // Those of circuit cars have more to adjust, see vehicles/circuitSetup.js.
    const packers = (setup.packers ?? 0) / 1000;
    const createAxle = (type, name) => ({
      type,
      fast: setup[`fastDamper${name}`] && setup[`fastDamper${name}`] * 1000,
      heaveSpring: (setup[`heaveSpring${name}`] ?? 0) * 1000,
      spring: setup[`spring${name}`] * 1000,
      damper: setup[`damper${name}`] * 1000,
      bar: setup[`bar${name}`] * 1000 * config.barStiffness,
      camber: degToRad(setup[`camber${name}`]),
      toe: degToRad(setup[`toe${name}`]),
      room: Math.max(ride + (config.stopRoom ?? STOP_ROOM) - packers, 0.006),
    });
    this.suspension.configure({
      mass: config.mass,
      height: (config.massHeight ?? MASS_HEIGHT) + ride,
      places: this.#places,
      axles: [
        createAxle('doubleWishbone', 'Front'),
        createAxle(config.rearSuspension ?? 'torsionBeam', 'Rear'),
      ],
    });
    this.tyres.forEach((tyre, i) =>
      tyre.configure({
        pressure: i < 2 ? setup.pressureFront : setup.pressureRear,
        compound: setup.compound,
        wearRate: config.tyreWear,
      }),
    );
    if (config.carbonBrakes) this.discs ??= new BrakeDiscs();
  }

  /** Distance between the axles (m). */
  get wheelbase() {
    return this.#places[0].z - this.#places[2].z;
  }

  /** Friction of the tyres on a surface, see Tyre.roll, and their best slips. */
  getGrip(surface) {
    if (!this.#grips.has(surface)) {
      const { tyreGrip, surfaceGrip, traction, brakeBite } = this.#config;
      const across = tyreGrip * surface.grip * (surfaceGrip[surface.name] ?? 1);
      this.#grips.set(surface, {
        drive: { along: across * traction, across },
        brake: { along: across * brakeBite, across },
        best: getBestSlip(surface, tyreGrip),
      });
    }
    return this.#grips.get(surface);
  }

  /** Stopped, on its wheels. */
  stop() {
    this.suspension.reset();
    this.drivetrain.stop();
    for (const tyre of this.tyres) tyre.stop();
    this.vectoring.fill(0);
    this.brakes.fill(0);
    this.acceleration.forward = 0;
    this.acceleration.side = 0;
  }

  /** New tyres and a full battery. */
  renew() {
    this.discs?.cool();
    this.drivetrain.used = 0;
    this.drivetrain.recovered = 0;
    for (const tyre of this.tyres) tyre.renew();
  }

  /** Share of their best grip that the tyres have now, all together, with the water on the road. */
  get tyreState() {
    let total = 0;
    this.tyres.forEach((tyre, i) => {
      total += tyre.condition * tyre.compound.grip.hard * this.adhesion[i];
    });
    return total / 4;
  }

  /** The motor pulls against the brakes, waiting for the start. */
  wait(throttle) {
    this.stop();
    this.drivetrain.load = 0.35 * throttle;
  }

  /**
   * Changes `motion`: { forward, side (to the right), spin (to the left) }, in m/s and rad/s, after `dt`
   * seconds. `track` can be missing: all is then like the surface under the middle of the car.
   */
  update(dt, car, motion, track) {
    const step = dt / STEPS;
    const { tyres, suspension } = this;
    const { config } = car;
    const before = { forward: motion.forward, side: motion.side };
    this.#feelGround(dt, car, track);
    if (track?.circuit) this.#feelAsphalt(car, track);
    this.#updateAir(dt, car, motion);
    this.#ground.isFlying = car.airborne;

    this.#helpHandbrake(dt, car, motion);

    let turned = 0;
    for (let i = 0; i < STEPS; i += 1) {
      const angle = this.#step(step, car, motion);
      turned += angle;
      suspension.update(step, this.#ground);
    }

    const { speed } = car;
    tyres.forEach((tyre, i) =>
      tyre.updateHeat(dt, {
        speed,
        surface: this.surfaces[i],
        air: track?.airTemperature ?? MILD,
        water: this.water[i],
      }),
    );
    this.discs?.update(dt, { brakes: this.brakes, tyres, speed, ducts: config.setup });
    // Without the part that only comes from the car turning around.
    const gained = 1 / (dt * GRAVITY);
    const cos = Math.cos(turned);
    const sin = Math.sin(turned);
    const { acceleration } = this;
    acceleration.forward = (motion.forward - (before.forward * cos - before.side * sin)) * gained;
    acceleration.side = (motion.side - (before.forward * sin + before.side * cos)) * gained;
  }

  /** Surface and bumps under each wheel. */
  #feelGround(dt, car, track) {
    const sin = Math.sin(car.heading);
    const cos = Math.cos(car.heading);
    this.#places.forEach(({ x }, i) => {
      const { z } = car.wheels[i];
      const place = {
        x: car.position.x + sin * z + cos * x,
        z: car.position.z + cos * z - sin * x,
      };
      const surface = track?.surfaceAt(place) ?? car.surface;
      this.surfaces[i] = surface;
      const height = car.airborne ? 0 : BUMP_HEIGHT * surface.roughness * getBump(place.x, place.z);
      this.#bumpSpeeds[i] = clamp((height - this.bumps[i]) / dt, -0.8, 0.8);
      this.bumps[i] = height;
    });
  }

  /** Rubber, bits of it, and water under each tyre. */
  #feelAsphalt(car, track) {
    const sin = Math.sin(car.heading);
    const cos = Math.cos(car.heading);
    this.#places.forEach(({ x }, i) => {
      const { z } = car.wheels[i];
      const { rubber, water } = track.getAsphalt({
        x: car.position.x + sin * z + cos * x,
        z: car.position.z + cos * z - sin * x,
      });
      this.water[i] = water;
      const isHard = this.surfaces[i].tyre === 'asphalt';
      const wet = getWaterGrip(this.tyres[i].compound, water, car.speed);
      this.adhesion[i] = isHard ? rubber * wet : 1;
    });
  }

  #helpHandbrake(dt, { controls, airborne, slipAngle, steerAngle, surface, config }, motion) {
    const { push, angle, minSpeed } = HANDBRAKE_TURN;
    if (controls.handbrake === 0 || airborne || motion.forward < minSpeed) return;
    // Steering to the right turns the car to the right, and it slides to its left.
    const effort = clamp(steerAngle / degToRad(10), -1, 1) * controls.handbrake;
    const left = 1 - clamp((-slipAngle * Math.sign(effort)) / angle, 0, 1);
    const grip = this.getGrip(surface).drive.across / config.tyreGrip;
    motion.spin -= push * Math.sqrt(grip) * effort * left * dt;
  }

  /** Drag and downforce. */
  #updateAir(dt, car, motion) {
    const { config, controls, slipstream } = car;
    const { forward } = motion;
    const { setup } = config;
    if (config.aero) {
      this.#updateWings(dt, car, motion);
      return;
    }
    const canOpen = setup.activeSpoiler === 'on' && !config.fixedSpoiler;
    const opens =
      canOpen &&
      controls.throttle > 0.95 &&
      controls.brake === 0 &&
      forward > SPOILER_OPENS.speed &&
      Math.abs(this.acceleration.side) < SPOILER_OPENS.turning;
    this.spoiler = moveTowards(this.spoiler, opens ? 1 : 0, SPOILER_SPEED * dt);

    const { drag, front, rear } = getDownforce(setup, forward, this.spoiler);
    // Less wind to push through behind another car.
    this.drag = Math.sign(forward) * drag * (1 - 0.6 * slipstream);
    const down = forward > 0 ? 1 - 0.25 * slipstream : 0;
    this.downforce[0] = down * front;
    this.downforce[1] = down * rear;
  }

  /** The same for the cars of circuits: with DRS, ride height, and the dirty air of those in front. */
  #updateWings(dt, car, motion) {
    const { config, controls, slipstream, dirtyAir, slipAngle } = car;
    const opens = car.canUseDrs && controls.boost > 0 && controls.brake === 0;
    // It shuts at once.
    this.spoiler = moveTowards(this.spoiler, opens ? 1 : 0, (opens ? 5 : 9) * dt);
    const { drag, front, rear } = getAeroForces(config, {
      speed: motion.forward,
      opening: this.spoiler,
      heave: this.suspension.heave,
      pitch: this.suspension.pitch,
      yaw: slipAngle,
    });
    this.drag = Math.sign(motion.forward) * drag * (1 - 0.36 * slipstream);
    const down = motion.forward > 0 ? 1 - dirtyAir : 0;
    // A car that turns on a banked road is pushed onto it.
    const press =
      -config.mass * motion.forward * motion.spin * Math.sin(car.airborne ? 0 : car.groundRoll);
    this.downforce[0] = down * front + press / 2;
    this.downforce[1] = down * rear + press / 2;
  }

  /** Returns the angle that the car turned (rad). */
  #step(dt, car, motion) {
    const { config, controls, steerAngle } = car;
    const { tyres, suspension, drivetrain, surfaces } = this;
    const { loads, camber, toe } = suspension;
    const { mass, wheelRadius } = config;
    const { forward } = motion;
    this.#speed = Math.abs(forward);

    this.#useBrakes(car, forward);
    drivetrain.gear = this.#isReversing(controls, forward) ? -1 : 1;
    this.#controlTraction(dt, config);
    const canDrive = drivetrain.gear < 0 || forward > -DIRECTION_CHANGE_SPEED;
    // Share of the torque that goes to the front wheels.
    const { frontDrive = 1 } = config;
    const wheelSpin =
      ((tyres[0].spin + tyres[1].spin) * frontDrive +
        (tyres[2].spin + tyres[3].spin) * (1 - frontDrive)) /
      2;
    const drive = canDrive
      ? drivetrain.drive(dt, {
          config,
          controls,
          wheelSpin,
          speed: forward,
          boosting: car.boosting,
          limitShare: 1 + config.slipstreamSpeed * car.slipstream,
          limiter: car.speedLimiter,
        })
      : 0;
    this.#vectorTorque(car, motion);
    const lock = config.setup.diffPreload === undefined ? 0 : this.#lockWheels(config, drive);

    this.#forward.fill(0);
    this.#side.fill(0);
    let turning = 0;
    for (let i = 0; i < 4; i += 1) {
      const isFront = i < 2;
      const { x, z } = this.#places[i];
      const tyre = tyres[i];
      const surface = surfaces[i];
      const steer = toe[i] + (isFront ? steerAngle : 0);
      const cos = Math.cos(steer);
      const sin = Math.sin(steer);
      const ahead = motion.forward - x * motion.spin;
      const aside = motion.side - z * motion.spin;
      const rolling = ahead * cos + aside * sin;
      const { drive: driveGrip, brake: brakeGrip, best } = this.getGrip(surface);
      const isPushing = tyre.slipRatio * (forward < 0 ? -1 : 1) >= 0;

      tyre.load = loads[i];
      // Caster leans both front wheels into the corner.
      tyre.camber = camber[i] + (isFront ? steerAngle * this.#caster : 0);
      const stiffness = tyre.roll(dt, {
        forward: rolling,
        sideways: aside * cos - ahead * sin,
        radius: wheelRadius,
        surface,
        grip: isPushing ? driveGrip : brakeGrip,
        best,
        adhesion: this.adhesion[i],
      });
      if (!isFront) tyre.across *= config.rearGrip;

      // The spin that the wheel has at the end of the step, or it would shake.
      const inertia = isFront ? WHEEL_INERTIA.front : WHEEL_INERTIA.rear;
      const resistance = inertia + dt * stiffness * wheelRadius;
      const share = isFront ? frontDrive : 1 - frontDrive;
      const locked = share > 0 ? (i % 2 ? lock : -lock) : 0;
      const torque = (drive * share) / 2 + locked - tyre.along * wheelRadius;
      const spin = tyre.spin + (torque * dt) / resistance;
      // Brakes can stop a wheel but never turn it the other way.
      tyre.spin = moveTowards(spin, 0, (this.brakes[i] * dt) / resistance);

      const push = tyre.along * cos - tyre.across * sin;
      const side = tyre.along * sin + tyre.across * cos;
      const axle = isFront ? 0 : 1;
      this.#forward[axle] += push;
      this.#side[axle] += side;
      turning -= side * z + push * x;
    }

    const resistance = car.airborne ? 0 : this.#getResistance();
    const slope = car.airborne ? 0 : GRAVITY * dt;
    motion.forward += ((sum(this.#forward) - this.drag) / mass) * dt;
    motion.forward -= slope * Math.sin(car.groundPitch);
    motion.side += (sum(this.#side) / mass) * dt + slope * Math.sin(car.groundRoll);
    motion.forward *= Math.exp(-resistance * dt);
    motion.side *= Math.exp(-resistance * dt);
    motion.spin += (turning / car.inertia) * dt;
    motion.spin *= Math.exp(-config.spinDamping * dt);

    // The car turns under its own movement.
    const angle = motion.spin * dt;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const { forward: along, side: across } = motion;
    motion.forward = along * cos - across * sin;
    motion.side = along * sin + across * cos;
    return angle;
  }

  /**
   * Limited-slip differential: takes torque from the faster wheel and gives it to the other. `preload` is
   * always there; the rest grows with the torque, by a share for power and one for coasting. Returns what
   * goes from the left to the right.
   */
  #lockWheels({ setup, frontDrive = 1 }, drive) {
    const first = frontDrive >= 0.5 ? 0 : 2;
    const difference = this.tyres[first].spin - this.tyres[first + 1].spin;
    const share = (drive > 0 ? setup.diffPower : setup.diffCoast) / 100;
    const most = setup.diffPreload + Math.abs(drive) * share * 0.5;
    return clamp(difference * DIFFERENTIAL_GAIN, -most, most) / 2;
  }

  /** Slowdown by the ground, for each m/s of speed. */
  #getResistance() {
    let total = 0;
    for (const { rollingResistance } of this.surfaces) total += rollingResistance;
    return total / 4;
  }

  #isReversing({ throttle, brake }, forward) {
    return brake > 0 && throttle === 0 && forward <= DIRECTION_CHANGE_SPEED;
  }

  #useBrakes({ config, controls }, forward) {
    const { setup } = config;
    let pedal = 0;
    if (forward > DIRECTION_CHANGE_SPEED) pedal = controls.brake;
    if (forward < -DIRECTION_CHANGE_SPEED) pedal = controls.throttle;
    const isReleased = controls.throttle === 0 && controls.brake === 0;
    if (isReleased && Math.abs(forward) < HOLD_SPEED) pedal = HOLD_BRAKE;

    const total = config.brakeForce * (setup.brakePressure / 100) * config.wheelRadius * pedal;
    // The balance can move to the front as the pedal goes down.
    const front = (setup.brakeBias + (setup.brakeMigration ?? 0) * (pedal - 0.5)) / 100;
    const handbrake = config.handbrakeForce * config.wheelRadius * controls.handbrake;
    for (let i = 0; i < 4; i += 1) {
      const tyre = this.tyres[i];
      let torque = (total * (i < 2 ? front : 1 - front)) / 2;
      if (this.discs) torque *= this.discs.getBite(i < 2 ? 'front' : 'rear');
      if (setup.abs === 'on' && Math.abs(forward) > 2 && this.surfaces[i]) {
        const { best } = this.getGrip(this.surfaces[i]);
        // A tyre that also turns the car has less left for braking.
        const turning = Math.min(Math.abs(tyre.slipAngle) / best.angle, 1);
        const allowed = LOCK_SLIP * Math.max(Math.sqrt(1 - turning ** 2), LOCK_TURNING);
        const slip = Math.abs(tyre.slipRatio) / best.ratio;
        torque *= clamp(1 - (slip - allowed) * LOCK_GAIN, 0.1, 1);
      }
      this.brakes[i] = torque + (i < 2 ? 0 : handbrake / 2);
    }
  }

  /** Takes torque away when a front wheel spins. */
  #controlTraction(dt, { setup, frontDrive = 1 }) {
    let excess = 0;
    for (let i = frontDrive > 0 ? 0 : 2; i < (frontDrive < 1 ? 4 : 2); i += 1) {
      const { slipRatio, load } = this.tyres[i];
      // A wheel in the air is for the brakes to hold, see #vectorTorque.
      if (load < 300) continue;
      const { best } = this.getGrip(this.surfaces[i]);
      excess = Math.max(excess, Math.abs(slipRatio) / best.ratio - TRACTION_SLIP);
    }
    const isLaunch = setup.launch === 'on' && this.#speed < LAUNCH_SPEED;
    const help = isLaunch ? 1 : setup.traction / 100;
    const cut = Math.min(excess * TRACTION_GAIN, 0.95) * help;
    const { drivetrain } = this;
    // Quick to cut, slower to give back.
    const speed = cut > drivetrain.cut ? 40 : 8;
    drivetrain.cut += (cut - drivetrain.cut) * (1 - Math.exp(-speed * dt));
  }

  /**
   * Brakes a front wheel: the inside one when the car turns less than the driver asks, the outside one
   * when it turns more, and the one that spins, which sends its torque to the other.
   */
  #vectorTorque(car, motion) {
    const { config, controls } = car;
    const { tyres, brakes, vectoring } = this;
    vectoring[0] = 0;
    vectoring[1] = 0;
    if (car.airborne || motion.forward < 4) return;
    const strength = (config.setup.vectoring / 100) * config.vectoring;

    // Positive to the left.
    const wanted = this.#getWantedSpin(car, motion);
    const missing = wanted - motion.spin;
    const isTurningMore = missing * motion.spin < 0;
    const inside = missing > 0 ? 0 : 1;
    if (!isTurningMore) {
      const effort = controls.throttle * strength;
      vectoring[inside] = Math.min(Math.abs(missing) * VECTORING.gain, VECTORING.most) * effort;
    } else if (controls.handbrake === 0) {
      const extra = Math.max(Math.abs(missing) - STABILITY.margin, 0);
      vectoring[inside] = Math.min(extra * STABILITY.gain, STABILITY.most) * config.stability;
    }

    const difference = tyres[0].spin - tyres[1].spin;
    const spinning = difference > 0 ? 0 : 1;
    const allowed = Math.abs(motion.spin) * 2.5 + 2;
    if (controls.throttle > 0 && tyres[spinning].slipRatio > 0) {
      const excess = Math.max(Math.abs(difference) - allowed, 0);
      vectoring[spinning] += Math.min(excess * 60, VECTORING.most) * strength;
    }
    brakes[0] += vectoring[0];
    brakes[1] += vectoring[1];
  }

  /** How fast the car should turn for the steering, when nothing slides (rad/s, to the left). */
  #getWantedSpin({ steerAngle, slipAngle, surface, config }, { forward }) {
    // Steering against a slide doesn't ask to turn the other way.
    const steer = steerAngle - slipAngle * config.selfSteer;
    const spin = (-forward * Math.tan(steer)) / this.wheelbase;
    const most = (this.getGrip(surface).drive.across * GRAVITY * TURNING_GRIP) / forward;
    return clamp(spin, -most, most);
  }

  /** How fast the tyres slip over the ground on an axle (m/s): 0 while they grip. For effects. */
  getSliding(axle) {
    const first = axle === 'front' ? 0 : 2;
    let most = 0;
    for (const { use, sliding } of [this.tyres[first], this.tyres[first + 1]]) {
      most = Math.max(most, sliding * smoothstep(use, 0.45, 1.15));
    }
    return most;
  }
}
