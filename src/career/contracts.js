/**
 * Who the player drives for on circuits, for one championship at a time.
 * - reputation: needed to get the offer
 * - fee: paid by the player at the start; salary: for each race, as a share of the prize of a win
 * - share: of the prizes that the player keeps
 * - parts: levels of every part of the car that come with it; points: development points, times this
 * - goal: final position that the team wants; success, failure: change of reputation
 */
export const CONTRACTS = {
  privateer: {
    name: 'Own team',
    about: 'everything you win is yours',
    reputation: 0,
    fee: 0,
    salary: 0,
    share: 1,
    parts: 0,
    points: 1,
    goal: null,
    success: 0,
    failure: 0,
  },
  payDriver: {
    name: 'Pay driver',
    about: 'you pay for the seat, in a slightly better car',
    reputation: 0,
    fee: 0.8,
    salary: 0,
    share: 1,
    parts: 1,
    points: 1,
    goal: null,
    success: 0,
    failure: 0,
  },
  satellite: {
    name: 'Satellite team',
    about: 'a salary, and the parts of last year',
    reputation: 30,
    fee: 0,
    salary: 0.25,
    share: 0.6,
    parts: 1,
    points: 1.5,
    goal: 6,
    success: 15,
    failure: -12,
  },
  factory: {
    name: 'Factory team',
    about: 'the best parts, and the highest expectations',
    reputation: 80,
    fee: 0,
    salary: 0.5,
    share: 0.4,
    parts: 2,
    points: 2,
    goal: 3,
    success: 25,
    failure: -25,
  },
};

export const MAX_REPUTATION = 200;

/** Change of reputation after a race, by position. */
export function getReputationChange(place, isRetired) {
  if (isRetired) return -2;
  return [8, 6, 5, 3, 2, 1][place] ?? -1;
}

/** Money to pay for a seat. */
export const getFee = (contract, championship) =>
  Math.round(CONTRACTS[contract].fee * championship.prize);
