import { CIRCUIT_COMPOUNDS, getWaterGrip } from '@/vehicles/TyreModel.js';

/** Wear of a medium slick for each km, at the rate of a long race. */
const WEAR_PER_KM = 0.0095;
/** How much longer a lap gets, as a share, for each share of grip lost. */
const TIME_PER_GRIP = 0.45;
/** Share of the grip lost by worn out tyres; past this wear, drivers don't go on. */
const WORN_LOSS = 0.16;
export const MAX_WEAR = 0.92;
/** Share of a lap lost to warm up new tyres. */
const OUT_LAP = 0.008;

/** Tyres last about this long in a race of a usual length (km). They wear faster in shorter ones. */
const NATURAL_DISTANCE = 100;
const MAX_WEAR_RATE = 11;

/** How much faster the tyres wear, so that strategy also matters in a short race. */
export const getWearRate = (kilometres) =>
  Math.min(Math.max(NATURAL_DISTANCE / Math.max(kilometres, 1), 1), MAX_WEAR_RATE);

/** Wear of a compound for each lap. */
export const getLapWear = (compound, kilometres, wearRate) =>
  WEAR_PER_KM * CIRCUIT_COMPOUNDS[compound].wear * kilometres * wearRate;

/** How much faster than expected the tyres of a car wear on this track, once it drove `laps` on them. */
export function learnWear({ compound, wear, laps, kilometres, wearRate }) {
  if (laps < 0.8) return 1;
  return Math.min(Math.max(wear / laps / getLapWear(compound, kilometres, wearRate), 0.4), 3);
}

/** Seconds that a stop costs, with the way through the pits. `speed` is that of a race lap (m/s). */
export function getPitLoss(layout, { stopTime, speed }) {
  const { entry, exit, speedLimit } = layout.pits;
  const length = layout.gap(entry, exit);
  return length / (speedLimit / 3.6) - length / speed + stopTime + 2.5;
}

/** Grip of a compound on a road with some water, when it is new and warm. */
export function getCompoundGrip(compound, water) {
  const tyre = CIRCUIT_COMPOUNDS[compound];
  return tyre.grip.hard * getWaterGrip(tyre, water, 45);
}

/** Compounds that make sense for the water on the road, the best one first. */
export function pickCompounds(water) {
  const ids = Object.keys(CIRCUIT_COMPOUNDS);
  const grips = new Map(ids.map((id) => [id, getCompoundGrip(id, water)]));
  const best = Math.max(...grips.values());
  return ids
    .filter((id) => grips.get(id) > best - 0.075)
    .sort((a, b) => grips.get(b) - grips.get(a));
}

/** Time of a stint in seconds, or Infinity if the tyres can't last. `wear` is what they start with. */
export function getStintTime(compound, laps, race, wear = 0) {
  const { lapTime, kilometres, wearRate, water = 0, bestGrip } = race;
  const lapWear = getLapWear(compound, kilometres, wearRate);
  if (wear + lapWear * laps > MAX_WEAR + lapWear * 0.5) return Infinity;
  const base = getCompoundGrip(compound, water);
  let time = lapTime * OUT_LAP;
  for (let lap = 0; lap < laps; lap += 1) {
    const worn = wear + lapWear * (lap + 0.5);
    const grip = base * (1 - WORN_LOSS * worn ** 2);
    time += lapTime * (1 + TIME_PER_GRIP * (1 - grip / bestGrip));
  }
  return time;
}

/**
 * Finds the quickest ways to the finish: [{ stints: [{ compound, laps }], time }], the best one first, with
 * at most one for each number of stops.
 * - laps: still to go; lapTime (s); kilometres: of a lap; wearRate; water: from 0 to 1
 * - pitLoss (s); minStops: those that the rules still ask for; maxStops
 * - current: { compound, wear } of the tyres on the car, or null before the start
 */
export function planStops({ minStops = 0, maxStops = 3, current = null, pitLoss, laps, ...race }) {
  const compounds = pickCompounds(race.water ?? 0);
  const options = { ...race, bestGrip: getCompoundGrip(compounds[0], race.water ?? 0) };
  const plans = [];
  for (let stops = minStops; stops <= Math.min(maxStops, laps - 1); stops += 1) {
    let best = null;
    const visit = (stints, left) => {
      const isLast = stints.length === stops;
      const isFirst = stints.length === 0;
      const choices = isFirst && current ? [current.compound] : compounds;
      const most = left - (stops - stints.length);
      for (const compound of choices) {
        const wear = isFirst && current ? current.wear : 0;
        for (let size = isLast ? left : 1; size <= (isLast ? left : most); size += 1) {
          const time = getStintTime(compound, size, options, wear);
          if (time === Infinity) break;
          const next = [...stints, { compound, laps: size, time }];
          if (!isLast) {
            visit(next, left - size);
            continue;
          }
          const total = next.reduce((sum, stint) => sum + stint.time, stops * pitLoss);
          if (!best || total < best.time) best = { stints: next, time: total };
        }
      }
    };
    // With many laps and stops there are too many ways: look at them in blocks.
    const block = stops > 1 && laps > 16 ? Math.ceil(laps / 16) : 1;
    if (block === 1) visit([], laps);
    else best = planBlocks({ stops, laps, block, compounds, current, options, pitLoss });
    if (best) plans.push(best);
  }
  return plans.sort((a, b) => a.time - b.time);
}

/** Stints of about the same length: close to the best for long races. */
function planBlocks({ stops, laps, compounds, current, options, pitLoss }) {
  let best = null;
  const count = stops + 1;
  const visit = (chosen) => {
    if (chosen.length < count) {
      const choices = chosen.length === 0 && current ? [current.compound] : compounds;
      for (const compound of choices) visit([...chosen, compound]);
      return;
    }
    // Longer stints for the tyres that last longer.
    const lives = chosen.map((id, i) => {
      const left = i === 0 && current ? 1 - current.wear : 1;
      return left / CIRCUIT_COMPOUNDS[id].wear;
    });
    const life = lives.reduce((a, b) => a + b, 0);
    let left = laps;
    const stints = chosen.map((compound, i) => {
      const isLast = i === count - 1;
      const share = Math.max(Math.round((laps * lives[i]) / life), 1);
      const size = isLast ? left : Math.min(share, left - (count - 1 - i));
      left -= size;
      const wear = i === 0 && current ? current.wear : 0;
      return {
        compound,
        laps: size,
        time: size > 0 ? getStintTime(compound, size, options, wear) : Infinity,
      };
    });
    const total = stints.reduce((sum, { time }) => sum + time, stops * pitLoss);
    if (total < Infinity && (!best || total < best.time)) best = { stints, time: total };
  };
  visit([]);
  return best;
}
