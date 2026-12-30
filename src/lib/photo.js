const LIMIT = 100 * 1024

/** Shrinks a photo in the browser, so it can travel with the link. Gives a data: address. */
export default async function shrinkPhoto(file) {
  const src = URL.createObjectURL(file)
  try {
    const img = await new Promise((resolve, reject) => {
      const i = new Image()
      i.onload = () => resolve(i)
      i.onerror = reject
      i.src = src
    })
    for (const [side, quality] of [[1000, 0.8], [800, 0.7], [640, 0.6], [480, 0.5], [320, 0.5]]) {
      const scale = Math.min(1, side / Math.max(img.naturalWidth, img.naturalHeight))
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(img.naturalWidth * scale))
      canvas.height = Math.max(1, Math.round(img.naturalHeight * scale))
      const c = canvas.getContext('2d')
      let url = ''
      for (const type of ['image/webp', 'image/jpeg']) {
        c.clearRect(0, 0, canvas.width, canvas.height)
        if (type === 'image/jpeg') {
          c.fillStyle = '#fff'
          c.fillRect(0, 0, canvas.width, canvas.height)
        }
        c.drawImage(img, 0, 0, canvas.width, canvas.height)
        url = canvas.toDataURL(type, quality)
        // A browser that cannot write WebP answers with a PNG.
        if (url.startsWith(`data:${type}`)) break
      }
      if ((url.length * 3) / 4 < LIMIT) return url
    }
  } finally {
    URL.revokeObjectURL(src)
  }
  throw new Error('too big')
}
