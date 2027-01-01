# Track format

Each file in `data/` is a track. Add a file and it appears in the menu; its name is the track's id.
A file with mistakes is left out of the menu, and the browser console lists what is wrong with it.

## Coordinates

A track is a map seen from above, in metres: `x` points right and `y` points up. Angles are in
degrees, clockwise, from the `y` axis: 0 is up and 90 is right. The game converts all of this to its
3D world (see `toWorld` in `trackFormat.js`).

## Fields

| Field         | Content                                                                  |
| ------------- | ------------------------------------------------------------------------ |
| `name`        | Shown in the menu and on the start banner                                |
| `difficulty`  | `easy`, `medium`, `hard` or `expert`                                     |
| `weather`     | `clear`, `rain`, `fog` or `snow`. Changes visibility and grip            |
| `timeOfDay`   | `dawn`, `day`, `evening`, `dusk` or `night`. Headlights follow the light |
| `lapCount`    | 1 or more                                                                |
| `startLine`   | `{ x, y, angle }`, where `angle` is the way cars face                    |
| `checkpoints` | `[{ x, y, radius }]`, in driving order, without the start line           |
| `boundaries`  | `[{ x, y }]`, the outline of the area where cars are allowed             |
| `centerline`  | `[{ x, y, width }]`, in driving order. The last point joins the first    |
| `surfaces`    | `[{ type, polygon: [{ x, y }] }]`. Later zones cover earlier ones        |
| `objects`     | Things that can be hit, see below                                        |
| `decorations` | Things that are only seen, see below                                     |
| `ground`      | Optional: surface everywhere else, `grass` by default                    |
| `theme`       | Optional: kind of forest, `pine_forest` by default, see below            |
| `season`      | Optional: `spring`, `summer`, `autumn` or `winter`; else the theme's     |
| `jumps`       | Optional: bumps to take off from, see below                              |
| `segments`    | Optional: what each part of the road is, see below                       |

Surface types are the keys of `SURFACES` in `surfaces.js`: `asphalt`, `dirt`, `gravel`, `mud`,
`grass` and `water`.

Objects:

- `{ "type": "tree", x, y, radius, destructible, variant }`: `radius` is the trunk's. The
  species, age and health follow from the theme, the place and this radius
- `{ "type": "rock", x, y, radius, destructible }`
- `{ "type": "sign", x, y, text }`: turns by itself to face the drivers on the closest road

`destructible` is optional, and false by default.

Decorations:

- `{ "type": "tree", x, y, scale }`: a tree of the theme
- `{ "type": "pine", x, y, scale }`: a Scots pine in any theme
- `{ "type": "bush", x, y, scale }`
- `{ "type": "fallen_log", x, y, rotation, scale }`

`scale` and `rotation` are optional. Older files can also have a `variant`, which is not used.

Themes are the keys of `THEMES` in `themes.js`: `pine_forest`, `mixed_woods`, `boreal` and
`tropical`. A theme sets how common each species is, the season and the colors.

Jumps are `{ x, y, angle, length, width, height }`: the middle, the way cars go over it, and the
size. Leave about 70 m of straight road after one: cars can't steer in the air.

Segments are `{ type, from, to }`, where `from` and `to` are positions in `centerline` (`to` is the
first point that is not included). Types: `straight`, `gentle_curve`, `sharp_curve`, `hairpin`,
`chicane` and `jump`. They describe the road, and don't change it.

## Random tracks

`generateRandomTrack()` in `ProceduralTrackGenerator.js` makes tracks in this format:

```js
const track = generateRandomTrack({
  trackLength: 'medium', // short (1 km), medium (3 km) or long (5 km)
  difficulty: 'hard',
  theme: 'boreal',
  weather: 'snow',
  timeOfDay: 'dusk',
  seed: 42, // the same settings and seed always give the same track
});
```

In the game, choose "New random track". "Save as file" downloads the track: put the file in `data/`
to keep it in the menu.

It designs a loop, checks it (limits, corner radius, nothing solid on the road, no overlapping
objects), and starts again with a simpler design if something is wrong. Corner radius, width,
surfaces and the number of hairpins, chicanes and jumps for each difficulty are in `DIFFICULTY`, at
the top of the file.

### Tracks from tiles

`generateTileTrack()` in `WFCTrackGenerator.js` takes the same settings and gives the same format, with more
winding roads. In the game, it is "Layout: winding (tiles)".

It uses [wavefunctioncollapse](https://github.com/kchapelier/wavefunctioncollapse), twice. First, each square
of a map gets road or forest, so that roads always join; separate loops are then joined into a single one.
Then each square of road gets a kind: straight, jump, chicane, one of four 90° corners, a hairpin and so on.
`FOLLOWERS` in `trackTiles.js` says which can follow which: no jump before a hairpin, for example. The road is
then smoothed, so the squares can't be seen, and checked like those of the other generator.

## Circuits

`generateCircuit()` in `CircuitGenerator.js` makes permanent circuits, streets, ovals, clubs and rallycross
tracks:

```js
const circuit = generateCircuit({
  circuitType: 'permanent', // or street, oval, club, rallycross
  trackLength: 4.5, // km
  flowType: 'high-speed', // flowing, stop-go or mixed
  cornerDensity: 'medium', // low or high
  facilities: 'international', // basic or national
  theme: 'mixed_woods',
  relief: 'hilly', // flat, or gentle (slopes only)
  seed: 42,
});
```

The layout comes from tiles, as above, and the road is a smooth curve through them. Ovals are drawn directly,
with banked corners. The limits of each kind and of each FIA grade (width, corner radius, longest straight)
are in `CircuitTemplates.js`. `CircuitRelief.js` then gives the road its climbs and descents, and `CircuitLand.js`
shapes the ground around it. With `hilly`, most circuits also have a bridge, a tunnel or, in a city, a covered
gallery. Ovals stay flat.

The ten circuits of the game are options for this function, in `circuits.js`. `npm run circuits` makes ten
others in a folder, and checks them.

Circuits have these fields too. Distances (`from`, `to`, `entry`...) are in metres along the centre line, and
`side` is positive to the left:

| Field             | Content                                                     |
| ----------------- | ----------------------------------------------------------- |
| `type`            | `circuit`                                                   |
| `circuitType`     | one of the kinds above                                      |
| `grade`           | FIA grade, from 1 to 3                                      |
| `length`          | km                                                          |
| `corners`         | how many there are                                          |
| `pitLane`         | where it leaves and joins the road, and its boxes           |
| `jokerLap`        | rallycross only: the longer way that everyone takes once    |
| `drsZones`        | where cars are measured, and where the wing can open        |
| `kerbs`           | stones on the inside and at the exit of corners             |
| `barriers`        | walls, tyres and rails, and how far they are from the road  |
| `structures`      | stands, garages, medical centre and so on                   |
| `lighting`        | masts, for the night                                        |
| `relief`          | how hilly it is: `flat`, `gentle` or `hilly`                |
| `crossings`       | bridges, tunnels and galleries, `{ kind, from, to, reach }` |
| `footbridges`     | where people walk over the road                             |
| `cameraPositions` | television cameras, `{ x, y, height }`                      |

Points of `centerline` can have a `bank` (degrees, positive when the left side is higher). There is one more
type of surface: `kerb`.

## Making a track

The five tracks come from short layouts in `scripts/build-tracks.js`: a few points for the road to go
through, and settings for its surfaces and scenery. `npm run tracks` turns them into files.

That command overwrites the files. To edit one by hand, first remove its layout from the script.

To see a track's limits, checkpoints, racing line and solid objects while driving, turn on debug mode
with **G**.
