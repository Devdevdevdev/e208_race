import { Game } from '@/core/Game.js';
import { CareerScene } from '@/scenes/CareerScene.js';
import { CircuitScene } from '@/scenes/CircuitScene.js';
import { GameOverScene } from '@/scenes/GameOverScene.js';
import { GameplayScene } from '@/scenes/GameplayScene.js';
import { GarageScene } from '@/scenes/GarageScene.js';
import { GeneratorScene } from '@/scenes/GeneratorScene.js';
import { LoadingScene } from '@/scenes/LoadingScene.js';
import { MenuScene } from '@/scenes/MenuScene.js';
import { PauseScene } from '@/scenes/PauseScene.js';
import { ReplayScene } from '@/scenes/ReplayScene.js';
import { SessionResultScene } from '@/scenes/SessionResultScene.js';
import { SettingsScene } from '@/scenes/SettingsScene.js';
import { SetupScene } from '@/scenes/SetupScene.js';
import { ShowroomScene } from '@/scenes/ShowroomScene.js';
import { WeekendScene } from '@/scenes/WeekendScene.js';
import { AISystem } from '@/systems/AISystem.js';
import { AudioSystem } from '@/systems/AudioSystem.js';
import { CollisionSystem } from '@/systems/CollisionSystem.js';
import { DebugSystem } from '@/systems/DebugSystem.js';
import { InputSystem } from '@/systems/InputSystem.js';
import { ParticleSystem } from '@/systems/ParticleSystem.js';
import { PhysicsSystem } from '@/systems/PhysicsSystem.js';
import { RenderSystem } from '@/systems/RenderSystem.js';
import { SCENES } from '@/utils/constants.js';

const game = new Game({
  canvas: document.querySelector('#game'),
  ui: document.querySelector('#ui'),
});

game.scenes
  .register(SCENES.LOADING, LoadingScene)
  .register(SCENES.MENU, MenuScene)
  .register(SCENES.GENERATOR, GeneratorScene)
  .register(SCENES.GAMEPLAY, GameplayScene)
  .register(SCENES.PAUSE, PauseScene)
  .register(SCENES.GAME_OVER, GameOverScene)
  .register(SCENES.CAREER, CareerScene)
  .register(SCENES.GARAGE, GarageScene)
  .register(SCENES.SESSION_RESULT, SessionResultScene)
  .register(SCENES.SETTINGS, SettingsScene)
  .register(SCENES.SHOWROOM, ShowroomScene)
  .register(SCENES.SETUP, SetupScene)
  .register(SCENES.CIRCUIT, CircuitScene)
  .register(SCENES.WEEKEND, WeekendScene)
  .register(SCENES.REPLAY, ReplayScene);

// Order matters: read input, decide, simulate, then present.
game
  .addSystem(new InputSystem())
  .addSystem(new AISystem())
  .addSystem(new PhysicsSystem())
  .addSystem(new CollisionSystem())
  .addSystem(new ParticleSystem())
  .addSystem(new AudioSystem());

const renderSystem = new RenderSystem();
const debug = new URLSearchParams(window.location.search).has('debug');
if (import.meta.env.DEV || debug) game.addSystem(new DebugSystem({ renderSystem, enabled: debug }));
game.addSystem(renderSystem);

// For trying things out from the browser console.
if (import.meta.env.DEV) window.game = game;

game.scenes.change(SCENES.LOADING);
game.start();
