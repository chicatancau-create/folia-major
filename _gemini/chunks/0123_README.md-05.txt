内置模式在 registry 里声明 `foliumTunables`（键 → `{ min, max, identity }`），这些键名就是公开 API。
目前只有「商籁」（`sonnet`）声明了 11 个倍率键（`cameraScale`、`motionScale`、`breathScale`、`parallaxScale`、
`mgSwimScale`、`driftScale`、`caScale`、`ghostScale`、`transitionMotionScale`、`transitionBlurScale`、
`transitionGlitchScale`，范围 0~3，恒等值 1）。

```js
folium.registries.tunings.register({ id: 'deep', target: 'sonnet', label: {…}, params: [{ key: 'cameraScale', type: 'number', min: 0, max: 3 }] });
```

只接受目标声明过的数值键，范围取两者交集；**同一目标的同一个键只归一个模组**，后注册的冲突项被丢弃并报告。
卡片出现在目标模式的设置卡片下面，值持久化并进入导出。

### backgrounds

`mount(container, ctx: FoliumBackgroundContext)`，没有歌词和时钟：`staticMode`、`isPaused()`、`getTheme()`、
`getSettings()`、`getCoverUrl()`、`subscribe()`，以及 1.2 起的 `audio`（同上）。可带 `settings` / `settingsPanel`。
透明表面（OBS、透明导出）下宿主不渲染背景。

### stageLayers（需 `ui.stage`）

```js
folium.registries.stageLayers.register({ id: 'video', slot: 'player.stage.back', interactive: false, mount });
```

| slot | 位置 |
| --- | --- |
| `player.stage.back` | 背景之上、歌词之下 |
| `player.stage.front` | 歌词之上、播放器控件之下 |
| `app.overlay` | 整个应用最上层 |

只在真实播放页渲染（预览、OBS、导出窗口里没有）。默认**不拦截指针**：要点击的元素自己设 `pointer-events: auto`；
`interactive: true` 则整层接管指针。ctx 同 visualizer 的 `FoliumStageContext`。

### settingsSections

```js
const section = folium.registries.settingsSections.register({ id: 'prefs', label: {…}, description: {…}, settings: [...] });
section.params.get();            // 当前值（已合并默认值）
section.params.subscribe(fn);    // 值变化时回调
```

显示在模组面板里：展开该模组即可看到，位于它的命令卡片上方。导出窗口里同样可用（只读值）。

### commands

```js
folium.registries.commands.register({ id: 'toggle', label: {…}, description: {…}, keywords: ['…'], params: [...], run: async ({ values }) => result });
```

出现在模组面板（带参数表单）与命令面板：无参数的命令直接执行；有参数的打开表单。`run` 在渲染端执行，
需要 Node 的工作请经 `folium.rpc` 交给 main。返回值会作为结果摘要显示（字符串、`{ outputPath }` 或 `{ message }`）。

### playerPanelTabs

`mount(container, ctx: FoliumPanelContext)`；标签用拼图图标，标题取 `label`。`folium.ui.openPlayerPanel('<id>')`
可以直接打开它。模组停用时若正开着它，面板回到封面页。

### controlButtons 与 progressLayers

两者共用 `FoliumProgressContext`：`currentTime`、`getDuration()`、`timeToRatio(t)`、`seek(t)`、
`getColors()`（宿主进度条的颜色）、`subscribe()`（时长或颜色变化）。三处进度条（悬浮控件两处、Lattice）
都渲染同一个宿主组件，所以扩展会同时出现在三处。

- `controlButtons`：`slot` 为 `progress.leading` 或 `progress.trailing`，容器按内容大小排布。
  `hideWhenCollapsed: true`（Folium 1.3）让按钮不出现在收起状态的悬浮胶囊里，只在展开的胶囊和 Lattice 显示；
  收起的胶囊很窄，按钮多了会把进度条挤短。
- `progressLayers`：容器铺满轨道且**不拦截指针**，拖动进度照常可用；标记等需要点击的元素自己设 `pointer-events: auto`。
- 两者容器里的点击由宿主拦在容器内，不会冒泡到外层（悬浮控件的胶囊点击会跳到播放页），模组不需要自己 `stopPropagation()`。

### styles 与公开 part

```js
folium.registries.styles.register({ id: 'look', css: '[data-folium-part="progress.fill"] { background: linear-gradient(90deg, #8b5cf6, #22c55e); }' });
```

CSS 放进 `@layer folium-mods`（在 Tailwind 各层之后声明），不用 `!important` 就能覆盖宿主样式；模组撤下时样式同时撤下。
**稳定的目标只有公开 part**；宿主元素上的其它 class 与结构都不是 API。

| part | 元素 |
| --- | --- |
| `progress.root` | 整条进度条（颜色变量 `--folium-progress-fill / -track / -text` 定义在这里） |
| `progress.track` | 轨道 |
| `progress.fill` | 已播放部分 |
| `progress.thumb` | 滑块（默认 `opacity: 0`，样式里设为可见即出现） |
| `progress.time` / `progress.duration` | 当前时间 / 总时长 |

**公开变量**（1.3）：`--folium-player-bar-extra`（长度，默认 `0px`）把悬浮胶囊加宽这么多，展开和收起两种状态都生效，
超出视口时截止。用来补回在进度条两侧加按钮后被压短的轨道：
`folium.registries.styles.register({ id: 'wider', css: ':root { --folium-player-bar-extra: 56px; }' })`。
这个变量只有一个值，几个模组同时设置时后注册的生效。

## 事件

`folium.events.on(type, handler, { priority })`，优先级 `highest / high / normal / low / lowest`，同级按注册顺序。
每个处理器单独隔离错误；同步处理器超过 16ms 会记警告。

**通知**（只读、冻结、事后发出）：

| 事件 | 载荷 |
| --- | --- |
| `playback.songChanged` | `{ song }` |
| `playback.stateChanged` | `{ state: 'playing' \| 'paused' \| 'stopped' }` |
| `playback.seeked` | `{ position }` |
| `lyrics.loaded` | `{ song, lines }` |
| `app.viewChanged` | `{ view }` |
| `visualizer.modeChanged` | `{ mode }` |
| `theme.changed` | `{ theme }` |
| `playback.likeChanged`（1.3） | `{ liked }`，`getState().liked` 变了（喜爱、取消喜爱，或换到喜爱状态不同的歌） |

**钩子**（同一个事件对象依次经过每个处理器，处理器可以改它）：

