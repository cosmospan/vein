export const maxDimension = 4096

export function checkDimensions(width, height) {
  if (
    !Number.isInteger(width) ||
    width < 1 ||
    width > maxDimension ||
    !Number.isInteger(height) ||
    height < 1 ||
    height > maxDimension
  )
    throw Error('bad viewport: width and height must be integers from 1 to ' + maxDimension)
}

// Standalone viewport requests need no action schema. Copy the validated
// dimensions before any asynchronous read so the caller can reuse its object.
export function parseViewport(view) {
  if (!view || typeof view !== 'object' || Array.isArray(view))
    throw Error('bad viewport: expected an object with width and height')
  for (const key in view)
    if (key !== 'width' && key !== 'height') throw Error('bad viewport: unexpected property ' + key)
  const { width, height } = view
  checkDimensions(width, height)
  return { width, height }
}
