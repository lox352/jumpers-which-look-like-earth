/*
 * What the link maker takes for a design of this site's: an address as the
 * design page writes it after the # (see toHash in src/ui/state) - its
 * construction, size, tension, the Earth's turn and four yarns, then the
 * rest - with nothing in it the address would have escaped.
 */

const DESIGN =
  /^(round|fitted|raglan)\/[a-z0-9]{1,4}\/\d{1,3}(\.\d{1,3})?x\d{1,3}(\.\d{1,3})?\/-?[\d.]{1,8},-?[\d.]{1,8},-?[\d.]{1,8}\/[0-9a-fA-F]{6}(\.[0-9a-fA-F]{6}){3}(\/[A-Za-z0-9%._~!*'()-]*)*$/;

export const isDesign = (text: string): boolean => text.length <= 1500 && DESIGN.test(text);
