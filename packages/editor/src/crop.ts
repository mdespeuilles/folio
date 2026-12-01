/** Visible part of an image, as fractions of the original. `ratio` is the width / height of that part, so the frame is known before the file loads. */
export interface Crop { x: number, y: number, width: number, height: number, ratio: number }
export type CropRect = Omit<Crop, 'ratio'>
export const CROP_HANDLES = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'] as const
export type CropHandle = (typeof CROP_HANDLES)[number]

export const FULL_RECT: CropRect = { x: 0, y: 0, width: 1, height: 1 }
export const MIN_IMAGE_WIDTH = 80
const MIN_SIDE = 0.05
const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max)
const round = (value: number) => Math.round(value * 10000) / 10000

/** Stored as `x,y,width,height,ratio`: a plain string, so that Yjs compares it by value. */
export const formatCrop = ({ x, y, width, height, ratio }: Crop): string => [x, y, width, height, ratio].map(round).join(',')

export function parseCrop(value: unknown): Crop | null {
  if (typeof value !== 'string') return null
  const parts = value.split(',').map(Number)
  if (parts.length !== 5 || !parts.every(Number.isFinite)) return null
  const [x, y, width, height, ratio] = parts as [number, number, number, number, number]
  const inside = x >= 0 && y >= 0 && width > 0 && height > 0 && x + width <= 1.001 && y + height <= 1.001
  return inside && ratio > 0 ? { x, y, width, height, ratio } : null
}

export function parseImageWidth(value: unknown): number | null {
  const width = Math.round(Number(value))
  return value !== null && value !== '' && Number.isFinite(width) && width >= MIN_IMAGE_WIDTH && width <= 10000 ? width : null
}

export const isFullRect = (rect: CropRect) => rect.width > 0.999 && rect.height > 0.999

export const moveCrop = (rect: CropRect, dx: number, dy: number): CropRect => ({
  ...rect, x: clamp(rect.x + dx, 0, 1 - rect.width), y: clamp(rect.y + dy, 0, 1 - rect.height),
})

export function resizeCrop(rect: CropRect, handle: CropHandle, dx: number, dy: number): CropRect {
  let left = rect.x
  let top = rect.y
  let right = rect.x + rect.width
  let bottom = rect.y + rect.height
  if (handle.includes('w')) left = clamp(left + dx, 0, right - MIN_SIDE)
  if (handle.includes('e')) right = clamp(right + dx, left + MIN_SIDE, 1)
  if (handle.includes('n')) top = clamp(top + dy, 0, bottom - MIN_SIDE)
  if (handle.includes('s')) bottom = clamp(bottom + dy, top + MIN_SIDE, 1)
  return { x: left, y: top, width: right - left, height: bottom - top }
}
