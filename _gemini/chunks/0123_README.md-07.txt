导出上限（3840×2160、60fps、15 分钟、全局互斥）与 ffmpeg 查找顺序属于宿主行为，不属于契约，可能调整。

### 依赖 ffmpeg（导出类模组）

- 查找顺序：`FOLIA_FFMPEG_PATH` 环境变量 → 应用目录下 `ffmpeg-8.1.2/ffmpeg(.exe)` → 打包资源目录下 `ffmpeg/ffmpeg(.exe)` → 系统 PATH。
- 需要**完整** ffmpeg（`rawvideo` demuxer、`prores_ks` 或 `libvpx-vp9`、MOV/WebM 封装）。应用自带的 `ffmpeg-audio/`
  只含 FLAC/WAV 音频转码，不能用于导出。
- 输出目录：`视频/Folia Exports`。透明通道：Windows 完整支持；Linux/macOS 下可能不含 Alpha，返回值里会有警告。

## 实验接口

选用方式：清单 `"experimental": ["omni.providers"]`，然后 `folium.experimental['omni.providers']`。

**`omni.providers`**：注册一个在线音乐源，宿主把它适配成内置 provider 的形状（搜索、播放、歌词）。
provider id 为 `folium.<modid>.<id>`；歌曲的 `mediaId` 就是模组自己的歌曲 id，模组停用后队列里的歌只是暂时不能播放。

```js
folium.experimental['omni.providers'].register({
  id: 'radio', displayName: 'My Radio',
  search: async (query, { limit, offset }) => ({ items: [{ id, title, artists: [...] }], hasMore: false }),
  getAudioUrl: async (song, quality) => ({ url }),
  getLyrics: async (song) => ({
    main: { format: 'lrc', text: lrc, translationText: tlrc },
    wordByWord: { format: 'ttml', text: ttml },
  }),
});
```

`getLyrics` 返回的 `FoliumLyricsResult` 是稳定形状（1.4），`omni.providers` 本身仍是实验接口：

- 两条轨道都是[歌词原文](#歌词原文14)。
  - 有 `wordByWord` 时显示它；它解析失败或解析不出任何一行时，退回 `main`。
  - `wordByWord` 没带翻译、罗马音时，沿用 `main` 的。
- `isPureMusic: true` 时显示纯音乐视图，忽略两条轨道。
- `chorusRanges: [{ startTime, endTime }]` 是歌词时间（秒），落在区间里的行显示副歌效果，最多 64 段。
  - 没给时，宿主按重复的行自动识别。
  - TTML 的 `songPart` 标记优先于这两者。
- 1.3 的 `{ lrc, translationLrc }` 仍然可用，按纯 LRC 解析，和 1.3 完全相同。这个形状从 1.4 起废弃，Folium 2 移除。

注册的音源在界面上可以选为当前音源（1.4）：

- 它出现在首页右下角的音源切换器里，标着「无需登录」，点一下就切过去。和切换内置音源一样，会先确认清空当前在线播放和队列。
  - 切换器、搜索浮层的来源按钮显示 `shortName`，没有时显示 `displayName`；头像是它的首字母。
- 切过去之后，首页搜索框和搜索浮层都搜这个音源。
- 首页的歌单、专辑、电台三个标签禁用，显示「将在 Folium v2 支持」的占位和一个「搜索歌曲」按钮。曲库能力留给 Folium v2 完整的 provider 接口。
- 模组被停用、加载失败或在网页版运行时，已选中的它会回到网易云，并且记住这个结果；重新启用模组后要再切一次。
  这一点和[缺失条目](#缺失条目)里的歌词动画、背景不同，那些选择会保留。

**`omni.hooks`**：`folium.experimental['omni.hooks'].on('lyricsResolved' | 'audioSourceResolved', handler)`，
或者直接 `folium.events.on('omni.…')`（未选用时抛错）。

**`ponder.targets`**：往思索（应用内教程）注册表加目标，定义直接沿用宿主的 `PonderTargetDefinition`
（`src/types/ponder.ts`），id 带 `<modid>:` 前缀。目标是纯数据：场景、骨架框（`anchors`）和时间线（`steps`：
字幕、光标、按键、拖动、高亮、显隐），画面、播放控制、导航页和悬停提示都由宿主渲染，不需要任何外部库。
完整样例见 `visualizer52hz/ponder.mjs`。只在主窗口可用（导出窗口里访问会抛错），注册前先判断
`folium.env.context === 'main'`。

- **文字字段**（目标的 `titleKey` / `summaryKey`、场景的 `titleKey`、`action.labelKey`、骨架框的 `labelKey`、
  字幕的 `textKey`）不填翻译 key，直接写文字，或者按语言写 `{ 'zh-CN': '…', en: '…' }`（1.2），跟随界面语言切换，
  缺的语言按其它模组标签的规则回退。文字里的 `{{mod}}` 会换成当前平台的修饰键（Ctrl / ⌘）。
- **悬停提示**：`hoverSelector` 用上面的容器属性，例如 `[data-folium-entry="mymod:notes"]`。
- **面板骨架**：`role: 'surface'` 的框不写 `surfaceKind` 时画成只有外框的 `plain`（1.2）。也可以借用宿主的
  界面骨架（`player-page`、`side-panel`、`settings-page`……），但它们画的是宿主界面，不是你的。

**限制**：模组画不出自己界面的骨架。`surfaceKind` 只有宿主预置的那些；模组的面板、按钮在 ShadowRoot 里，
`dom` 锚点量不到里面的元素，只能量外层容器，或者用 `synthetic` / `relative` / `derived` 手写位置。

**建议**：别追求把界面画得像。用通用骨架勾出结构——一个 `surface` 面板、几个 `control` 按钮、几条 `rail`
滑轨——再让字幕把意思讲清楚：每一步只讲一件事，用 `pointTo` 把字幕连到它讲的那个框，用 `highlight` 和
`reveal` 标出「现在看这里」。这正是宿主思索的做法：骨架负责「在哪」，文字负责「是什么、为什么」。

## internals（自由度出口）

`folium.internals` 直接给出宿主内部对象：`React`、`ReactDOMClient`、各 zustand store（`stores.playback` 等）、
`omni` 本体、原始 visualizer 注册表。**没有任何兼容承诺**，任何一个 Folia 版本都可能改。

前提是清单写了 `folia` 版本范围（就像 Forge 模组要钉死 MC 版本），否则访问即抛
`internals-require-folia-range`；确认窗口与模组面板都会标出「使用内部接口」。只在主窗口可用。

如果一个 internals 用法在多个模组里反复出现，说明它该变成稳定的注册表、事件或服务——请提 issue。

## 缺失条目

用户选中了某个模组的歌词动画或背景后，那个模组被停用或卸载时：**已保存的选择不会被改写**，界面先显示默认项，
并提示「来自未运行的模组 X」；模组重新启用后自动恢复。队列里来自模组 provider 的歌同理，只是暂时不能播放。

## 版本与演进

- 清单里的 `folium: 1` 是 major；宿主通过 `folium.host.folium.minor` / `api.host.folium.minor` 暴露 minor。
- 1.x 内只做新增：可选的清单字段、新注册表、新事件、新服务方法、新权限、新参数类型、新公开 part。
- DTO（`contract.ts`）字段只增不减；宿主内部类型不出现在任何稳定契约里。
- 删除或改变语义必须升 major；之前至少有一个 minor 在日志里标记废弃。
- 实验接口可以在任何 minor 变动；稳定下来后原名字保留，`experimental` 里的选用变成空操作。
- 1.3 是 Folium 1 的首个稳定版本，发布时一次性调整了 DTO 形状，让歌词和主题与内置 visualizer 同构：
