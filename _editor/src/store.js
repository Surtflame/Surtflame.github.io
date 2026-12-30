// 草稿存在这台设备的浏览器里（IndexedDB），不上传。
const open = new Promise((ok, no) => {
  const r = indexedDB.open('surtflame-write', 1)
  r.onupgradeneeded = () => r.result.createObjectStore('drafts', { keyPath: 'id' })
  r.onsuccess = () => ok(r.result)
  r.onerror = () => no(r.error)
})
const run = async (mode, fn) => {
  const db = await open
  return new Promise((ok, no) => {
    const tx = db.transaction('drafts', mode)
    const req = fn(tx.objectStore('drafts'))
    tx.oncomplete = () => ok(req.result)
    tx.onerror = tx.onabort = () => no(tx.error)
  })
}
export const drafts = {
  all: () => run('readonly', s => s.getAll()).then(a => a.sort((x, y) => y.savedAt - x.savedAt)),
  get: id => run('readonly', s => s.get(id)),
  put: d => run('readwrite', s => s.put(d)),
  remove: id => run('readwrite', s => s.delete(id)),
}
