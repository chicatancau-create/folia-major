# Automix — 智能过渡

播放器「混音过渡」功能的全部实现。业务代码集中在本目录，目录外接线集中列在[目录外接线点](#目录外接线点)。
单元测试位于 `test/unit/automix/`，与本目录文件一一对应。

---

## 1. 概览

Automix 回答一个问题：**上一首快放完了，下一首该怎么接进来。**

它不是交叉淡化器——交叉淡化只是四种接法里的兜底。完整流程包含离线音频分析、神经网络推理
（拍点检测 + 音轨分离）、乐理决策，以及 Web Audio 上的采样级调度。

系统分四层，自下而上：

| 层 | 职责 | 输入 | 输出 |
| --- | --- | --- | --- |
| **证据** | 测量音频的客观事实 | PCM 采样 | `TrackProfile`、`BeatGrid`、`TrackStems` |
| **决策** | 用乐理规则把事实变成方案 | 两首歌的证据 | `TransitionPlan`（纯数据） |
| **执行** | 把方案变成音频节点上的事件 | `TransitionPlan` | 增益曲线、滤波器、缓冲源 |
| **绑定** | React / DOM 外壳 | — | 两个 `<audio>` 元素 |

除 `useAutomixDecks.ts` 外，本目录所有文件均不依赖 React 或 DOM，故单元测试无需音频设备。

---

## 2. 文件职责

### 证据层

| 文件 | 职责 |
| --- | --- |
| `trackProfile.ts` | 离线分析主体：BPM（全曲 + 尾段）、小节线位置、响度（LUFS）、首尾调性、三频段占比、段落边界、前奏终点、结尾形态（收束 / 断开） |
| `signalAnalysis.ts` | 上下层共用的数学：K 计权、自相关测速、`estimateDownbeat`、重拍相位、交叉曲线、分频段曲线、平衡修正、`fft` |
| `profileService.ts` | `trackProfile` 的 I/O 侧：字节来源、何时允许下载、结果存储、运行时缓存 |
| `beatThis.ts` | Beat This! 模型的**前处理契约**：梅尔频谱、分块、峰值挑选、结果折算成 `{offset, period}` 网格。**不含模型权重与推理** |
| `stems.ts` | htdemucs 分离的**窗口管理**：只分离首/尾各 30 秒，缓存四个窗口，回答"本构建能否分离" |
| `stemGesture.ts` | 分离手法的**纯算术**：人声如何退场、鼓 / 贝斯 / 其余各在何时交接。无音频节点 |
| `expansionGesture.ts` | 表现模式的**纯算术 + 采样渲染**：build-up 打多重、落在哪几拍、把抽拉 / 升调 / 甩盘写成样本。无音频节点（见 §6.7） |
| `deckAnalyser.ts` | 正在播放那一路的实时状态：K 计权电平、下一拍时刻 |
| `deckClock.ts` | 该路**当前播放位置**：把 `currentTime` 的阶梯读数拟合成直线，精度进入毫秒级 |

### 决策层

| 文件 | 职责 |
| --- | --- |
| `musicalTime.ts` | 音乐单位：拍 / 小节 / 乐句取整、两曲速度关系（含二倍速等价）、入场点对齐 |
| `transitionChooser.ts` | 选择四种接法之一，并计算音色差、是否抛回声 |
| `transitionPlanner.ts` | Automix 规划器：过渡时长、出场曲落点、进场曲起点 |
| `crossfadePlanner.ts` | Crossfade 规划器：固定形状，只看用户设定的秒数 |
| `transitionStrategy.ts` | 按模式选择上述两个规划器之一 |

### 执行层

| 文件 | 职责 |
| --- | --- |
| `automixSession.ts` | 状态机 `idle → armed → fading`，以及每一步的撤销条件 |
| `crossfadeGraph.ts` | Web Audio 侧：双 deck 节点链、增益曲线、三频段接缝、回声抛掷、软限幅、stem 总线 |
| `tempoBend.ts` | 变速对齐：`playbackRate` + `preservesPitch` |

### 绑定层

| 文件 | 职责 |
| --- | --- |
| `useAutomixDecks.ts` | React 外壳：两个 `<audio>` 元素、当前活动 deck、各自渲染的 src |

---

## 3. 一次换歌的完整流程

```
        [ 预取阶段，播放前数分钟 ]
prefetchService
  └─ ensureTrackProfile(song)          profileService.ts
       ├─ fetch(Range) → decodeAudioData
       ├─ analyseBeatGrid(mono)        beatThis.ts   → utilityProcess → ONNX
       └─ analyseTrack(pcm)            trackProfile.ts
            └─ TrackProfile { bpm, downbeatOffset, lufs, key, sections, leadOut, ... }

        [ 准备阶段，当前曲目开始播放时 ]
useAutomixDecks
  └─ ensureStems({ song, role })       stems.ts      → utilityProcess → htdemucs
       └─ TrackStems { drums, bass, other, vocals }  首尾各 30 秒

        [ 排程阶段，距歌尾 AUTOMIX_ARM_LEAD_SEC 秒 ]
automixSession.checkTransitionPoint()
  └─ planForMode(settings, ...)        transitionStrategy.ts
       ├─ planCrossfade()              crossfadePlanner.ts   ← Crossfade 模式
       └─ planTransition()             transitionPlanner.ts  ← Automix 模式
            ├─ chooseTransitionStyle()  transitionChooser.ts  → beatCut / bassSwap / tailRide / plainBlend
            ├─ tempoMatch()             musicalTime.ts        → locked / near / stretchable / drifting / far
            └─ quantiseToMusic()        musicalTime.ts        → 长度取整到乐句 / 小节 / 拍
       → TransitionPlan
  ├─ phase = 'armed'
  ├─ onAutoplayHoldChange(true)        进场 deck 加载并缓冲，但不出声
  └─ advanceTrack()                    队列提前推进

        [ 执行阶段，到点 ]
automixSession
  ├─ phase = 'fading'
  ├─ applyTempoBend(element, stretch)  tempoBend.ts
  ├─ getStems(key, role) ≠ null ?
  │    ├─ 是 → planVocalExit() + planStemHandover()   stemGesture.ts
  │    │        connectStemBus() → connectStemDeck() ×2 → scheduleStemWindow()
  │    └─ 否 → scheduleCrossfade() + scheduleBandBlend()   crossfadeGraph.ts
  ├─ scheduleEchoThrow()               若 plan.echoThrow
  └─ settle()                          所有结局的必经之路：解除 hold、停止 stem 链、释放参数
```

---

## 4. 核心数据结构

### `TransitionPlan`（`transitionPlanner.ts:41`）

规划层与执行层之间唯一的契约。两个规划器都返回它，执行层不关心是谁写的。

| 字段 | 含义 |
| --- | --- |
