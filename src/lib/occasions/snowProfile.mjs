/** How much snow this device should draw; null means none. Unknown hints count as capable. */
export function resolveSnowProfile({
  width = 1280,
  devicePixelRatio = 1,
  cores = 8,
  memory = 8,
  saveData = false,
  reducedMotion = false,
} = {}) {
  if (reducedMotion || saveData || cores <= 2 || memory <= 2) return null;
  const narrow = width < 640;
  const weak = cores <= 4 || memory <= 4;
  const count = narrow ? 56 : 108;
  return {
    count: weak ? Math.round(count * 0.6) : count,
    fps: weak ? 20 : 30,
    dpr: Math.min(devicePixelRatio || 1, weak || narrow ? 1 : 1.25),
    pauseOnScroll: weak || narrow,
  };
}
