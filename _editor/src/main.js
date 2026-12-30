import { Editor } from '@tiptap/core'
import { Placeholder } from '@tiptap/extensions'
import { extensions } from './schema.js'
import { toHTML, toMarkdown, fixHeadings, hasUnknown, readPost, writePost } from './markdown.js'
import { token, checkToken, listPosts, commit } from './github.js'
import { drafts } from './store.js'
import { prepare, extract } from './images.js'
import { OWNER, REPO, SITE } from './config.js'

const $ = id => document.getElementById(id)
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n }
const today = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10) }
const pathOf = d => `_posts/${d.date}-${d.slug}.md`
const urlOf = path => { const [, y, s] = path.match(/^_posts\/(\d{4})-\d\d-\d\d-(.+)\.md$/); return `/${y}/${encodeURIComponent(s)}.html` }
const when = t => { const d = new Date(t); return `${d.getMonth() + 1} 月 ${d.getDate()} 日 ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` }

let current = null // 正在写的这一篇
let loading = false, timer, saving = Promise.resolve()

// ---- 编辑器 ----

const editor = new Editor({
  element: $('body'),
  extensions: [...extensions, Placeholder.configure({ placeholder: '从这里开始写…' })],
  injectCSS: false,
  editorProps: {
    attributes: { class: 'prose', 'aria-label': '正文', role: 'textbox', 'aria-multiline': 'true' },
    transformPastedHTML: fixHeadings,
    handlePaste: (_, e) => {
      const files = pictures(e.clipboardData)
      if (!files.length || e.clipboardData.types.includes('text/html')) return false
      addImages(files)
      return true
    },
    handleDrop: (view, e, __, moved) => {
      const files = moved ? [] : pictures(e.dataTransfer)
      if (!files.length) return false
      e.preventDefault()
      addImages(files, view.posAtCoords({ left: e.clientX, top: e.clientY })?.pos)
      return true
    },
  },
  onUpdate: () => changed(),
  onTransaction: () => paintTools(),
})

const pictures = data => [...(data?.files || [])].filter(f => f.type.startsWith('image/'))

async function addImages(files, pos) {
  const post = current
  for (const f of files) {
    try {
      say('正在处理图片…')
      const src = await prepare(f)
      if (current !== post) return
      const node = [{ type: 'image', attrs: { src } }, { type: 'paragraph' }] // 光标落到图片下一行
      const chain = editor.chain().focus()
      if (pos == null) chain.insertContent(node).run()
      else chain.insertContentAt(pos, node).run()
    } catch (e) { say(e.message); return }
  }
}

const c = () => editor.chain().focus()
const TOOLS = [
  ['大标题', () => c().toggleHeading({ level: 2 }).run(), ['heading', { level: 2 }]],
  ['小标题', () => c().toggleHeading({ level: 3 }).run(), ['heading', { level: 3 }]],
  null,
  ['加粗', () => c().toggleBold().run(), ['bold'], '⌘B'],
  ['斜体', () => c().toggleItalic().run(), ['italic'], '⌘I'],
  ['删除线', () => c().toggleStrike().run(), ['strike']],
  ['链接', () => openLink(), ['link'], '⌘K'],
  null,
  ['列表', () => c().toggleBulletList().run(), ['bulletList']],
  ['编号', () => c().toggleOrderedList().run(), ['orderedList']],
  ['引用', () => c().toggleBlockquote().run(), ['blockquote']],
  ['代码', () => (editor.state.selection.empty || editor.isActive('codeBlock') ? c().toggleCodeBlock().run() : c().toggleCode().run()), ['codeBlock']],
  ['图片', () => $('file').click()],
  ['分隔线', () => c().setHorizontalRule().run()],
  null,
  ['撤销', () => c().undo().run(), null, '⌘Z', () => editor.can().undo()],
  ['重做', () => c().redo().run(), null, '⇧⌘Z', () => editor.can().redo()],
]
const mac = /Mac|iPhone|iPad/.test(navigator.platform)
const buttons = TOOLS.map(t => {
  if (!t) { $('tools').append(el('i')); return null }
  const b = el('button', { type: 'button', textContent: t[0] })
  if (t[3]) b.title = mac ? t[3] : t[3].replace('⇧', 'Shift+').replace('⌘', 'Ctrl+')
  b.onmousedown = e => e.preventDefault() // 不抢走正文里的选区
  b.onclick = t[1]
  $('tools').append(b)
  return b
})
function paintTools() {
  TOOLS.forEach((t, i) => {
    if (t?.[2]) buttons[i].setAttribute('aria-pressed', editor.isActive(...t[2]) || (t[0] === '代码' && editor.isActive('code')))
    if (t?.[4]) buttons[i].disabled = !t[4]()
  })
}

function openLink() {
  if (editor.state.selection.empty && !editor.isActive('link')) return say('先选中要加链接的文字')
  $('linkbar').hidden = false
  $('linkurl').value = editor.getAttributes('link').href || ''
  $('unlink').hidden = !editor.isActive('link')
  $('linkurl').focus()
}
const closeLink = () => { $('linkbar').hidden = true; editor.commands.focus() }
$('linkbar').onsubmit = e => {
  e.preventDefault()
  let v = $('linkurl').value.trim()
  if (!v) return closeLink()
  if (/^[^\s@/]+@[^\s@/]+\.\w+$/.test(v)) v = 'mailto:' + v
  else if (!/^(https?:|mailto:|\/|#)/i.test(v)) v = 'https://' + v
  if (!editor.chain().focus().extendMarkRange('link').setLink({ href: v }).run()) return say('这个网址不能用，检查一下')
  $('linkbar').hidden = true
}
$('unlink').onclick = () => { editor.chain().focus().extendMarkRange('link').unsetLink().run(); $('linkbar').hidden = true }
$('linkurl').onkeydown = e => { if (e.key === 'Escape') closeLink() }
$('file').onchange = async e => { const f = [...e.target.files]; e.target.value = ''; await addImages(f) }
addEventListener('keydown', e => {
  if ($('edit').hidden || document.querySelector('dialog[open]') || !(e.metaKey || e.ctrlKey)) return
  if (e.key === 'k') { e.preventDefault(); openLink() }
  if (e.key === 's') { e.preventDefault(); save() }
})

// ---- 标题 ----

const fit = () => { $('title').style.height = 'auto'; $('title').style.height = $('title').scrollHeight + 'px' }
$('title').oninput = () => {
  if (/\n/.test($('title').value)) $('title').value = $('title').value.replace(/\s*\n\s*/g, ' ')
  fit(); changed()
}
$('title').onkeydown = e => {
  if (e.isComposing || e.keyCode === 229) return // 中文输入法正在选字
  if (e.key === 'Enter' || (e.key === 'ArrowDown' && $('title').selectionEnd === $('title').value.length)) { e.preventDefault(); editor.commands.focus('start') }
}
addEventListener('resize', () => { if (!$('edit').hidden) fit() })

// ---- 自动保存 ----

function say(text, link) {
  $('status').textContent = text
  if (link) $('status').append(' ', el('a', { href: link, target: '_blank', textContent: '打开看看' }))
}
const words = () => {
  const t = editor.getText()
  return (t.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/gu) || []).length + (t.match(/[\p{Script=Latin}\d]+(?:['’.-][\p{Script=Latin}\d]+)*/gu) || []).length
}
function changed() {
  if (loading || !current) return
  current.dirty = current.unsaved = true
  $('publish').disabled = false
  clearTimeout(timer)
  timer = setTimeout(save, 500)
}
function save() {
  clearTimeout(timer)
  const d = current
  if (!d?.unsaved) return saving
  delete d.unsaved
  d.title = $('title').value.trim()
  d.doc = editor.getJSON()
  d.savedAt = Date.now()
  if (!d.base && !d.title && editor.isEmpty) saving = drafts.remove(d.id).then(() => say(''))
  else {
    navigator.storage?.persist?.()
    saving = drafts.put(structuredClone(d)).then(() => { if (current === d) say(`已保存，${words()} 字`) }, () => say('保存失败：浏览器空间不足，或正在用无痕窗口。先把正文复制出来。'))
  }
  return saving
}
addEventListener('pagehide', save)
document.addEventListener('visibilitychange', () => document.hidden && save())

// ---- 列表 ----

let posts = null
async function showList() {
  await save()
  current = null
  $('edit').hidden = true
  $('list').hidden = false
  document.title = '写作 - Surtflame'
  scrollTo(0, 0)
  await paintDrafts()
  $('account').textContent = token.get() ? '断开 GitHub' : ''
  if (!token.get()) {
    posts = null
    $('published').replaceChildren(
      el('p', { className: 'hint', textContent: '连接 GitHub 后，可以在这里修改已发布的文章。现在也可以先写，发布时再连接。' }),
      el('button', { className: 'quiet', textContent: '连接 GitHub', style: 'margin:6px 0 0 -10px;color:var(--accent)', onclick: async () => { if (await connect()) showList() } }),
    )
    return
  }
  if (!posts) $('published').replaceChildren(el('p', { className: 'hint', textContent: '正在读取…' }))
  try { posts = await listPosts(); await paintPosts() }
  catch (e) {
    if (e.status === 401) { token.clear(); $('account').textContent = '' }
    $('published').replaceChildren(
      el('p', { className: 'error', textContent: e.message }),
      el('button', { className: 'quiet', textContent: e.status === 401 ? '重新连接' : '再试一次', style: 'margin-left:-10px', onclick: async () => { if (token.get() || (await connect())) showList() } }),
    )
  }
}
const item = (title, note, open, act, run) =>
  el('li', {}, el('button', { className: 'open', onclick: open }, el('b', { textContent: title || '没有标题' }), el('small', { textContent: note })), el('button', { className: 'quiet', textContent: act, onclick: run, ariaLabel: `${act}：${title || '没有标题'}` }))

async function paintDrafts() {
  const all = (await drafts.all()).filter(d => !d.base)
  $('drafts').replaceChildren(...all.map(d => item(d.title, when(d.savedAt), () => openDraft(d), '删除', () =>
    ask({ title: '删除这篇草稿？', text: `“${d.title || '没有标题'}”只存在这台设备上，删除后找不回来。`, ok: '删除', run: async () => { await drafts.remove(d.id); await paintDrafts() } }))))
}
async function paintPosts() {
  const edits = new Map((await drafts.all()).filter(d => d.base).map(d => [d.base.path, d]))
  const rows = posts.map(p => {
    const d = edits.get(p.path)
    const { title } = readPost(p.text)
    return item(d?.title || title, d ? '有修改没发布' : p.path.slice(7, 17), () => (d ? openDraft(d) : openPost(p)), '撤下', () => takeDown(p, d))
  })
  $('published').replaceChildren(rows.length ? el('ul', {}, ...rows) : el('p', { className: 'hint', textContent: '还没有发布过文章。' }))
}
$('account').onclick = () => { token.clear(); posts = null; showList() }

// ---- 打开一篇 ----

function openDraft(d, notice = '') {
  current = d
  loading = true
  $('list').hidden = true
  $('edit').hidden = false
  $('title').value = d.title || ''
  // 换一篇就清空撤销记录，免得撤销到上一篇的内容
  editor.commands.setContent(d.doc || '', { emitUpdate: false })
  resetHistory()
  $('publish').textContent = d.base ? '更新' : '发布'
  $('publish').disabled = Boolean(d.base && !d.dirty)
  $('notice').hidden = !notice
  $('notice').textContent = notice
  $('linkbar').hidden = true
  say(d.savedAt ? `${words()} 字` : '')
  document.title = (d.title || '新文章') + ' - 写作'
  loading = false
  scrollTo(0, 0)
  fit()
  paintTools()
  if (!d.title) $('title').focus()
}
function resetHistory() {
  const { state, view } = editor
  view.updateState(state.constructor.create({ doc: state.doc, plugins: state.plugins, schema: state.schema }))
}
const fromPost = p => {
  const { title, front, body } = readPost(p.text)
  const [, date, slug] = p.path.match(/^_posts\/(\d{4}-\d\d-\d\d)-(.+)\.md$/)
  return { id: p.path, title, date, slug, front, html: toHTML(body), body, base: { path: p.path, sha: p.sha } }
}
function toDoc(html) {
  editor.commands.setContent(html, { emitUpdate: false })
  return editor.getJSON()
}
function openPost(p) {
  current = null
  const d = fromPost(p)
  const warn = hasUnknown(d.body) ? '这篇里有编辑器不认识的写法，从这里更新可能会丢掉那部分格式。' : ''
  openDraft({ id: d.id, title: d.title, date: d.date, slug: d.slug, front: d.front, base: d.base, doc: toDoc(d.html), dirty: false }, warn)
}
$('new').onclick = () => openDraft({ id: crypto.randomUUID(), title: '', doc: null })
$('back').onclick = showList

// ---- 对话框 ----

function ask({ title, text = '', ok, fields = false, run }) {
  const box = $('confirm'), err = box.querySelector('.error'), btn = $('confirm-ok')
  $('confirm-h').textContent = title
  $('confirm-text').textContent = text
  $('confirm-text').hidden = !text
  $('fields').hidden = !fields
  err.textContent = ''
  btn.textContent = ok
  btn.disabled = false
  const go = async () => {
    btn.disabled = true
    btn.textContent = '请稍等…'
    err.textContent = ''
    try { await run(); box.close() }
    catch (e) { err.textContent = e.message; btn.disabled = false; btn.textContent = ok }
  }
  btn.onclick = go
  box.querySelector('form').onsubmit = e => { if (e.submitter?.value !== 'cancel') { e.preventDefault(); if (!btn.disabled) go() } }
  box.oncancel = e => { if (btn.disabled) e.preventDefault() }
  box.showModal()
  if (!fields) btn.focus()
}

function connect() {
  const box = $('connect'), err = box.querySelector('.error'), btn = $('key-ok')
  $('mint').href = 'https://github.com/settings/personal-access-tokens/new?' + new URLSearchParams({ name: 'Blog editor', description: `Write posts to ${REPO}`, target_name: OWNER, expires_in: '365', contents: 'write' })
  $('key').value = ''
  err.textContent = ''
  btn.disabled = false
  box.returnValue = ''
  box.showModal()
  return new Promise(done => {
    const go = async () => {
      const v = $('key').value.trim()
      if (!v) return void (err.textContent = '先把钥匙贴进来。')
      btn.disabled = true
      err.textContent = ''
      try { await checkToken(v); token.set(v); box.close('ok') }
      catch (e) { err.textContent = e.status === 401 ? '这串字符不对，重新复制一次。' : e.message }
      btn.disabled = false
    }
    btn.onclick = go
    box.querySelector('form').onsubmit = e => { if (e.submitter?.value !== 'cancel') { e.preventDefault(); go() } }
    box.onclose = () => { $('key').value = ''; done(box.returnValue === 'ok') }
  })
}

// ---- 发布 ----

const slugify = t => t.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60).replace(/-+$/, '')
const freeSlug = d => {
  // 标题以英文为主就用标题，否则用日期
  const t = slugify(d.title)
  const base = t.length >= 3 && !/\p{Script=Han}/u.test(d.title) ? t : d.date.slice(5).replace('-', '')
  const used = new Set((posts || []).map(p => urlOf(p.path)))
  let s = base
  for (let n = 2; used.has(`/${d.date.slice(0, 4)}/${s}.html`); n++) s = `${base}-${n}`
  return s
}

$('publish').onclick = async () => {
  await save()
  const d = current
  if (!$('title').value.trim()) { say('先写个标题'); return $('title').focus() }
  if (editor.isEmpty) { say('正文还是空的'); return editor.commands.focus() }
  if (!token.get() && !(await connect())) return
  if (d.base) return ask({ title: '更新这篇文章？', text: '网站上的内容会换成现在的版本，日期和网址不变。', ok: '更新', run: () => publish(d) })
  try { posts = await listPosts() }
  catch (e) { if (e.status === 401) token.clear(); return say(e.message) }
  $('date').value = d.date = today()
  $('slug').value = freeSlug(d)
  const prefix = () => ($('prefix').textContent = `${SITE.slice(8)}/${($('date').value || today()).slice(0, 4)}/`)
  $('date').oninput = prefix
  prefix()
  ask({ title: '发布这篇文章？', ok: '发布', fields: true, run: () => publish(d) })
}

async function publish(d, force) {
  if (!d.base) {
    d.date = $('date').value
    d.slug = slugify($('slug').value)
    if (!/^\d{4}-\d\d-\d\d$/.test(d.date)) throw new Error('选一个日期。')
    if (!d.slug) throw new Error('网址里至少要有一个英文字母或数字。')
    if ((posts || []).some(p => urlOf(p.path) === urlOf(pathOf(d)))) throw new Error('这个网址已经有文章了，换一个。')
  }
  const path = d.base?.path || pathOf(d)
  const { doc, files } = await extract(editor.getJSON(), d.date.slice(0, 4))
  const body = toMarkdown(editor.schema.nodeFromJSON(doc))
  const text = writePost({ title: d.title, front: d.front, body, updated: d.base && today() !== d.date ? today() : null })
  let made
  try {
    made = await commit(`${d.base ? '更新' : '发布'}：${d.title}`, [...files, { path, text }], force ? null : { path, sha: d.base?.sha ?? null })
  } catch (e) {
    if (e.status === 401) token.clear()
    if (e.status !== 'conflict') throw e
    if (!d.base) throw new Error('这个网址已经有文章了，换一个。')
    $('confirm-ok').onclick = null
    setTimeout(() => ask({ title: '网站上的版本改过了', text: '可能你在别的设备上改过这篇。继续的话，会用现在这份覆盖它。', ok: '覆盖', run: () => publish(d, true) }))
    return
  }
  const old = d.id
  Object.assign(d, { id: path, base: { path, sha: made[path] }, front: readPost(text).front, doc, dirty: false })
  delete d.unsaved
  loading = true
  editor.commands.setContent(doc, { emitUpdate: false })
  loading = false
  await drafts.remove(old)
  await drafts.remove(path)
  posts = null
  $('publish').textContent = '更新'
  $('publish').disabled = true
  $('notice').hidden = true
  say('已发布，一两分钟后能看到。', urlOf(path))
}

function takeDown(p, d) {
  ask({
    title: '撤下这篇文章？',
    text: '它会从网站上消失，变回这台设备上的草稿，之后可以重新发布。原文和图片仍然留在公开仓库的记录里。',
    ok: '撤下',
    run: async () => {
      const src = fromPost(p)
      const draft = { id: crypto.randomUUID(), title: d?.title || src.title, doc: d?.doc || toDoc(src.html), front: src.front.filter(l => !/^updated:/.test(l)), savedAt: Date.now(), dirty: true }
      await drafts.put(draft) // 先留底，再删线上的
      try { await commit(`撤下：${src.title}`, [{ path: p.path, remove: true }], { path: p.path, sha: p.sha }) }
      catch (e) { await drafts.remove(draft.id); throw e.status === 'conflict' ? new Error('网站上的版本刚刚变过，刷新页面再试。') : e }
      if (d) await drafts.remove(d.id)
      posts = posts.filter(x => x !== p)
      await paintDrafts()
      await paintPosts()
    },
  })
}

showList()
