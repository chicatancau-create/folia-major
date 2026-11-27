直觉做法是"重触发鼓 stem + 斜坡拉 `playbackRate`"。**两半在这里都不可用：**

1. `AudioBufferSourceNode` 是一次性的，`start()` 不能调用两次。N 次重复就要 N 个节点，
   而 `connectStemDeck` 特意把四个 stem 用**同一个绝对时刻**起播——那正是它们彼此样本级对齐的原因。
2. 给正在跑的 source 加速率斜坡，buffer 时间就与墙上时间脱钩，而 `scheduleStemWindow` 里每一条
   增益曲线都假设二者 1:1。结果不是"手势之外多了个 build"，而是**十一轮盲测调出来的交接手势散架**。

写成样本后三个问题同时消失：重复是索引上的一个循环，甩盘是负步进，升调是自实现的重采样——
因此**不依赖 `preservesPitch`**（元素路径在这一点上与本实现相反，见 §6.6），两种构建听起来一样。
真正播放的只是一个速率 1.0 的普通 source。

**每个 repeat 的 wrap 处也要淡化，不能只淡两端。**
切片读得比它自身长（速率 1.2 时在 83% 处），会**回卷**——那是源里的一次向后跳。
不淡化就是每个 repeat 中间一个硬断点，且随速率上升而变大，这是除分割过浅之外**第二个**会被听成
倒带的东西。

#### 与既有手势的隔离

渲染出的 buffer 走 `connectExpansion`，接进 stem 共用的软限幅总线，与四个 stem 平行。
被接管的那些 stem 由 `expansionMask` 在 `[from, to)` 区间乘 0，**乘法点就是 ReplayGain 折进曲线的
同一处**——`stemGesture.ts` 因此仍然只是 handover 的函数，`[from, to)` 之外的每一个样本与之前完全一致。
没有这层 mask，听众会同时听见抽拉**和**它所取材的原鼓。

#### 强度由测量决定，"要不要做"不由测量决定

`chooseExpansionIntensity` 只看一件事：**有没有东西可落**。进场曲的开头电平相对出场曲结尾
（`headDb - tailDb`）、以及它是否 `startsHot`。唯一往下拉的情形是进场曲比出场曲还轻——
那是本手势可能比什么都不做更糟的唯一情况。

**它永远不返回 0。** 见 §9「启发式只决定怎么接」。

覆盖范围：**需要分离**，即桌面构建 + 歌曲已在本机。浏览器构建里该开关直接置灰并写明原因，
而不是打开后悄悄什么都不做。曾评估过"主轨弱化版"并否决：元素路径升不了调，做出来是
**共用同一个名字的另一个效果**，一旦上线就再也无法判断听到的是哪一个。

---

## 7. 能力分级：桌面 vs 浏览器

两个模型均通过 `window.electron` 桥调用，浏览器构建中该对象不存在。

| 能力 | 桌面 | 浏览器 | 浏览器的实际表现 |
| --- | --- | --- | --- |
| htdemucs 分离 | ✅ | ❌ | 每次过渡退回 `scheduleCrossfade` + 三频段接缝 |
| 表现模式 build-up | ✅ | ❌ | 由 htdemucs 派生，设置项直接置灰（见 §6.7） |
| Beat This! 拍点 | ✅ | ❌ | 退回 `estimateTempo` / `estimateDownbeat` |
| 曲目分析（`profileService`） | ✅ | ✅ | `OfflineAudioContext` + `fetch(Range)`，无 Electron 依赖 |
| 变速对齐（`tempoBend`） | ✅ | ✅ | `playbackRate` + `preservesPitch` 皆为平台能力 |
| 软限幅（`softLimit`） | ✅ | ✅ | `WaveShaper` |
| 全套规划与选择 | ✅ | ✅ | 纯算术 |

**代价量级**：第九轮盲测中"分离 + 规则"对"主轨交叉淡化"为 5.85 vs 4.00（4 组，同场，3 胜 0 负 1 平），
即约 1.85 分 / 10。该数字 n 较小且使用的是第九轮旧规则，**仅作量级参考，不可作为结论引用**。
小节线一侧从未单独做过听感对比，仅有客观数据：内置估算器在 30 首中仅回答 12 首、其中约半数正确
（≈ 20% 可用），对比 Beat This! 的 F = 1.0000。

浏览器构建另需注意：不存在本地 netease API 服务（桌面版由 `electron/neteaseApiStartup.cjs` 拉起），
须指向已部署实例；且音频元素带 `crossOrigin="anonymous"`，音频 CDN 必须返回 CORS 头，否则连播放都不可行。

---

## 8. 目录外接线点

| 位置 | 使用了什么 | 原因 |
| --- | --- | --- |
| `src/App.tsx` | `useAutomixDecks`、`clearTrackProfileRuntime` | 渲染两个 `<audio>`、转发事件；切换音源商时清运行时缓存 |
| `src/hooks/usePlaybackAudioBridge.ts` | `rampGain`、`AutomixDeckChain`、`autoplayHeld` | 播放桥拥有节点链上 ReplayGain 那一级（每路 deck 各一个，在汇合点之前，故 `referenceDb` 要把它读进来）；过渡待命期间它压住自动播放。**两路 deck 接进共用的 `mixNode`，均衡器、效果器、音量、分析器依次接在其后**——均衡器与分析器因此永远作用于两曲之和，两种模式一视同仁 |
| `src/services/playbackGraph.ts` | `buildPlaybackGraph` | 汇合点之后的接线顺序都在这一个函数里，可被断言。音量推子在效果器**之后**：黑胶噪声、比特降质、punch 是绝对效果，推子在其上游会改变它们做什么而不是多响（实测数据写在该文件顶部）。均衡器是相对的，故不受此位置影响 |
| `src/services/prefetchService.ts` | `ensureTrackProfile` | 预取下几首时顺带分析 |
| `src/components/app/overlays/AutomixTransitionAnimation.tsx` / `src/hooks/useElectronPlaybackBridge.ts` | `subscribeToTransitionCue` | 主窗口绘制与实际音频跨度一致的 AutoMix 过渡环；Electron 桥把 AutoMix 或 Crossfade 的同一个实际 cue 投影进 Remote 快照，使封面、标题与背景交接对齐音频 crossover。设置页 preview cue 带 `preview` 标记，不会发布到 Remote。每次排上日程的交接都会广播，纯淡化带 `plain` 标记：两个动画走 `shouldDrawCue` 拒掉它，Remote 故意不问，它对的是音频而不是混音 |
| `electron/analysis/worker.cjs` | `onnxruntime-node` + `models/*.onnx` | 两个模型都在此，运行于不拥有窗口的进程（见 §6.4） |
| `electron/analysis/host.cjs` | `utilityProcess` | 主进程侧：拉起 worker、匹配请求与回复、闲置两分钟终止、崩溃自动重试一次 |
| `electron/preload.cjs` / `electron/main.cjs` | `automix-beat-this`、`automix-htdemucs` | 两个 IPC 通道，主进程仅转发 |
| `src/stores/useSettingsUiStore.ts` | `automixEnabled`、`transitionMode`、`crossfadeMaxSec`、`transitionPerformance` | 总开关 + 策略选择 + 交叉淡化长度 + 表现模式。开关同时挂在 `components/panelTab/controls/VolumeRow.tsx`，完整设置区在 `components/modal/settings/TransitionSettingsSection.tsx` |

---

## 9. 不变量

以下每条都对应一次已修复的真实缺陷。修改本目录前请通读。

### 架构

**不设 `index.ts`。** 依赖在目录层面是双向的：`prefetchService` 调 `profileService` 分析曲目，
而 `useAutomixDecks` 回头读 `prefetchService` 的歌词缓存。两条边现落在不同文件上故无循环导入；
一旦收进 barrel 就会合并成一个真实的环。**目录本身就是边界。**

