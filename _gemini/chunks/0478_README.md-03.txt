气泡、云朵窗、心形、kirakira 四芒星、花瓣扇、蕾丝波边、缎带 + 蝴蝶结、圆角贴纸板、柔光放射（`bubble-drift`/`cloud-window`/`heart-burst`/`sparkle-field`/`petal-arc`/`scallop-band`/`ribbon-loop`/`round-plate`/`halo-burst`，绘制在 `compositions/temperaCharmCompositions.ts`）。**其他族都是用直边切开画面，这一族相反：底面保持整块平涂，圆形放在上面**，所以字读作印在贴纸上而不是跨在分割缝上；也因此每个形状都保留 ink 描边——没有描边的柔和形状会化进底色，反色 filter 就没有边可切。曲线几何在 `temperaCurves.ts`（和 `temperaHatch.ts` 同一套纯函数约定：无 pixi、无 `Math.random`，一律输出扁平多边形），**凸性是硬约束**：`buildHatchLines` 靠半平面裁剪，只有 `ellipsePolygon` / `roundedRectPolygon` 能进 `drawHatchFill`，心形、星形、波边、缎带都是凹多边形，只能填充和描边（pixi 用 earcut 三角化，填充是安全的）。圆的集合走 `drawDiscs` / `drawRings`：**一整片气泡是一个 Graphics 节点**（否则十几个节点会各自进 block 动画器），节点 pivot 落在自身包围盒中心，`drift` 才是原地呼吸。同理，凡是要 `drift` 又不在画面中心的形状（散落的小心、星、花蕊），必须用 `ctx.createGroup(0, x, y)` 放到定位组里、几何按局部坐标画——`drift` 是绕节点自身原点缩放和旋转的，直接按绝对坐标画会让它绕画面原点公转。

## 镂空族（aperture / signal / corridor）

三族共用一件事：**色块层上真的挖洞**，洞里露出 shell 的背景层（`VisualizerBackgroundRenderer`，封面/shader，会随音频动）。能这么做是因为 runtime 的 `app.init` 用 `backgroundAlpha: 0`，pixi 画布本身是透明的。共用工具在 `compositions/temperaCutout.ts`，挖洞走 `temperaShapes.ts` 的 `drawPolygonFillWithHoles`（pixi `GraphicsContext.cut()`）。

- `aperture`（10 种，`temperaApertureCompositions.ts`）：一张平涂铁板 + 一个洞，洞的形状就是整个构图——圆孔、横缝、胶片齿孔与片门、十字、百叶、玫瑰窗、阶梯方孔、楔形、筛孔。
- `signal`（10 种，`temperaSignalCompositions.ts`）：几何仪表盘——准星、刻度盘、人字跑带、计数列、焦点网格、贯穿轴、频闪板条、套版错位、放射梳、取景括号。规矩的装饰围着**一个重心块**，重心块是画面里唯一允许喧哗的东西，字与它同框而不是躲开它。部分构图把洞打在重心块上。
- `corridor`（10 种，`temperaCorridorCompositions.ts`）：**沿 flow 方向开的通道**。这一族是为交接做的：相邻 shot 沿 flow 互相滑过，平行于 flow 的通道在滑动中还是同一条通道，接缝就不读作剪辑，背景层也一直从移动的开口里透着，而不是每切一次闪一下。所以这族的开口两端一律伸出画外——有端点的通道就是一个「形状」，形状会暴露剪辑点。

### 四条硬约束

1. **字不能压在洞上。** 反色 filter 读的是 pixi 的渲染结果，而 DOM 背景层在 WebGL 之外——洞里 filter 只能读到那层 0.35 的纸雾，判定出 ink，然后这个 ink 得自己在任意封面上活下来。深色封面 = 读不了。所以每个 kind 的 `region` 都是贴着自己那个洞排的，`test/unit/visualizer/temperaCutout.test.ts` 按采样点锁死这条：region 上每一点都必须被某个不透明填充盖住（可以是底板，也可以是盖在洞上的实心块，如 `bridge-span` 的横跨带、`ring-eye` 的轮毂）。
2. **洞要打穿到底才是窗。** 只在上层形状上 `cut` 出来的洞露的是下面的底板，不是背景（`axis-caps` 的轴孔、`offset-plate` 的套准孔因此**底板和每块板打同一个洞**）。反过来，`dial-scale` 的表圈不能用「圆盘挖洞」做——轮毂要托字，必须是实心底板，所以那圈用 `annularSectorPolygon` 画成实心环。
3. **一个挖洞节点只能有一条 fill 指令。** pixi 的 `cut()` 会往回找最近两条指令挂洞，第一个洞挂上以后那条分支**没有 break**，于是第二个洞会顺带挂到再上一条 fill/stroke 上。`drawPolygonFillWithHoles` 因此自己新建 Graphics、只画一次 fill，洞的描边一律另起节点（`addHoleLip`）。
4. **通道角度取 flow 的一半。** 原始 flowAngle 最多偏离垂直 ~14°，一条贯穿画面的通道两端会因此横向走 ±90px，足以把开口挪到字底下；而 region 是写死的数据。`channelAxis()` 把倾角朝自身垂直轴收一半，方向还在、横移减半，一次交接位移下的残差只有几个像素。同理 `acrossFlow()` 会把法向统一到 +x 半边——flow 有时朝上有时朝下，不归一化的话「向右偏移」会随 shot 翻面。

## 巨构族（monolith / terrain）

粗野主义：**一个大到画框装不下的哑光体量**，被画框裁掉一部分，字压在它的轮廓线上。共用语汇在 `compositions/temperaMonolithKit.ts`——体量本体、贯穿全画的细测量线、体量某一面的密排肋线、两个对角的角标、一段游离的线框轮廓。

- `monolith`（10 种）：物件式体量——`apex-mass` 大三角、`ziggurat` 阶梯塔、`slab-wall` 墙板、`cantilever` 悬挑梁、`pylon-pair` 双柱门（柱间镂空）、`bunker-slit` 掩体观察缝（镂空）、`plinth-stack` 基座垒叠、`buttress-run` 扶壁列（间隙镂空）、`void-core` 巨块掏空、`shear-block` 斜切错位。
- `terrain`（10 种）：结构与地形——`ridge-line` 山脊、`chasm` 裂隙（镂空）、`overhang` 压顶、`step-well` 阶梯井（井口镂空）、`pier-row` 桥墩列（水面镂空）、`revetment` 护坡、`tower-crop` 塔身局部、`lintel` 过梁、`rubble-fan` 碎块扇、`gnomon` 方尖与投影。

### 三条约束

1. **每个体量至少有一侧伸出画外。** 四条边都在画内的实体读作「纸上的一个图形」，同一个实体被画框裁掉才读作「大到装不下」——这就是这一族的全部效果。
2. **字压在轮廓上，不是躲开它。** 底面是实心的构图，`region` 一律骑在体量的轮廓线上（`apex-mass` 的三角顶尖正好顶进字框下沿、`ridge-line` 跨山脊、`slab-wall` 跨墙边）——半个字在体量上半个字在外，正是反色 filter 最出效果的地方。只有当构图把底面开给背景时（`pylon-pair`/`buttress-run`/`pier-row`/`step-well` 等），region 才整体挪到体量上，理由见「镂空族」。
3. **装饰必须细。** 测量线 1px/0.45、角标 1.6px、肋线是 hatch——巨构一旦被装饰围起来就不再巨大。肋线只画在体量的**一个面**上（两面就成了材质而不是受光面），而且 `addFaceRuling` 收的必须是**凸**多边形（`buildHatchLines` 靠半平面裁剪），所以阶梯状体量要单独传一块凸的切片进去。

## 文字反色

