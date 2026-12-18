import type { Topic } from './contracts.ts';

export const parameterUnits: Record<Topic, Record<string, string>> = {
  'horizontal-projectile': { height: 'm', speed: 'm/s', gravity: 'm/s²' },
  'uniform-magnetic-field': { mass: 'kg', charge: 'C', speed: 'm/s', field: 'T' },
  'plane-refraction': { n1: '1', n2: '1', angle: 'deg' },
};
