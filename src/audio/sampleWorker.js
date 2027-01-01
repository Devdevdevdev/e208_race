import { createSample, LOOPS, ONE_SHOTS } from './samples.js';

/**
 * Makes the sounds outside of the main thread, and sends them one by one: { name, samples }.
 * { isLast: true } comes at the end.
 */
const send = (message) => self.postMessage(message, [message.samples.buffer]);

for (const name of [...Object.keys(ONE_SHOTS), ...Object.keys(LOOPS)]) {
  send({ name, samples: createSample(name) });
}
self.postMessage({ isLast: true });
self.close();
