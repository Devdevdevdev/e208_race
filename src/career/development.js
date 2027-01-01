/** Parts of a circuit car that a team develops, see createCircuitConfig(). */
export const PARTS = {
  power: { name: 'Motor', effect: 'torque +2% for each level' },
  grip: { name: 'Chassis', effect: 'grip +0.8% for each level' },
  aero: { name: 'Aerodynamics', effect: 'downforce +4%, drag −1% for each level' },
  weight: { name: 'Weight', effect: 'weight −1.2% for each level' },
};
export const MAX_DEVELOPMENT = 5;

/** Development points for the next level. */
export const getDevelopmentPrice = (level) => (level >= MAX_DEVELOPMENT ? null : level + 1);

/** Development points from a race, before what the contract adds. */
export const getDevelopmentPoints = (place, isRetired) => {
  if (isRetired) return 0;
  return place < 3 ? 2 : 1;
};
