# 写文章

在 `_posts` 里新建一个 Markdown 文件，文件名是日期加英文短名，例如 `2027-01-01-hello.md`：

    ---
    title: 标题
    ---

    正文。

推到 GitHub，一两分钟后就会出现在网站上，网址是 `/2027/hello.html`。

没写完的放在 `_drafts`，不会生成网页。如果仓库是公开的，别人仍然能在仓库里看到草稿。

名字、介绍和邮箱都在 `_config.yml` 里改。

# 搬家

文章都是 `_posts` 里的普通 Markdown，整个文件夹拷走就行。换域名时改 `_config.yml` 里的 `url`。
