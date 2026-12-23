// The one place photos come from, keyed by hotel name. A licensed photo replaces a placeholder
// by saving public/photos/<slug>.webp and pointing `src` (and `alt`) here. Slugs: hero,
// table-view-house, paulista-rooms, rive-studio, atlantic-shore-inn, night-pool-hotel,
// trailhead-lodge, canal-kitchen-stay, quiet-corner-hotel.
const loungers = { src: '/Capetown.png', alt: 'Pool with sun loungers and white umbrellas' };
const dusk = { src: '/Saopaulo.png', alt: 'White hotel and palm trees beside a still pool at dusk' };
const lodge = { src: '/Paris.png', alt: 'Wooden lodge beside a pool with loungers' };
const night = { src: '/pool-night.png', alt: 'Lit pool between hotel buildings at night' };

export const hero = dusk;

export const photos = {
  'Table View House': loungers,
  'Paulista Rooms': dusk,
  'Rive Studio': lodge,
  'Atlantic Shore Inn': loungers,
  'Night Pool Hotel': night,
  'Trailhead Lodge': loungers,
  'Canal Kitchen Stay': lodge,
  'Quiet Corner Hotel': dusk,
};

// Hotels that visitors add keep their database image, whatever they are named.
export const photoFor = (hotel) =>
  (!hotel.owner_id && photos[hotel.name]) || { src: hotel.image, alt: `Demo photo for ${hotel.name}` };
