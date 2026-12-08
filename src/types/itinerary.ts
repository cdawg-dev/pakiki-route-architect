export type Coordinates = [lat: number, lng: number];
export type Unit = 'km' | 'mi';
export type Mode = 'bicycle' | 'pedestrian';

export interface Stop {
  name: string;
  coord: Coordinates | null;
}

export interface Elevation {
  samples: [distanceM: number, heightM: number][];
  gainM: number;
  lossM: number;
}

export interface RouteResult {
  key: string;
  computedAt: number;
  provider: string;
  mode: Mode;
  distanceM: number;
  seconds: number;
  geometry: Coordinates[];
  waypointIndices?: number[];
  elevation: Elevation | null;
}

export interface Day {
  id: string;
  origin: Stop;
  waypoints: Stop[];
  destination: Stop;
  overnight: string;
  notes: string;
  revision: number;
  route: RouteResult | null;
}

export interface Trip {
  id: string;
  title: string;
  days: Day[];
  selectedId: string;
  unit: Unit;
  packing: { id: string; name: string; checked: boolean }[];
  updatedAt: number;
}

export interface Library {
  version: 1;
  trips: Trip[];
  activeId: string;
}
