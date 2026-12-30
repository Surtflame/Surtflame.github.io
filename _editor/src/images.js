const MAX = 1600
const read = blob => new Promise((ok, no) => {
  const r = new FileReader()
  r.onload = () => ok(r.result)
  r.onerror = () => no(r.error)
  r.readAsDataURL(blob)
})
const encode = (canvas, type, q) => new Promise(ok => canvas.toBlob(ok, type, q))

/** 缩小并重新编码。重新编码会去掉照片里的拍摄地点、设备等信息。 */
export async function prepare(file) {
  if (file.type === 'image/gif') {
    if (file.size > 5e6) throw new Error('这张动图超过 5 MB，太大了。')
    return read(file)
  }
  let bmp
  try { bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }) }
  catch { throw new Error('这张图打不开，换成 JPG 或 PNG 再试。') }
  const k = Math.min(1, MAX / Math.max(bmp.width, bmp.height))
  const c = document.createElement('canvas')
  c.width = Math.round(bmp.width * k)
  c.height = Math.round(bmp.height * k)
  const g = c.getContext('2d')
  g.drawImage(bmp, 0, 0, c.width, c.height)
  if (file.type !== 'image/jpeg') {
    const png = await encode(c, 'image/png')
    if (png && png.size < 6e5) return read(png)
  }
  g.globalCompositeOperation = 'destination-over'
  g.fillStyle = '#fff'
  g.fillRect(0, 0, c.width, c.height)
  return read(await encode(c, 'image/jpeg', 0.86))
}

/** 把正文里还没上传的图片换成网站地址，返回新正文和要上传的文件。 */
export async function extract(doc, year) {
  const files = new Map()
  const walk = async n => {
    if (n.type === 'image' && n.attrs?.src?.startsWith('data:')) {
      const [, ext, base64] = n.attrs.src.match(/^data:image\/(\w+);base64,(.*)$/s) || []
      if (!base64) throw new Error('有一张图片的格式不支持，删掉后重新插入。')
      const bytes = Uint8Array.from(atob(base64), ch => ch.charCodeAt(0))
      const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].slice(0, 6).map(b => b.toString(16).padStart(2, '0')).join('')
      const path = `images/${year}/${hash}.${ext === 'jpeg' ? 'jpg' : ext}`
      files.set(path, { path, base64 })
      return { ...n, attrs: { ...n.attrs, src: '/' + path } }
    }
    if (!n.content) return n
    const content = []
    for (const c of n.content) content.push(await walk(c))
    return { ...n, content }
  }
  return { doc: await walk(doc), files: [...files.values()] }
}
