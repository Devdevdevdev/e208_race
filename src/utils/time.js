/** Formats seconds as a stage time, e.g. 83.456 becomes "1:23.45". */
export const formatTime = (seconds) => {
  // The tiny offset absorbs rounding errors from adding up many small time steps.
  const hundredths = Math.floor(seconds * 100 + 1e-6);
  const minutes = Math.floor(hundredths / 6000);
  const rest = ((hundredths % 6000) / 100).toFixed(2).padStart(5, '0');
  return `${minutes}:${rest}`;
};

/** Formats a difference in seconds, e.g. "+0.35", "−1.20" or "0.00". */
export const formatDelta = (seconds, digits = 2) => {
  const text = Math.abs(seconds).toFixed(digits);
  if (Number(text) === 0) return text;
  return `${seconds < 0 ? '−' : '+'}${text}`;
};
