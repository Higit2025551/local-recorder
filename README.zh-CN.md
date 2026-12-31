<div align="center">

<img src="./extension/icons/128.png" width="84" height="84" alt="Local Recorder 图标"/>

# Local Recorder · 本地录屏

**一键录屏，拖出即用。**  
极致轻量（整包约 36 KB）、100% 离线断网的浏览器录屏与录音扩展——原生直出可拖进度条的 MP4/WebM、录完直接把文件拖到桌面或微信、实时声音电平防静音、支持暂停与一键截 PNG。

[English](README.md) · [简体中文](README.zh-CN.md)

</div>

<img alt="Local Recorder 中文界面预览" src="./docs/screenshots/ui-preview-zh.png" width="100%">

---

## 为什么做这个？

市面上很多浏览器录屏工具要么强制注册传云端、要么拖着几十 MB 的转码内核，而纯原生录屏又常踩几个老大难坑：`.webm` 拖不动进度条、录完半小时才发现忘勾声音白录了、录一半没法暂停、误关标签页整段丢失。

**Local Recorder** 把无关花哨全砍掉，只把核心体验磨到极致（**0 第三方依赖、0 后台常驻、整包 ~36 KB**）：

- **高辨识度极简图标 + 一键唤起**：哑光纯黑 + 一笔纯白极简视口框 + 激光红芯，在深浅工具栏里一眼找到；录制中显示红色 `REC` / 暂停显示琥珀色 `II` 角标；支持快捷键 `Alt+Shift+R`。
- **录完直接“拖出来就用”**：停录瞬间自动保存到下载目录，同时在页面生成**可拖拽文件卡片**（Chromium 原生 `DownloadURL`），按住直接拖到桌面、文件夹、微信、Slack 或剪辑软件里即可使用。
- **不卡顿、可拖进度条（零 FFmpeg.wasm）**：优先直出通用性最好的 `MP4 (H.264/AAC)`；回退 `WebM (VP9/Opus)` 时内置 2.5 KB 纯 JS EBML 头部修补器，停录后 `< 5 ms` 写入真实时长（不拷贝视频帧），进度条丝滑拖动。
- **实时声音电平条防“白录静音”**：内置原生 `AnalyserNode` 实时绿色波动条，一开口或视频一响就能确认录到了声音；系统音 + 麦克风混录自动过柔和防爆音压缩器，绝不产生啸叫回声。
- **3 档清晰预设 + 纯音频模式**：`省流网课 15fps` / `标准 30fps` / `丝滑高清 60fps` / `仅录声音`（取消勾选系统音时直接录麦，连共享弹窗都不弹）。
- **随时暂停/继续 + 一键截 PNG**：录制中按 `P` 暂停/继续（自动剔除暂停时长）；按 `S` 随时截取当前高清 PNG 图片，录完回放也能逐帧截图。
- **OPFS 本地防丢盘**：边录边流式写入浏览器私有磁盘空间，长录制不撑爆内存；意外崩溃或误关页面重开可一键找回录像。
- **智能标签页（播完自动停止）**：在课程/视频页点一下扩展图标即可绑定，开录后视频播完自动停录并保存（录制时声音照常播放）。
- **中英双语界面**：自动跟随浏览器语言，右上角一键切换。

---

## 30 秒安装

### Chrome / Edge / Brave / Arc / Opera 等所有 Chromium 浏览器

1. 在 [Releases](../../releases) 下载最新的 `local-recorder-v2.0.0-chrome-edge.zip` 并解压（或直接克隆本仓库使用 [`extension/`](./extension) 目录）。
2. 地址栏输入 `chrome://extensions`（Edge 输入 `edge://extensions`）。
3. 打开右上角 **开发人员模式** → 点击 **加载解压缩的扩展** → 选择包含 `manifest.json` 的文件夹。
4. 在工具栏固定 **Local Recorder** 图标，点一下即用。

### Firefox

1. 运行 `python build-package.py`（或下载 `local-recorder-v2.0.0-firefox.zip`）。
2. 打开 `about:debugging#/runtime/this-firefox` → **临时载入附加组件** → 选择解压后的 `manifest.json`（手动录屏、声音电平、WebM 进度条修复、截图与导出全部可用；Chromium 专属的智能标签页自动隐藏）。

---

## 隐私安全与合规说明

- **浏览器级硬断网**：`recorder.html` 声明了 `Content-Security-Policy: connect-src 'none'`，代码层面无法发出任何网络请求、绝不上传画面与声音。
- **最小权限原则**：不申请全站读取权限，不扫描浏览历史。
- **版权与合规边界**：完全尊重浏览器原生 DRM 加密保护，不提供任何绕过手段。请仅用于个人学习记录、软件操作演示及已获授权的内容录制，并遵守当地版权与录音知情同意法规。

---

## 本地测试与打包

```bash
node --test tests/webm-fix.test.cjs tests/recorder.test.cjs tests/course.test.cjs
python build-package.py
```

## 开源协议

[MIT](LICENSE)
