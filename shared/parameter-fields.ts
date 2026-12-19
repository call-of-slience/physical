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
  'uniform-linear': { initialVelocity: 'm/s', duration: 's' },
  'uniform-electric-field': { charge: 'C', mass: 'kg', electricFieldY: 'N/C', speed: 'm/s', duration: 's' },
  'spring-oscillator': { springConstant: 'N/m', mass: 'kg', amplitude: 'm' },
  'inclined-plane': { angle: 'deg', gravity: 'm/s²', duration: 's' },
  'uniform-circular-motion': { radius: 'm', angularVelocity: 'rad/s', mass: 'kg' },
  'collision-elastic': { m1: 'kg', m2: 'kg', v1: 'm/s', v2: 'm/s' },
  'force-composition': { f1: 'N', f2: 'N', angleDeg: 'deg' },
  'em-combined-field': { charge: 'C', mass: 'kg', electricFieldY: 'N/C', magneticFieldZ: 'T', speed: 'm/s', duration: 's' },
};
