# SciNexus · 科研枢纽图标与生成方式

## 星航 · Starways

月白色导航星代表 SciNexus。上方的浅天蓝星、右下的银蓝星、左下的蓝紫星分别代表模型、研究与工具，位置呼应仓库封面上的三组星座。三条弧形航道汇向中央，表达“连接模型、工具与研究”。

大图中能看到远处的星群和轨道；小图省略背景线网，保留导航星和三条航道。三份原稿均为独立 SVG，不依赖字体或外部图片。来源说明见 [TRADEMARKS.md](../TRADEMARKS.md) 与 [NOTICE](../NOTICE)。

## 源文件

- `scinexus.svg`：主稿，画布 256，默认输出尺寸为 1024，用于 48 px 及以上、启动页与配置中心。
- `scinexus-24.svg`：用于 20、24、32 和 40 px，以及喜鹊插件小图标。
- `scinexus-small.svg`：16 px 托盘专用稿。
- `build-icons.cjs`：离屏生成脚本。使用桌面工程自带的 Electron 渲染，不需要联网或安装额外依赖。

## 重新生成

在 `desktop` 目录安装依赖并准备好 Electron 后，从仓库根目录运行：

```powershell
Start-Process -FilePath '.\desktop\node_modules\electron\dist\electron.exe' -ArgumentList '.\artwork\build-icons.cjs' -WindowStyle Hidden -Wait
```

Electron 是图形程序，直接调用会立刻返回，所以这里用 `-Wait` 等它生成完。脚本会更新以下文件：

- `artwork/exports/scinexus-<尺寸>.png`：16、20、24、32、40、48、64、128、256、512、1024 px 的透明 PNG，包含 `scinexus-256.png`。
- `artwork/preview.png`：深色与浅色背景下各尺寸的校样图。
- `desktop/build/icon.png`：1024 × 1024 的 PNG。
- `desktop/build/icon.ico` 和 `desktop/src/runtime/openscience.ico`：同一份 9 帧 ICO（16–256 px），用于安装包、快捷方式、任务栏、托盘和窗口标题栏。
- `desktop/src/splash/brand.svg`：`scinexus.svg` 主稿的副本，供启动页、配置中心和工作区入口卡片使用。

只有生成失败时才会写 `build-error.log`。喜鹊插件仓库的 `icon.svg` 由 `scinexus-24.svg` 另行同步，之后在插件目录执行 `node sync-icon.mjs`，不在本脚本写入范围内。

## 历史版本

此前的 N 形标志保留在 Git 标签 `v0.4.0` 中。
