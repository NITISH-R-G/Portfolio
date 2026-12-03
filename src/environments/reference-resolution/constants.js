/**
 * The vocabulary shared by the generator, the ground truth and the policies.
 *
 * @module environments/reference-resolution/constants
 */

export const SHAPES = Object.freeze(['rect', 'circle'])
export const COLOURS = Object.freeze({ red: '#c0392b', green: '#27ae60', grey: '#8e8e8e' })
/** The colour an instruction asks for. Never used by the generator, so an edit is always visible. */
export const TARGET_COLOURS = Object.freeze({ blue: '#2c6fa8', gold: '#d4a017' })

export const ORDINALS = ['largest', 'second largest', 'third largest']
export const RELATIONS = Object.freeze({
  'right of': { by: 'x', greater: true },
  'left of': { by: 'x', greater: false },
  below: { by: 'y', greater: true },
  above: { by: 'y', greater: false },
})
export const EXTREMES = Object.freeze({
  leftmost: { by: 'x', greater: false },
  rightmost: { by: 'x', greater: true },
  topmost: { by: 'y', greater: false },
  bottommost: { by: 'y', greater: true },
  largest: { by: 'area', greater: true },
  smallest: { by: 'area', greater: false },
})
