# Embodied Space · 具身智能研究坐标系主页

纯静态、数据驱动的个人具身智能研究主页：首页以**直角坐标系（X 轴场景 × Y 轴算法）**悬浮于重庆山城动漫实景之上，同时内置**详细矩阵页**、**同列多算法对比**、**跨场景汇总**与**多视角复盘抽屉**。

## 目录结构

```text
embodied-space/
├── index.html                # 页面入口
├── css/style.css             # 磨砂玻璃与动画样式
├── js/app.js                 # 交互逻辑（自动加载 JSON，支持真实 MP4 与占位轨迹回退）
├── data/experiments.json     # 唯一需要日常维护的实验数据文件
├── assets/bg.jpg             # 首页重庆山城木质长阶梯动漫背景图
├── scripts/compress_video.sh # 本地 ffmpeg 视频压制脚本
├── videos/                   # 轻量本地测试视频目录（大量视频建议托管到 Cloudflare R2）
└── .nojekyll                 # 禁用 GitHub Pages 默认 Jekyll 解析
```

## 本地预览

由于网页通过 `fetch` 读取 `data/experiments.json`，请用本地静态服务打开（不要直接双击 `index.html`）：

```bash
cd embodied-space
python3 -m http.server 8000
# 浏览器打开 http://localhost:8000
```

## 日常如何新增实验与替换真实视频

1. 编辑 `data/experiments.json`，在 `experiments` 数组里追加一条记录：
   - 填写 `domain`（`manipulation` / `locomotion` / `wholebody`）、`algorithm`、`scenario`、`env`（`Real` / `Sim`）、`successRate`、`freq`、`summary`、`notes`。
   - **填入真实视频**：将压制后的 MP4 链接（如 Cloudflare R2 外链或 `./videos/xxx.mp4`）填入 `previewVideo`（用于矩阵卡片与同列对比）和 `viewVideos`（数组顺序与 `views` 一一对应，用于详情抽屉多视角切换）。未填视频链接时自动回退为内置轨迹动画。
2. 也可以在网页右上角点「记录实验」可视化录入，然后点「数据结构」复制完整 JSON 覆盖保存回 `data/experiments.json`。

## 压制机器人录屏

```bash
./scripts/compress_video.sh ~/raw/rollout.mp4 manip-vla-plug-real
```

## 部署上线（免费 HTTPS）

### 方案 A：GitHub Pages

```bash
cd embodied-space
git init -b main
git add .
git commit -m "init: embodied space research homepage"
git remote add origin git@github.com:<你的用户名>/<你的用户名>.github.io.git
git push -u origin main
```

在仓库 `Settings → Pages` 中将 Source 设为 `Deploy from a branch`，分支选 `main` / `/(root)`，等待 1–2 分钟即可通过 `https://<你的用户名>.github.io` 访问。

### 方案 B：Cloudflare Pages（推荐，国内访问更快）

登录 Cloudflare Dashboard → **Workers & Pages → Create → Pages → Connect to Git**，选择上述仓库，框架选 `None`、构建命令留空、输出目录填 `/`，点击部署即可。
