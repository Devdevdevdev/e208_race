<div align="center">

# 🏁 e208 Race

**A 3D rally and circuit racing game that runs in your browser.**<br>
Electric cars, living forests, real weather, and a replay worth watching.

[![License: MIT](https://img.shields.io/badge/license-MIT-e8a33d.svg)](LICENSE)
[![Three.js](https://img.shields.io/badge/three.js-r188-black.svg)](https://threejs.org)
[![Vite](https://img.shields.io/badge/vite-8-646cff.svg)](https://vite.dev)
[![No game engine](https://img.shields.io/badge/game%20engine-none-2e8b57.svg)](docs/TECHNICAL.md)

### [▶️ Play now](https://devdevdevdev.github.io/e208_race/)

🇬🇧 English · [🇫🇷 Français](README.fr.md)

![Racing single-seaters, rally cars in the dust, and a city circuit at night](docs/images/gameplay.gif)

</div>

Slide an electric hot hatch through a muddy forest, then race a single-seater between the walls of a city at
night. The cars, the circuits, the sounds and the music are all **made by code**: there are no sound files and
no models from a 3D program.

## Play

**[Play in your browser](https://devdevdevdev.github.io/e208_race/)**, with nothing to install. It needs a computer with a keyboard or a gamepad, and a
good graphics card.

### On your computer

You need [Node.js](https://nodejs.org) 22.13 or later, and a recent browser.

```bash
git clone https://github.com/Devdevdevdev/e208_race.git
cd e208_race
npm install
npm run dev
```

Then open **http://localhost:5173** and choose a race. The fastest way to try everything: _Circuit racing_ →
_Drive_.

## What's inside

<table>
  <tr>
    <td width="50%"><img src="docs/images/rally.jpg" alt="Rally cars side by side on a dirt road in the forest"></td>
    <td width="50%"><img src="docs/images/start.jpg" alt="The start of a race of electric single-seaters"></td>
  </tr>
  <tr>
    <td><b>🌲 Rally</b><br>Five stages and two track generators, on gravel, mud, dirt and asphalt, with a co-driver who reads the pace notes.</td>
    <td><b>🏎️ Circuits</b><br>Ten circuits and a generator for more: permanent, street, oval, club and rallycross.</td>
  </tr>
  <tr>
    <td><img src="docs/images/night-city.jpg" alt="Racing between the buildings of a city at night"></td>
    <td><img src="docs/images/rain.jpg" alt="A rally car in the rain, between misty trees"></td>
  </tr>
  <tr>
    <td><b>🌙 Day and night</b><br>The sun moves, shadows follow, headlights cut through the mist.</td>
    <td><b>🌧️ Weather</b><br>Rain, fog and snow change what you see, and how the tyres grip.</td>
  </tr>
  <tr>
    <td><img src="docs/images/bridge.jpg" alt="A race car on a bridge with red arches"></td>
    <td><img src="docs/images/tunnel.jpg" alt="A race car in a lit tunnel"></td>
  </tr>
  <tr>
    <td><b>⛰️ Hills</b><br>Climbs, descents and bridges over the water.</td>
    <td><b>🚇 Tunnels</b><br>Under the forest, or along the harbour.</td>
  </tr>
</table>

- **Physics you can feel:** tyres with temperature, pressure and wear, suspension, wings, brakes, slipstream. All
  of it can be adjusted in the setup screen, and read on the telemetry.
- **Rivals who really drive:** they use the same cars and the same physics as you. They brake late, overtake, make
  mistakes and plan their pit stops.
- **Real race weekends:** practice, Q1 to Q3, tyre strategy, DRS, safety car, flags and penalties.
- **A career:** rally and circuit championships, licences, contracts, upgrades and prize money.

### The cars

| Car               | Top speed | Character                                |
| ----------------- | --------- | ---------------------------------------- |
| e-208 Rally       | –         | front-wheel drive, loves to slide        |
| e-208 GTI Cup     | 195 km/h  | the same for everyone: the driver counts |
| e-208 R-GT        | 215 km/h  | four-wheel drive, with DRS               |
| e-208 TCR         | 235 km/h  | touring car, heavier after each win      |
| e-208 Time Attack | 245 km/h  | huge wings                               |
| **Volt E-01**     | 285 km/h  | electric single-seater with a halo       |

### 🎬 Replays

<img src="docs/images/onboard.jpg" width="49%" alt="On board a single-seater, behind the halo"> <img src="docs/images/helicopter.jpg" width="49%" alt="The pack seen from the helicopter">

Every race can be watched again: television cameras, on board, helicopter, or a free camera around any car. Go
down to **0.1× slow motion**, jump from one key moment to the next, or let the director choose the shots.

## Controls

| Action                 | Keyboard               | Gamepad             |
| ---------------------- | ---------------------- | ------------------- |
| Accelerate, brake      | W / S, or Up / Down    | Right, left trigger |
| Steer                  | A / D, or Left / Right | Left stick          |
| Handbrake              | Space                  | A / Cross           |
| Boost, DRS on circuits | Shift                  | Right bumper        |
| Back to the road       | R                      | Y / Triangle        |
| Pit stop (circuits)    | B                      | D-pad up            |
| Tyres for the next one | 1 to 5                 |                     |
| Camera (circuits)      | C                      |                     |
| Telemetry              | T                      |                     |
| Pause                  | Esc                    |                     |

On a French keyboard, W A S D is Z Q S D. The keys of the replay are in the
[technical guide](docs/TECHNICAL.md#controls).

> [!TIP]
> Is it slow? In _Settings_, choose the lighter forest and lighting. The game also lowers its resolution by itself
> when the computer can't keep up.

## For developers

Plain JavaScript modules, [Three.js](https://threejs.org) and [Vite](https://vite.dev), and no game engine.

| Command            | What it does                            |
| ------------------ | --------------------------------------- |
| `npm run dev`      | starts the game, and reloads on changes |
| `npm run build`    | makes the version to publish, in `dist` |
| `npm run preview`  | opens that version                      |
| `npm run lint`     | checks the code                         |
| `npm run circuits` | makes ten test circuits                 |

- **[Technical guide](docs/TECHNICAL.md):** how everything works, and where to change it.
- **[Track format](src/tracks/README.md):** how to make your own tracks.

## License

The code of this game has the [MIT license](LICENSE), **except for what comes from others**:

- **[LYGIA](https://lygia.xyz)**, the shader library in `src/shaders/lygia`, has the
  [Prosperity license](src/shaders/lygia/LICENSE.md): free for **noncommercial use only**. To earn money with the
  game, get a license from its author first, or replace these files.
- [Three.js](https://threejs.org), [ez-tree](https://github.com/dgreenheck/ez-tree), which grew the trees, and
  [wavefunctioncollapse](https://github.com/kchapelier/wavefunctioncollapse) have the MIT license.

Their full texts are in [`public/licenses.txt`](public/licenses.txt).

This is a fan project. It is not made, sponsored or approved by Peugeot or Stellantis: the names and the design of
their cars belong to them. The sponsors on the cars are made up.
