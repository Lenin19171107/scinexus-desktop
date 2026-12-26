# SciNexus · 科研枢纽图标与生成方式

## 设计

SciNexus 使用独立原创图标，不再沿用上游 OpenScience 的原子标志或蓝色折角。

- 外轮廓是极小圆角的方形（256 画布上 `rx=11`），采用黑灰金属渐变、顶部银光与银色描边。
- 中心是连接节点组成的字母 **N** 与枢纽：粗银白轨道连接左上—左下、右上—右下，以及左上—中央枢纽—右下的主对角线；右上与左下为科技蓝节点，并通过细蓝线与中央蓝色枢纽相连。
- 主稿在两侧立柱中点加入小蓝色连接节点；16 / 24 px 小尺寸稿件省略次要细节并加粗主体，保留 N、中央枢纽和蓝白节点层级。
- 图标不使用字体、外链或位图，全部由 SVG 矢量图形构成。

该图标为 SciNexus 项目原创，未复制上游 OpenScience 原子标志或喜鹊官方标志。目录内遗留的 `openscience-mark*.svg` 仅作为旧品牌过渡与历史记录保留，新生成脚本不会读取。相关来源与过渡说明见 [`../TRADEMARKS.md`](../TRADEMARKS.md) 与 [`../NOTICE`](../NOTICE)。

## 源文件

- `scinexus.svg`：主稿，画布 256，默认输出尺寸为 1024，用于 32 px 及以上、启动页与配置中心。
- `scinexus-24.svg`：24 px 像素稿，用于 20 px 和 24 px 以及喜鹊插件小图标。
- `scinexus-small.svg`：16 px 像素稿，加粗 N 轨道与节点，用于 16 px。
- `build-icons.cjs`：离屏生成脚本。使用桌面工程自带的 Electron 渲染，不需要联网或安装额外依赖。

## 重新生成

在 `openscience-enhanced` 目录下运行：

```powershell
Start-Process -FilePath '.\desktop\node_modules\electron\dist\electron.exe' -ArgumentList '.\artwork\build-icons.cjs' -Wait
```

Electron 是图形程序，直接调用会立刻返回，所以这里用 `-Wait` 等它生成完。脚本会更新以下文件：

- `artwork/exports/scinexus-<尺寸>.png`：16、20、24、32、40、48、64、128、256、512、1024 px 的透明 PNG，包含 `scinexus-256.png`。
- `artwork/preview.png`：深色与浅色背景下各尺寸的校样图。
- `desktop/build/icon.png`：1024 × 1024 的 PNG。
- `desktop/build/icon.ico` 和 `desktop/src/runtime/openscience.ico`：同一份 9 帧 ICO（16–256 px），用于安装包、快捷方式、任务栏、托盘和窗口标题栏。
- `desktop/src/splash/brand.svg`：`scinexus.svg` 主稿的副本，供启动页、配置中心和工作区入口卡片使用。

只有生成失败时才会写 `build-error.log`。喜鹊插件仓库的 `icon.svg` 由 `scinexus-24.svg` 另行同步，之后在插件目录执行 `node sync-icon.mjs`，不在本脚本写入范围内。

## 历史版本

`archive/0.1.1-verdigris/` 保存了 0.1.0–0.1.1 使用的青绿色图标，只作为历史记录，构建时不会引用或修改。
