import StarterKit from '@tiptap/starter-kit'
import { OrderedList } from '@tiptap/extension-list'
import { wrappingInputRule } from '@tiptap/core'
import Image from '@tiptap/extension-image'
import { TableKit } from '@tiptap/extension-table'
import { RAW } from './config.js'

// 刚发布的图片要等网站生成完才有，编辑时先从仓库里读。
const shown = src => (src?.startsWith('/images/') ? RAW + src : src)

const Picture = Image.extend({
  addNodeView() {
    return ({ node }) => {
      const dom = document.createElement('img')
      dom.src = shown(node.attrs.src)
      dom.alt = node.attrs.alt || ''
      return { dom }
    }
  },
})

// 网站上的编号一律从 1 开始，编辑器里也这样，免得看到的和发布的不同。
const Numbered = OrderedList.extend({
  addAttributes() { return { start: { default: 1, parseHTML: () => 1, renderHTML: () => ({}) } } },
  addInputRules() { return [wrappingInputRule({ find: /^1[.、]\s$/, type: this.type })] },
})

export const extensions = [
  StarterKit.configure({
    heading: { levels: [2, 3, 4] },
    underline: false,
    orderedList: false,
    link: { openOnClick: false, autolink: true, defaultProtocol: 'https' },
  }),
  Numbered,
  Picture.configure({ allowBase64: true }),
  TableKit.configure({ table: { resizable: false } }),
]
