# Surtflame

https://surtflame.github.io

写文章：打开 https://surtflame.github.io/write/ 。草稿只存在自己的浏览器里，发布后变成 `_posts` 里的 Markdown 文件，图片在 `images`。

也可以直接在 `_posts` 里新建 `2027-01-01-hello.md` 这样的文件：

    ---
    title: 标题
    ---

    正文。

名字、介绍和邮箱在 `_config.yml` 里改。

搬家：文章都是普通 Markdown，带走 `_posts` 和 `images` 就行。换域名时改 `_config.yml` 里的 `url`，以及 `_editor/src/config.js` 里的 `SITE`。

改写作页面：源码在 `_editor`，改完运行 `npm ci --ignore-scripts && npm run build`，会生成 `write/editor.js`。
