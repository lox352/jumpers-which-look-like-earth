/**
 * Where you are, to start the Earth with it in the middle of the chest.
 *
 * Offered once, on a first visit that did not come by a link: a card of the
 * page's own says why first, since a browser's own question about a page
 * knowing where you are cannot be given words of the page's - and only the
 * card's button asks the browser. Turned down, or not answered by the
 * browser, the Earth stays as it was.
 */

const KEY = "jumpers-which-look-like-earth:where";

/**
 * Whether to offer, as the page loads: on a first visit, not by a link -
 * and again on coming back to the same design before it was answered, as a
 * reload does (the page puts the design in its link as soon as it loads).
 */
export const offerOnLoad = (firstVisit: boolean, ownLink: boolean): boolean => {
  try {
    const was = localStorage.getItem(KEY);
    if (was === "asking") return ownLink;
    if (was || !firstVisit) return false;
    localStorage.setItem(KEY, "asking");
    return true;
  } catch {
    return firstVisit;
  }
};

/** Answered, one way or the other: not offered again. */
export const answered = () => {
  try {
    localStorage.setItem(KEY, "answered");
  } catch {
    // Private browsing: offered again next time.
  }
};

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
