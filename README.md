# bili-ad-filter

一个清理 B 站广告的独立用户脚本（userscript），通过 **Tampermonkey（篡改猴）** 加载。

- **首页**：隐藏信息流广告卡、顶部大轮播，统一网格行高
- **视频页**：隐藏播放器下方长条广告、右上小卡广告、右侧栏底部横幅、推荐列表里的社区推广卡、弹幕区贴片广告容器

全部用**隐藏**而不是删除 DOM——`remove()` 会绕开 Vue 的更新机制，留下永远空着的「幽灵格子」。

---

## 安装

### 1. 安装 Tampermonkey

在 Edge / Chrome 扩展商店搜索 **Tampermonkey（篡改猴）** 并安装。

### 2. 安装脚本

任选一种：

**方式 A（推荐）**：打开 Tampermonkey 面板 →「创建新脚本」，清空模板，把 [`bili-ad-filter.user.js`](bili-ad-filter.user.js) 的全部内容粘贴进去，按 `Ctrl+S` 保存。

**方式 B**：在浏览器地址栏打开本仓库的 `bili-ad-filter.user.js` 原始文件地址（raw），Tampermonkey 会自动弹出安装页。

> 脚本未声明 `@updateURL` / `@downloadURL`，不会自动拉取更新；仓库更新后需要手动重新安装或粘贴新版。

安装后打开 https://www.bilibili.com 刷新页面即可生效。脚本只在 `www.bilibili.com` 上运行（`@match` 限定），不会访问其他站点。

> 本脚本不依赖 Bilibili Evolved，可与它共存；如果发现两者行为冲突，可禁用 Evolved 的 `clear-home` 组件。

---

## 工作原理

### 首页广告识别：双条件

同时满足才算广告卡：

1. 卡片统计文字为「广告」或「赞助」；
2. 卡片内链接指向 `cm.bilibili.com`（B 站商业推广域）；

并且不包含 `/video/BV...` 链接。单靠文字或单靠域名都可能有误判，两者同时成立才隐藏。

### 隐藏与不删除

- 隐藏的卡片标记 `data-bili-ad-hidden="1"`；
- Vue 重渲染后可能出现「外壳可见、内容全隐藏」的孤儿空壳，脚本会再打上 `data-bili-ghost="1"` 并隐藏；
- 空壳靠 CSS `:empty` / `:has()` 兜底。

### 行高自适应

首页网格行高不写死：脚本按**实测封面高度**算出行高，写入 CSS 变量 `--bili-row-h`：

```
行高 = 封面高 + info 上边距 10 + 标题 3 行 66 + 底部信息 17 + 余量 6
```

窗口宽度变化时会重算。同时把视频标题放开到 3 行（B 站默认 2 行），避免长标题被截断、下方作者行上移看起来像被压住。

### 视频页广告

以 B 站统一的广告标记 `.ad-report` 为主锚点，细分：
`strip-ad` / `left-banner` / `right-bottom-banner` / `ad-floor-exp`；右上角小卡用 `.video-card-ad-small`；推荐列表里的推广卡用 `.video-page-special-card-small`；弹幕区的贴片广告容器用 `.slide-ad-exp` / `.slide-gg`。

视频页广告是动态插入的，脚本同时用 CSS + `document` 级 `MutationObserver` + 2 秒轮询兜底。

### 动态页面

B 站是 SPA，路由切换时脚本会重建观察者：拦截 `history.pushState` / `replaceState`，并监听 `popstate`、定时检查容器是否被重建。

---

## 配置

脚本顶部的 `CONFIG`：

| 项 | 默认 | 说明 |
|---|---|---|
| `hideCarousel` | `true` | 隐藏首页顶部大轮播。设为 `false` 可恢复 |
| `cleanVideoPage` | `true` | 处理视频页广告。设为 `false` 可关闭 |
| `debug` | `true` | 在控制台输出清理日志（`console.log` 前缀 `[bili-ad-filter]`） |
| `throttleMs` | `200` | 批量处理的节流毫秒数 |
| `maxPasses` | `6` | 单次调度内最多连续跑几轮 |

---

## 回退 / 卸载

- **完全撤销**：在 Tampermonkey 里禁用或删除本脚本，刷新页面即可（注入的 `<style>` 会随刷新消失）。
- **只恢复顶部轮播**：把 `CONFIG.hideCarousel` 改成 `false`。
- **只关闭视频页处理**：把 `CONFIG.cleanVideoPage` 改成 `false`。

---

## 已知限制

- 规则依赖 B 站页面结构（类名、`cm.bilibili.com` 推广域名）。B 站改版后可能需要更新选择器。
- 隐藏顶部轮播同时会隐藏其中的运营内容（番剧/活动推荐）。
- 脚本只做视觉隐藏，不拦截网络请求，广告资源仍可能被下载。
- 播放器内 `bpx-player-adv-dm-wrap` 弹幕广告预留层**不处理**——实测它常常是空元素，隐藏没有收益，反而可能误伤。
- `@grant none`，不请求任何额外权限；不读取 cookie、不发起网络请求。

---

## 许可证

[MIT](LICENSE) © 2026 Misakadoge
