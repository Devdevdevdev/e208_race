/**
 * Music, as patterns of sixteen steps per bar. A song goes through its `chords`, one per bar, each
 * [root, third, fifth] as MIDI notes, and starts again.
 *
 * A layer is played by one `instrument` (see Music.js). It has one or more patterns, one per bar in
 * turn. In a pattern, `x` is a drum hit, a digit is a note of the chord (0 to 2, then 3 to 5 an octave
 * higher, and so on), and `.` is nothing. `-` holds the note before it.
 * - octave: moves the notes up or down
 * - from: how much tension it takes to hear this layer, from 0 to 1
 */
const minor = (root) => [root, root + 3, root + 7];
const major = (root) => [root, root + 4, root + 7];

const [C, D, E, F, G, A] = [48, 50, 52, 53, 55, 57];
const B = 59;

export const SONGS = {
  menu: {
    tempo: 92,
    volume: 0.5,
    chords: [
      ...[minor(A), major(F), major(C), major(G)],
      ...[minor(A), major(F), minor(D), major(E)],
    ],
    layers: [
      { instrument: 'pad', volume: 0.5, patterns: ['0---------------'], isChord: true },
      {
        instrument: 'bass',
        volume: 0.55,
        octave: -1,
        patterns: ['0-----0-..0---..', '0-----0-..2---..'],
      },
      {
        instrument: 'pluck',
        volume: 0.4,
        octave: 1,
        patterns: ['0.2.3.2.4.3.2.1.', '0.2.3.5.4.3.2.3.'],
      },
      {
        instrument: 'lead',
        volume: 0.3,
        octave: 1,
        patterns: [
          ...Array(8).fill('................'),
          ...['5-------4---3---', '4-------------..', '5-------7---5---', '4-------------..'],
          ...['3-------5---4---', '3-----------2---', '4-------3---2---', '2-------------..'],
        ],
      },
      { instrument: 'kick', volume: 0.5, patterns: ['x.......x.x.....'] },
      { instrument: 'hat', volume: 0.25, patterns: ['..x...x...x...x.', '..x...x...x..xx.'] },
    ],
  },

  /** Waiting for the start: a heartbeat. */
  grid: {
    tempo: 100,
    volume: 0.5,
    chords: [minor(E - 12)],
    layers: [
      { instrument: 'pad', volume: 0.6, patterns: ['0---------------'], isChord: true },
      { instrument: 'kick', volume: 0.7, patterns: ['x..x....x..x....'] },
    ],
  },

  race: {
    tempo: 136,
    volume: 0.42,
    chords: [
      ...[minor(E), minor(E), major(C), major(D)],
      ...[minor(E), major(G), minor(A), major(B - 12)],
    ],
    layers: [
      {
        instrument: 'bass',
        volume: 0.6,
        octave: -1,
        from: 0,
        patterns: ['0.00.00.0.00.00.', '0.00.00.0.00.03.'],
      },
      { instrument: 'kick', volume: 0.8, from: 0, patterns: ['x...x...x...x...'] },
      {
        instrument: 'hat',
        volume: 0.3,
        from: 0.2,
        patterns: ['..x...x...x...x.', '..x...x...x.x.x.'],
      },
      {
        instrument: 'snare',
        volume: 0.5,
        from: 0.3,
        patterns: ['....x.......x...', '....x.......x...', '....x.......x...', '....x..x....x.xx'],
      },
      { instrument: 'pad', volume: 0.4, from: 0.4, patterns: ['0---------------'], isChord: true },
      {
        instrument: 'pluck',
        volume: 0.4,
        octave: 1,
        from: 0.5,
        patterns: ['0230230230230245', '0230230230235432'],
      },
      {
        instrument: 'lead',
        volume: 0.34,
        octave: 1,
        from: 0.7,
        patterns: ['3-----4-5-------', '4-----3-2-------', '3-----4-5---7---', '5-------4-------'],
      },
      { instrument: 'hat', volume: 0.22, from: 0.82, patterns: ['xxxxxxxxxxxxxxxx'] },
      {
        instrument: 'pluck',
        volume: 0.3,
        octave: 2,
        from: 0.85,
        patterns: ['3.3.3.3.3.3.3.3.', '3.3.3.3.4.4.5.5.'],
      },
    ],
  },
};
