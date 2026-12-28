import { gallery } from './gallery.js';

// The one place photos come from, keyed by hotel name. Licences and authors: CREDITS.md.
const photo = (slug, alt, position) => ({ src: `/photos/${slug}.webp`, alt, position });

export const hero = photo('hero', 'Sun setting over a rocky coast, with cliffs and breaking waves', '72% 40%');

export const photos = {
  'Table View House': photo('table-view-house', "Camps Bay beach below Lion's Head at sunset"),
  'Paulista Rooms': photo('paulista-rooms', 'Avenue with traffic between tall buildings in Sao Paulo'),
  'Rive Studio': photo('rive-studio', 'Paris rooftops with the Eiffel Tower in the distance'),
  'Atlantic Shore Inn': photo('atlantic-shore-inn', 'White sand beach with mountains under cloud'),
  'Night Pool Hotel': photo('night-pool-hotel', 'Lit outdoor pool at night beside a small pavilion'),
  'Trailhead Lodge': photo('trailhead-lodge', "Lion's Head peak with a footpath below it and the sea behind"),
  'Canal Kitchen Stay': photo('canal-kitchen-stay', 'Canal with tree-lined banks seen from a bridge in Paris'),
  'Quiet Corner Hotel': photo('quiet-corner-hotel', 'Tall buildings in central Sao Paulo seen from above'),
};

// The database only accepts these four image values for hotels that visitors add.
export const byPath = {
  '/Capetown.png': photos['Table View House'],
  '/Saopaulo.png': photos['Paulista Rooms'],
  '/Paris.png': photos['Rive Studio'],
  '/pool-night.png': photos['Night Pool Hotel'],
};

// A visitor's hotel cannot borrow a seeded hotel's photo by taking its name.
export const photoFor = (hotel) => (!hotel.owner_id && photos[hotel.name]) || byPath[hotel.image];

export const photosFor = (hotel) => {
  const main = photoFor(hotel);
  return [main, ...((!hotel.owner_id && gallery[main.src.slice(8, -5)]) || [])];
};
