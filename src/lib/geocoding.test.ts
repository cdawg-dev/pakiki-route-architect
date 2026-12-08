import { googleMapsInput, parsePointInput, parseWaypoints, searchPlaces } from './geocoding';

const feature = (housenumber: string, lon: number, postcode = '9305') => ({
  geometry: { coordinates: [lon, -44.7] },
  properties: { housenumber, street: 'Ardmore Street', city: 'Wānaka', postcode, countrycode: 'NZ', country: 'New Zealand' },
});
const reply = (...features: ReturnType<typeof feature>[]) => new Response(JSON.stringify({ features }));
const signal = new AbortController().signal;

afterEach(() => vi.unstubAllGlobals());

it('imports explicit Google Maps coordinate searches and named place pins, not camera positions', () => {
  expect(parsePointInput('https://www.google.com/maps/search/?api=1&query=-44.7%2C169.13'))
    .toEqual({ name:'-44.7, 169.13', coord:[-44.7,169.13] });
  const place = 'https://www.google.co.nz/maps/place/Water+Tap/@-45,168,13z/data=!3d-44.7!4d169.13!16sXYZ';
  expect(parseWaypoints(place+'; Clyde')).toMatchObject([{ name:'Water Tap',coord:[-44.7,169.13] }, { name:'Clyde' }]);
  expect(parsePointInput('https://www.google.com/maps/place/Water+Tap/@-45,168,13z'))
    .toEqual({ name:'Water Tap',coord:null });
  expect(parsePointInput('https://www.google.com/maps/search/?api=1&query=3+Ardmore+St%2C+Wānaka').name)
    .toBe('3 Ardmore St, Wānaka');
  expect(googleMapsInput('https://maps.app.goo.gl/test')).toBe('unresolved');
  expect(googleMapsInput('https://www.google.com/maps/dir/1+Main+Street/2+Main+Street')).toBe('unresolved');
  expect(googleMapsInput('https://www.google.com/maps/@-45,168,13z')).toBe('unresolved');
  expect(googleMapsInput('https://www.google.com.example.org/maps?q=-44.7,169.13')).toBeNull();
});

it('prioritises a matching street, number and postcode, with address context in the label', async () => {
  const fetch = vi.fn().mockResolvedValueOnce(reply(feature('5',169.13),feature('3',169.14,'9306'),feature('3',169.15)));
  vi.stubGlobal('fetch', fetch);
  const result = await searchPlaces('3 Ardmore St, Wānaka 9305, New Zealand', signal);
  expect(result).toMatchObject({ approximate:false, results:[
    { name:'3 Ardmore Street, Wānaka, 9305, New Zealand', coord:[-44.7,169.15] },
    { coord:[-44.7,169.13] }, { coord:[-44.7,169.14] },
  ] });
  expect(fetch).toHaveBeenCalledTimes(1);
});

it('retries an incomplete match without the unit, business prefix or postcode but preserves house number', async () => {
  const fetch = vi.fn().mockResolvedValueOnce(reply(feature('15',169.13)))
    .mockResolvedValueOnce(reply(feature('15',169.13),feature('9',169.14)));
  vi.stubGlobal('fetch', fetch);
  const result = await searchPlaces('Test shop, 1/9 Ardmore Street, Wānaka 9305, New Zealand', signal);
  expect(result).toMatchObject({ approximate:false, results:[{coord:[-44.7,169.14]}, {coord:[-44.7,169.13]}] });
  const retry: URL = fetch.mock.calls[1][0];
  expect(retry.searchParams.get('q')).toBe('9 Ardmore Street, Wānaka');
  expect(retry.searchParams.get('countrycode')).toBe('NZ');
});

it('does not label results at another street number as exact', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(reply(feature('15',169.13))));
  expect(await searchPlaces('99 Ardmore Street', signal)).toMatchObject({ approximate:true });
});
