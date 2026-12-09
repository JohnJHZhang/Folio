# Folio — 跨平台阅读客户端

> 阅读，是一种秩序。

Folio 是一款面向 macOS 与 Windows 的本地阅读客户端，采用 Apple 简约风格设计。它把**散落在硬盘里的电子书、TXT 文本、有声书与漫画**收拢成一个统一的资料库，通过书源规则把网络小说也纳入同一个书架，并提供**带密码锁的隐私空间**收纳不想被看见的条目。

整个应用**不依赖任何第三方运行时库**——EPUB 解析、ZIP 解包与打包、PDF 图像流提取、HTML 选择器引擎、编码嗅探、章节切分、SMTP 客户端、WebDAV 客户端全部自研，安装包即开即用。

- **当前版本**：1.7.2
- **支持平台**：macOS 11.0+（Apple Silicon / Intel）、Windows 10+（64 位）
- **界面语言**：简体中文 · 繁體中文 · English · 한국어 · 日本語

---

## 一、功能特性

### 1. Apple 简约风格界面

以 macOS 原生观感为基准构建的三栏式布局：左侧导航与书架分组、中间内容区、右侧详情面板。

- 自适应系统深浅色，亦可手动锁定浅色 / 深色
- 6 套强调色（蓝、石墨、青、靛、玫瑰、琥珀），全站联动
- 两种列表密度（舒适 / 紧凑）
- macOS 下使用隐藏式标题栏，Windows 下保持标准窗口
- 支持窗口全屏与 70%–200% 缩放

### 2. 书源导入与编辑

支持三种方式导入书源，并可逐条筛选后再入库：

| 导入方式 | 说明 |
| --- | --- |
| 网址导入 | 粘贴单个或多个书源 JSON 的在线地址 |
| 本地文件 | 选择 `.json` / `.txt` 书源文件 |
| 直接粘贴 | 把 JSON 文本直接贴进编辑器 |

导入后进入**预览与勾选**环节：逐条勾选要保留的源，确认后一次性写入。已有书源列表中还可以：

- **关键词筛选**：按名称 / 地址 / 分组实时过滤
- **状态筛选**：全部 / 已启用 / 已停用 / 已登录
- **单条启用 / 停用开关**，标题区显示「共 N 个书源 · M 个已启用」
- **登录验证**（见下）
- 单条删除、按范围批量删除（全部 / 仅启用 / 仅停用）
- 对任意书源做**连通性探测**，返回搜索耗时与命中数量
- 兼容常见阅读 App 的书源字段（`bookSourceName` / `bookSourceUrl` / `ruleSearch` 等）

**登录验证**

部分书源需要登录才能搜到完整内容。点每行的「登录验证」展开内联面板（不打断列表），两种模式：

| 模式 | 说明 |
| --- | --- |
| Cookie | 直接粘贴浏览器中的 `sessionid=...`，引擎带 `Cookie` 头探测首页 |
| 账号密码 | 按书源自身声明的 `login` 规则 POST 表单，从响应中抓取 `set-cookie` |

登录态判定用正则匹配页面特征（退出 / logout / 我的书架 / 个人中心 / 账户 / 账号）。验证成功后写入 `source.auth = { loggedIn, cookie, token, mode, user, at }` 并立即落盘，书源名称后显示「已登录」徽标，按钮变为「退出登录」。

书源规则引擎支持 CSS 选择器子集（标签、`.class`、`#id`、`[attr op=value]`、`>` 后代、`:first-child`、`:nth-child`、`:eq`），配合 `@text` / `@html` / `@attr` 抽取方法与 `|` 备用规则、`,` 多选规则，覆盖绝大多数小说站点结构。

### 3. 本地图书、文本、有声书与漫画导入

- **电子书**：EPUB（自研 ZIP + OPF + spine + NCX 解析，自动提取书名、作者、出版社、语言、简介、封面与全部章节）
- **文本**：TXT 及各类纯文本，自动识别 UTF-8 / UTF-16 / GB18030 编码，并按中文章节名（第 N 章 / 序章 / 楔子 / 番外）或 `Chapter N` 智能切分章节
- **有声书**：mp3 / m4a / m4b / wav / aac / flac / ogg / opus / wma / aiff，多文件合成一本，按文件名自然排序成章节
- **语音**：单段音频素材，可直接播放
- **漫画**：CBZ（ZIP 打包的图片集）与 PDF（提取内嵌图像流）
- **字体**：TTF / OTF / TTC / WOFF / WOFF2，最多 40 MB

导入支持文件选择、文件夹批量导入与**拖拽到窗口**。每一条都可以单独删除，删除时会一并清理正文、封面、解包页面等派生文件。

### 4. 漫画阅读模块

漫画以独立阅读器呈现，采用 **Webtoon 式无缝竖向滚动**——所有页面一次性铺开，一路往下滑，页与页之间无任何间隙：

| 能力 | 说明 |
| --- | --- |
| 阅读方式 | 无缝竖向滚动，`gap` 严格为 0，滚动过程无视觉断点 |
| 加载策略 | `loading="lazy"` + `decoding="async"`，长条漫画也秒开 |
| 格式支持 | CBZ / ZIP（图片集）、PDF（图像流提取）、CBR 等改名的 ZIP |
| 页面排序 | 自然排序（`page2` 在 `page10` 之前），自动过滤 `__MACOSX/` 与 `._*` 隐藏文件 |
| 缩放适配 | 适宽 / 原始大小两档（竖滑场景下「适高」无意义） |
| 当前页判定 | 以**视口垂直中心**落在哪一页为准，页高不一致也不会跳错 |
| 缩略图导航 | 底部缩略图条，点击任意页直接跳转（超 400 页自动关闭以保证流畅） |
| 快捷操作 | 回到顶部按钮、空格整屏下滚、Esc 退出 |
| 进度记忆 | 关闭后记住当前位置，下次打开直接续读，横向进度同步到书架与详情面板 |

导入时会把每一页解包落盘到 `comics/<id>/00001.jpg` 形式的序列，页面清单写入索引，因此第二次打开不需要重新解压。封面自动取第一页。

### 5. 有声书播放模块

一个条目即一本「书」，内含多个音频文件，按章节组织。全屏播放器左封面右控制：

| 能力 | 说明 |
| --- | --- |
| 格式支持 | mp3 / m4a / m4b / wav / aac / flac / ogg / opus / wma / aiff |
| 多音轨 | 单次可选多个文件合成一本；文件名自然排序成章节，过滤隐藏文件 |
| 倍速 | 0.75× / 1× / 1.25× / 1.5× / 2×，按钮组即时切换并记住选择 |
| 音量 | 0–100 滑块，实时显示百分比 |
| 定时关闭 | 15 / 30 / 60 分钟；顶栏显示「剩余 M:SS 后暂停」，到时自动暂停并复位 |
| 章节列表 | 右侧滑出面板，当前段高亮，点击任意段跳转 |
| 进度 | 精确到「第几段 + 第几秒」，约每 4 秒持久化，重开自动续播 |
| 自动续播 | 一段播完自动接下一段 |
| 封面 | 无内嵌封面时使用程序化渐变封面 |

音频通过 `folio-file://` 协议读取时，服务端显式返回 `Content-Length` 并实现标准 `Range` 分段响应（`206 Partial Content` / `416 Range Not Satisfiable`），因此总时长显示正确、进度条可任意拖动。

### 6. 有声书模块（侧栏入口）

左侧导航里有独立的「有声书」入口，徽标显示当前条数。**所有多音轨有声书与单集音频文件导入后都会自动归入此模块**，不需要手动归类：

- 收录范围：`audiobook`（多音轨成书）与 `audio`（单段音频）两类
- 支持与书架一致的四种视图（网格 / 列表 / 紧凑 / 表格），可排序、可筛选、可批量删除
- 模块为空时显示专属引导——耳机图标、说明文字与「导入」按钮，直接拉起有声书导入；与「筛选后无结果」的提示区分开
- 隐私条目不计入徽标，避免通过数字泄露隐私空间规模

### 7. 搜索模块（侧栏入口）

搜索从工具栏移出，成为独立的左侧入口「搜索」。进入后搜索框升格为页面级主控件：

| 行为 | 说明 |
| --- | --- |
| 页面布局 | 40px 高、整宽铺开的搜索框，带一键清空按钮 |
| 自动聚焦 | 进入搜索模块即聚焦输入框，点开就能直接打字 |
| 实时检索 | 输入后 130ms 防抖刷新，命中书名、作者、书源名称、格式与标签 |
| 结果计数 | 标题栏实时显示「找到 N 项结果」 |
| 结果容器 | 结果渲染在专属 `#searchBody`，与书架列表互不干扰 |
| 全局可及 | 在书架上直接向搜索框打字，会自动跳转到搜索模块 |

**筛选与排序（v1.4.0）**

搜索结果页新增一条筛选栏，可以按出版年份、语言与格式逐层收窄，排序也独立于书架：

| 控件 | 可选项 | 说明 |
| --- | --- | --- |
| 年份 | 全部年份 / 具体年份列表（来自书目真实 `year`） | EPUB 从 `dc:date` 抽取，TXT 按文件名年份提示，未识别归入「未知年份」 |
| 语言 | 全部语言 / 中文 / 英文 / 日文 / 韩文 / 其他 | 按书目 `lang` 与语言分组归并 |
| 格式 | 全部格式 / EPUB / TXT / 漫画 / 有声 / PDF | 与书架格式筛选同一套标记 |
| 排序 | 相关度 / 年份 / 格式 | 「相关度」为默认，年份可升可降；切换排序**不会污染书架自身的排序状态** |

筛选条件互相叠加（年份 ∩ 语言 ∩ 格式），点「重置」一次性清空回全部；筛选栏与搜索词同步参与命中计算，改变筛选后计数与空状态文案即时更新。

**书源在线检索（v1.6.0）**

搜索模块不再局限于本地书架：关键词非空时，会同时向**已启用的书源**发起在线检索，结果落在页面底部的「来自书源的结果」分区，与本地结果各自独立渲染。

| 行为 | 说明 |
| --- | --- |
| 并发上限 | 最多 6 个书源同时检索，与书源页口径一致 |
| 防抖 | 关键词 420ms 防抖，连续输入只发最终一次 |
| 缓存 | 按「关键词 + 源」缓存结果，切换年份/语言/格式筛选不重复打网络 |
| 缓存失效 | 导入或删除书源后自动清空，避免拿到过期结果 |
| 分区独立 | 本地结果落 `#searchBody`，在线结果落 `#onlineSearch`，互不覆盖 |
| 交互 | 每条可点进详情（封面、简介、目录、保存目录），也可直接「加入书架」 |
| 开关 | 搜索框下方「书源在线搜索」，默认开启；关闭后只查本地，状态写进 `settings.onlineSearch` |
| 空态 | 无结果时明确提示「已启用的书源没有返回结果」，而不是留一片空白 |
| 匹配模式（v1.7.0） | 「模糊」按匹配度排序；「精准」只保留标题命中的结果。写进 `settings.sourceSearch.mode` |
| 并发线程（v1.7.0） | 2/4/6/8/12 可选，默认 6，上限 12；书源多或站点限流时调低可减少被拦 |
| 结果聚合（v1.7.0） | 同一本书跨源归并成一条，标出可换源数量与匹配度；未返回的书源在结果末尾点名 |
| 请求能力（v1.7.0） | 书源规则支持 GET/POST、body 模板、自定义请求头、指定编码（`gbk` 等老站必需） |
| 字段抽取（v1.7.0） | CSS / XPath / JSONPath / 正则四种引擎可在同一份规则里混用 |

### 8. 书源管理两级目录（v1.6.0）

书源模块拆成两层，第一级只做入口，第二级才是完整的管理页：

| 层级 | 内容 |
| --- | --- |
| 一级 | 「已导入书源」（右侧显示启用中的源数）与「导入新书源」两张卡片 |
| 二级 | 导入区、预览勾选、工具栏、筛选栏、书源列表、登录面板、在线搜索、Z-Library、平台导入 |
| 返回 | 二级页头左侧返回箭头，层级状态记在 `SRC.pane`，离开再回来仍在原层级 |
| 直达 | 点「导入新书源」进二级并直接唤起文件选择，省去一次多余点击 |
| 书源体检（v1.7.0） | 「校验全部」并发探测每个启用源，逐条列命中数或失败原因；「清理失效」一键删除校验失败的源 |
| 体检留痕（v1.7.0） | 结论写入 `source.health = { ok, checkedAt, count, reason }`，列表中可见 |

### 9. 隐私收藏空间

带密码锁的独立收纳区。移入的图书、漫画、有声书会从其它所有入口消失：

- 书架、最近阅读、收藏、搜索结果中**全部不可见**
- 侧栏与标题栏的计数**一律排除**私密条目，避免通过数字推测规模
- 不计入「总字数」「总大小」等统计

**密码存储**：`PBKDF2-SHA256`（WebCrypto，120,000 次迭代）+ 16 字节随机盐，只存哈希不存明文。设定后默认保持解锁（避免立刻要求再输一次），可手动「立即锁定」。

**弹窗三态**：设密码（≥4 位 + 二次确认）、解锁、修改密码（需验证旧密码）。按钮文案随场景变化：设密→「设置」、改密→「保存」、解锁→「解锁」。

**移入移出**：任意条目右键「移入 / 移出隐私空间」，支持多选批量操作。移出后回到书架原位置。

**忘记密码**：清空密码并清除隐私空间内全部条目（同步删文件）——这是唯一出路，建议记牢密码。

### 10. 自定义字体

除内置的衬线 / 无衬线 / 楷体三套字体外，可以导入系统里任意字体文件：

- 支持 `.ttf` / `.otf` / `.ttc` / `.woff` / `.woff2`，单文件上限 40 MB
- 导入后立即出现在「设置 → 阅读 → 自定义字体」列表与阅读器排版浮层中，带字号样张预览
- 显示名沿用原始文件名，磁盘上以哈希名存放，避免重名冲突，也避免文件名中的特殊字符影响加载
- 字体以 `@font-face` 动态注入，`font-display: swap` 保证首屏不阻塞
- 删除字体会同时清理元数据；若当前正使用该字体，自动回退到衬线体

### 11. 护眼阅读模式

全局护眼层采用暖色叠加混合，一键开关并可通过滑杆调节暖度强度，对书架、设置与阅读器同时生效。阅读器内另提供 5 套独立配色：

`常规` · `米黄` · `豆绿` · `护眼` · `夜间`

### 12. 右侧详情面板

点击任意条目，右侧展开详细信息，包含封面、格式标签、阅读状态、简介，以及：

格式 · 文件大小 · 章节数 / 页数 · 总字数 · 预估阅读时长 · 文本编码 · 添加时间 · 所属分组 · 文件位置 · 书籍 ID · 来源 URL

漫画条目额外显示总页数与「读到第 N 页」。面板可直接「继续阅读」「收藏」「在文件夹中显示」，并可随时收起。

### 13. 多种查看与排序方式

**四种视图**：网格（封面墙）、列表、紧凑列表、表格。

**七种排序**：标题、作者、添加时间、最近阅读、阅读进度、文件大小、总字数，每种均支持升降序切换。漫画在「总字数」排序中以页数参与，不会整类堆在末尾。

**九种筛选**：全部、图书、文本、漫画、音频、收藏、未读、在读、已读完。

顶部搜索框对书名、作者、来源做实时匹配。

### 14. 书架分组

可手动创建任意数量的书架（分组），支持重命名与删除。书籍可通过多选批量移动到指定书架，也可在详情面板中查看与调整归属。侧栏实时显示各书架的书目数量。

多选通过 `⌘/Ctrl + 点击` 或长按进入，底部浮动操作条统一处理批量移动与删除。

### 15. 五语言界面

简体中文、繁體中文、English、한국어、日本語 五套完整词条（**398 个键位**、五种语言全量对齐）。

语言切换覆盖**界面文案、设置项标签、状态与后端标识**（渲染内核、本地存储、构建通道等），并同步重建**原生菜单栏**——切换语言后菜单不会残留旧语言。

### 16. 背景壁纸

可以把电脑里的任意图片设为背景：

- **三种适配**：填充（cover）、完整显示（contain）、原始大小（original）
- **深浅模式独立调节**：浅色与深色各自保存一套参数，切换主题时自动套用
- **清晰度**（0–100）：统一控制背景的模糊与饱和度
- **模糊**、**遮罩浓度**：在清晰度基础上再叠加精细控制

壁纸启用后，侧栏、工具栏与面板会自动转为半透明以透出背景；同时为书名与作者行补充雾面衬底，避免背景过亮时文字读不清。移除壁纸会立即清理所有相关样式变量，恢复纯色外观。

### 17. 在线书籍详情与下载到本地（v1.4.0）

书源搜索出的条目点开后，详情页不再只是一个勾选列表，而是完整的书籍信息页：

| 区域 | 内容 |
| --- | --- |
| 头部 | 封面、书名、作者，以及年份 / 语言 / 格式 / 章节数 chips |
| 简介 | 书源返回的 `intro`，超长自动截断并可展开 |
| 目录 | 前若干章标题预览，标注总章数 |
| 保存位置 | 一行显示当前下载目录，可直接「选择目录」或沿用系统下载夹 |
| 双按钮 | **下载到本地**：抓取全部章节正文，落盘为 `<书名>.txt`；**加入书架**：只登记元数据，不抓正文 |
| 导出 | 已入库的条目可一键导出 TXT 到下载目录 |

下载并发数取自「设置 → 下载与缓存 → 并发下载数」（默认 4），网络差时可调到 1–2 稳定优先。落盘动作走主进程 `net:saveToDir`，支持三种来源：远程抓取的章节正文、渲染层已持有的文本、或按 `bookId` 从资料库取现成正文。

### 18. 其他平台数据导入（v1.4.0）

书源页底部新增「其他平台导入」，把别的阅读平台的书架平行搬进来：

| 平台 | 登录方式 | 导入内容 |
| --- | --- | --- |
| 微信读书 | 扫码登录（二维码轮询） | 书架书目：书名、作者、简介、封面、阅读进度 |
| 喜马拉雅 | 扫码登录（二维码轮询） | 专辑 / 有声书：书名、作者、集数与封面 |

流程：点平台卡片 → 生成二维码 → 手机扫码确认 → 2 秒间隔轮询登录态（上限约 5 分钟）→ 拉到书架后逐条勾选 → 「导入到书架」。导入的条目只登记**元数据**（标题、作者、封面、来源平台与平台 ID），不伪造本地正文，条目上带 `WEREAD` / `XIMALAYA` 格式标识与来源链接，可随时回到原平台继续阅读。

二维码拉取失败时提供**粘贴 Cookie** 兜底：把浏览器里的 Cookie 粘进输入框即可跳过扫码。二维码区域支持手动刷新，轮询在离开面板时自动停止，不留后台定时器。

**Kindle 推送（SMTP）**

同一面板内提供 Kindle 推送表单，把书直接寄到 `@kindle.com` 邮箱：

- 6 组常用邮箱预设（QQ / 163 / 126 / Gmail / Outlook / iCloud），一键填入主机与端口
- 可手动填写 SMTP 服务器、端口、账号、密码 / 授权码、收件 Kindle 地址与发件人显示名
- STARTTLS 加密开关，465 端口走隐式 TLS，587 端口走显式升级
- 「测试连接」只连不发信，返回 TLS 与实际采用的认证方式（`AUTH PLAIN` / `AUTH LOGIN`）
- 「发送」把当前书导出为 TXT 作为附件寄出，附件超过 50 MB 直接拒绝并提示

SMTP 协议为自研实现（不引第三方库）：多行响应判定、EHLO、STARTTLS 升级、点号转义、主题 RFC2047 编码、附件 base64 76 字符换行。

### 19. Z-Library 账号与检索（v1.4.0）

书源页新增 Z-Library 面板，先探测可用域名，再登录检索下载：

**第一步 · 域名探测**

点「检测可用域名」，后台并发探测 17 个候选镜像（`z-lib.gd`、`z-lib.fm`、`z-lib.io`、`z-library.sk`、`zh.z-lib.*`、`singlelogin.*`、`zlibrary.to`、`zbook.lol`、`booksc.org`、`libgen.is` 等），逐个记录响应耗时、HTTP 状态与页面特征，最后按延迟升序排列：

- 存活域名显示为可点卡片，延迟低于 900ms 的标为「快」
- 不可达域名置灰并显示失败标记
- 标题区显示「N 个域名可用」

**第二步 · 选择域名并登录**

点选任一存活域名后，面板里的等价命令会实时替换成真实地址：

```bash
zlib doctor
zlib login --domain https://z-lib.gd
zlib tui
```

下方表单填邮箱与密码，点「登录」即完成会话：内部先取首页种子 Cookie，再依次尝试 `/eapi/login`、`/api/login`、`/rpc.php?action=login` 三组端点，任一成功即采用。登录态保存在设置里（`settings.zlib`），书名旁显示当前域名 chip，可随时「退出登录」。

**第三步 · 检索与下载**

关键词回车或点「搜索并下载」，结果按书名、作者、年份、格式（EPUB / PDF / MOBI 等）、体积列表展示，每条带「下载」按钮，文件直接落到设置里的下载目录。下载响应若返回 HTML（通常是登录失效或被拦截）会被识别并拒绝，不会写出损坏文件。

> 本机未安装 `zlib` 命令行工具也能用——面板是**原生实现**，行为与 `zlib doctor` / `zlib login` / `zlib tui` 三段命令等价，界面上的命令示例仅作对照。

### 20. 下载、缓存、备份与 WebDAV（v1.4.0）

设置页在「存储」之后新增三块面板。

**下载与缓存**

| 项目 | 能力 |
| --- | --- |
| 下载目录 | 显示当前目录，可「选择目录」「恢复默认」（系统下载夹）、「在文件夹中显示」 |
| 并发下载数 | 1–8 滑杆调节，影响在线书籍抓取章节的并行度 |
| 缓存分区 | 9 个分区按目录统计：中转文件、漫画解包页、缩略图、封面、书库正文、文本素材、音频、字体、壁纸 |
| 分区信息 | 每个卡片显示占用体积与文件数，标「可清理」的可单独释放 |
| 清理 | 「清理中转文件」只清 `tmp`；「清理全部缓存」清 `tmp` + `comics` + `avatars`，**不动**书库正文、封面、音频、字体与壁纸 |
| 合计 | 底部显示「合计占用 X · N 个文件」，与各分区加总口径一致 |

**备份管理**

| 操作 | 说明 |
| --- | --- |
| 创建完整备份 | 把索引、正文、封面、字体与音频整体打包为 zip，落到资料库的 `backups/` |
| 另存为 | 备份可直接导出到你指定的位置，用于换机迁移 |
| 备份列表 | 显示每个备份的文件名、体积与时间，可单条删除 |
| 从文件还原 | 选择 zip 后覆盖当前资料库；还原前校验包内必须含 `index.json`，白名单只放行 8 个数据目录，含 `..` 的条目一律拒绝 |

ZIP 写入器同样是自研（local header + 中央目录 + EOCD，CRC32 查表，`deflateRaw` 压缩，压缩不划算时自动降级为 store）。

**WebDAV 管理**

| 字段 | 说明 |
| --- | --- |
| 服务器地址 | 坚果云、Nextcloud、群晖等兼容 WebDAV 的服务 |
| 账号 / 密码 | 建议使用应用专用密码 |
| 远端目录 | 默认 `/Folio`，上传前逐级 `MKCOL` 自动建目录 |
| 自动同步 | 开启后每次**退出应用前**自动做一次完整本地备份并推送到远端 |

「测试连接」用 `PROPFIND Depth:0` 返回状态码、是否 DAV 与目录可达性；「刷新远端」列出远端文件（名称、体积、修改时间）；「立即上传」做一次完整备份再 `PUT` 上去。所有 WebDAV 请求走 Electron 的 `net.fetch`，自动继承系统代理与证书库。

---

## 二、1.2.0 变更说明

本版修复八处问题，新增六项能力。

### 修复

| # | 问题 | 根因 | 修复 |
| --- | --- | --- | --- |
| 1 | 浅色主题偏粉、深色叠红 | 壁纸 `dataUrl` 被持久化，切主题时旧颜色缓存被重新套用 | `dataUrl` 降级为纯运行时缓存、永不落盘；壁纸有效性唯一判据改为 `rel` 指向磁盘真实文件 |
| 2 | 有声书倍速 / 定时无响应 | `#abRate` / `#abSleep` 是 `.seg` 按钮组，代码却按 `<select>` 读 `.value` 并监听 `change` | 改为事件委托 `click` + `closest('button[data-rate]')`，同步 `.on` 态并写入 `settings.audio` |
| 3 | 定时关闭无状态文案 | 倒计时只在 `timeupdate` 刷新，暂停状态下该事件不触发 | 设定后立即调用一次 `tickSleep()` |
| 4 | 有声书时长 `0:00`、进度条拖不动 | 协议只注入字体与图片 MIME，音频无 `Content-Type` / `Content-Length`，Chromium 返回 `duration = Infinity` | 补全 11 种音频 MIME，自建响应体显式写 `Content-Length`，手写 `Range` 解析返回 `206`（越界 `416`） |
| 5 | 主播放按钮被拉成 314px 椭圆 | `class="ab-btn main"` 撞上全局 `.main { flex: 1 1 auto }` | 改名 `ab-btn-main`，并显式声明 `flex: 0 0 56px` + `border-radius: 50%` |
| 6 | 有声书封面铺满整个播放器 | `.ab-art` 漏设 `position: relative`，`.gen-cover` 的 `absolute; inset:0` 以 `.abook` 为基准 | `.ab-art` 补 `position: relative` |
| 7 | 漫画「回到顶部」判定错页 | 当前页依赖 `offsetTop`，`loading="lazy"` 图片解码后高度跳变使缓存失效 | 改为**视口垂直中心**判定；`go(i)` 用 `getBoundingClientRect()` 差值换算滚动量 |
| 8 | 隐私空间设密按钮写「解锁」/ 空状态无图标 | 弹窗三态共用同一文案；空状态用了项目里不存在的 `.empty-ico` | 文案按模式切换（新增 `privacy.setPassBtn` / `privacy.changePassBtn`）；类名统一为既有的 `.art` |

### 新增

1. **书源筛选与登录验证** — 关键词 / 状态筛选、Cookie 与账号密码双模式登录、`source:login` IPC、`verifyLogin()` 引擎
2. **有声书模块** — 多音轨导入、倍速、音量、定时关闭、章节列表、进度持久化
3. **漫画改为无缝竖滑** — 全页一次性铺开、零间隙、懒加载、视口中心判定当前页
4. **隐私收藏空间** — 全入口隔离 + PBKDF2 密码锁 + 右键移入移出
5. **应用图标** — 采用「乐卷」主视觉稿：摊开古籍（双页宣纸、金色描框、黑金书脊）由一圈朱红祥云（云头 + 云尾 + 白色勾线）环抱托起，宣纸米白圆角底。由 `scripts/make-icons.py` 从设计稿位图生成四套资源（4× 超采样合成、84% 留白、小尺寸锐度补偿）
6. **左下角作者信息** — `©JohnJHZhang`、GitHub 主页链接、版本徽标

---

## 三、1.3.0 变更说明

本版修复三处界面异常，新增两个侧栏模块，并按新结构重整了导航。

### 修复

| # | 问题 | 根因 | 修复 |
| --- | --- | --- | --- |
| 1 | macOS 下阅读器 / 漫画 / 有声书顶栏与窗口信号灯重叠，「退出阅读」被红黄绿压住 | 自定义标题栏已为信号灯让位（`[data-platform="darwin"] .titlebar { padding-left: 84px }`），但三个全屏浮层顶栏 `.rd-bar` / `.cm-bar` / `.ab-bar` 各自独立设了 `padding: 0 12px` 一类内距，从未给信号灯留白 | 三处补加 `[data-platform="darwin"] { padding-left: 84px }`，浮层顶栏内容整体右移 |
| 2 | 左侧书架移除书本后，对应数量徽标不变 | 删除流程只调 `LIB.render()` 重绘列表，未调用负责徽标的 `App.refreshCounts()`；`shelfBookCount()` 本身计算正确 | 单条删除、批量删除、隐私空间删除、批量移组、右键移组五条路径全部补 `App.refreshCounts()`；顺带修正 `privacy.js` 里拼错的 `LIB.refresh` → `LIB.render` |
| 3 | 书源登录面板的占位提示与错误提示直接显示键名（如 `src.userHint`） | `src.cookieHint` / `src.userHint` / `src.passHint` 三键只被引用、从未在字典中定义 | 五语言全部补齐这三键 |

### 新增与调整

1. **有声书模块** — 左侧新增独立入口「有声书」。多音轨有声书与单集音频文件（MP3 / M4A / FLAC / WAV / AAC / OGG / OPUS / WMA / AIFF）导入后自动归入此模块，徽标实时显示条数；模块自身为空时展示专属引导（耳机图标 + 导入按钮），与「筛选无结果」区分开
2. **搜索独立成模块** — 原先挤在工具栏右侧的搜索框移出，改为左侧独立入口「搜索」。搜索框升格为页面级主控件（40px 高、整宽铺开），带清空按钮；进入模块自动聚焦输入框；结果落在专属容器 `#searchBody`，标题栏实时显示「找到 N 项结果」；在书架上直接打字也会自动跳转到搜索模块
3. **侧栏导航重整** — 导航项由 6 项增至 8 项，顺序为：书架、最近阅读、收藏、有声书、搜索、隐私空间、书源、设置
4. **版本号升至 1.3.0** — `package.json` / 界面版本徽标 / 关于页 / 设置页四处同步

---

## 四、1.4.0 变更说明

本版围绕「把外部内容搬进来、把本地数据管起来」两条线，新增五组能力。全部功能仍保持**零第三方运行时依赖**：ZIP 写入、SMTP 客户端、WebDAV 客户端、平台导入与 Z-Library 域名探测均为自研。

### 1. 搜索筛选与排序

搜索结果页从「只能按关键词命中」升级为可多维收窄：

| 能力 | 实现要点 |
| --- | --- |
| 年份筛选 | EPUB 从 `dc:date` 抽取真实年份（兼容 `2021`、`2021-05`、`2021-05-18T00:00:00Z` 三种写法），TXT 识别文件名中的四位年份，都无法识别时归入「未知年份」 |
| 语言筛选 | 复用书目的 `lang` 字段，归并为中文 / 英文 / 日文 / 韩文 / 其他 |
| 格式筛选 | 与书架同一套格式标记（图书 / 文本 / 漫画 / 有声 / PDF） |
| 结果排序 | 相关度（默认）/ 年份 / 格式，各自支持升降序 |
| 独立状态 | 搜索排序写入 `state.searchFilters`，与书架 `sortKey` 完全隔离，互不影响 |

三个筛选条件之间是**交集**关系，点「重置」一次性清空；筛选栏与搜索词共同参与命中，计数与空状态文案同步刷新。

### 2. 设置页三块新面板

**下载与缓存**——下载目录可自定义（并自动 `mkdir`）、并发数 1–8 可调、9 个缓存分区逐目录统计体积与文件数。清理粒度严格区分：「清理中转文件」只动 `tmp`，「清理全部缓存」只额外加上 `comics` 与 `avatars`，书库正文、封面、音频、字体、壁纸一律不碰。

**备份管理**——「创建完整备份」把索引与 7 个数据目录打包为 zip（自研 ZIP 写入器，含 CRC32 与 deflate 降级 store），落到资料库 `backups/`；支持另存到任意位置、列表查看、单条删除、从文件还原。还原时先校验包内含 `index.json`，再按白名单重建 8 个目录，含 `..` 的条目直接拒绝。

**WebDAV 管理**——服务器地址 / 账号 / 密码 / 远端目录 / 自动同步五个字段；`PROPFIND` 测试连通、`Depth:1` 列远端文件、`MKCOL` 逐级建目录、`PUT` 上传。开启自动同步后，`app.on('before-quit')` 会读磁盘配置触发一次「完整备份 → 上传」，完成才真正退出。

### 3. 在线书籍详情与下载

书源搜索结果点开即为完整详情页：封面、书名、作者、年份 / 语言 / 格式 / 章节 chips、简介、目录预览，以及一行保存目录选择器。底部两个按钮职责分明——「下载到本地」抓全部章节并落盘为 `<书名>.txt`，「加入书架」只登记元数据。主进程 `net:saveToDir` 支持 `dataUrl` / `text` / `bookId` 三种来源，并对文件名做安全化（去路径分隔符与保留字符）。

### 4. 平台导入与 Kindle 推送

微信读书与喜马拉雅各自实现「二维码生成 → 2 秒轮询 → 拉书架」链路，每步都有多组候选端点，任一成功即采用，全失败时抛最后一次真实错误并保留「粘贴 Cookie」兜底。导入条目只写元数据（含 `platform` / `platformId` / `platformUrl`），不伪造本地正文。

Kindle 推送是自研 SMTP 客户端：多行响应（`250-` 续行 / `250 ` 结束）、EHLO、STARTTLS 升级、`AUTH PLAIN` 与 `AUTH LOGIN` 双模式、DATA 段点号转义（`\r\n.` → `\r\n..`）、主题 RFC2047 编码、multipart/mixed 附件 base64 76 字符换行。连接层用「缓冲字符串 + 12ms 轮询切行」避免事件竞态。

### 5. Z-Library 原生支持

本机没有 `zlib` CLI，因此按等价行为做了原生实现：

| 原命令 | 原生实现 |
| --- | --- |
| `zlib doctor` | 并发探测 17 个候选域名，记录耗时 / 状态 / 页面特征，按延迟升序返回 `{ alive, dead, checkedAt, total }` |
| `zlib login --domain X` | 先取首页种子 Cookie，再依次试 `/eapi/login`、`/api/login`、`/rpc.php?action=login` |
| `zlib tui` | 搜索 / 详情 / 下载三段能力落到面板 UI |

界面上的命令示例会随选中的域名实时替换。登录态与域名缓存写入 `settings.zlib`，重启后仍保留。下载响应若是 HTML（登录失效或被拦截）会被识别并拒绝，不产出损坏文件。

### 其它

- 修复 WebDAV 服务器地址输入框过窄导致长 URL 被裁切
- 版本号全线升至 1.4.0；新增 24 个 IPC 桥接方法（总数 73）；五语言词条增至 **572 × 5**，全量对齐
- 冒烟断言由 105 项扩至 **123 项**，全部通过

---

## 五、1.5.0 变更说明

本版只修一处，但它影响面比表象大得多：**从文件导入书源时点完没有任何反应**。

### 根因：对话框通道被统一包装，渲染层却按原始值使用

主进程有一个统一的 IPC 包装器，把每个处理器的返回值都套成 `{ ok, data }`：

```js
const handle = (ch, fn) => ipcMain.handle(ch, async (_e, ...args) => {
  try { return { ok: true, data: await fn(...args) }; }
  catch (err) { return { ok: false, error: err.message }; }
});
```

这套约定对绝大多数通道是好的——调用方统一写 `if (r.ok) use(r.data)`。但 `dialog:pickFiles` / `dialog:pickDir` / `dialog:saveFile` 这三个原生对话框通道返回的是**路径数组**或**路径字符串**，渲染层从头到尾都是按原始类型消费的：

```js
const files = await window.folio.pickFiles({ ... });   // 期望 string[]
if (!files.length) return;                             // 实际拿到 { ok, data }
```

`{ ok, data }` 是一个普通对象，`files.length` 是 `undefined`，`!undefined === true`，于是函数在这一行就 return 了。**没有报错、没有提示、什么都没发生**——这正是用户看到的现象。

更麻烦的是它不只影响书源。同一套错误在九个地方存在：

| 位置 | 受影响功能 |
| --- | --- |
| `sources.js` · 书源文件导入 | 点「从文件导入」选完文件无反应（用户报告的） |
| `sources.js` · 下载目录 | 在线书籍详情页选保存目录无效 |
| `settings.js` · 字体导入 | 选完字体文件不导入 |
| `settings.js` · 壁纸导入 | 选完图片不换壁纸 |
| `settings.js` · 下载目录 | 设置里的下载目录选不了 |
| `settings.js` · 备份导出 | 「备份索引」选完路径不导出 |
| `library.js` · 文件导入 | 工具栏导入文件无反应 |
| `library.js` · 导出 TXT | 详情面板导出选完路径不写文件 |
| `reader.js` · 全屏切换 | 阅读器全屏按钮点了没反应（`isFullScreen` 同样被包装） |

### 修复：给原生对话框单独一条「不包装」的通道

没有去改动渲染层的九个调用点（那样每新增一处调用都要记得解包，很容易再犯），而是从根源上让这三个通道的契约与它们的用法一致：

```js
/* 原生对话框返回的是纯值（路径数组 / 路径字符串），渲染层按原始类型消费。
   不能用 handle() 包装，否则 pickFiles() 得到 { ok, data } 而不是数组。 */
const handleRaw = (ch, fn) => ipcMain.handle(ch, async (_e, ...args) => fn(...args));

handleRaw('dialog:pickFiles', ...);   // → string[]
handleRaw('dialog:pickDir',   ...);   // → string
handleRaw('dialog:saveFile',  ...);   // → string
```

`reader.js` 的 `isFullScreen` 不在对话框之列，它确实该走 `handle()`，所以单独改成标准解包：

```js
const r = await window.folio.isFullScreen();
const cur = r && r.ok ? r.data : false;
```

### 顺带加固：书源文件解析

修完返回值后继续追查这条链路，把文件读取也补上了容错：

| 场景 | v1.4.0 行为 | v1.5.0 行为 |
| --- | --- | --- |
| 文件不存在 / 无权限 | 抛原始 `ENOENT` 堆栈 | 「无法读取文件：xxx.json（ENOENT）」 |
| 空文件 | 「书源内容为空」 | 同（提前拦截，不进 JSON 解析） |
| UTF-8 BOM | `JSON.parse` 在首字符失败 | 自动剥离 BOM |
| Windows 记事本存的 GBK | 中文变乱码，字段匹配失效 | 检出替换字符后按 GB18030 重解 |
| 语法错误的 JSON | 「不是合法 JSON」 | 同 |
| 合法 JSON 但无可识别字段 | 静默返回空列表，预览面板空白 | 「未识别到书源：需包含 bookSourceName/bookSourceUrl 或 name/url 字段」 |
| 一次选多个文件 | 只取第一个 | 逐个解析后合并预览，部分失败会提示「已解析 N 个，M 个失败」 |

第三种情况值得单说：`normalizeSource()` 在识别不到任何书源时返回的是空数组而不是抛错，所以 v1.4.0 下即便返回值修好了，遇到字段名对不上的文件仍然只会弹出一个空预览面板，用户依旧摸不着头脑。现在这种情况会明确告诉用户缺什么字段。

### 验证

新增 3 项冒烟断言，共 **126 项**全部通过：

| 断言 | 覆盖内容 |
| --- | --- |
| `source file: 3 JSON shapes all parse` | Legado 数组格式、`bookSources` 包装对象、单对象三种写法，分别解析出 2/1/1 条 |
| `source file: bad input yields readable errors` | 空文件、非法 JSON、不存在的路径三种坏输入，错误文案均可读 |
| `dialog channels return raw values` | 静态校验 `main.js` 中三个对话框通道使用 `handleRaw`，防止回归 |

测试夹具落在 `.devtools/fixtures/src-parse/`，包含上述五种文件。

### 版本号

`package.json` → `1.5.0`；界面版本徽标、关于页、`app.js` 兜底字符串同步。

## 六、1.6.0 变更说明

三项改动：修一处**搜索模块搜不到书源书**的 bug，把书源模块**拆成两级目录**，并**重排左侧菜单**。三件事其实是一条逻辑——搜索框升格为统一入口，书源降格为数据源，书源管理本身也因为「导入新源」和「管已有源」是两种意图而分层。

### 修复：搜索模块与书源引擎两条路从未打通

**现象**：书源已导入且启用，在书源页点「搜索书籍」能搜到书；但切到左侧「搜索」模块，输入同样的书名，只出本地书架的结果，一本在线的都没有。

**根因**：搜索模块的检索函数只做本地字段匹配，从来没调用过书源引擎。

```js
// src/js/state.js — filtered()
if (q) {
  list = list.filter((b) =>
    (b.title || '').toLowerCase().includes(q) ||
    (b.author || '').toLowerCase().includes(q) ||
    (b.sourceName || '').toLowerCase().includes(q) ||
    (b.format || '').toLowerCase().includes(q) ||
    (b.tags || []).some((x) => String(x).toLowerCase().includes(q)));
}
```

整车项目里唯一的在线检索入口是 `src/js/sources.js` 的 `doSearch()`，而它的输出容器写死成书源页的 `#srcResults`：

```js
const settled = await Promise.all(pool.slice(0, 6).map(async (s) => {
  const r = await window.folio.searchSource(s, kw, 1);   // 只服务书源页
  return r.ok ? r.data : [];
}));
SRC.results = settled.flat();
renderResults(kw);                                        // 写 #srcResults
```

所以不是书源坏了，是**两条独立的路**——搜索模块走本地索引，书源页走网络请求，中间没有接缝。

**修复**：在搜索模块补一条并行的在线链路，与本地结果各自独立渲染：

```js
// src/js/sources.js — v1.6.0
const settled = await Promise.all(pool.slice(0, ONLINE_MAX_SRC).map(async (s) => {
  try {
    const r = await runSearch(s, kw);          // 统一出口，便于注入桩
    return r && r.ok && Array.isArray(r.data) ? r.data : [];
  } catch (_) { return []; }
}));
ONLINE.items = settled.flat();
renderOnline();                                 // 写 #onlineSearch
```

几处刻意的设计：

| 决定 | 原因 |
| --- | --- |
| 本地结果落 `#searchBody`，在线结果落 `#onlineSearch` | 两块互不覆盖，一边失败不影响另一边 |
| 最多并发 6 个书源 | 与书源页保持一致；源多了不是更快，而是更容易被目标站限流 |
| 关键词 420ms 防抖 | 边打字不会把书源打爆 |
| 结果按 `关键词\|源` 缓存 | 切换年份/语言/格式筛选时不重复打网络 |
| 导入/删除书源后清空缓存 | 否则同一关键词会拿到导入前的过期结果 |
| 关键词变空立即收起 | 清空搜索框就是「我搜完了」 |
| `SRC._search` 可替换 | `contextBridge` 暴露的 `window.folio` 是只读的，测试无法直接打桩 |

另加一个开关（搜索框下方）控制是否检索书源，默认开启，状态存进 `settings.onlineSearch`。关掉后搜索只查本地——离线或按流量计时很有用。

### 调整：书源模块两级目录

原来一页里塞着「导入区 + 已导入列表 + 登录面板 + 在线搜索 + Z-Library + 平台导入」六块，一屏装不下；而「我要导入新源」和「我要管已有源」本是两种意图，混排谁都不顺手。

第一级改为两个入口卡片：

| 卡片 | 说明 | 点击后 |
| --- | --- | --- |
| 已导入书源 | 管理、筛选、登录验证与在线搜索 | 进入二级目录 |
| 导入新书源 | 网址、本地 JSON 文件，或直接粘贴规则 | 进入二级目录并直接唤起文件选择 |

「已导入书源」右侧圆角计数是**启用中**的源数（不是总数），一眼看出多少源在干活。第一级标题区显示总数。

第二级页头左侧是返回箭头，回第一级；层级状态存在 `SRC.pane`，离开再回来仍在原层级。

### 调整：左侧菜单按使用频次重排

```
搜索 → 最近阅读 → 书架 → 有声书 → 收藏 → 隐私空间 → 书源 → 设置
```

「搜索」提到第一位——它现在同时是本地检索和书源检索的入口，使用频次高于翻书架。相应地**默认落地页改为搜索模块**，打开就能直接打字；设置这类低频配置沉到最底。

### 顺带修掉

- `#srcCount` 在两级结构插入时出现重复 ID（一级页头与二级工具栏各一个），一级改用 `#srcPaneCount`
- 一级页不再重复大标题（顶栏已有「书源管理」），只留一句说明，避免标题叠两层

### 验证

冒烟断言由 126 项扩至 **130 项**，全部通过。新增四项：

| 断言 | 覆盖内容 |
| --- | --- |
| `v1.6.0 nav order matches spec` | 八个 `data-view` 的顺序逐项比对 |
| `v1.6.0 default view is search and first nav item is active` | 首项是 search、带 active、搜索视图可见，且 `app.js` 兜底值为 `'search'` |
| `v1.6.0 sources module has two-level navigation` | hub → list → hub 三态往返，且无重复 ID |
| `v1.6.0 search module queries imported sources online` | 注入桩书源，输入关键词后结果出现、开关关闭后自动收起 |

界面截图增至 23 张，新增 `22-sources-list-pane`（二级目录页）、`23-search-online`（搜索页在线结果）。

五语言字典 574 → **588 键**，`zh-CN` / `zh-TW` / `en` / `ko` / `ja` 无缺项。

### 版本号

`package.json` → `1.6.0`；`#appVersion`、`#aboutVer`、`app.js` 两处兜底字符串同步。

## 七、1.7.0 变更说明

这一版只做一件事：**把书源的搜索规则真正建起来**。

v1.6.0 把搜索框和书源之间的路铺通了，但那条路的下游非常窄——只认 CSS 选择器、只发 GET、返回什么就原样堆什么。真实的书源站不是这样：接口站返 JSON、老站结构只能用 XPath 表达、会员站要 POST、有些站点是 GBK 编码、同一个关键词在五个源里搜到同一本书时用户还得挨个点开比。这一版把这些补齐。

需求四项：**解析规则** → **并发请求** → **提取字段** → **聚合与换源**。配套三项：**精准/模糊匹配**、**失效书源清理**、**并发线程数控制**。

### 1. 统一字段抽取器（新模块 `lib/extract.js`）

「从响应体里取一个字段」被抽象成两个函数：

```js
pick(body, rule, baseUrl)      // 单值：书名 / 作者 / 封面 / 详情链接
pickAll(body, rule, baseUrl)   // 多值：列表字段
```

规则写法由前缀或特征自动判定引擎：

| 引擎 | 写法示例 | 典型场景 |
| --- | --- | --- |
| CSS | `.item h3@text` · `.item a@href` · `img@src` | 大多数网页书源 |
| XPath | `//div[@class="item"]//h3/text()` · `//a/@href` | 嵌套深的站 |
| JSONPath | `$.data.list[*].title` · `$..author` | 接口型书源 |
| 正则 | `re:/书名：(.*?)</` · `re:/<h1>(.+?)<\/h1>/is` | 返回体不规整的站 |

`|` 仍是「取第一个非空」的备用分隔符。难点在于 `re:` 规则内部的 `|` 属于正则分支，不能当备用符切开——`splitAlternatives()` 按「配对分隔符 + 跳过转义 + 吃掉 flags」来切段：

```
re:/id=(\d+)|name=(\w+)/        → 一条规则（内部 | 是正则）
re:/<h1>(.+?)<\/h1>/i|.title    → 两条规则（配对分隔符之后才切）
```

各引擎实现的子集：

- **XPath** — `//` `/` `.` `*` `@attr` `text()` `node()`；谓词 `[n]` `[last()]` `[@a]` `[@a="v"]` `[@a!="v"]` `[contains(@a,"v")]` `[startsWith(@a,"v")]` `[text()="v"]`
- **JSONPath** — `.key` `['key']` `[n]` 负索引 `[*]` `.*` `..key` 递归下降 `[a:b]` 切片
- **CSS** — 沿用 v1.0 起在用的 `lib/html.js`（tag / `.class` / `#id` / 属性各种比较 / 后代 / 子代 / `:first-child` / `:nth-child(n)` / `:eq(n)`）

**一处刻意的分叉**：`html.js` 的 `extract()` 在多节点命中时用 `\n` 拼值（列表语义），对书名作者这类标量是错的。`extract.js` 的 CSS 单值路径因此不复用它，而是自己 `select` 后取首条非空值。**列表用 `pickAll`，标量用 `pick`**，语义不混。

### 2. 请求层：GET / POST + 自定义头 + 指定编码

`lib/source-engine.js` 重写（约 480 行）。搜索、详情、目录、正文四段规则共用一个请求器：

```json
{
  "search": {
    "url": "/search?q={{key}}&page={{page}}",
    "method": "POST",
    "body": "kw={{key}}&p={{page}}",
    "contentType": "application/x-www-form-urlencoded",
    "charset": "gbk",
    "headers": { "Referer": "https://..." },
    "list": ".result-item",
    "name": ".title@text", "author": ".author@text",
    "cover": "img@src", "intro": ".intro@text", "link": "a@href"
  }
}
```

占位符 `{{key}}` / `{{keyword}}` / `{{page}}` 默认 `encodeURIComponent`，要原值写 `{{raw:key}}`。

**编码优先级：规则声明 > content-type 的 charset > 自动嗅探（UTF-8 → GB18030）**。改动落在 `main.js` 的 `fetchText()`——不少老站 content-type 写着 `utf-8`，页面实际是 GBK，只看响应头会得到一屏乱码。

规则字段名兼容阅读类 App 的通用写法，`normalizeSource()` 负责归一：

```
ruleSearch → search       ruleBookInfo → detail
ruleToc    → toc          ruleContent  → chapter
bookList   → list         bookUrl      → link
chapterList→ list         chapterName  → name
```

### 3. 并发搜索与聚合（`searchMany`）

线程池并发 → 匹配度打分 → 归并 → 排序。

匹配度算法：

| 情况 | 分数 |
| --- | --- |
| 规范化后完全相等 | 100 |
| 标题以关键词开头 | 88 |
| 标题包含关键词 | 76 |
| 相似度 × 70 | 0–70 |

相似度是 **Dice(bigram) 与短串覆盖率的 7:3 加权**。纯 Dice 对「夜航」查「夜航西飞」只给 0.5，而书源搜索常有「打个前缀试试」的用法，所以混入覆盖率项。作者命中给 72 分保底——用户也可能直接搜作者名。

归并判据是**相容**而非**相等**：「夜航西飞」/「夜航西飞全集精校版」、「柏瑞尔」/「柏瑞尔·马卡姆」都是同书不同写法，死等号会拆成多条，换源列表随之失效。

失败源归到 `failed[]`（含 `sourceName` 与 `reason`），不抛异常也不静默丢弃，界面明确提示「N 个书源未返回：xxx」。

### 4. 换源

聚合结果里的每条带 `sources[]`，记录所有命中该书的源与详情页链接——这就是候选池。`fetchChapterByLink(sources, target)` 拿 `{sourceName, link}` 找回对应书源，用**它自己的**目录与正文规则抓取。

详情页展示为一排药丸：

```
可用书源   [A源（当前）]   [B源 · 第 9 章]   [C源]
```

切换时 `sourceName` / `link` / `sourceUrl` 一起换，书名作者等元数据保留——换源不该改变「这本书是什么」。

### 5. 精准 / 模糊

搜索框下方的分段控件：

- **模糊**（默认）：全部结果按匹配度排序，包含关系算命中
- **精准**：只保留标题规范化后包含关键词的结果

写进 `settings.sourceSearch.mode`，切换后缓存作废并立即重搜。

### 6. 书源体检

书源二级页新增区块：

- **校验全部** — 对每个启用源并发探测（关键词取书名前 4 字），逐条列「✓ 命中 N 条」或「✕ 原因」
- **清理失效** — 一键删除所有校验失败的源

结论落到 `source.health = { ok, checkedAt, count, reason }`。

失效源不只是慢——每个都等超时，还挤占并发位，让好源排不上队。

### 7. 并发线程数

2 / 4 / 6 / 8 / 12 可选，默认 6，上限 12。书源多或站点限流时调低能明显减少被拦。关闭「书源在线搜索」时置灰。

### 验证

冒烟断言 130 → **136 项**，全部通过。新增六项：

| 断言 | 覆盖内容 |
| --- | --- |
| `v1.7.0 search: exact/fuzzy toggle persists` | 点精准后 `settings.sourceSearch.mode` 变更且分段态同步 |
| `v1.7.0 search: concurrency thread control persists + disables when off` | 改线程数落库、取值收敛在 1–12、关开关后置灰 |
| `v1.7.0 sources: batch probe lists dead sources with reasons` | 桩两个源一好一坏，行数/坏行数/清理按钮可见性/`health` 落库 |
| `v1.7.0 sources: clean removes only the dead ones` | 清理后只剩正常源 |
| `v1.7.0 change-source: candidate block exposes alternative sources` | 三候选出两块 `data-alt`，单源不出块 |
| `no renderer runtime errors after v1.7.0 flows` | 走完全部新流程复查渲染错误 |

另有两个**单元检查脚本**（在 `.devtools/`，不进安装包）：

- `check-extract.js` — **52 项**，覆盖四引擎、备用规则切分、匹配度、聚合
- `check-engine.js` — **58 项**，用桩网络层跑通 GET/POST/模板占位/charset/并发/聚合/换源/校验全链路，**全程不联网**

五语言字典 588 → **606 键**，五种语言无缺项。

### 已知限制

- XPath 不支持命名空间、`count()` / `sum()` 这类函数、布尔组合条件（`[@a and @b]`）
- JSONPath 不支持过滤器 `[?(@.x>1)]`
- 需要 JS 渲染或签名参数的反爬站点目前无解——书源里表达不出来，得等后续加内嵌浏览器
- 换源只在**同一次搜索的聚合结果内**生效；重新搜索时 `sources[]` 会重算

### 版本号

`package.json` → `1.7.0`；`#appVersion`、`#aboutVer`、`app.js` 两处兜底字符串同步。

## 八、1.7.1 变更说明（历史）

> 一句话：修掉「用书源搜书时提示缺少搜索规则」，让**标准 Legado 书源**真正能搜。

### 根因：搜索地址在书源顶层，不在 `ruleSearch` 里

Legado 书源的标准结构是这样的：

```json
{
  "bookSourceName": "某站",
  "bookSourceUrl": "https://example.com",
  "searchUrl": "/search.php?keyword={{key}}&page={{page}}",
  "ruleSearch": {
    "bookList": "class.result@tag.li",
    "name": "h3@text",
    "author": ".author@text",
    "bookUrl": "a@href"
  }
}
```

**搜索地址是书源对象顶层的 `searchUrl`**，而 `ruleSearch` 只放「怎么从结果页里取字段」。
1.7.0 的 `normalizeSource()` 只读 `search.*` 与 `ruleSearch.*`，于是：

1. 顶层 `searchUrl` 被直接丢弃；
2. `search.url` 恒为 `undefined`；
3. `searchSource()` 第 191 行判定「未配置搜索规则」抛出；
4. 每个书源都失败，用户看到的就是「缺少搜索规则」。

`probeSource()` 里还有一处独立的 `if (!source.search.url)` 早退，同样报「缺少搜索规则」——
所以连「检测」按钮也跟着全红。

### 修复一：顶层字段合进规则段

`normalizeSource()` 现在按优先级合并：

| 字段 | 来源顺序 |
|---|---|
| 搜索地址 | `search.url` / `ruleSearch.searchUrl` / **书源顶层 `searchUrl`** |
| 请求头 | 规则段 `headers` ← 书源顶层 `header` 兜底（JSON 对象 / `Key: Value` 逐行两种写法） |
| 登录 | `login` 段 ← 顶层 `loginUrl` / `loginUi` 兜底 |

顶层 `header` 会同时补到搜索、详情、目录、正文四段——需要登录态的站点否则整条链都拿不到内容。

### 修复二：`searchUrl` 里的 `,{options}` 请求选项

Legado 允许把请求方式写在地址后面：

```
/s.php?kw={{key}},{"method":"POST","body":"kw={{key}}","charset":"gbk"}
```

新增 `splitUrlOptions()` + `parseLooseJson()`，把 `method` / `body` / `charset` / `headers` / `retry`
解析出来落到规则段上。选项对象容忍单引号、尾逗号、注释、无引号键名这些宽松写法。

### 修复三：裸字符串规则段

Legado 允许把整条规则直接写成字符串：

```json
{ "ruleSearch": ".list li", "ruleToc": "#toc a", "ruleContent": "#content@html" }
```

语义是 `ruleSearch` → `bookList`、`ruleToc` → `chapterList`、`ruleContent` → `content`。
新增 `coerceRule()` 处理这种写法，否则这类书源同样落进「缺少搜索规则」。

### 修复四：Legado 规则语法（四引擎补全）

真实书源的规则写法远比 1.7.0 支持的复杂，本轮把常用语法补齐：

| 写法 | 含义 | 示例 |
|---|---|---|
| `class.x` / `tag.x` / `id.x` | 选择器简写 | `class.result@tag.li` → `.result li` |
| `A@B@C` | 链式子选择器 | `.box@ul@li` → `.box ul li` |
| `.N` / `!N` | 索引 / 排除索引 | `li.1` 第 2 个、`tr!0` 排除表头 |
| `规则##正则##替换` | 取值后替换 | `.title@text##^【.*?】` 去前缀 |
| `规则##正则##替换###` | 只替换第一个 | `##aa##X###` |
| `@css:` `@xpath:` `@json:` | 带 `@` 的前缀 | `@json:$.data.list[*].name` |
| `:正则` | AllInOne 正则 | `:id=(\d+)` |
| `-规则` | 列表倒序 | `-id.list@tag.dd` |
| `text` `html` `owntext` `textnodes` `all` | 终端取值 | `#content@html` |

`##` 切分必须在按 `|` 拆备用规则**之前**做——替换用的正则里常含 `|` 分支，顺序反了会把规则拆坏。

### 修复五：`lib/html.js` 伪类从未生效

排查 `.N` 索引时才发现的陈年 bug：

```js
const pseudoRe = /:(first-child|last-child|nth-child\((\d+)\)|eq\((-?\d+)\))/g;
const kind = p[1];                       // p[1] 是「整段」，含括号里的数字
if (kind === 'nth-child' && ...)         // 永远不相等 → 静默跳过
```

`p[1]` 拿到的是 `nth-child(2)` 而不是 `nth-child`，两个判断永远不成立，
于是 **`:eq()` 与 `:nth-child()` 一直被当作无条件匹配**。
修法：先 `p[1].replace(/\(.*$/, '')` 剥出名字再比。

### 修复六：导入时丢字段

`doImport()` 原来只存四个规则段，把 `charset` / `weight` / `login` 全丢了：

- **GBK 站点**：编码声明没了，搜索回来全是乱码；
- **需登录书源**：`login` 丢了，直接失效。

现在一并保存。

### 修复七：老用户的书源能自愈

1.7.0 已经导入过的书源，库里 `search.url` 就是空的，重新导入还会被 `name|url` 判重直接跳过——
用户只能先删再导。现在 `doImport()` 遇到「已存在但规则为空、而新数据规则完整」时**就地补规则**，
并提示「已补齐 N 个书源的搜索规则」。

### 修复八：缺规则的书源可见

- 导入预览：`searchState()` 区分「缺搜索地址 / 缺列表规则 / 无搜索规则」三态，带 tooltip 说明；
- 书源列表：同样打黄色 `chip.warn` 标签，已导入的坏源不用等搜索失败才发现。

判定标准从 `Object.keys(search).length` 改为**必须同时有搜索地址与列表规则**——
前者对「只写了 name/link 而没写 searchUrl」的书源会误判为正常。

### 报错文案

`该书源未配置搜索规则` → `书源「X」缺少搜索地址：需要 searchUrl 或 search.url`

直接告诉用户缺哪个字段、该去补什么，而不是一句笼统的结论。

### 验证

三层测试全部重跑，数字从 `52 / 59 / 136` 长到：

- `check-extract.js` — **73 项**（+21：Legado 语法全覆盖）
- `check-engine.js` — **84 项**（+25：标准 Legado 书源全链路回归）
- `smoke.js` — **141 项**（+5：真实导入 → 搜索出结果，端到端）

其中冒烟的关键一条是端到端复现用户场景：写一个标准 Legado 书源的 JSON 文件 →
走真实 `parseSourceFile` → 真实导入 → 真实 `searchPool` → 断言出结果且 `failed=0`。

五语言字典 606 → **613 键**（+7：`src.healed` 与三组缺规则文案），五语言无缺项。

### 已知限制（本版新增）

- `@js:` / `<js>` 混排规则、`@put:` / `@get:` 变量、`&&` / `||` / `%%` 组合运算符暂不支持
- `.N` 索引目前按「兄弟节点中的序号」解释，与 Legado 的集合写法 `[1,3:-1:2]` 不完全等价
- 需要 JS 渲染（`webView`）、响应拦截（`loginCheckJs`）的书源仍需后续加内嵌浏览器

## 九、1.7.2 变更说明

> 一句话：**用户拿真实书源回归后发现 1.7.1 的修复还不够**——那份书源照样搜不出东西。
> 本版把它彻底跑通，并顺手补齐 Legado 的 `<js>` 规则引擎。

### 为什么 1.7.1 不够

1.7.1 修的是「顶层 `searchUrl` 被丢弃」，实测 `search.url` 确实正确了，
但用 `星星书源.json` 一搜还是 `count=0`。逐层剥下去，还有**四个更深的根因**：

| # | 根因 | 后果 |
|---|---|---|
| ① | `nodesOf()` 没剥 `@css:` 前缀 | 列表规则变成 `css:div#...` 这个无效选择器，**取到 0 个节点** |
| ② | `<js>` / `@js:` 规则完全不执行 | 书名以外的字段（作者/简介/封面/正文）全空 |
| ③ | 分切规则时把 JS 里的 `\|` 和 `##` 当分隔符 | 脚本被切成几段废代码 |
| ④ | `@text` / `@href` 被当成 `*@field` | 取的是「子节点」而不是「当前节点自身」，目录名被截断 |

### 根因 ①：`@css:` 前缀在列表规则里被吃掉

`nodesOf()` 直接把整串交给 `splitCssField()`，而后者把 `@` 当字段分隔符：

```js
// 输入
'@css:div#recent-content > div[id^="post-"]'
// splitCssField 拆出来
{ sel: 'css:div#recent-content > div[id^="post-"]' }   // ← 前导 @ 被吃掉，剩个 "css:"
```

`css:div#...` 不是合法 CSS 选择器，`select()` 一个也匹配不到。
于是 `bookList` 拿到空数组，`searchSource()` 返回 0 条，
上层 UI 只能显示「搜索无结果，规则可能已失效」——**这就是用户看到的那个「无规则」**。

同一份 HTML 直接 `select()` 是能选中的，问题 100% 在解析侧：

```
div#recent-content                            => 1
div#recent-content > div[id^="post-"]         => 10   ← 直接 select 完全正常
@css:div#recent-content > div[id^="post-"]    => 0    ← 走 nodesOf 就废了
```

**修法**：`nodesOf()` 先 `stripPrefix(splitReplace(s).body, 'css')` 再解析。

```js
const core = stripPrefix(splitReplace(s).body, 'css');
const { sel, idx, excl } = splitCssField(core);
const nodes = sel ? sliceNodes(cssNodes(body, sel), idx, excl) : [];
```

顺带把 `select(parse(body), sel)` 换成 `cssNodes(body, sel)`——后者多一道
`legadoIndexSel()` 改写，`.N` 索引在列表规则里也能用了。

### 根因 ②：新增 `<js>` 规则引擎

那份书源的 5 个字段规则里有 4 个是 JS：

```json
"author": "<js>\nvar t = String(result || '');\nvar m = t.match(/作者[:：]\\s*([^<\\n]{1,24})/);\n...\na\n</js>",
"coverUrl": "<js>'https://a.1006sd.com/template/blogX/static/images/logo.png'</js>",
"content": "<js>\nvar t = String(result || '');\nvar i = t.indexOf('class=\"entry-content\"');\n...\n</js>"
```

引擎原来完全不知道有这回事，把 `<js>...` 当 CSS 选择器去 `select()`，必然取空。

新增 `lib/jsrule.js`，用 Node 的 `vm` 跑在独立上下文里：

```js
function isJsRule(rule) {   // <js>...</js> 与 @js:... 两种写法
  return /^<js>/i.test(rule) || /^@js\s*:/i.test(rule);
}
function runJs(rule, result, env) {
  const ctx = vm.createContext({ result, baseUrl, key, page, book,
    console: { log() {} }, java: { log() {}, ajax: () => '' } });
  // 先直接跑（拿最后一条语句的完成值），不行再包成函数体 + return
  for (const src of [code, `(function(){ ${code}\n })()`]) {
    try {
      const v = vm.runInContext(src, ctx, { timeout: 2000 });
      if (v != null) return String(v);
    } catch (_) { /* 换一种包装再试 */ }
  }
  return '';
}
```

**安全边界**：

- 沙箱里 `require` / `process` / `fs` 都不存在（`typeof require === 'undefined'`，已写成断言）；
- 只注入 `result`（当前内容）、`baseUrl`、`key`、`page`、`book` 几个纯值；
- `timeout: 2000` 强制中断死循环；
- 脚本抛错一律返回空串，不把异常抛给整条搜索链——一个字段坏掉不该拖垮一个书源。

**`result` 的语义**：Legado 里它是「当前规则的输入」。列表项场景下必须给 **outerHTML**
而不是纯文本，因为书源的 JS 常写 `result.match(/<div class="entry-summary">([\s\S]*?)<\/div>/)`，
给文本会让这类正则全部失配。所以 `jsResult()` 对节点取 `htmlOf()`。

### 根因 ③：分切规则要绕开 JS 与正则

`splitReplace()` 找 `##`、`splitAlternatives()` 找 `|`，这两个分隔符在 JS 里到处都是：

```
<js>body.search(/a|b|c/i)</js>
     ↑ splitAlternatives 会切成 ["<js>body.search(/a", "b", "c/i)</js>"]
```

**修法**：两个函数开头都先判 `isJsRule()`，命中就整条原样返回。

```js
function splitAlternatives(rule) {
  const s = String(rule || '');
  if (isJsRule(s)) return [s];      // 脚本内不动刀
  ...
}
function splitReplace(rule) {
  if (isJsRule(rule)) return { body: rule, rep: null };   // ## 不当替换分隔符
  ...
}
```

### 根因 ④：`@text` / `@href` 是「取自身」

Legado 里 `@text` 和 `h3@text` 是**两种完全不同**的东西：

| 写法 | 含义 |
|---|---|
| `h3@text` | 先选 `h3` 子节点，再取它的文本 |
| `@text` | 取**当前节点自己**的全部文本 |

原来的 `splitCssField('@text')` 返回 `{ sel: '*', field: 'text' }`——走的是前者，
只拿到第一个子节点的文字。那份书源的 `ruleToc` 正好这么写：

```json
"chapterName": "@text",
"chapterUrl": "@href"
```

结果目录名被截断（`"第 1 章"` 而不是整段标题）。现在识别出「只有 `@字段` 没有选择器」
的形式，把 `sel` 设成 `this`（`cssNodes()` 见到 `this` 直接返回入参本身）：

```js
const self = /^@([A-Za-z][\w-]*)(?:\.(-?\d+)|!(-?\d+))?$/.exec(s);
if (self && isCssField(self[1])) {
  return { sel: 'this', field: self[1].toLowerCase(), idx, excl, alt: null };
}
```

### 顺带：`kind`（分类）字段打通

那份书源的 `ruleSearch.kind` 是 `@css:.entry-category a@text`，但引擎的
`aliases` 映射里没有 `bookKind → kind`，`makeItem()` 也没抽这个字段——
规则读进来了却从来没被用过。现在补上映射与抽取，搜索结果卡片也会显示分类。

### 验证：拿用户的真实书源跑

**真实网络**（不是桩）：

```
$ node /tmp/e2e-star.js
书源：星星小说
搜索命中 = 10
  · {"name":"【毫末生】第十一卷 几见星斗朝南枝 第四章 拨荡心弦","author":"佚名","kind":"玄幻",
     "link":"https://a.1006sd.com/article.php?id=51356"}
详情 = {"name":"【毫末生】...","author":"佚名"}
目录 = 1 章
  首章 = {"title":"【毫末生】第十一卷 几见星斗朝南枝 第四章 拨荡心弦",
          "url":"https://a.1006sd.com/article.php?id=51356"}
正文 = 10499 字
  开头: "第四章：拨荡心弦\n　　朝议在有些杂乱中进行。..."
```

三层测试数字：

| 测试 | v1.7.1 | v1.7.2 | 增量 |
|---|---|---|---|
| `check-extract.js` | 73 | **95** | +22（JS 引擎 / `@css:` 列表 / 裸字段） |
| `check-engine.js` | 84 | **102** | +18（整份星星书源全链路） |
| `check-star.js` | — | **新增** | 独立全链路脚本，可单跑 |
| `smoke.js` | 141 | **149** | +8（导入 → 搜索 → 字段 → 分类） |

新增夹具 `.devtools/fixtures/star-legado.json`：按用户原件脱敏而成，
域名换成 `star-mock.test`，避免测试联网打真实站点。

冒烟里最关键的两条：

```
PASS  v1.7.2 star: import keeps a valid rule set  — added=1 ok=true key=src.rule warn=false
PASS  v1.7.2 star: js rules produce real field values  — author=张三 author2=李四 kind=玄幻 intro=true
PASS  v1.7.2 star: bare @text/@href give full title and absolute url  — tocTitle="书名甲"
PASS  v1.7.2 star: js content rule yields body text without footer  — len=97 body=true noFooter=true
```

### 已知限制（本版更新）

1.7.1 里「`@js:` / `<js>` 混排规则暂不支持」这条**已经不再成立**，本版支持了。
仍然不支持的是：

- `@put:` / `@get:` 变量、`&&` / `||` / `%%` 组合运算符
- `.N` 索引按「兄弟节点中的序号」解释，与 Legado 的集合写法 `[1,3:-1:2]` 不完全等价
- 需要 JS 渲染（`webView`）、响应拦截（`loginCheckJs`）的书源仍需后续加内嵌浏览器
- JS 沙箱只提供 `result` / `baseUrl` / `key` / `page` / `book` 与空的 `java` 对象，
  书源若依赖 `java.ajax()` 真发请求，目前返回空串


## 十、技术实现

### 架构

```
主进程 (main.js) —— 74 个 IPC 处理器，统一返回 { ok, data|error }
├── 窗口与原生菜单（随语言重建）
├── 自定义特权协议 folio-file://  →  资料库文件安全读取（含正确 MIME / Range）
├── 网络抓取（超时控制 + 字符集纠正 + net.fetch 走系统代理与证书库）
└── 退出前 WebDAV 自动同步钩子（before-quit → 备份 → PUT）

预加载 (preload.js)
└── contextBridge 暴露 78 个受限方法，渲染层无 Node 权限

渲染层 (src/)
├── i18n.js        五语言字典（613 键 × 5）
├── state.js       设置与书库状态、书架筛选排序、搜索结果筛选
├── library.js     四视图渲染、多选、详情
├── reader.js      章节阅读、排版调节、进度持久化
├── comic.js       漫画阅读器（无缝竖滑、缩略图、进度）
├── audiobook.js   有声书播放器（倍速、音量、定时、章节）
├── privacy.js     隐私空间（PBKDF2 密码锁、隔离视图）
├── sources.js     书源导入管理、登录验证、在线搜索、详情与下载到目录
├── zlib.js        Z-Library 面板（域名探测、登录、检索下载）
├── importer.js    微信读书 / 喜马拉雅扫码导入 + Kindle SMTP 推送
├── settings.js    主题、护眼、壁纸、字体、存储、下载缓存、备份、WebDAV
├── icons.js       52 个内联 SVG 图标
└── app.js         外壳交互、提示、对话框

解析与网络层 (lib/) —— 全部零依赖
├── zip.js           ZIP 解包（EOCD + 中央目录 + inflateRaw）
├── zipwrite.js      ZIP 打包（local header + 中央目录 + CRC32 + deflate）
├── epub.js          EPUB 解析（dc:date → 年份）
├── comic.js         CBZ/ZIP 页面清单 + PDF 图像流提取
├── text.js          编码嗅探 + 章节切分 + 字数统计
├── audio-meta.js    音频时长与标签
├── html.js          HTML 解析 + CSS 选择器子集
├── extract.js       统一字段抽取器（CSS / XPath / JSONPath / 正则 四引擎 + 匹配度 + 聚合）
├── source-engine.js 书源规则引擎（请求、并发、详情、目录、正文、换源、批量校验）
├── smtp.js          SMTP 客户端（STARTTLS + AUTH PLAIN/LOGIN + 附件）
├── webdav.js        WebDAV 客户端（PROPFIND / MKCOL / PUT / GET / DELETE）
├── platforms.js     微信读书 / 喜马拉雅 二维码登录与书架
├── zlib.js          Z-Library 域名探测、登录、检索、下载
└── store.js         资料库读写（原子写）、缓存统计、备份与还原
```

### 安全设计

- `contextIsolation: true` + `nodeIntegration: false`，渲染层无法直接触碰文件系统
- 所有文件访问经由 `folio-file://` 特权协议，做根目录前缀校验，杜绝目录穿越
- 页面启用 CSP，仅放通本地资源与自建协议（含 `font-src`）
- 书源抓取走主进程，带超时中断，不执行来源页面脚本
- 隐私空间密码用 PBKDF2-SHA256（120,000 次迭代 + 16 字节随机盐）存储，只存哈希
- 音频读取实现标准 `Range` 分段响应，仅限资料库根目录内的白名单扩展名

### 关键数据

| 项目 | 数值 |
| --- | --- |
| 代码规模 | 16,100 行（含界面与样式） |
| 运行时第三方依赖 | **0** |
| 主进程 IPC 处理器 | 74 个，桥接层暴露 78 个方法 |
| 多语言词条 | 613 × 5 语言，全量对齐 |
| 图标集 | 52 个内联 SVG |
| 自动化断言 | 298 项（73 + 84 + 141），全部通过 |
| 界面截图 | 23 张 |

---

## 十一、运行与打包

### 开发运行

```bash
npm install
npm start
```

### 打包

```bash
npm run dist:mac        # macOS：arm64 + x64 双架构 DMG
npm run dist:win        # Windows：x64 便携版 exe
```

产物输出到 `dist/`：

| 文件 | 说明 |
| --- | --- |
| `Folio-1.7.0-arm64.dmg` | Apple Silicon 安装包 |
| `Folio-1.7.0.dmg` | Intel 安装包 |
| `Folio-1.7.0-portable.exe` | Windows 便携版，免安装 |

> 当前构建未做代码签名。首次打开 macOS 版请在「系统设置 → 隐私与安全性」中允许运行；Windows 版可能触发 SmartScreen 提示，选择「更多信息 → 仍要运行」即可。

### 自动化验证

项目内置四套自检脚本（仅在设置环境变量时触发，不影响正常启动）：

```bash
# 功能回归：136 项断言，覆盖解析、视图、排序、筛选、多语言、壁纸自愈、阅读器、
# 导航、主题、字体、漫画竖滑、有声书全链路、隐私空间状态机、书源筛选与登录、
# 有声书模块分类、独立搜索模块、侧栏徽标重算、macOS 浮层顶栏让位，
# v1.4.0 的搜索筛选/排序、下载目录落盘、缓存分区口径、备份打包与还原、
# 平台导入卡片与 SMTP 表单、Z-Library 域名探测 IPC 契约，
# v1.5.0 的书源文件三种 JSON 格式解析、坏输入可读报错、对话框原始值契约，
# v1.6.0 的菜单顺序、默认落地页、书源两级目录、搜索模块在线书源检索，
# 以及 v1.7.0 的精准/模糊切换、并发线程控制、批量校验与失效清理、换源候选块
FOLIO_SMOKE=1 npx electron . --no-sandbox --disable-gpu

# 抽取引擎单测：52 项，四引擎 + 备用规则 + 匹配度 + 聚合
node .devtools/check-extract.js

# 书源引擎单测：58 项，用桩网络层跑 GET/POST/模板/charset/并发/聚合/换源/校验，不联网
node .devtools/check-engine.js

# 界面截图：生成 23 张关键页面截图到 .devtools/shots/
FOLIO_SMOKE=1 FOLIO_RENDER=1 npx electron . --no-sandbox --disable-gpu

# 生成漫画测试素材（CBZ 12 页 / PDF 8 页）
python3 .devtools/make-comic-fixture.py
```

---

## 十二、数据存储

所有数据保存在本机，不上传任何服务器：

| 平台 | 位置 |
| --- | --- |
| macOS | `~/Library/Application Support/Folio/library/` |
| Windows | `%APPDATA%\Folio\library\` |

目录结构：

```
library/
├── index.json      书目、分组、书源、全部设置
├── books/          章节正文 / 漫画页面清单
├── text/           提取的文本素材
├── covers/         封面图（漫画取第一页）
├── audio/          有声书音频与语音素材
├── comics/         漫画解包页面（<id>/00001.jpg）
├── fonts/          自定义字体 + fonts.json 元数据
├── avatars/        头像（含缩略图缓存）
├── wallpapers/     背景壁纸
├── backups/        完整备份包（folio-backup-*.zip）
└── tmp/            导入过程临时文件
```

设置页提供「打开资料库目录」「打开缓存目录」「清理中转文件 / 全部缓存」入口；`backups/` 里的包可一键还原，也可另存到任意位置。开启 WebDAV 自动同步后，每次退出前会先往这里添一份备份再推送到远端。

---

## 十三、隐私说明

- 无账号体系，无遥测，无行为上报
- 所有书籍、笔记、进度、壁纸、字体仅存于本机
- 仅在**主动触发网络操作**时才会发起请求，包括：书源搜索与登录验证、在线书籍下载、微信读书 / 喜马拉雅扫码登录、Z-Library 域名探测与检索、Kindle SMTP 发信、WebDAV 上传
- 上述请求的目标就是你自己填写的书源地址、平台、SMTP 服务器或 WebDAV 服务器，Folio 不向任何自建服务回传数据
- 账号密码、Cookie、SMTP 授权码只写入本机 `index.json`，不做二次上传，也不参与备份包之外的任何同步
- WebDAV 的「自动同步」默认关闭；开启后仅在应用退出前上传一次完整备份到你指定的目录
- 卸载应用不会自动删除资料库目录，可手动清理

---

## 十四、已知限制

- 书源规则引擎覆盖 CSS / XPath / JSONPath / 正则 / JavaScript 五种规则，
  但 JS 沙箱只注入 `result` / `baseUrl` / `key` / `page` / `book`，书源依赖 `java.ajax()` 真发请求时返回空串
- EPUB 仅解析文字与基础元信息，不渲染固定版式（EPUB3 Fixed Layout）与内嵌样式
- 有声书不含语音转文字，也不支持章节内嵌标记（cue / chapter）跳转
- 隐私空间忘记密码无法找回，只能清空重设
- 漫画暂不支持 CBT（TAR 打包），需转为 CBZ 或 PDF；PDF 仅提取内嵌位图，纯矢量绘制页无法还原
- 漫画缩略图在超过 400 页时自动关闭渲染，以保证滚动流畅
- 字体文件超过 40 MB 会被拒绝导入
- 微信读书与喜马拉雅依赖其网页端接口，平台改版可能导致扫码或拉书架失效；此时可用「粘贴 Cookie」兜底
- 平台导入只登记元数据（书名、作者、封面、进度），不抓取正文，正文本地化仍需回到原平台
- Kindle 推送需要发件邮箱开启 SMTP 服务并使用「授权码」而非登录密码；附件超过 50 MB 会被拒绝
- Z-Library 的可用域名随时变化，「检测可用域名」结果只代表当下的网络环境；域名全部不可达时需换网络或自备代理
- WebDAV 上传大小为整包体积，网速慢时退出前的自动同步会明显延长关闭时间
- 备份还原是**覆盖式**的，会清空当前资料库后重建，操作前请先另存一份
- 未做代码签名与公证，首次运行需手动放行
