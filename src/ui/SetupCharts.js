import { LineChart } from '@/ui/LineChart.js';
import { getAeroForces } from '@/vehicles/AeroModel.js';
import { getDownforce } from '@/vehicles/VehiclePhysics.js';
import { TEST_GROUNDS } from '@/vehicles/SetupTest.js';
import { getMotorCurve } from '@/vehicles/Telemetry.js';
import { getTyreCurve } from '@/vehicles/TyreModel.js';

const round = (value) => String(Math.round(value));
const thousands = (value) => Math.round(value).toLocaleString('en');
const speed = { label: 'km/h', format: round };

/** How much warmer air fills a tyre once it is at work. */
const WARM_PRESSURE = 1.18;

/**
 * Curves of the setup screen, for the tabs that have some. Each makes its charts once; `show` then draws
 * them again: { setup, other (the setup to compare with), config, ground }.
 */
export const SETUP_CHARTS = {
  drivetrain() {
    const torque = new LineChart({
      title: 'Torque at the wheels',
      x: speed,
      y: { label: 'Nm', format: thousands },
    });
    const power = new LineChart({ title: 'Power', x: speed, y: { label: 'kW', format: round } });
    return {
      elements: [torque.element, power.element],
      show({ setup, other, config }) {
        // On the same speeds: the setup with the shorter gear stops before the other one.
        const curves = [setup, other].map((each) => getMotorCurve({ ...config, setup: each }));
        const top = Math.max(...curves.map((curve) => curve.at(-1).speed));
        const positions = Array.from({ length: 61 }, (_, i) => (i / 60) * top);
        const at = (curve, field) =>
          positions.map((position) => {
            const next = curve.findIndex((point) => point.speed >= position);
            if (next < 0) return 0;
            if (next === 0) return curve[0][field];
            const [from, to] = [curve[next - 1], curve[next]];
            const share = (position - from.speed) / (to.speed - from.speed);
            return from[field] + (to[field] - from[field]) * share;
          });
        for (const [chart, field] of [
          [torque, 'torque'],
          [power, 'power'],
        ]) {
          chart.show({
            positions: positions.map((value) => value * 3.6),
            series: [
              { name: 'this setup', className: 'first', values: at(curves[0], field) },
              { name: 'compared', className: 'other', values: at(curves[1], field) },
            ],
          });
        }
      },
    };
  },

  aero() {
    const chart = new LineChart({
      title: 'Air at speed',
      x: speed,
      y: { label: 'N', format: thousands },
    });
    return {
      elements: [chart.element],
      show({ setup, config }) {
        const end = config.aero ? 260 : 180;
        const positions = Array.from({ length: 41 }, (_, i) => (i / 40) * end);
        const values = positions.map((position) =>
          config.aero
            ? getAeroForces({ ...config, setup }, { speed: position / 3.6 })
            : getDownforce(setup, position / 3.6),
        );
        chart.show({
          positions,
          series: [
            { name: 'front downforce', className: 'first', values: values.map((v) => v.front) },
            { name: 'rear downforce', className: 'second', values: values.map((v) => v.rear) },
            { name: 'drag', className: 'other', values: values.map((v) => v.drag) },
          ],
        });
      },
    };
  },

  tyres() {
    const chart = new LineChart({
      title: 'Front tyre grip, by how much it slips',
      x: { label: '% slip', format: round },
      y: { label: 'of its load', format: (value) => value.toFixed(2) },
    });
    return {
      elements: [chart.element],
      show({ setup, config, ground }) {
        const { surface } = TEST_GROUNDS[ground];
        const pressure = (setup.pressureFront + 1) * WARM_PRESSURE - 1;
        const { tyreGrip, traction } = config;
        const { compound } = setup;
        const options = { tyreGrip, traction, compound, pressure, end: 0.6 };
        const points = getTyreCurve(surface, options);
        chart.show({
          positions: points.map(({ slip }) => slip * 100),
          series: [
            { name: 'forward', className: 'first', values: points.map(({ along }) => along) },
            { name: 'sideways', className: 'second', values: points.map(({ across }) => across) },
          ],
        });
      },
    };
  },
};
