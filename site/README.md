# Awesome Tools 在线文档展示层

网站与项目文档完全分离。原有 `README.md`、`issue_template.md`、`LICENSE` 以及目录位置均不修改；不需要给原文添加 frontmatter、导航配置或特殊语法。

## 自动读取与更新

- 构建通过 `git ls-files` 读取所有已纳入 Git 的 `.md` / `.markdown` 文档，排除 `site/`、`.github/` 和根目录的 `issue_template.md`。Issue 模板仅保留在仓库中，不生成页面、搜索条目或 `raw/` 副本。
- Markdown 二级标题自动生成分类导航；表格中第一列非空的数据行自动生成工具条目、数量、页内索引和搜索索引。空行仍保留在文档中，不计入工具数。
- 新增、删除、重命名文档、分类和工具后，推送到 `main` 即可自动重建和发布。不调用 AI，不需要第三方搜索服务、令牌或数据库。
- 搜索在浏览器本地执行，覆盖标题、工具名、描述和正文，支持中英文及 `Ctrl/Cmd + K`、`/`、方向键、回车。索引与文档按需加载，带内容哈希的资源避免部署后的旧缓存混用。
- 原文仅在内存中解析。网站渲染时将当前仓库及原始上游 README 的文档导航链接转换为站内跳转；原始 Markdown 链接不变。相对路径图片和下载文件从 `raw/` 字节级副本加载。
- 支持标准 Markdown、表格、引用、代码块、图片和安全 HTML。脚本、事件处理器等可执行 HTML 不会在展示页面执行。
- 外链图片以 `referrerpolicy="no-referrer"` 加载，以避开基于来源页面的防盗链（如 mdnice、cnblogs）；加载失败时会通过公共图片代理 `wsrv.nl` 重试一次，仍失败则显示“查看原图”链接。
- 首页和文档概览提供搜索框与热门关键词；分类页提供本分类实时筛选；搜索结果会高亮匹配词。
- 右上角 ◐ 打开外观面板：浅色/深色/跟随系统、6 种主题色、3 档阅读字号、工具卡片/表格视图，偏好保存在浏览器本地。
- 分类页面使用查询参数路由，可收藏、分享、刷新及前进后退，无需 GitHub Pages 服务器重写规则。

## GitHub Pages 部署

工作流位于 `.github/workflows/pages.yml`。仓库 Settings → Pages → Build and deployment 的 Source 选择 **GitHub Actions**，然后将网站文件推送到 `main`。也可在 Actions 中手动运行 **Deploy documentation to GitHub Pages**。

默认地址：`https://ysgstudyhards.github.io/Awesome-Tools/`。

每次推送到 `main`（包括合并拉取请求）后，自动测试、构建并部署。拉取请求本身不触发 Pages 工作流，因此无需为它批准运行，也没有合并前的 Pages 构建检查。构建产物不提交回仓库，也不会产生自动提交循环。更新在 Actions 完成且 Pages 缓存刷新后可见，并非推送后即时生效。

若创建/配置 Pages 或推送工作流时出现 `Resource not accessible by integration`，需要使用拥有 Pages、Actions/Workflows 相应权限的凭据，或由仓库管理员手动配置；仓库管理权限不代表当前会话令牌拥有这些 API 权限。

若 `Configure GitHub Pages` 报告 `Get Pages site failed` 和 `Not Found`，请由仓库管理员确认 Pages 已启用，且 Source 选择 **GitHub Actions**，然后在 Actions 中重新运行失败的工作流。

## 本地开发

需要 Node.js 22 或更新版本（CI 使用 Node.js 24）。

```sh
npm ci --prefix site
npm test --prefix site
npm run build --prefix site
npm run preview --prefix site
```

打开 `http://127.0.0.1:4173/Awesome-Tools/`。修改文档或网站代码后重新构建并刷新；新增文档需要先 `git add` 才会被发现。仅修改原文不需要手动改网站导航。

文件职责：

- `content.mjs`：Markdown 解析、安全渲染、文档链接转换、工具条目提取。
- `build.mjs`：只读发现源文档，生成静态资源、原文副本和本地搜索索引。
- `shared.mjs`：路由和中英文搜索分词。
- `app.js` / `style.css` / `index.html`：响应式首页、阅读器、深浅主题、搜索与移动导航。
- `test/`：源文档不变、链接、索引与新增文档行为测试。

`site/dist/` 和 `site/node_modules/` 仅存在于本地或 CI，已忽略。切换仓库部署时构建器读取 `GITHUB_REPOSITORY`，默认分支可通过 `DOCS_BRANCH` 设置；还需按目标仓库调整工作流分支和页面中的 GitHub 入口。
