<div align="center">

# 🏁 e208 Race

**Un jeu de rallye et de course sur circuit en 3D, directement dans le navigateur.**<br>
Des voitures électriques, des forêts vivantes, une vraie météo, et des ralentis qui donnent envie de regarder.

[![Licence : MIT](https://img.shields.io/badge/licence-MIT-e8a33d.svg)](LICENSE)
[![Three.js](https://img.shields.io/badge/three.js-r188-black.svg)](https://threejs.org)
[![Vite](https://img.shields.io/badge/vite-8-646cff.svg)](https://vite.dev)
[![Sans moteur de jeu](https://img.shields.io/badge/moteur%20de%20jeu-aucun-2e8b57.svg)](docs/TECHNICAL.md)

### [▶️ Jouer maintenant](https://devdevdevdev.github.io/e208_race/)

[🇬🇧 English](README.md) · 🇫🇷 Français

![Des monoplaces en course, des voitures de rallye dans la poussière et un circuit en ville la nuit](docs/images/gameplay.gif)

</div>

Faites glisser une petite sportive électrique dans une forêt boueuse, puis lancez une monoplace entre les murs
d'une ville, la nuit. Les voitures, les circuits, les sons et la musique sont **entièrement créés par du code** :
il n'y a aucun fichier son, ni aucun modèle venu d'un logiciel 3D.

## Jouer

**[Jouez dans votre navigateur](https://devdevdevdev.github.io/e208_race/)**, sans rien installer. Il faut un ordinateur avec un clavier ou une manette,
et une bonne carte graphique.

### Sur votre ordinateur

Il faut [Node.js](https://nodejs.org) 22.13 ou plus récent, et un navigateur à jour.

```bash
git clone https://github.com/Devdevdevdev/e208_race.git
cd e208_race
npm install
npm run dev
```

Ouvrez ensuite **http://localhost:5173** et choisissez une course. Le plus rapide pour tout découvrir :
_Circuit racing_ → _Drive_. Les textes du jeu sont en anglais.

## Ce qu'il y a dans le jeu

<table>
  <tr>
    <td width="50%"><img src="docs/images/rally.jpg" alt="Des voitures de rallye côte à côte sur un chemin de terre"></td>
    <td width="50%"><img src="docs/images/start.jpg" alt="Le départ d'une course de monoplaces électriques"></td>
  </tr>
  <tr>
    <td><b>🌲 Rallye</b><br>Cinq pistes et deux générateurs, sur gravier, boue, terre et asphalte, avec un copilote qui lit les notes.</td>
    <td><b>🏎️ Circuits</b><br>Dix circuits et un générateur pour en créer d'autres : permanents, en ville, ovales, clubs et rallycross.</td>
  </tr>
  <tr>
    <td><img src="docs/images/night-city.jpg" alt="Une course entre les immeubles d'une ville, la nuit"></td>
    <td><img src="docs/images/rain.jpg" alt="Une voiture de rallye sous la pluie, entre des arbres dans la brume"></td>
  </tr>
  <tr>
    <td><b>🌙 Jour et nuit</b><br>Le soleil bouge, les ombres suivent, les phares percent la brume.</td>
    <td><b>🌧️ Météo</b><br>Pluie, brouillard et neige changent ce que l'on voit, et l'adhérence des pneus.</td>
  </tr>
  <tr>
    <td><img src="docs/images/bridge.jpg" alt="Une voiture de course sur un pont aux arches rouges"></td>
    <td><img src="docs/images/tunnel.jpg" alt="Une voiture de course dans un tunnel éclairé"></td>
  </tr>
  <tr>
    <td><b>⛰️ Relief</b><br>Des montées, des descentes et des ponts au-dessus de l'eau.</td>
    <td><b>🚇 Tunnels</b><br>Sous la forêt, ou le long du port.</td>
  </tr>
</table>

- **Une conduite qui se ressent :** température, pression et usure des pneus, suspension, ailerons, freins,
  aspiration. Tout se règle dans l'écran de réglages et se lit sur la télémétrie.
- **Des adversaires qui conduisent vraiment :** mêmes voitures et même physique que vous. Ils freinent tard,
  doublent, font des erreurs et prévoient leurs arrêts aux stands.
- **De vrais week-ends de course :** essais, Q1 à Q3, stratégie de pneus, DRS, voiture de sécurité, drapeaux et
  pénalités.
- **Une carrière :** championnats de rallye et de circuit, licences, contrats, améliorations et primes.

### Les voitures

| Voiture           | Vitesse max. | Caractère                                     |
| ----------------- | ------------ | --------------------------------------------- |
| e-208 Rally       | –            | traction avant, adore glisser                 |
| e-208 GTI Cup     | 195 km/h     | la même pour tous : c'est le pilote qui gagne |
| e-208 R-GT        | 215 km/h     | quatre roues motrices, avec DRS               |
| e-208 TCR         | 235 km/h     | voiture de tourisme, alourdie après victoire  |
| e-208 Time Attack | 245 km/h     | d'immenses ailerons                           |
| **Volt E-01**     | 285 km/h     | monoplace électrique avec halo                |

### 🎬 Ralentis

<img src="docs/images/onboard.jpg" width="49%" alt="À bord d'une monoplace, derrière le halo"> <img src="docs/images/helicopter.jpg" width="49%" alt="Le peloton vu de l'hélicoptère">

Chaque course peut être revue : caméras de télévision, à bord, hélicoptère, ou caméra libre autour de n'importe
quelle voiture. Ralentissez jusqu'à **0,1×**, sautez d'un moment fort à l'autre, ou laissez le réalisateur choisir
les plans.

## Commandes

| Action                  | Clavier (AZERTY)          | Manette                |
| ----------------------- | ------------------------- | ---------------------- |
| Accélérer, freiner      | Z / S, ou Haut / Bas      | Gâchette droite/gauche |
| Tourner                 | Q / D, ou Gauche / Droite | Stick gauche           |
| Frein à main            | Espace                    | A / Croix              |
| Boost, DRS sur circuit  | Maj                       | Bouton haut droit      |
| Revenir sur la route    | R                         | Y / Triangle           |
| Arrêt aux stands        | B                         | Croix, haut            |
| Pneus du prochain arrêt | 1 à 5                     |                        |
| Caméra (circuits)       | C                         |                        |
| Télémétrie              | T                         |                        |
| Pause                   | Échap                     |                        |

Les touches du ralenti sont dans le [guide technique](docs/TECHNICAL.md#controls) (en anglais).

> [!TIP]
> Le jeu rame ? Dans _Settings_, choisissez la forêt et la lumière allégées (_lighter_). Le jeu baisse aussi sa
> résolution tout seul quand l'ordinateur ne suit pas.

## Pour les développeurs

Des modules JavaScript simples, [Three.js](https://threejs.org) et [Vite](https://vite.dev), sans moteur de jeu.

| Commande           | Ce qu'elle fait                                    |
| ------------------ | -------------------------------------------------- |
| `npm run dev`      | lance le jeu, et le recharge à chaque modification |
| `npm run build`    | prépare la version à publier, dans `dist`          |
| `npm run preview`  | ouvre cette version                                |
| `npm run lint`     | vérifie le code                                    |
| `npm run circuits` | crée dix circuits de test                          |

- **[Guide technique](docs/TECHNICAL.md)** (en anglais) : comment tout fonctionne, et où le modifier.
- **[Format des pistes](src/tracks/README.md)** (en anglais) : pour créer vos propres pistes.

## Licence

Le code de ce jeu est sous [licence MIT](LICENSE), **sauf ce qui vient d'autres personnes** :

- **[LYGIA](https://lygia.xyz)**, la bibliothèque de shaders dans `src/shaders/lygia`, est sous
  [licence Prosperity](src/shaders/lygia/LICENSE.md) : gratuite pour un **usage non commercial uniquement**. Pour
  gagner de l'argent avec le jeu, il faut d'abord une licence de son auteur, ou remplacer ces fichiers.
- [Three.js](https://threejs.org), [ez-tree](https://github.com/dgreenheck/ez-tree), qui a fait pousser les arbres,
  et [wavefunctioncollapse](https://github.com/kchapelier/wavefunctioncollapse) sont sous licence MIT.

Leurs textes complets sont dans [`public/licenses.txt`](public/licenses.txt).

Ceci est un projet de fan. Il n'est ni fait, ni sponsorisé, ni approuvé par Peugeot ou Stellantis : les noms et le
dessin de leurs voitures leur appartiennent. Les sponsors sur les voitures sont inventés.
