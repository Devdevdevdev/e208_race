/**
 * Licences to race, from the first one. `points` are those needed: each point scored in a race on a
 * circuit counts, and half of those of a rally.
 */
export const LICENCES = [
  { id: 'club', name: 'Club licence', points: 0 },
  { id: 'national', name: 'National licence', points: 60 },
  { id: 'international', name: 'International A licence', points: 190 },
  { id: 'super', name: 'Super Licence', points: 380 },
];

export const RALLY_SHARE = 0.5;

/** The best licence for a number of points. */
export const getLicence = (points) => LICENCES.findLast((licence) => points >= licence.points);

/** The one after it, or null. */
export const getNextLicence = (points) =>
  LICENCES.find((licence) => points < licence.points) ?? null;

export const hasLicence = (points, id) =>
  points >= LICENCES.find((licence) => licence.id === id).points;
