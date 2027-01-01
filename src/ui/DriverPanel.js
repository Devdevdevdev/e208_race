import { getDevelopmentPrice, MAX_DEVELOPMENT, PARTS } from '@/career/development.js';
import { getLicence, getNextLicence } from '@/career/licences.js';
import { MAX_SKILL, SKILLS } from '@/career/skills.js';
import { createButton, h } from '@/ui/dom.js';
import { CIRCUIT_CARS } from '@/vehicles/CircuitCars.js';

const TREES = { rally: 'Rally', circuit: 'Circuit', both: 'Both' };

/** Dots for a level, with a text for those who can't see them. */
function createLevel(level, max) {
  const dots = h('span', { className: 'level' }, '●'.repeat(level) + '○'.repeat(max - level));
  dots.setAttribute('role', 'img');
  dots.setAttribute('aria-label', `level ${level} of ${max}`);
  return dots;
}

const plural = (count, text) => `${count} ${text}${count === 1 ? '' : 's'}`;

/** The driver in a career: licence, reputation, what they learnt, and the parts of the circuit cars. */
export function createDriverPanel(career, onChange) {
  const { level, share, points } = career.driver;
  const { licencePoints, reputation, developmentPoints } = career;
  const next = getNextLicence(licencePoints);
  const facts = [
    `Level ${level} (${Math.round(share * 100)}% of the next)`,
    getLicence(licencePoints).name,
    next ? `${next.points - licencePoints} points to the ${next.name}` : 'the best licence',
    `reputation ${reputation}`,
  ];

  const skills = Object.entries(SKILLS).map(([id, { name, tree, describe }]) => {
    const now = career.skills[id];
    const button = createButton({
      label: now === MAX_SKILL ? 'Best level' : 'Learn · 1 point',
      disabled: !career.canLearn(id),
      action: () => {
        career.learn(id);
        onChange(id);
      },
    });
    button.setAttribute('aria-label', `${name}: ${button.textContent}`);
    const part = h(
      'article',
      {},
      h('h3', {}, `${TREES[tree]} · ${name} `, createLevel(now, MAX_SKILL)),
      h('p', {}, describe(Math.max(now, 1))),
      button,
    );
    part.dataset.part = id;
    return part;
  });

  const cars = Object.entries(CIRCUIT_CARS)
    .filter(([id]) => id !== 'cup')
    .map(([car, { name }]) => {
      const levels = career.getDevelopment(car);
      const rows = Object.entries(PARTS).map(([part, { name: title, effect }]) => {
        const price = getDevelopmentPrice(levels[part]);
        const button = createButton({
          label: price === null ? 'Best level' : plural(price, 'point'),
          disabled: !career.canDevelop(car, part),
          action: () => {
            career.develop(car, part);
            onChange(`${car}:${part}`);
          },
        });
        button.title = effect;
        button.setAttribute('aria-label', `${name}, ${title}: ${button.textContent}. ${effect}`);
        const row = h('p', {}, h('span', {}, title), createLevel(levels[part], MAX_DEVELOPMENT));
        row.append(button);
        row.dataset.part = `${car}:${part}`;
        return row;
      });
      return h('article', { className: 'development' }, h('h3', {}, name), ...rows);
    });

  return h(
    'div',
    { className: 'garage driver' },
    h('p', {}, facts.join(' · ')),
    h('h2', {}, `Skills · ${plural(points, 'point')} to spend`),
    h('div', { className: 'parts' }, ...skills),
    h('h2', {}, `Circuit cars · ${plural(developmentPoints, 'development point')}`),
    h('div', { className: 'parts' }, ...cars),
    h(
      'p',
      { className: 'note' },
      'The GTI Cup car is the same for everyone, and can’t be changed.',
    ),
  );
}
