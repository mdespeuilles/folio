// See package.json. transformers.js only needs sharp to exist when it loads; Folio never asks it for an image.
export default function sharp() {
  throw new Error('Image processing is not available in Folio')
}
