import {
  BackSide,
  CanvasTexture,
  CircleGeometry,
  Color,
  CylinderGeometry,
  Mesh,
  MeshBasicMaterial,
  PMREMGenerator,
  RepeatWrapping,
  Scene,
  SRGBColorSpace,
} from 'three';
import { Sky } from '@/entities/Sky.js';

/** The edge of the forest, as seen from the road: distance and height of the trees (m). */
const FOREST_DISTANCE = 14;
const FOREST_HEIGHT = 8;
/** Height of the car's sides above the ground (m). */
const EYE = 0.8;
/** Color of a road, on average. */
const ROAD = '#776a58';
/** How dark the trees are next to the ground. */
const TREE_SHADE = 0.35;

/**
 * Takes a picture of the surroundings, for the cars to reflect: the sky of the stage, a line of trees
 * and the ground. It is the same everywhere on a track. Returns { texture, dispose() }.
 */
export function createReflections(renderer, { atmosphere, ground }) {
  const scene = new Scene();
  const sky = new Sky(atmosphere, { hasDetail: false });
  sky.prepare(renderer);
  scene.add(sky.object3D);

  // Mostly road.
  const groundColor = new Color(ground).lerp(new Color(ROAD), 0.75);
  groundColor.multiply(atmosphere.ambient);
  const treeColor = new Color(ground).multiply(atmosphere.ambient).multiplyScalar(TREE_SHADE);
  const land = new Mesh(
    new CircleGeometry(FOREST_DISTANCE * 1.1, 32).rotateX(-Math.PI / 2).translate(0, -EYE, 0),
    new MeshBasicMaterial({ color: groundColor }),
  );
  const trees = createForestEdge({
    distance: FOREST_DISTANCE,
    height: FOREST_HEIGHT,
    color: treeColor,
  });
  trees.position.y = -EYE;
  scene.add(land, trees);

  const generator = new PMREMGenerator(renderer);
  const target = generator.fromScene(scene, 0, 0.1, 100);
  generator.dispose();
  trees.material.map.dispose();
  sky.dispose();
  for (const mesh of [land, trees]) {
    mesh.geometry.dispose();
    mesh.material.dispose();
  }
  return { texture: target.texture, dispose: () => target.dispose() };
}

/** A ring of flat trees, seen from its middle. */
export function createForestEdge({ distance, height, color }) {
  const geometry = new CylinderGeometry(distance, distance, height, 48, 1, true);
  return new Mesh(
    geometry.translate(0, height / 2, 0),
    new MeshBasicMaterial({ map: createTreeLine(), color, alphaTest: 0.5, side: BackSide }),
  );
}

/** White shapes of trees, side by side. */
function createTreeLine() {
  const canvas = document.createElement('canvas');
  canvas.width = 4096;
  canvas.height = 256;
  const context = canvas.getContext('2d');
  context.fillStyle = '#fff';
  for (let x = 0; x < canvas.width; x += 26) {
    const top = 12 + Math.random() * 150;
    const half = 22 + Math.random() * 22;
    context.beginPath();
    context.moveTo(x - half, 256);
    context.lineTo(x, top);
    context.lineTo(x + half, 256);
    context.fill();
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.wrapS = RepeatWrapping;
  return texture;
}
