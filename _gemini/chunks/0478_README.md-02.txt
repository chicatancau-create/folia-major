`temperaBlocks.ts` 绘制大面积色块 MG 并兼作转场引导，`temperaCamera.ts` 只做 shot 级镜头（不追踪逐字），`temperaPalette.ts` 从主题派生 duo/mono/gradient 调色板；gradient 模式用 `extractRepresentativeColors` 对封面精确取色，再把每个取到的色向主题色（accent/secondary/primary/ink）混合 32%——封面仍占主导，但主题不会在最显眼的时候被完全丢掉；无封面时直接用主题色。把取到的色按亮度排序后逐个拉到 paper→ink 阶梯的对应档位（`matchLuminance`），得到四色渐变 ramp，再由 `drawPolygonFill` 用 pixi `FillGradient` 做线性填充——每个形状的渐变会向它自己那一档 tone 混合 50%，所以构图的明暗结构不会被渐变冲掉。文字另有一套 `textGradient`：**不**压到 ink 阶梯上（那会把彩度洗掉），只强制与 paper 的亮度差 ≥88，这套 ramp **不是替换文字颜色，而是作为 tint 传给 difference filter**：着色器仍然逐像素决定 ink/paper，再把这个结果的**色相**换成 ramp 上对应位置的色、**亮度保持不变**（`toneLuminance / tintLuminance`）。gradient 模式因此既有封面色又保留反色的可读性保障——绕开 filter 直接给字上色会把这个保障扔掉，而补描边解决可读性又不符合这个模式的风格。ramp 按 filter 自身 bounds 的横向位置采样，所以颜色沿整行扫过。后处理复用 sonnet 的纯 GLSL filter（`sonnetLensFilter`/`sonnetGlitchFilter`/`sonnetPrintFilters`），其余不交叉引用。**这些 filter 一个都没设 `resolution`，而 pixi 的默认值是硬编码的 `1`**——直接挂上去等于把整个 scene 按 1x 光栅化再拉伸到 `textureResolution`（默认 1.5）的画布上，网点、细线和文字全部变软，也就是「开了后处理反而更糊」。现在 scene 上每个 pass 的 resolution 统一由 `temperaSceneFilters.ts` 的 `resolveTemperaPassResolution` 决定：默认 `'inherit'`（跟随画布），新设置 `postProcessTextureCompression`（**默认关**）则压回 `min(1, textureResolution)` 再拉伸，也就是旧行为，留给填充率吃紧的机器。pixi 对同一个数组里的 filter 取 **resolution 最小值**，所以整条链必须统一设置——不能只给其中几个设。转场模糊同理由 `resolveTemperaTransitionBlurResolution` 取「所在 pass 的一半」（默认 0.75、压缩时 0.5），而不是写死 0.5：写死的话 1.5x 的画面会在模糊刚挂上（strength 还看不出来）的那一帧直接掉到四分之一。

### 色块进场节奏

色块的 delay/span 是 shot 时长的比例（`resolveShotPacedDuration` 钳在 0~1.4s / 0.7~2.6s），因此动画节奏跟着歌词行推进；这里的「shot 时长」必须取 `shot.lyricEndTime` 而不是 `endTime`，理由见下面的「原始时间数据」。

## 逐字时序

改这一段之前先读「原始时间数据是怎么来的」：屏幕上每个字的 start/end 大部分不是源数据，而是词/音节时长的等分结果，未被 parser word 覆盖的字素还带着零时长，很多看起来像动画 bug 的现象根子在这里。

### 原始时间数据是怎么来的

逐字时间**几乎全是合成的**：`buildLineGraphemeTimeline` 只保证词/音节边界，词内是等分摊开，而两个 parser word 之间没被覆盖的字素（空格、标点）会被塞成**零时长并钉在后一个词的 startTime**。空格在排版阶段被跳过，标点不会——所以 `buildTemperaSegments` 粘标点时**必须给它重新计时**（只重定零时长的那些，有真实时间的保持原样），否则逗号会和它后面那个词一起入场、还把所在 segment 的 endTime 拖到那里去，进而污染整个 shot 的落位时刻。同理，「当前字」的凸起要跟着 `[startTime, endTime]` 这个真实区间走（起振→保持→衰减），不能从 startTime 起算倒计时：那样零时长的标点也会各弹一下。`shot.endTime` 是**平铺**出来的下一个 shot 起点（收尾 shot 还会顶到段落 render tail），并不是歌词结束；凡是按歌词节奏走的东西——色块和图片的进场 stagger——都要用 `shot.lyricEndTime`，否则间奏前那个 shot 会拖成好几秒、色块慢吞吞地进而文字早就落位了；而沿 flow 的持续 creep 仍然用 `endTime`，不然长 shot 会在后半段整个冻住。

### 入场窗口与 `glyphSettleStretch`

运动统一走 `temperaMotion.ts`（cubic-bezier 缓动 + 逐字 solver）。逐字入场窗口 = `0.34s + (本 shot 歌词结束 − 该字 startTime − 0.34) × SETTLE_STRETCH`。`SETTLE_STRETCH` 是唯一的旋钮，已经开放成 tuning `glyphSettleStretch`（默认 0.5），两端都实测过：**0** 等于每个字都拿同样的短窗口（快歌里每字 0.09s 内走完 80% 行程然后停住，很有打击感；但慢歌整句在第一秒内全部落位，之后彻底静止）；**1** 等于整个 shot 精确落在歌词结束那一刻（慢歌全程都在动；但快歌的平均「落位后静止时长」归零，全部字一直在飞，读起来是糊的）。默认 0.5：快歌里过半的字在切镜前已经静止，慢歌的入场仍然铺到句子深处；歌单节奏差异大的时候用户可以自己拨。注意它和 `glyphMotion` 不同——后者求解器每帧现读，这个是在排版阶段烘进 `settleTime` 的，所以必须进 `requiresSceneRebuild`。窗口对 startTime 单调递减，落位时刻也保持递增，所以是一道扫过去并收住的波，不会来回。目标是 **shot 内的歌词结束时间**：默认切分模式下不能照源行末尾去拉，否则 shot 都交接完了字还在往里飘；整句模式下 shot 的歌词结束时间自然就是该行末尾。传进 `resolveTemperaLayout` 的 `lines` 始终是这个 shot 自己的 slice 集合，同 shot 内的多个 slice 按同一个末端排期。入场曲线极度前重，所以长句是「一记果断的开场 + 长时间的慢爬」而不是慢吞吞地飘进来。**但透明度和残影不能跟着拉长**（`MAX_REVEAL_WINDOW`，1.35s）：字在移动过程中必须是可读的，残影拖过整句会变成糊而不是动感；短到够不着这个上限的入场行为完全不变。

### 唱完之后的 release

唱完的字进入 **release** 阶段而不是就地冻住：从「唱完 / 落位」中较晚的一刻起，整块文字以自身中心为基准**缓慢拉开字距**（每字位移 = 它到块中心的偏移 × 5.5%），斜坡长度等于该字所在**整句的时长**（不超过它）。刻意做成刚性的中心外扩——无浮动、无旋转、无缩放——飘移式的运动会和这个模式的确定性排版相矛盾；位移严格平行于自己的力臂且有上界，版式形状完全不变，只是间距变松。

## 运动与交接

每个 shot 有 `flowAngle`，相邻 shot 只小幅转向，色块进出场、镜头位移和转场（`block-wipe`/`camera-pan`/`shape-carry`）都沿同一方向，所以边界是「接力」而不是硬切；`block-wipe` 的色块按 0..2 连续行程扫过，1 为满覆盖，场景在满覆盖瞬间切换。

## 网点图形层

视觉层为「网点图形」语言：`temperaHatch.ts` 是纯函数生成器（斜线 hatch、抖动涂鸦折线、重复符行列、贯穿斜线、纸面点阵），`temperaShapes.ts` 把它们变成静态 Pixi Graphics，`temperaCompositions.ts` 按 shot kind 组合构图，`temperaBlocks.ts` 只保留 enter/exit 运动状态。每个 shot 的 `decor`（motif、hatch 角度、贯穿线数量、碎字）在 `temperaProgram.ts` 编译期由 seed 定死，渲染层零随机。

## 圆滑构图族（charm）

