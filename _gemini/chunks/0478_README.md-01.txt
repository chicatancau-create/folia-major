# Tempera 凝彩

网点图形（screentone MG）风格的逐字歌词 PV 模式。与 sonnet 同族——都是 Pixi runtime + 绝对时间驱动——但视觉路线完全不同。

这份说明从 `src/components/visualizer/README.md` 拆出来，那边只留一个入口索引。

## 代码入口

- React shell / subtitle：`VisualizerTempera.tsx`；tuning 与 registry entry：`tuning.ts`、`entry.tsx`
- Pixi runtime（scene cache ±1、绝对时间驱动、无外部纹理）：`createTemperaPixiRuntime.ts`
  - runtime 只管生命周期、段落场景缓存、换歌交接和每帧调度；shot 逐帧姿态 `temperaShotFrame.ts`，段落转场选择 / 当前 shot / 是否重建场景 `temperaSceneFrame.ts`，片尾海报 `temperaCreditsLayer.ts`，角标与擦除块 `temperaOverlay.ts`，用户图片纹理池 `temperaImageTextures.ts`
- 段落 / shot / slice 编译：`temperaProgram.ts`，类型与 `TEMPERA_SHOT_KINDS` 在 `types.ts`
- 排版区域 / 入场向量 / 镜头位移 / mood（纯数据，无 pixi）：`temperaShotProfiles.ts`
- 构图绘制：`compositions/*` 按族分文件，`temperaCompositions.ts` 注册聚合
- 拼贴排版与测量：`temperaLayout.ts`、`temperaMeasure.ts`
- 运动求解：`temperaMotion.ts`、`temperaMotionEasing.ts`、`temperaEnterStyles.ts`
- 图形语汇：`temperaHatch.ts`（纯生成器）、`temperaShapes.ts`（Pixi Graphics 工厂）、`temperaBlocks.ts`（运动状态）
- 文字反色：`temperaDifferenceFilter.ts`；scene 级 filter 挂载：`temperaSceneFilters.ts`；调色板：`temperaPalette.ts`；镜头：`temperaCamera.ts`
- 画布图片池：`temperaImageLayer.ts`、`TemperaImageLayerControls.tsx`、`TemperaImageLayerDialog.tsx`、`useTemperaLayerImageThumbnails.ts`、`src/services/temperaLayerImages.ts`；整组 zip 导入导出 `src/services/temperaImageArchive.ts`

## 编译期：段落、shot、slice

`tempera/VisualizerTempera.tsx` 负责 React shell/subtitle，`createTemperaPixiRuntime.ts` 创建 Pixi runtime（scene cache ±1、绝对时间驱动、无外部纹理）。与 sonnet 同族但视觉路线不同：`temperaProgram.ts` 编译段落/shot；镜头共 121 种，分十三族：分割/色带/框窗/海报/稀疏，加上 **cinema-shot**（各种画幅比例的遮幅窗口，中间镂空、按真实像素比例 aspect-fit，所以「正方形」在任何显示比例下都是方的）、**charm**（圆滑族，见下面「圆滑构图族」）、**aperture / signal / corridor**（镂空与几何构架三族，见下面「镂空族」）、**monolith / terrain**（粗野主义巨构两族，见下面「巨构族」）和 **monogatari-blank**（物语系过场卡：整屏单色平涂 + 大字，profile 上标 `sharedDecor: false` 跳过贯穿线与 motif 叠加，否则那层装饰会毁掉「留白卡」本身），定义在 `types.ts` 的 `TEMPERA_SHOT_KINDS`，排版区域/入场向量/镜头位移/mood 在 `temperaShotProfiles.ts`（纯数据、无 pixi），绘制在 `compositions/*` 按族分文件、由 `temperaCompositions.ts` 注册聚合；mood（quiet/neutral/loud）决定换气段只取安静构图、副歌不取安静构图。默认每行按词边界切成 2~4 词或 ~2.2s 的 `TemperaShotSlice`，所以一句歌词会横跨多个 shot；但两个紧挨着的单字中文词之间不切（否则「我/想/你」三个单字词会被 2~4 词的目标拆到两个 shot 里），这种粘连最多把 shot 撑到 3.2s；开启 `wholeLineLyrics` 后则以完整 `Line.fullText` 为单位构建 shot，代价是极长歌词会由现有 fit loop 自动缩小字号；此时单行段落整行都在镜头里，边角碎字与水印改从全曲其他行取，绝不重复画面上已有的字，全曲只有这一行时就不画装饰。shot 之间由 runtime 直接交接（上一个 shot 沿 flowAngle 继续推出画面、下一个从上游推进来，两者在 handoff 窗口内同屏重叠）；handoff 时长为 shot 时长的 0.3（钳在 0.4~1.1s），不再有 shot 级的场景转场；flowAngle 以垂直为主轴，交接因此读作纵向长镜头而非切换。段落转场为 `block-wipe`/`camera-pan`/`shape-carry`。间隙（≥1.2s）会被编译成 **bridge shot**：无歌词、只有构图的 shot，按 ≤5s 切成 1~3 个，走和普通 shot 完全相同的交接/镜头/装饰机制，所以器乐段落一直在动，段落转场的出画侧也始终有内容。此外平移类转场需要「另一头」有东西接：段落边界经常落在没有歌词的间隙里，所以转场窗口内会**预卷**下一个段落的 scene（`block-wipe` 除外——它的 enter 阶段是揭开遮罩，必须在边界之后），同时 `compileTemperaProgram` 把每段首个 shot 的 startTime 提前到上一段的转场起点（不越过上一段的 endTime），让新构图在间隙里就开始搭建；逐字时序完全不受影响。scene 容器开 `sortableChildren` 并按段落序号排 zIndex。转场边缘仍可能短暂露出 shell 背景，这是已知且**接受**的取舍，运动感优先于边缘覆盖，不要为了补边去掉平移。

## 排版

`temperaLayout.ts` + `temperaMeasure.ts` 做拼贴式排版：分词（走 `utils/lyrics/wordSegmentation.ts`，用户为这首歌存过精细分词就用那份，否则 icu-folia 的默认分词——Intl.Segmenter 打底、中文换成 jieba、日文换成 BudouX，切出的是「实词＋后面粘着的虚词」这一级，见 `utils/lyrics/icuFolia`）**只用来定字号层级**，不影响字间距——词间只有在原文确实有空白（比对 `startOffset`/`endOffset`）时才给一个空格宽，CJK 的分词边界只留 0.035em 视觉微距；每行一个 hero 词放大到 1.34~1.6×、其余压到 0.7~0.86×，形成视觉重心，行高 1.02~1.12 保持紧凑，每字有独立入场向量，并按词从 `temperaEnterStyles.ts` 的 7 种入场方式里选一种——以**方向变体**为主（slide 用镜头自身向量，from-left/right/above/below 换来向，swing 额外带旋转，stamp 是唯一的原地样式）；所有变体共用排版算好的同一段位移距离、且等比缩放，长距离飞入和单轴拉伸都刻意去掉了——整词同一种，相邻词不同，所以一句话是被「拼」上去而不是统一滑入；有位移的样式还会拖出 2 层运动浮影（`echoLayer`，不参与反色）；`decor.watermark` 是编译期选出的超大装饰词，取自本 shot 没在排的词，放在**反色层之下**，于是歌词压过它的笔画时会翻色；关键字着色走共享的 `wordColoring.ts`（`theme.wordColors`，无独立开关），命中的字带 `color` 并渲染到 textLayer 之上的 **keywordLayer**——那层不挂 difference filter，否则主题色会被反色抹掉。

## 大面积色块与镜头

