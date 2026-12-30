import { OWNER, REPO, BRANCH, AUTHOR } from './config.js'

const KEY = 'surtflame-token'
export const token = {
  get: () => localStorage.getItem(KEY),
  set: v => localStorage.setItem(KEY, v),
  clear: () => localStorage.removeItem(KEY),
}

export class ApiError extends Error {
  constructor(status, message) { super(message); this.status = status }
}

async function call(method, path, body, key = token.get()) {
  let res
  try {
    res = await fetch('https://api.github.com' + path, {
      method,
      cache: 'no-store',
      headers: {
        Authorization: 'Bearer ' + key,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    })
  } catch {
    throw new ApiError(0, '连不上 GitHub，检查一下网络再试。文章还在这台设备上。')
  }
  if (res.ok) return res.json()
  if (res.status === 401) throw new ApiError(401, '钥匙失效了，需要重新连接 GitHub。')
  if (res.status === 403 || (res.status === 404 && method !== 'GET'))
    throw new ApiError(403, `这把钥匙不能修改 ${REPO}。生成时要选中这个仓库，并给 Contents 读写权限。`)
  const info = await res.json().catch(() => ({}))
  throw new ApiError(res.status, `GitHub 返回了错误（${res.status}）：${info.message || '没有说明'}`)
}

const repo = `/repos/${OWNER}/${REPO}`
const blob = (content, encoding = 'utf-8', key) => call('POST', repo + '/git/blobs', { content, encoding }, key)

// 写一个没人引用的空文件块，只为确认钥匙真的能写。
export const checkToken = key => blob('', 'utf-8', key)

export async function listPosts() {
  const { data, errors } = await call('POST', '/graphql', {
    query: `query($o:String!,$r:String!,$e:String!){repository(owner:$o,name:$r){object(expression:$e){... on Tree{entries{name oid object{... on Blob{text}}}}}}}`,
    variables: { o: OWNER, r: REPO, e: `${BRANCH}:_posts` },
  })
  if (errors?.length || !data?.repository) throw new ApiError(403, '读不到文章列表：' + (errors?.[0]?.message || '没有权限'))
  return (data.repository.object?.entries || [])
    .filter(e => /^\d{4}-\d\d-\d\d-.+\.md$/.test(e.name))
    .map(e => ({ path: '_posts/' + e.name, sha: e.oid, text: e.object.text || '' }))
    .reverse()
}

async function currentSha(path, head) {
  try {
    return (await call('GET', `${repo}/contents/${path.split('/').map(encodeURIComponent).join('/')}?ref=${head}`)).sha
  } catch (e) {
    if (e.status === 404) return null
    throw e
  }
}

/**
 * 一次提交里写入或删除若干文件，要么全成，要么全不成。
 * files: [{ path, text } | { path, base64 } | { path, remove: true }]
 * expect: { path, sha } 发布前确认网站上的版本没被别处改过；sha 为 null 表示这个文件应该还不存在。
 */
export async function commit(message, files, expect) {
  const made = {}
  for (const f of files)
    if (!f.remove) made[f.path] = (await blob(f.text ?? f.base64, f.text != null ? 'utf-8' : 'base64')).sha
  for (let attempt = 0; ; attempt++) {
    const head = (await call('GET', `${repo}/git/ref/heads/${BRANCH}`)).object.sha
    if (expect && (await currentSha(expect.path, head)) !== expect.sha) throw new ApiError('conflict', '网站上的版本已经变了。')
    const parent = await call('GET', `${repo}/git/commits/${head}`)
    const tree = await call('POST', repo + '/git/trees', {
      base_tree: parent.tree.sha,
      tree: files.map(f => ({ path: f.path, mode: '100644', type: 'blob', sha: f.remove ? null : made[f.path] })),
    })
    const now = { ...AUTHOR, date: new Date().toISOString() }
    const next = await call('POST', repo + '/git/commits', { message, tree: tree.sha, parents: [head], author: now, committer: now })
    try {
      await call('PATCH', `${repo}/git/refs/heads/${BRANCH}`, { sha: next.sha, force: false })
      return made
    } catch (e) {
      if (e.status !== 422 || attempt > 1) throw e // 刚好有别的提交插进来，重来一次
    }
  }
}
