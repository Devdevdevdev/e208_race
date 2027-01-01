import { toMap } from '@/tracks/trackFormat.js';
import { createProjection, drawRoad } from '@/ui/TrackMap.js';

/** Pixels of the drawing for each pixel on the page, to be sharp on any screen. */
const DENSITY = 2;
/** The size on the page is set in style.css. */
const SIZE = 180;
const MARGIN = 12;

const PLAYER_COLOR = '#ffb454';
const GHOST_COLOR = '#9fdcff';
const GATE_COLOR = '#7ee08a';

/** The whole track seen from above, north up, with every car on it. */
export class Minimap {
  #race;
  #ghost;
  #context;
  #road;
  #projection;

  /** `definition` is the track file. `ghost` is the ghost of the best lap, or null. */
  constructor({ definition, race, ghost = null }) {
    this.#race = race;
    this.#ghost = ghost;
    this.element = this.#createCanvas();
    this.element.className = 'minimap';
    this.element.setAttribute('aria-hidden', 'true');
    this.#context = this.element.getContext('2d');
    this.#projection = createProjection(definition, SIZE, SIZE, MARGIN);

    // The road doesn't change: draw it once, and copy it for each frame.
    this.#road = this.#createCanvas();
    drawRoad(this.#road.getContext('2d'), this.#projection, definition, {
      width: 4,
      color: '#f2efe4',
      outline: 'rgb(0 0 0 / 55%)',
    });
  }

  /** Call once per frame. */
  update() {
    const context = this.#context;
    const { entries, player } = this.#race;
    context.clearRect(0, 0, SIZE, SIZE);
    context.drawImage(this.#road, 0, 0, SIZE, SIZE);

    const gate = player.finished ? null : this.#race.nextGate(player);
    if (gate) this.#ring(gate.position);
    if (this.#ghost?.object3D.visible) this.#dot(this.#ghost, GHOST_COLOR, 2.5);
    for (const { car, isPlayer } of entries) if (!isPlayer) this.#dot(car, car.color, 3.5);
    this.#arrow(player.car);
  }

  #createCanvas() {
    const canvas = document.createElement('canvas');
    canvas.width = SIZE * DENSITY;
    canvas.height = SIZE * DENSITY;
    canvas.getContext('2d').scale(DENSITY, DENSITY);
    return canvas;
  }

  #place(position) {
    return this.#projection.place(toMap(position));
  }

  #dot({ object3D }, color, radius) {
    const context = this.#context;
    context.beginPath();
    context.arc(...this.#place(object3D.position), radius, 0, Math.PI * 2);
    context.fillStyle = color;
    context.fill();
    context.lineWidth = 1;
    // For the dark cars to be visible.
    context.strokeStyle = '#f2efe4';
    context.stroke();
  }

  #ring(position) {
    const context = this.#context;
    context.beginPath();
    context.arc(...this.#place(position), 5, 0, Math.PI * 2);
    context.lineWidth = 2;
    context.strokeStyle = GATE_COLOR;
    context.stroke();
  }

  /** Points where the player's car points. */
  #arrow({ object3D, heading }) {
    const context = this.#context;
    const { position } = object3D;
    const [x, y] = this.#place(position);
    const [aheadX, aheadY] = this.#place({
      x: position.x + Math.sin(heading) * 10,
      z: position.z + Math.cos(heading) * 10,
    });
    context.save();
    context.translate(x, y);
    context.rotate(Math.atan2(aheadY - y, aheadX - x));
    context.beginPath();
    for (const point of [
      [7.5, 0],
      [-5, 5],
      [-2.5, 0],
      [-5, -5],
    ]) {
      context.lineTo(...point);
    }
    context.closePath();
    context.fillStyle = PLAYER_COLOR;
    context.fill();
    context.lineWidth = 1.2;
    context.strokeStyle = '#101812';
    context.stroke();
    context.restore();
  }
}
