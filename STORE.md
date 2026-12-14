# Chrome 网上应用店上架素材

> 直接复制到开发者后台对应字段即可。

---

## 基本信息

- **名称（Name）**：小红书话题自动识别助手
- **简称（Short name）**：小红书话题助手
- **分类（Category）**：生产效率 / Productivity
- **语言**：简体中文（zh-CN）
- **单次使用权限说明**：扩展仅在你主动点击图标、且停留在小红书创作平台时运行。

### 一句话简介（Summary，最多 132 字符）
```
自动把剪贴板里的正文和 #话题 一键填入小红书发布页，并逐个把话题选中为蓝色官方标签，省去手动逐个点击。
```

### 详细描述（Description）
```
小红书话题自动识别助手，帮内容创作者把排版效率拉满。

【它能做什么】
1. 打开弹窗自动读取剪贴板，正文、标题、话题一次填好；
2. 自动识别「## 标题 / ## 正文」格式，把标题填进发布页标题框；
3. 正文按顺序逐段填入，并保留原有的换行与段落；
4. 自动把每个 #话题 选中为小红书官方蓝色话题标签，不用再手动点联想；
5. 可选一键勾选「原创声明」；
6. 【批量排期】开启定时器后，第 1 篇立即发布，之后每发完一篇手动 +1，下一篇自动设定时到「次日 09:00」，适合 AI 批量生成、一天发一篇的节奏。

【适合谁用】
- 经常在小红书发笔记的创作者、自媒体运营；
- 觉得「打一个 # 还要在弹出的列表里点一下」很繁琐的人。

【隐私承诺】
- 扩展只在你主动点击图标时运行；
- 只在小红书创作平台（creator.xiaohongshu.com）生效；
- 不收集、不上传任何内容，所有数据只在你本地浏览器处理。

【使用方法】
1. 复制好带 #话题 的正文；
2. 打开小红书「发布笔记」页；
3. 点扩展图标 → 确认插入即可。
```

---

## 英文（备用，面向国际/双语审核更快）

- **Name**：Xiaohongshu Topic Auto-Filler
- **Summary**：
```
Auto-fills your copied text and #hashtags into Xiaohongshu's publishing editor, selecting each topic as an official blue tag automatically.
```
- **Description**：
```
Xiaohongshu Topic Auto-Filler helps creators post notes faster.

* Opens the popup and reads your clipboard automatically.
* Parses "## Title / ## Body" sections and fills the title field.
* Inserts body text paragraph by paragraph, preserving line breaks.
* Selects each #hashtag as an official blue topic tag automatically.
* Optionally checks the "Original Declaration" switch.
* Batch scheduling: with the timer on, the first note posts instantly, and each following note auto-schedules to 09:00 the next day — great for AI-generated batches, one post a day.

Privacy: runs only when you click the icon, only on creator.xiaohongshu.com. No data is collected or uploaded.
```

---

## 权限声明（Privacy Practices 后台要填）

| 权限 | 用途说明 |
|---|---|
| `clipboardRead` | 仅在你主动点击扩展图标时读取剪贴板，用于填充正文。内容不离开你的浏览器。 |
| `activeTab` / `scripting` | 在你点击图标的当下，向当前小红书发布页注入脚本以填入正文和话题。 |
| `storage` | 仅在本地浏览器保存「排期定时器」的开关状态与计数，用于刷新页面后继续排期。不上传、不离开你的设备。 |
| `host_permissions: creator.xiaohongshu.com` | 仅在小红书创作平台生效，不在其他网站运行。 |

**数据收集声明**：本扩展**不收集**任何用户数据（无遥测、无统计、无上传）。后台 Data Privacy 勾选「不销售/收集任何数据」。

---

## 需要你自己准备的

- 截图 1~3 张（**1280×800** 或 **640×400** PNG/JPG）：
  1. 弹窗界面长这样（可在弹窗打开时用系统截图）；
  2. 小红书发布页，正文和蓝色话题已自动填好的效果。
- 营销小图（可选，440×280）：展示「一键填入前后对比」。
- 隐私政策公开 URL（见下 `PRIVACY.md`，挂在 GitHub Pages / 自己的网站即可）。
