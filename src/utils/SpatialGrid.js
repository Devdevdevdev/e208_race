/** Finds what is close to a point without looking through everything. Points are { x, y }. */
export class SpatialGrid {
  #cells = new Map();
  #cellSize;

  /** Searches are fastest when `cellSize` is close to the usual search radius. */
  constructor(cellSize) {
    this.#cellSize = cellSize;
  }

  add(item) {
    const key = this.#key(this.#cell(item.x), this.#cell(item.y));
    if (!this.#cells.has(key)) this.#cells.set(key, []);
    this.#cells.get(key).push(item);
  }

  /** Items in the cells around a point: all those within `radius`, and some a little further. */
  *near({ x, y }, radius) {
    for (let i = this.#cell(x - radius); i <= this.#cell(x + radius); i += 1) {
      for (let j = this.#cell(y - radius); j <= this.#cell(y + radius); j += 1) {
        const cell = this.#cells.get(this.#key(i, j));
        if (cell) for (const item of cell) yield item;
      }
    }
  }

  #cell(value) {
    return Math.floor(value / this.#cellSize);
  }

  #key(i, j) {
    // Unique as long as there are fewer than 100,000 rows. Much faster than a text key.
    return i * 100_000 + j;
  }
}
