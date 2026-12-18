import type { Topic } from './contracts.ts';

export const parameterUnits: Record<Topic, Record<string, string>> = {
  'horizontal-projectile': { height: 'm', speed: 'm/s', gravity: 'm/s²' },
  'uniform-magnetic-field': { mass: 'kg', charge: 'C', speed: 'm/s', field: 'T' },
  'plane-refraction': { n1: '1', n2: '1', angle: 'deg' },
  'uniform-accelerated': { initialVelocity: 'm/s', acceleration: 'm/s²', duration: 's' },
  'newton-second-law': { force: 'N', mass: 'kg', duration: 's' },
  circuit: { emf: 'V', internalResistance: 'Ω', resistance: 'Ω' },
  'gas-law-isothermal': { moles: 'mol', initialPressure: 'Pa', initialVolume: 'm³' },
  'double-slit-interference': { wavelengthNm: 'nm', slitSeparationMm: 'mm', screenDistanceM: 'm' },
  'photoelectric-threshold': { workFunction: 'eV' },
};
