宿主加上命名空间成为 `<modid>:<id>`（类似 Forge 的 ResourceLocation）；同一模组内重复 id 被拒绝。

| 注册表 | 用途 | 稳定性 |
| --- | --- | --- |
| `visualizers` | 歌词动画模式 | 稳定 |
| `tunings` | 给声明了 Folium 可调键的内置模式调参 | 稳定 |
| `backgrounds` | 背景类型（出现在背景选择器，预览与导出同样生效） | 稳定 |
| `stageLayers` | 播放页图层（需 `ui.stage`） | 稳定 |
| `settingsSections` | 模组自己的设置，显示在模组面板里该模组展开后的区域 | 稳定 |
| `commands` | 命令：出现在模组面板与命令面板 | 稳定 |
| `playerPanelTabs` | 播放器面板的标签页 | 稳定 |
| `controlButtons` | 进度条左右的按钮（`progress.leading` / `progress.trailing`） | 稳定 |
| `progressLayers` | 叠在进度条轨道上的图层 | 稳定 |
| `styles` | 模组 CSS，只针对公开 part | 稳定 |
| `experimental['omni.providers']` | 在线音乐源 | 实验 |
| `experimental['ponder.targets']` | 思索（应用内教程）目标 | 实验 |

### 宿主托管容器

界面类条目都是 `mount(container, ctx) => dispose?`：宿主创建容器（面板、图层、按钮放在 **ShadowRoot**
里，样式互不泄漏），通过继承的 CSS 变量传主题色：`--folium-bg`、`--folium-primary`、`--folium-secondary`、
`--folium-accent`、`--folium-font`；移除容器时调用 dispose。**模组不查询、不修改容器以外的宿主 DOM**，
也不需要轮询——生命周期全部由宿主管。

容器外层（1.2 起）带三个属性，供思索的 `hoverSelector` 和 `dom` 锚点定位某一个条目：
`data-folium-owner`（模组 id）、`data-folium-kind`（`visualizer`、`visualizer-settings`、`background`、
`background-settings`、`stage-layer`、`panel-tab`、`control-button`、`progress-layer`、`settings-section`、
`tuning`）、`data-folium-entry`（带命名空间的条目 id，如 `visualizer52hz:rings`）。ShadowRoot 里面的元素
选择器够不到，只能指到这个外层容器。

### 参数 schema（FoliumParam）

设置分区、visualizer / background 设置、tunings、命令参数共用一种字段声明：

```js
{ key: 'size', type: 'number', label: { 'zh-CN': '大小', en: 'Size' }, min: 0, max: 10, step: 0.5,
  defaultValue: 4, description: { en: 'tooltip' }, group: { en: 'Layout' } }
```

- `type`：`number`（滑块）/ `text` / `boolean` / `select`（需 `options: [{ value, label }]`）。
- `group` 相同的字段放在同一个小标题下。没写 `step` 的数值：上下界都是整数按 1，否则按 0.01。
- schema 是值的唯一来源：读到的值**已合并默认值**，写入时按 schema 校验（未知键丢弃、数值夹到范围内、
  select 必须是声明过的选项）；非法字段声明（重复 key、未知类型、非数值默认值……）会被丢弃。
- 值持久化在宿主，并随「视觉配置」导入导出一起走，也会带进导出窗口。

### visualizers

```js
folium.registries.visualizers.register({
  id: 'aurora-text',
  label: { 'zh-CN': '虹光', en: 'Aurora' },
  order: 420,
  mount(container, ctx) { /* … */ return () => { /* dispose */ }; },
  settings: [/* FoliumParam[]，可选 */],
  settingsPanel(container, panelCtx) { /* 可选：自绘设置面板，值仍按 settings 存 */ },
  hostLayers: { background: true, subtitles: true },   // 缺省都是 true
});
```

模式 id 是 `mod:<modid>:<id>`。`mount` 拿到的 `FoliumStageContext`：

| 成员 | 说明 |
| --- | --- |
| `lines` / `song` / `staticMode` / `staticLineIndex` | 本次挂载内不变的快照；`lines` 的结构见[歌词与主题](#歌词与主题13) |
| `seed`（1.3） | 内置模式用的几何种子（当前歌曲 id，没有时是按模式的回退值），预览、播放、导出一致；拿它做种子，随机结果与内置模式同步变化 |
| `isPreview`（1.3） | 是否在设置预览里渲染 |
| `currentTime.get()` / `.on('change', cb)` | 歌词时钟 |
| `getLineIndex()` / `isPaused()` / `getTheme()` / `getSettings()` / `getSurface()` | 随时读取，每帧读也没问题 |
| `getSubtitleTheme()` / `getCoverUrl()` / `getDisplay()`（1.3） | 字幕主题（没有单独的字幕主题时等于 `getTheme()`）、封面地址、显示设置。`getDisplay()` 的字段与内置模式收到的同名 prop 一致：`showText`、`lyricsFontScale`、`subtitleFontScale`、`subtitleOverlayOpacity`、`subtitleOverlayBackground`、`subtitleUpcomingLyricsBlur`、`showHarmonySubtitle`、`harmonySubtitleBackground`、`showSubtitleTranslation`、`hideTranslationSubtitle`、`subtitleContentMode`、`isPlayerChromeHidden`、`isPanelOpen`、`visualizerOpacity`；值不变时返回同一个对象 |
| `subscribe(cb)` | 行号、暂停、主题、字幕主题、封面、显示设置、模组设置、表面任一变化时回调（暂停时时钟不走，靠它得知变化） |
| `audio`（1.2） | 音频分析：`getPower()`、`getBands()`（`bass` / `lowMid` / `mid` / `vocal` / `treble`）都是 0..1；`getSpectrum()` 是原始 FFT 幅值（0–255）或 `null`。每帧都在变且不通知，在自己的帧循环里读；`getBands()` 每次返回同一个对象、原地刷新，要保留读数就复制。预览里是宿主生成的模拟信号，静音或没有分析器时读到 0 |

- **只在歌词数据、歌曲、`staticMode` 或静态预览行变化时重挂载**；换行不会重挂载，行号从 `getLineIndex()` 读。
- `hostLayers.background`：宿主在你下面画用户选的背景；`getSurface().hostBackground` 为真时，画满整屏且不透明
  的模组应自己让位。`hostLayers.subtitles`：宿主在上面画底部字幕（翻译 / 下一句），走用户的字幕设置。
- `settingsPanel` 必须配合 `settings`：它只替换「画法」，键、默认值和校验仍由 schema 决定，面板通过
  `panelCtx.params`（`get / set / reset / subscribe`）读写。
- 用户的全局歌词字号是 `getDisplay().lyricsFontScale`，内置模式都乘上它；模组关掉 `hostLayers.subtitles`
  自己画字幕时，字幕相关设置也从 `getDisplay()` 读。
