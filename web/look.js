// The look the show runs by default: the sculpted human body, momentum in the blows, the sky-lit HDR light and the
// souls grade/plate/guard. Every part is ON unless the URL says otherwise:
//   ?classic=1          everything back to the old look (one switch to undo it all)
//   ?look=plain         drop the souls grade, plate, guard and reel
//   ?light=flat         drop the sky-lit environment / AO
//   ?body=classic       the capsule body (body=mesh still opts into the smooth mesh instead)
//   ?momentum=0         no hip-led momentum (only when look=plain; souls carries its own)
// Under node (tests) there is no location, so everything reads as OFF and the sim tests see the classic view.
const P = typeof location !== 'undefined' ? new URLSearchParams(location.search) : null;
const CLASSIC = !P || P.get('classic') === '1';
const armor = P?.get('armor');
export const MODERN_ARMOR = armor === 'modern' || armor === 'workshop' || (!CLASSIC && !armor);
export const SOULS = !CLASSIC && P.get('look') !== 'plain';
export const HDR = !CLASSIC && P.get('light') !== 'flat';
export const HUMAN = !CLASSIC && !['classic', 'mesh'].includes(P.get('body'));
export const MOMENTUM = SOULS || (!CLASSIC && P.get('momentum') !== '0');
