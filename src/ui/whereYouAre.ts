/**
 * Where you are, to start the Earth with it in the middle of the chest.
 *
 * Offered on a visit that did not come by a link - each one, as nothing of
 * a visit is kept for the next: a card of the page's own says why first,
 * since a browser's own question about a page knowing where you are cannot
 * be given words of the page's - and only the card's button asks the
 * browser. Turned down, or not answered by the browser, the Earth stays as
 * it was. Once the page has loaded its design is in its link, so a reload
 * does not offer again.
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
