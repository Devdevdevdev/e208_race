import { SETUP_TABS } from '@/vehicles/setup.js';
import { CIRCUIT_COMPOUNDS } from '@/vehicles/TyreModel.js';

const { suspension, drivetrain, aero, tyres, brakes } = SETUP_TABS;
const change = (field, changes) => ({ ...field, ...changes });
const pair = (create) => ({ ...create('Front'), ...create('Rear') });

/** Everything that can be adjusted on a circuit car, as SETUP_TABS for the rally car. */
export const CIRCUIT_TABS = {
  suspension: {
    name: 'Springs',
    fields: {
      springFront: change(suspension.fields.springFront, { min: 50, max: 180, value: 105 }),
      springRear: change(suspension.fields.springRear, { min: 45, max: 180, value: 100 }),
      ...pair((end) => ({
        [`heaveSpring${end}`]: {
          label: `${end} heave spring`,
          unit: 'N/mm',
          min: 0,
          max: 120,
          step: 5,
          value: 20,
          less: 'more grip over bumps',
          more: 'steady height with downforce',
        },
      })),
      barFront: change(suspension.fields.barFront, { max: 90, value: 30 }),
      barRear: change(suspension.fields.barRear, { max: 90, value: 42 }),
      packers: {
        label: 'Packers',
        unit: 'mm',
        min: 0,
        max: 20,
        step: 1,
        value: 4,
        less: 'more travel',
        more: 'the floor never touches the road',
      },
    },
  },
  dampers: {
    name: 'Dampers',
    fields: pair((end) => ({
      [`damper${end}`]: {
        label: `${end} dampers, slow`,
        unit: 'kNs/m',
        min: 2,
        max: 14,
        step: 0.2,
        value: end === 'Front' ? 7.4 : 7,
        less: 'the body moves more freely',
        more: 'quick reactions to the wheel and pedals',
      },
      [`fastDamper${end}`]: {
        label: `${end} dampers, fast`,
        unit: 'kNs/m',
        min: 1,
        max: 9,
        step: 0.2,
        value: 3.4,
        less: 'soft over kerbs',
        more: 'steady over bumps',
      },
    })),
  },
  geometry: {
    name: 'Geometry',
    fields: {
      rideHeight: {
        label: 'Ride height',
        unit: 'mm',
        min: 40,
        max: 110,
        step: 1,
        value: 64,
        less: 'more downforce, until the floor stalls',
        more: 'room for kerbs and bumps',
      },
      rake: {
        label: 'Rake',
        unit: 'mm',
        min: 0,
        max: 30,
        step: 1,
        value: 10,
        less: 'stable at speed',
        more: 'front grip at speed',
      },
      camberFront: change(suspension.fields.camberFront, { min: -5, max: 0, value: -2.4 }),
      camberRear: change(suspension.fields.camberRear, { min: -5, max: 0, value: -1.8 }),
      caster: {
        label: 'Caster',
        unit: '°',
        min: 3,
        max: 12,
        step: 0.5,
        value: 7,
        less: 'light steering',
        more: 'front grip in slow corners',
      },
      toeFront: suspension.fields.toeFront,
      toeRear: suspension.fields.toeRear,
    },
  },
  drivetrain: {
    name: 'Drivetrain',
    fields: {
      finalDrive: change(drivetrain.fields.finalDrive, { min: 5, max: 10, value: 7 }),
      regen: change(drivetrain.fields.regen, { value: 30 }),
      diffPreload: {
        label: 'Differential preload',
        unit: 'Nm',
        min: 0,
        max: 300,
        step: 10,
        value: 80,
        less: 'turns in freely',
        more: 'steady when changing pedals',
      },
      diffPower: {
        label: 'Locking under power',
        unit: '%',
        min: 0,
        max: 100,
        step: 5,
        value: 45,
        less: 'less push out of corners',
        more: 'traction',
      },
      diffCoast: {
        label: 'Locking off power',
        unit: '%',
        min: 0,
        max: 100,
        step: 5,
        value: 25,
        less: 'turns in freely',
        more: 'stable under braking',
      },
      vectoring: change(drivetrain.fields.vectoring, { value: 40 }),
      traction: change(drivetrain.fields.traction, { value: 80 }),
      launch: {
        label: 'Launch control',
        value: 'on',
        options: { on: 'On', off: 'Off' },
        help: 'Holds the wheels at their best slip when the car starts.',
      },
    },
  },
  aero: {
    name: 'Aero',
    fields: {
      splitter: aero.fields.splitter,
      spoiler: change(aero.fields.spoiler, { label: 'Rear wing' }),
    },
  },
  tyres: {
    name: 'Tyres',
    fields: {
      compound: {
        label: 'Compound at the start',
        value: 'slickMedium',
        options: Object.fromEntries(
          Object.entries(CIRCUIT_COMPOUNDS).map(([id, { name }]) => [id, name]),
        ),
        help: 'Slicks work between 85 and 105 °C. Intermediates are for a damp road.',
      },
      pressureFront: change(tyres.fields.pressureFront, {
        less: 'more grip once hot',
        more: 'warms up less',
      }),
      pressureRear: change(tyres.fields.pressureRear, {
        less: 'more grip once hot',
        more: 'warms up less',
      }),
    },
  },
  brakes: {
    name: 'Brakes',
    fields: {
      brakeBias: change(brakes.fields.brakeBias, { value: 60 }),
      brakeMigration: {
        label: 'Migration to the front',
        unit: '%',
        min: 0,
        max: 12,
        step: 1,
        value: 4,
        less: 'the same balance all along',
        more: 'stable at first, then turns in',
      },
      brakePressure: brakes.fields.brakePressure,
      ...pair((end) => ({
        [`duct${end}`]: {
          label: `${end} brake ducts`,
          unit: '',
          min: 0,
          max: 10,
          step: 1,
          value: 5,
          less: 'hotter discs',
          more: 'cooler discs',
        },
      })),
      abs: brakes.fields.abs,
    },
  },
};
