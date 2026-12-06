/**
 * Where you are, to turn the Earth so that it is in the middle of the chest.
 *
 * Asked for only at a tap on the view's locate button, as a map app has it:
 * the browser's own question follows the tap, and the button's title says
 * what the place is used for. Turned down, or not answered by the browser,
 * the Earth stays as it was; where the browser has refused, the button is
 * not shown.
 */

/** What the browser will say if asked: already allowed, refused, or it will ask. Undefined where it cannot tell. */
export const permission = async (): Promise<PermissionState | undefined> => {
  try {
    return (await navigator.permissions?.query({ name: "geolocation" }))?.state;
  } catch {
    return undefined;
  }
};

/**
 * Where the device is, to the nearest degree - all the knitting can show,
 * a stitch being a degree or two of the Earth, and no nearer than it need
 * be in a link that is shared.
 */
export const whereYouAre = (): Promise<{ lat: number; lon: number }> =>
  new Promise((resolve, reject) => {
    if (!("geolocation" in navigator)) return reject(new Error("no geolocation"));
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => resolve({ lat: Math.round(coords.latitude), lon: Math.round(coords.longitude) }),
      reject,
      { enableHighAccuracy: false, timeout: 15000, maximumAge: 60 * 60 * 1000 },
    );
  });
