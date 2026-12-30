// 用法：JEKYLL_BUILD=/path/to/build.sh npm test
// 编辑器里的内容 → Markdown → 网站实际的转换器 → 再读回来，三者必须一致。
import { parseHTML } from 'linkedom'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
const { window, document } = parseHTML('<!doctype html><html><body></body></html>')
Object.assign(globalThis, { window, document })
const { getSchema } = await import('@tiptap/core')
const { DOMParser } = await import('@tiptap/pm/model')
const { extensions } = await import('./src/schema.js')
const { toHTML, toMarkdown, readPost, writePost, hasUnknown } = await import('./src/markdown.js')
const schema = getSchema(extensions)
const parse = html => {
  const el = document.createElement('div')
  el.innerHTML = html
  return DOMParser.fromSchema(schema).parse(el)
}
const cases = {
  加粗挨着中文标点: '<p>他说<strong>“你好。”</strong>然后走了，<strong>注意：</strong>别忘了</p>',
  斜体挨着中文: '<p>这是<em>重点</em>内容，<strong><em>又粗又斜</em></strong>的字</p>',
  删除线: '<p>原价<s>100元</s>现在50元</p>',
  竖线: '<p>a | b | c，还有 A|B</p>',
  尖括号: '<p>如果 a &lt;b&gt; c，1 &lt; 2 &gt; 0，写 &lt;div&gt;</p>',
  实体: '<p>写成 &amp;lt; 和 &amp;amp; 还有 R&amp;D &amp;copy;</p>',
  星号下划线: '<p>5*3*2 和 _私有_ snake_case_name 和 ~~波浪~~ 和 `反引号`</p>',
  美元: '<p>价格 $5 和 $$x^2$$ 和 $$$</p>',
  引号破折号: '<p>他说"你好"，it\'s... 1990--2000 --- 完 &lt;&lt;书&gt;&gt;</p>',
  大括号: '<p>模板 {{ page.title }} 和 {% if %} 和 {: .class} 和 {::nomarkdown}</p>',
  反斜杠: '<p>C:\\Users\\name 和 \\* 和 \\\\server</p>',
  像标题: '<p># 不是标题</p><p>#话题 也不是</p><p>## 也不是</p>',
  像列表: '<p>- 不是列表</p><p>1. 不是编号</p><p>+ 加号</p><p>2026. 年份</p><p>* 星</p>',
  像引用: '<p>&gt; 不是引用</p><p>---</p><p>===</p><p>: 冒号</p><p>^</p>',
  感叹号加链接: '<p>看这里!<a href="https://a.com/x_y_z?a=1&amp;b=2">链接_名</a>!</p>',
  链接括号: '<p><a href="https://zh.wikipedia.org/wiki/A_%28B%29">维基</a>和[方括号](不是链接)</p>',
  加粗链接: '<p><strong>粗<a href="https://a.com">链接</a>粗</strong></p>',
  行内代码: '<p>用 <code>a|b</code> 和 <code>x`y</code> 和 <code>&lt;b&gt;*</code></p>',
  换行: '<p>第一行<br>第二行<br>- 第三行<br>1. 第四行<br># 第五行</p>',
  列表: '<ul><li><p>一</p></li><li><p>二</p><ul><li><p>二点一</p><ol><li><p>深</p></li></ol></li></ul></li><li><p>三</p></li></ul>',
  编号: '<ol>' + Array.from({ length: 11 }, (_, i) => `<li><p>第${i + 1}</p>${i === 9 ? '<ul><li><p>子</p></li></ul>' : ''}</li>`).join('') + '</ol>',
  编号短: '<ol><li><p>五</p></li><li><p>六</p></li></ol>',
  列表里两段: '<ul><li><p>一</p><p>又一段</p></li><li><p>二</p></li></ul>',
  引用: '<blockquote><p>第一段</p><p>第二段</p><ul><li><p>列</p></li></ul></blockquote><p>后面</p>',
  代码块: '<pre><code class="language-js">const a = `x`\n\n  &lt;b&gt; {{ y }}\n```\n内\n```</code></pre><p>后面</p>',
  标题: '<h2>二级 #1 *星*</h2><p>x</p><h3>三级 | 竖</h3><h4>四级</h4>',
  分隔线: '<p>前</p><hr><p>后</p>',
  图片: '<p>前</p><img src="/images/2026/a_b.jpg" alt="说明 [x]"><p>后</p>',
  表格: '<table><tbody><tr><th><p>名|字</p></th><th><p>值</p></th></tr><tr><td><p><strong>甲</strong></p></td><td><p>1</p></td></tr><tr><td><p></p></td><td><p>2</p></td></tr></tbody></table><p>后</p>',
  全角缩进: '<p>　　缩进两格的段落</p>',
  网址: '<p>见 https://a.com/b_c_d*e 完</p>',
  脚注样: '<p>[^1] 和 [^1]: 说明 和 *[HTML]: x</p>',
  格式交叠: '<p><strong>粗</strong><strong><em>粗斜</em></strong><em>斜</em>尾，<em>斜</em><strong><em>都</em></strong></p>',
  加粗换行: '<p><strong>一<br>二</strong>三</p>',
  半括号编号: '<p>1) 一</p><p>2、二</p>',
  表格换行: '<table><tbody><tr><th><p>甲</p></th></tr><tr><td><p>一<br>二</p></td></tr></tbody></table>',
  缩进空格: '<p>a    b</p><p>尾巴空格 </p>',
}
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'editor-test-'))
fs.mkdirSync(dir + '/_posts'); fs.mkdirSync(dir + '/_layouts')
fs.copyFileSync('../_config.yml', dir + '/_config.yml')
fs.writeFileSync(dir + '/_layouts/post.html', '<main>{{ content }}</main>')
const names = Object.keys(cases)
names.forEach((n, i) => fs.writeFileSync(`${dir}/_posts/2026-01-01-c${i}.md`, writePost({ title: `${n}: "引号" #1 \\`, body: toMarkdown(parse(cases[n])) })))
execFileSync(process.env.JEKYLL_BUILD, [dir, dir + '/_out'], { stdio: 'inherit' })
// 渲染后看不出差别的首尾、连续空格不计较
const norm = d => JSON.stringify(d.toJSON()).replace(/"language":[^}]*/g, '').replace(/ +/g, ' ').replace(/ "/g, '"').replace(/,"type":"paragraph"/g, '')
let bad = 0
names.forEach((n, i) => {
  const doc = parse(cases[n]); const src = toMarkdown(doc)
  const live = fs.readFileSync(`${dir}/_out/2026/c${i}.html`, 'utf8').replace(/^<main>|<\/main>\s*$/g, '').replace(/\n<\/code><\/pre>/g, '</code></pre>').replace(/<p>(<img [^>]*>)<\/p>/g, '$1').replace(/<td>[\s\u00a0]<\/td>/g, '<td></td>')
  const a = norm(doc), b = norm(parse(toHTML(src))), c = norm(parse(live))
  const title = readPost(writePost({ title: `${n}: "引号" #1 \\`, body: src })).title === `${n}: "引号" #1 \\`
  const notes = [a !== b && '编辑器读回不一致', a !== c && '网站显示不一致', !title && '标题', hasUnknown(src) && '误报未知格式'].filter(Boolean)
  if (notes.length) { bad++; console.log(`✗ ${n}：${notes.join('、')}\n  md:   ${JSON.stringify(src)}${a !== b ? '\n  edit: ' + b : ''}${a !== c ? '\n  live: ' + live.trim() : ''}`) }
})
fs.rmSync(dir, { recursive: true })
console.log(`${names.length - bad}/${names.length} 通过`)
process.exitCode = bad ? 1 : 0
