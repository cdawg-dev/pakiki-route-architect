import type { Coordinates } from '../../types/itinerary';
import { escapeXml } from '../exporters';
import type { prepareTrack } from './cnx';
import type { Match } from './course';

const position = ([lat, lon]: Coordinates, tag = 'Position') =>
  '<' + tag + '><LatitudeDegrees>' + lat + '</LatitudeDegrees><LongitudeDegrees>' +
  (lon === 180 ? -180 : lon) + '</LongitudeDegrees></' + tag + '>';
const title = (value: string, max: number, fallback: string) =>
  escapeXml(Array.from(value.replace(/[\u0000-\u001f\ufffe\uffff]/g, ' ').replace(/\s+/g, ' ').trim()).slice(0, max).join('') || fallback);

export function writeTcx(track: ReturnType<typeof prepareTrack>, matches: Match[], seconds: number) {
  const { course, vertices, hasElevation } = track;
  const duration = Math.max(1, seconds);
  // Synthetic course timestamps locate points on the track; they are not activity timestamps.
  const start = Date.UTC(2000, 0, 1);
  const time = (distance: number) => '<Time>' + new Date(start +
    Math.round(duration * 1000 * distance / course.length)).toISOString() + '</Time>';
  const points = matches.map((m, i) =>
    '<CoursePoint><Name>' + title(m.stop.name, 10, 'Point ' + (i + 1)) + '</Name>' + time(m.along) +
    position(m.coord) + '<PointType>Generic</PointType><Notes>' + escapeXml(m.stop.name) + '</Notes></CoursePoint>');
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<TrainingCenterDatabase xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2"><Courses><Course>',
    '<Name>Pakiki TCX Test</Name>',
    '<Lap><TotalTimeSeconds>' + duration + '</TotalTimeSeconds><DistanceMeters>' + course.length +
      '</DistanceMeters>' + position([vertices[0][0], vertices[0][1]], 'BeginPosition') +
      position([vertices[vertices.length - 1][0], vertices[vertices.length - 1][1]], 'EndPosition') +
      '<Intensity>Active</Intensity></Lap>',
    '<Track>',
    ...vertices.map(([lat, lon, height], i) => {
      const distance = course.distances[i];
      return '<Trackpoint>' + time(distance) + position([lat, lon]) +
        (hasElevation ? '<AltitudeMeters>' + height + '</AltitudeMeters>' : '') +
        '<DistanceMeters>' + distance + '</DistanceMeters></Trackpoint>';
    }),
    '</Track>', ...points, '</Course></Courses></TrainingCenterDatabase>',
  ].join('\n');
}
