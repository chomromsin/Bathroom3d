// Sun and moon for a town at 44° north around the equinox. The window looks
// south-south-west: the sun reaches it late in the morning and leaves at dusk.
const LAT = 44 * Math.PI / 180;
const DECL = 4 * Math.PI / 180;

function bodyDir(hourAngle, decl, facing) {
  const sinE = Math.sin(LAT) * Math.sin(decl) + Math.cos(LAT) * Math.cos(decl) * Math.cos(hourAngle);
  const az = Math.atan2(Math.sin(hourAngle), Math.cos(hourAngle) * Math.sin(LAT) - Math.tan(decl) * Math.cos(LAT)) + Math.PI;
  const c = Math.sqrt(Math.max(0, 1 - sinE * sinE)), a = az - facing;
  return [c * Math.sin(a), sinE, -c * Math.cos(a)];
}

export function skyAt(hour, facingDeg) {
  const facing = facingDeg * Math.PI / 180;
  const H = (hour - 12) * Math.PI / 12;
  const sun = bodyDir(H, DECL, facing);
  // the moon trails half a day behind, a little higher in the sky
  const moon = bodyDir(H + Math.PI * 0.94, 9 * Math.PI / 180, facing);
  const night = Math.min(1, Math.max(0, (-sun[1] + 0.02) / 0.14));
  return { sun, moon, sunE: 128, moonE: moon[1] > -0.02 ? 0.0045 * night : 0 };
}
export const fmtHour = (h) => {
  const m = Math.round(h * 60) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};
