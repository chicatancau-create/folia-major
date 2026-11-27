| `kind` | `'hardCut' \| 'fade'` |
| `style` | 四种接法之一 |
| `relation` | 调性关系：`compatible / adjacent / neutral / clashing / unknown` |
| `tempo` | 速度关系：`locked / near / stretchable / drifting / far / unknown` |
| `stretch` | 出场曲的 `playbackRate`。1 表示不变速 |
| `tiltDb` | 进场曲的中 / 高频修正，使其以出场曲的音色到达 |
| `echoThrow` | 出场曲是否抛入延迟而非直接停止 |
| `outStart` | 出场曲第几秒开始过渡 |
| `inStart` | 进场曲从第几秒起播 |
| `overlap` | 本次过渡占用出场曲尾部多少秒 |
| `minOverlap` | 该接法可工作的最短时长，进场 deck 起播时复查 |
| `reason` | 长度是怎么定的。会打进控制台，非装饰性 |
| `expansion` | 表现模式的强度（0.25 / 0.5 / 0.75 / 1），模式关闭时为 `null`。**只有强度，没有位置**——落点要等 `planStemHandover` 算出 swap |

### `TransitionStyle`（`transitionChooser.ts:20`）

| 接法 | 触发条件 | 动作 |
| --- | --- | --- |
| `beatCut` | 进场曲一开始就是满电平，或两曲速度超出 `DRIFT_LIMIT` | 出场曲被切断，切口 40 ms（`BEAT_CUT_SEC`） |
| `bassSwap` | 两曲可重叠时的默认选择 | 重叠，但低频同一时刻只属于一方 |
| `tailRide` | 出场曲有衰减尾巴、进场曲有前奏 | 长重叠，进场曲从尾巴底下浮上来 |
| `plainBlend` | 什么都不知道时的兜底 | 等功率交叉淡化 |

### `TransitionCapabilities`（`stems.ts`）

```ts
{ beatGrid: boolean, stems: boolean, full: boolean, desktop: boolean }
```

`full` = 两者皆备 = 桌面构建且权重就绪，UI 据此显示"完全体 / 兼容模式"。
`desktop` 单独回答"是否桌面构建"，与"权重是否就绪"分开——"浏览器做不到"和"权重还没下"曾是
同一句话，现在是两件事，桌面用户不该被告知问题出在浏览器。

---

## 5. 两种模式是两个规划器

`Folia Crossfade` 与 `Folia Automix` 各是一个纯函数，返回同一个 `TransitionPlan`，
`transitionStrategy.ts` 只负责挑一个，执行层一行不变。**新增第三种模式 = 新增一个文件，下游不动。**

两者的区别不是参数，而是**允许看什么**：

- **Crossfade** 只看两个时长和用户设定的秒数（外加两端数字静音——那与 duration 一样是事实而非判断）。
  该文件中不出现速度、调性、段落、人声窗口，一旦出现它就不再是那个可预测的一半。
- **Automix** 看全部离线测量。

**表现模式不是第三个规划器，是 automix 的修饰符。**
它产出的仍是 automix 的形状，只是在其中一个交接点前面加一段手势；`planForMode` 仅在 automix
分支读它，因为 crossfade 模式根本没有可供冲刺的交接点。`TransitionSettings.performance`
因此是布尔而非第三个 `TransitionMode` 值。

**降级判据对着"规划器实际消费什么"写，不对着"有没有档案"写。**
`hasEvidence` 同时看三个来源：任一侧的档案、任何来源的速度、出场曲的歌词时间轴。
一首没有离线档案的歌照样有速度（正在播放那一路自测的），而那个速度正是"接八小节"与"接五秒"的差别。

---

## 6. 关键技术实现

### 6.1 离线分析流水线

`profileService` 用 `fetch(Range)` 取首尾各一段，`decodeAudioData` 解码，交给 `trackProfile.analyseTrack`。

**扫描按毫秒让出主线程，不按帧数。** 预算 8 ms（60 Hz 一帧的一半）。
"帧"不是工作量单位——一帧是一次 2048 点 FFT × 声道数，再加四轮上千 bin 的循环，
五百帧可能是几十毫秒也可能是几百毫秒。按帧数让出会造成界面可见卡顿。

**三处测量精度修正**（症状均不像测量出错，而像"给出一个很有把握的错答案"）：

| 问题 | 原症状 | 修法 |
| --- | --- | --- |
| 拍长只精确到一个 hop | 下游要乘几十倍，误差同步放大 | 谐波和 + 抛物线细化，落到 hop 以下 |
| 段落边界报格子左边缘 | 误差恒在 `[-0.50, 0]`，**永不偏晚** | 三点抛物线取顶点，降到 ±0.2 秒 |
| 前 4 秒是盲区 | 第一个边界消失、第二个冒充第一个（3.0 秒前奏报 17.00 秒） | 核在两端**对称**收缩并除以 taper mass，盲区 5 秒 → 3 秒 |

> 改动测量必须配合**合成信号**验证：把变化点放在已知时刻扫一遍，观察误差的**符号**分布。
> 上述三条有两条是靠符号发现的。只听某一首真歌听不出系统性偏移。

### 6.2 Beat This! 拍点模型

> 模型文件的来历、体积与改动见 [MODELS.md](./MODELS.md)。本节讲本侧用法。

**前处理常数是契约，不是可调参数。** 22050 Hz、n_fft 1024、hop 441、Slaney mel 30–11000 Hz、
`log1p(1000x)`、分块 1500 帧、边界 6 帧——**一个都不能动**。它们是权重训练时用的值，改任何一个
模型不会报错，只会给出一个很有把握的错答案。

**验收方式已存在，勿重新发明**：`beats.json` 是官方 Python `Audio2Beats(final0, dbn=False)`
在 30 首真实曲库歌曲上的输出，`tracks/*.raw` 是同一份输入采样。TS 移植在同样输入上：
**拍点与小节线 F-measure 均为 1.0000，平均偏差 0.00 ms，拍数完全一致**，速度 58× 实时。
任何"网格似乎不对"的怀疑，先跑这个再改代码。

**它替换而非修正。** 有模型时 `bpm / outroBpm / beatOffset / downbeatOffset / headDownbeatOffset /
beatsPerBar` 六个字段全部来自它；`estimateTempo / estimateDownbeat` 原样保留作**回退**
（浏览器构建、权重缺失、推理失败时它们是唯一答案）。**两套估计不得混用**——相位只在它被测出的
那个网格上有意义。

**权重不进 git，也不再随安装包分发。** 83 MB 的不变文件不该让每次 clone 背着它的历史；
它们约占安装包一半体积，而多数听众从不开启本功能，故本构建已把模型从 `extraResources` 中移除、
改为按需获取（`build:electron` 不再链 `models:fetch`，官方 CI 发布流程一向如此）。
许可证是 MIT，允许分发；无法访问 GitHub 的用户在这里是常态。
`build/fetchModels.mjs` 下载并**校验 sha256**——被截断或被镜像替换的 ONNX 不会报错，
它会加载成功然后自信地答错。

### 6.3 htdemucs 音轨分离

> 模型与原版的差异、段长砍半手术、运行时省内存开关见 [MODELS.md](./MODELS.md)。

分离出 `drums / bass / other / vocals` 四轨，窗口为首 30 秒或尾 30 秒（`STEM_WINDOW_SEC`），
采样率 44100，同时缓存至多四个窗口。

**播四条 buffer 并淡出元素，绝不依赖相消。**
理论上只需多一条人声轨即可（`g_vocal = α - β`），少三条流、少一半的图。实测否决：

| 文件格式 | 相位取反后对消深度 |
| --- | --- |
| WAV | **−222 dB**（表底，即逐样本相等），9 秒零漂移 |
| 有损（Opus） | **+3.8 dB**——不但没抵消，反而更响 |

原因不在编解码器（元素实际输出与 `decodeAudioData` 互相关滞后为 **0**），而在 `el.currentTime`：
压缩流上它被量化到编解码器自身的帧，buffer 因此差出一帧。

切换使用 **8 ms** 交叉淡化：对齐时透明，未对齐时也只是几毫秒梳状滤波；而硬切在前一种情况下完美、
在后一种情况下是一声"咔"。

