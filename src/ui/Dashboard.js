import { h, svg, write } from '@/ui/dom.js';
import { clamp } from '@/utils/math.js';
import { MAX_MOTOR_SPEED, MOTOR_LIMIT } from '@/vehicles/ElectricDrivetrain.js';

/** Both dials go around from the bottom left to the bottom right, in degrees. 0 is at the top. */
const DIAL = { from: -135, to: 135 };
/** End of the speedometer, and space between two numbers (km/h). */
const MAX_SPEED = { rally: 240, circuit: 320 };
const SPEED_STEP = 40;
/** Where the red zone of the rev counter starts (rpm): only the boost goes further. */
const RED_ZONE = MOTOR_LIMIT;

const REV_RADIUS = 92;
const SPEED_RADIUS = 80;

/** Damage is shown in orange from the first share, and in red from the second. */
const DAMAGE_LEVELS = [0.4, 0.7];

const toAngle = (share) => DIAL.from + (DIAL.to - DIAL.from) * clamp(share, 0, 1);

/** A point of the dials, whose centre is at 100, 100. */
const place = (share, radius) => {
  const angle = (toAngle(share) * Math.PI) / 180;
  return [100 + Math.sin(angle) * radius, 100 - Math.cos(angle) * radius];
};

/** Part of a circle between two shares of the dial. */
const arc = (from, to, radius, className) => {
  const [start, end] = [place(from, radius), place(to, radius)];
  const isLong = (to - from) * (DIAL.to - DIAL.from) > 180 ? 1 : 0;
  return svg('path', {
    class: className,
    d: `M ${start.join(' ')} A ${radius} ${radius} 0 ${isLong} 1 ${end.join(' ')}`,
    pathLength: 1,
  });
};

/** Speed, motor speed and gear of the player's car, with its power, battery, boost and damage. */
export class Dashboard {
  #car;
  #needle;
  #revs;
  #gear;
  #speed;
  #rpm;
  #power;
  #battery;
  #boost;
  #damage;
  #maxSpeed;

  constructor(car) {
    this.#car = car;
    this.#maxSpeed = MAX_SPEED[car.config.aero ? 'circuit' : 'rally'];
    this.element = h('div', { className: 'dashboard', ariaHidden: 'true' }, this.#createDials());
    this.#power = this.#createMeter('Power');
    this.#battery = this.#createMeter('Battery');
    this.#boost = this.#createMeter(car.config.boostCapacity > 0 ? 'Boost' : 'DRS');
    this.#damage = this.#createMeter('Damage');
  }

  /** Call once per frame. */
  update() {
    const { speed, drivetrain, boost, boosting, config, health, held, canUseDrs, physics } =
      this.#car;
    const { motorSpeed, gear, load, charge, isRecovering } = drivetrain;
    const kmh = speed * 3.6;
    write(this.#speed, String(Math.round(kmh)));
    write(this.#gear, held ? 'N' : gear < 0 ? 'R' : '1');
    write(this.#rpm, (motorSpeed / 1000).toFixed(1));
    this.#needle.setAttribute(
      'transform',
      `rotate(${toAngle(kmh / this.#maxSpeed).toFixed(1)} 100 100)`,
    );
    this.#revs.style.strokeDashoffset = (1 - clamp(motorSpeed / MAX_MOTOR_SPEED, 0, 1)).toFixed(3);
    this.element.classList.toggle('redline', motorSpeed > RED_ZONE);

    const damage = 1 - health / 100;
    // Green when the motor brakes the car, which charges the battery.
    this.#setMeter(this.#power, Math.abs(load), isRecovering ? 'regen' : '');
    this.#setMeter(this.#battery, charge, '');
    if (config.boostCapacity > 0) {
      this.#setMeter(this.#boost, boost / config.boostCapacity, boosting ? 'active' : '');
    } else {
      const isOpen = config.drs && canUseDrs;
      this.#setMeter(this.#boost, config.drs ? physics.spoiler : 0, isOpen ? 'active' : '');
    }
    const [orange, red] = DAMAGE_LEVELS;
    this.#setMeter(this.#damage, damage, damage >= red ? 'high' : damage >= orange ? 'medium' : '');
  }

  #createDials() {
    const maxSpeed = this.#maxSpeed;
    const dials = svg('svg', { viewBox: '0 0 200 184' });
    dials.append(svg('circle', { class: 'face', cx: 100, cy: 100, r: 99 }));
    dials.append(
      arc(0, 1, REV_RADIUS, 'rev-track'),
      arc(RED_ZONE / MAX_MOTOR_SPEED, 1, REV_RADIUS, 'red'),
    );
    this.#revs = arc(0, 1, REV_RADIUS, 'revs');
    dials.append(this.#revs);

    for (let speed = 0; speed <= maxSpeed; speed += SPEED_STEP / 4) {
      const isNumbered = speed % SPEED_STEP === 0;
      const [x1, y1] = place(speed / maxSpeed, SPEED_RADIUS);
      const [x2, y2] = place(speed / maxSpeed, SPEED_RADIUS - (isNumbered ? 8 : 4));
      dials.append(svg('line', { class: 'tick', x1, y1, x2, y2 }));
      if (!isNumbered) continue;
      const [x, y] = place(speed / maxSpeed, SPEED_RADIUS - 18);
      dials.append(svg('text', { class: 'number', x, y: y + 3.5 }, speed));
    }

    // Only the end of the needle, not to hide what is in the middle.
    this.#needle = svg('path', { class: 'needle', d: 'M 98 50 L 99.2 17 L 100.8 17 L 102 50 Z' });
    this.#gear = svg('text', { class: 'gear', x: 100, y: 104 }, 'N');
    this.#speed = svg('text', { class: 'speed', x: 100, y: 137 }, '0');
    this.#rpm = svg('text', { class: 'rpm', x: 100, y: 169 }, '0.0');
    dials.append(
      this.#needle,
      this.#gear,
      this.#speed,
      svg('text', { class: 'unit', x: 100, y: 149 }, 'km/h'),
      this.#rpm,
      svg('text', { class: 'unit', x: 100, y: 179 }, `× 1000 rpm`),
    );
    return dials;
  }

  #createMeter(label) {
    const bar = h('i');
    const meter = h('div', { className: 'meter' }, h('span', {}, label), h('b', {}, bar));
    meter.classList.add(label.toLowerCase());
    this.element.append(meter);
    return { meter, bar, state: '' };
  }

  #setMeter(item, share, state) {
    item.bar.style.transform = `scaleX(${clamp(share, 0, 1).toFixed(3)})`;
    if (item.state === state) return;
    if (item.state) item.meter.classList.remove(item.state);
    if (state) item.meter.classList.add(state);
    item.state = state;
  }
}
