import MarkdownIt from 'markdown-it'
import cjk from 'markdown-it-cjk-friendly'
import { MarkdownSerializer } from 'prosemirror-markdown'

const md = new MarkdownIt({ html: true }).use(cjk)

// 页面标题是一级标题，正文最多从二级开始。
export const fixHeadings = html =>
  html.replace(/<(\/?)h1\b/gi, '<$1h2').replace(/<(\/?)h[56]\b/gi, '<$1h4')

const RAW_OPEN = '{% raw %}\n', RAW_CLOSE = '\n{% endraw %}'
const unwrap = src => {
  const t = src.trimEnd()
  return t.startsWith(RAW_OPEN) && t.endsWith(RAW_CLOSE) ? t.slice(RAW_OPEN.length, -RAW_CLOSE.length) + '\n' : src
}

export const toHTML = src =>
  fixHeadings(md.render(unwrap(src)))
    .replace(/\n<\/code><\/pre>/g, '</code></pre>')
    .replace(/<p>(<img [^>]*>)<\/p>/g, '$1')

// 编辑器认不出的写法，打开旧文章时提醒一声。
export const hasUnknown = src => {
  const inner = unwrap(src)
  const text = inner.replace(/^(`{3,})[\s\S]*?^\1/gm, '').replace(/(?<!`)(`+)(?!`)[^\n]*?(?<!`)\1(?!`)/g, '')
  return (
    /(^|[^\\])<(?!\/?(br|strong|em|del)\b)[a-z!/]/i.test(text) ||
    /(^|[^\\])\{:/.test(text) ||
    /^\[\^/m.test(text) ||
    (inner === src && /\{[{%]/.test(src))
  )
}

// ---- 行内文字 → Markdown ----
// 不用现成的规则：它们按英文分词，会在中文标点旁边多加空格。

const PAIRS = { bold: ['**', 'strong'], italic: ['*', 'em'], strike: ['~~', 'del'] }

const escapeText = t =>
  t
    .replace(/\u00a0/g, ' ')
    .replace(/[`*\\~[\]_|<]/g, (m, i) => (m === '_' && /\w/.test(t[i - 1] || '') && /\w/.test(t[i + 1] || '') ? m : '\\' + m))
    .replace(/\$(?=\$)|\{(?=:)/g, '\\$&')
    .replace(/&(?=#?\w+;)/g, '&amp;')

// 行首的这些字符会被当成标题、列表、引用等。
const escapeLine = line =>
  line
    .replace(/^[ \t]+|[ \t]+$/g, '')
    .replace(/^(?:[-+>]|#{1,6}(?=[ \t]|$)|:(?=[ \t])|=+$)/, '\\$&')
    .replace(/^(\d+)([.)])(?=[ \t]|$)/, '$1\\$2')
    .replace(/^\^$/, '&#94;')
    .replace(/^\u3000+/, m => '&#12288;'.repeat(m.length))

const url = u => u.replace(/\s/g, '%20').replace(/\(/g, '%28').replace(/\)/g, '%29')

const codeSpan = t => {
  const n = (t.match(/`+/g) || []).reduce((m, r) => Math.max(m, r.length), 0)
  return n ? '`'.repeat(n + 1) + ' ' + t + ' ' + '`'.repeat(n + 1) : '`' + t + '`'
}

function pieces(node) {
  let list = []
  node.forEach(c => {
    if (c.type.name === 'hardBreak') return void list.push({ br: true, marks: {} })
    if (!c.isText) return
    const marks = {}
    let code = false
    for (const m of c.marks) {
      if (m.type.name === 'code') code = true
      else if (m.type.name === 'link') marks.link = m.attrs.href
      else if (PAIRS[m.type.name]) marks[m.type.name] = true
    }
    list.push({ text: c.text, marks, code })
  })
  // 换行前后都有的格式，换行时不中断
  list.forEach((p, i) => {
    if (!p.br || !list[i - 1] || !list[i + 1]) return
    for (const k in list[i - 1].marks) if (list[i + 1].marks[k] === list[i - 1].marks[k]) p.marks[k] = list[i - 1].marks[k]
  })
  // 「**粗 **」这种格式边上的空格要挪到外面，否则不生效
  for (const k of Object.keys(PAIRS)) {
    const out = []
    list.forEach((p, i) => {
      if (!p.marks[k] || p.code || p.br) return void out.push(p)
      const first = !list[i - 1]?.marks[k], last = !list[i + 1]?.marks[k]
      const [, pre, mid, post] = p.text.match(/^(\s*)([\s\S]*?)(\s*)$/)
      const bare = { ...p.marks }
      delete bare[k]
      if (first && pre) out.push({ text: pre, marks: bare })
      const text = (first ? '' : pre) + mid + (last ? '' : post)
      if (text) out.push({ ...p, text })
      if (last && post) out.push({ text: post, marks: bare })
    })
    list = out
  }
  return list
}

export function inline(node, br = '  \n') {
  const list = pieces(node)
  const reach = (i, k) => {
    let j = i
    while (list[j + 1] && list[j + 1].marks[k] === list[i].marks[k]) j++
    return j
  }
  let out = '', closed = false
  const stack = []
  const close = () => {
    const m = stack.pop()
    if (m.k === 'link') { out += `](${url(m.v)})`; closed = false }
    else { out += m.html ? `</${PAIRS[m.k][1]}>` : PAIRS[m.k][0]; closed = !m.html }
  }
  list.forEach((p, i) => {
    closed = false
    while (stack.some(m => p.marks[m.k] !== m.v)) close()
    const open = Object.keys(p.marks).filter(k => !stack.some(m => m.k === k)).sort((a, b) => reach(i, b) - reach(i, a))
    for (const k of open) {
      const v = p.marks[k]
      if (k === 'link') {
        out = out.replace(/(^|[^\\])!$/, '$1\\!') + '['
        stack.push({ k, v })
      } else {
        const html = closed // 紧挨着上一个收尾的星号，再写星号就分不清了
        out += html ? `<${PAIRS[k][1]}>` : PAIRS[k][0]
        stack.push({ k, v, html })
      }
    }
    if (p.br) out += i === list.length - 1 ? '' : br
    else out += p.code ? codeSpan(p.text) : escapeText(p.text)
  })
  while (stack.length) close()
  if (!br.includes('\n')) return out.trim()
  return out.split('\n').map((l, i, all) => escapeLine(l) + (i < all.length - 1 ? '  ' : '')).join('\n')
}

const cell = node => {
  const parts = []
  node.descendants(n => {
    if (!n.isTextblock) return true
    parts.push(inline(n, '<br>'))
    return false
  })
  return parts.filter(Boolean).join('<br>')
}

const serializer = new MarkdownSerializer(
  {
    paragraph(state, node) { state.text(inline(node), false); state.closeBlock(node) },
    heading(state, node) {
      state.write('#'.repeat(node.attrs.level) + ' ' + inline(node, ' '))
      state.closeBlock(node)
    },
    blockquote(state, node) { state.wrapBlock('> ', null, node, () => state.renderContent(node)) },
    codeBlock(state, node) {
      const n = (node.textContent.match(/`{3,}/g) || []).reduce((m, r) => Math.max(m, r.length + 1), 3)
      state.write('`'.repeat(n) + (node.attrs.language || '') + '\n')
      state.text(node.textContent, false)
      state.write('\n')
      state.write('`'.repeat(n))
      state.closeBlock(node)
    },
    horizontalRule(state, node) { state.write('---'); state.closeBlock(node) },
    bulletList(state, node) { state.renderList(node, '  ', () => '- ') },
    orderedList(state, node) {
      const width = String(node.childCount).length + 2
      state.renderList(node, ' '.repeat(width), i => (i + 1 + '.').padEnd(width))
    },
    listItem(state, node) { state.renderContent(node) },
    image(state, node) {
      state.write(`![${escapeText(node.attrs.alt || '')}](${url(node.attrs.src)})`)
      state.closeBlock(node)
    },
    table(state, node) {
      node.forEach((row, _, i) => {
        const cells = []
        row.forEach(c => void cells.push(cell(c)))
        state.write('| ' + cells.join(' | ') + ' |')
        state.ensureNewLine()
        if (i === 0) {
          state.write('|' + ' --- |'.repeat(cells.length))
          state.ensureNewLine()
        }
      })
      state.closeBlock(node)
    },
  },
  {},
)

export const toMarkdown = doc => {
  const out = serializer.serialize(doc, { tightLists: true }).replace(/^\n+|\n+$/g, '')
  // Jekyll 会把 {{ }} 和 {% %} 当成模板代码，用到时整篇包起来。
  return (/\{\{|\{%/.test(out) ? RAW_OPEN + out + RAW_CLOSE : out) + '\n'
}

// ---- 文件头 ----

const unquote = v => {
  v = v.trim()
  if (v.startsWith('"')) { try { return JSON.parse(v) } catch { return v.slice(1, -1) } }
  if (v.startsWith("'")) return v.slice(1, -1).replace(/''/g, "'")
  return v
}

export function readPost(text) {
  const m = text.replace(/\r\n/g, '\n').match(/^---\n([\s\S]*?)\n?---\n?([\s\S]*)$/)
  if (!m) return { title: '', front: [], body: text }
  const front = m[1].split('\n').filter(Boolean)
  const line = front.find(l => l.startsWith('title:'))
  return { title: line ? unquote(line.slice(6)) : '', front, body: m[2].replace(/^\n+/, '') }
}

export function writePost({ title, front = [], body, updated }) {
  const lines = front.filter(l => !/^title:/.test(l) && !(updated && /^updated:/.test(l)))
  lines.unshift('title: ' + JSON.stringify(title))
  if (updated) lines.push('updated: ' + updated)
  return `---\n${lines.join('\n')}\n---\n\n${body}`
}
