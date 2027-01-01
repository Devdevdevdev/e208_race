import { SECTOR_COUNT } from '@/race/Course.js';
import { PLAYER } from '@/systems/ChampionshipManager.js';
import { createButton, createTable, h } from '@/ui/dom.js';
import { SCENES } from '@/utils/constants.js';
import { formatTime } from '@/utils/time.js';

/** Right after the start, nobody can tell who will be this far behind, in seconds. */
const MAX_ESTIMATE = 300;

/** Classes of the first three rows. */
const MEDALS = ['gold', 'silver', 'bronze'];

/**
 * Table with the order of arrival, see RaceManager.classify(), with the best lap of each driver, and
 * the points if there are any: a list by position, or { name: points }.
 */
export function createClassification(classification, points) {
  const winner = classification[0].total;
  const fastest = Math.min(...classification.map(({ bestLap }) => bestLap ?? Infinity));
  const hasStops = classification.some(({ stops }) => stops !== undefined);
  const rows = classification.map((driver, i) => {
    const { name, isPlayer, total, isEstimate, retired, bestLap, behind, stops } = driver;
    const time = i === 0 ? formatTime(total) : `+${(total - winner).toFixed(1)} s`;
    // Those who were still driving when the results came.
    const isKnown = !isEstimate || total - winner < MAX_ESTIMATE;
    const laps = behind > 0 && `+${behind} lap${behind > 1 ? 's' : ''}`;
    const estimate = isEstimate ? (isKnown ? `≈ ${time}` : '–') : time;
    const text = laps || estimate;
    const best = h('span', {}, bestLap ? formatTime(bestLap) : '–');
    if (bestLap === fastest) best.className = 'fastest';
    const cells = [i + 1, name, retired ? 'retired' : text, best];
    if (hasStops) cells.push(stops);
    if (points) cells.push(retired ? '0' : `${points[Array.isArray(points) ? i : name] ?? 0}`);
    const medal = retired ? '' : (MEDALS[i] ?? '');
    return { cells, className: `${medal} ${isPlayer ? 'player' : ''}`.trim() };
  });
  return createTable({
    caption: 'Race',
    heads: ['', '', 'Time', 'Best lap', ...(hasStops ? ['Stops'] : []), ...(points ? ['Pts'] : [])],
    rows,
    className: 'classification race-order',
  });
}

/** Table with the points of a championship, see ChampionshipManager. */
export function createStandings(standings) {
  const rows = standings.map(({ name, points }, i) => ({
    cells: [i + 1, name, points],
    className: name === PLAYER ? 'player' : '',
  }));
  return createTable({
    caption: 'Championship',
    heads: ['', '', 'Pts'],
    rows,
    className: 'classification',
  });
}

/** Table with the laps of a race, its penalties and the total. See GameplayScene for `results`. */
export function createResultsTable({ laps, penalties, time, penaltyTime }) {
  const table = document.createElement('table');
  table.className = 'results';
  table.append(h('caption', {}, 'Your laps'));
  const addRow = (label, cells, className = '', cellTag = 'td') => {
    const row = table.insertRow();
    row.className = className;
    const heading = document.createElement('th');
    heading.scope = 'row';
    heading.textContent = label;
    row.append(heading);
    for (const text of cells) {
      const cell = document.createElement(cellTag);
      cell.textContent = text;
      row.append(cell);
    }
    return row;
  };
  const addWideRow = (label, text, className) => {
    addRow(label, [text], className).cells[1].colSpan = SECTOR_COUNT + 1;
  };

  const names = Array.from({ length: SECTOR_COUNT }, (_, i) => `Sector ${i + 1}`);
  addRow('', [...names, 'Time'], '', 'th');
  const best = Math.min(...laps.filter(({ valid }) => valid).map((lap) => lap.time));
  laps.forEach((lap, i) => {
    const times = [...lap.sectors, lap.time].map(formatTime);
    addRow(`Lap ${i + 1}`, times, lap.time === best && lap.valid ? 'best' : '');
  });
  // Several of a kind in a race are added up.
  const totals = new Map();
  for (const { reason, seconds } of penalties) {
    const { count = 0, sum = 0 } = totals.get(reason) ?? {};
    totals.set(reason, { count: count + 1, sum: sum + seconds });
  }
  for (const [reason, { count, sum }] of totals) {
    addWideRow(count > 1 ? `${reason} × ${count}` : reason, `+${sum.toFixed(1)} s`);
  }
  addWideRow('Total', formatTime(time + penaltyTime), 'total');
  return table;
}

/** Opens the replay of a race on top of a scene. Null if there is no recording. */
export function createReplayButton(scene, recording) {
  if (!recording) return null;
  const action = () => scene.active && scene.game.scenes.push(SCENES.REPLAY, { recording });
  return createButton({ label: 'Watch the replay', action });
}
