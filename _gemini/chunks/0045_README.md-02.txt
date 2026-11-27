| visualizer | 运动结束时墙下有没有 visualizer 的 canvas（`挂着的轮数/总轮数`；实色档应为 0） |

`manual:bravais-perf` 另打印一张进程内存表（每轮停稳时采样的 gpu-process / renderer 工作集中位数）。

## 换机实测（B12，合并前，用户执行）

目标机器：**低性能 + 高刷新率**（集显 / 老独显 + 120Hz 以上），最好就是当年 Grid3D 全屏 blur 出过 GPU 过载的那类。

### 0. 准备

- 拉取分支、`npm ci`；记下 CPU / GPU 型号、屏幕分辨率、缩放、刷新率（Windows：设置 → 显示 → 高级显示）。
- 关掉其它占 GPU 的程序（浏览器视频、游戏、录屏）；接电源、电源模式「最佳性能」。
- 只开一个探针页面 / 一个 Folia 窗口。

### 1. 探针矩阵（浏览器，约 30 分钟）

```
npm run dev
npm run manual:bravais-perf -- --query "&repeats=3"
```

再跑三组补充（各约 5–10 分钟）：

```
# 缝要不要 blur：两个透明档 × blur 开 / 关
npm run manual:bravais-perf -- --query "&looks=partial,clear&windows=3&blur=0,1&scenarios=idle,pan,flip&repeats=3"
# 帧率限制：60fps 上限下的同一组
npm run manual:bravais-perf -- --query "&looks=solid,partial,clear&windows=3&scenarios=idle,pan,flip&fps=60&repeats=3"
# 实色档卸载 visualizer 前后：内存 / 帧时间（看打印的进程内存表）
npm run manual:bravais-perf -- --query "&items=500&looks=solid,solid-keep&scenarios=idle,pan&repeats=5"
```

跑的同时开着任务管理器（见第 3 步）。把输出的 JSON 路径与终端里的两张表一起发回来。

### 2. Electron 真实首页（正式包）

1. 托盘 → 退出 Folia（单实例锁：已有实例时带参数启动会直接交给旧实例）。
2. 带远程调试端口启动正式包：快捷方式「属性 → 目标」末尾加 ` --remote-debugging-port=9222`，或命令行
   `"<安装目录>\Folia.exe" --remote-debugging-port=9222`。
3. Chrome 打开 `chrome://inspect` → Configure 加 `localhost:9222` → 在 Folia 主窗口下点 inspect，得到 DevTools。
4. 设置 → 界面设置 → 资料库界面选 bravais；放一首歌（visualizer 选绘光、画质与平时一致），回首页。
5. 每种条件下，在 Console 粘贴下面的帧计，回车后 10 秒内一直做同一个动作（大范围拖动墙面 / 反复开关过滤 / 换页签），
   记下 `console.table` 的结果与同一时段任务管理器里的 GPU 占用：
   - 透光三档（命令面板「透光」或执行键 `p`），部分透明下每块 1 / 3 / 6 窗；
   - 动作：静止、拖动、翻牌（集合页过滤进出）、换页签（F6）；
   - 对照：同一台机器上 grid 首页（设置里换回 grid；首页全屏 4px blur）与 Lattice（实色、visualizer 卸载）。

```js
// 帧计：10 秒 rAF 间隔 + 长动画帧。帧率限制开着时也量原生 rAF。
(async (seconds = 10) => {
  const gaps = []; const loafs = [];
  const observer = new PerformanceObserver(list => list.getEntries().forEach(entry => loafs.push(entry.duration)));
  try { observer.observe({ type: 'long-animation-frame' }); } catch {}
  const raf = (window.__foliaNativeRequestAnimationFrame ?? window.requestAnimationFrame).bind(window);
  let last = performance.now(); const end = last + seconds * 1000;
  await new Promise(done => raf(function tick(now) { gaps.push(now - last); last = now; if (now < end) raf(tick); else done(); }));
  observer.disconnect();
  const sorted = [...gaps].sort((a, b) => a - b); const q = p => sorted[Math.floor((sorted.length - 1) * p)];
  console.table({ fps: gaps.length * 1000 / gaps.reduce((a, b) => a + b, 0), p50: q(0.5), p95: q(0.95), p99: q(0.99), max: sorted.at(-1), over33: gaps.filter(g => g > 33.4).length, loaf: loafs.length });
})(10);
```

### 3. 要看的 GPU 指标

- **任务管理器 → 性能 → GPU**：「3D」引擎利用率（静止时与拖动时各看一眼），专用 / 共享 GPU 内存。
- **任务管理器 → 详细信息**：右键表头加「GPU」「GPU 引擎」「专用 GPU 内存」列，看 Folia（或探针的 Chromium）里
  `--type=gpu-process` 那个进程的占用。
- **DevTools → Performance** 录 10 秒拖动：Frames 轨道里的 dropped / partially presented frames、GPU 轨道的忙碌占比。
- **DevTools → Rendering → Frame Rendering Stats**：屏幕上的帧率、GPU 光栅化与 GPU 内存。
- macOS：活动监视器 → 窗口 → GPU 历史记录。

rAF 间隔看不到 GPU 过载的全部：GPU 满载时帧会被合成器丢掉或延迟呈现，任务管理器的 3D 利用率与 Performance 面板的
dropped frames 才是判断「GPU 过载」的依据。

### 4. 要决定的四件事（决定交用户）

| 决定 | 看什么 | 参考判据（建议，不是承诺） |
| --- | --- | --- |
| 缝要不要 blur | `blur=0,1` 两组在 partial / clear 下的 GPU 3D 占用与 p95 | 开 blur 后 3D 占用明显上升（例如 +10 个百分点以上）或 p95 超过一帧半，就不 blur（用较浓的主题色纸条，即现状） |
| 透光是否接静态模式 / 帧率限制 | partial / clear 在 `fps=off` 与 `fps=60` 下的 GPU 占用、>33ms 帧；静态模式用户的预期 | `fps=off` 时 3D 占用接近饱和而 `fps=60` 时回落：透光照常、交给帧率限制；静态模式开着时退到实色（或窗里只显示静态光晕）只是一行判断，成本低 |
| ~~部分透明是否保留默认~~（已定：2026-10-08 用户改为默认实色，不再待实测） | partial·3 与 solid、与 grid 首页（全屏 blur）的帧时间和 GPU 占用之差 | — |
| 是否需要连续掉帧自动降级 | 最慢一档（clear 或 partial·6）在 pan / flip 下的 >33ms 帧占比与 fps | 低端机上 >33ms 帧超过运动帧的约 5%，或 fps 低于刷新率的 80%：考虑「连续 N 秒掉帧 → 退到实色并提示」；否则不做 |

## 回归护栏

`test/component/bravaisPerf.spec.ts` 挂同一个探针（`vis: 'none'`）钉结构不变量：首屏磁贴数与条目数无关、整面翻牌不超过
400 张且屏外只换不翻、小范围拖动块底板不重画 / 磁贴不重渲染 / stage 不提交、大范围拖动只渲染新进来的磁贴并且只新挂块底板、
聚焦放大只重画放大 / 收起的那几块、换页签不重画块底板。时间类只比 500 与 5000 首的差并兜宽天花板。它们是回归护栏，不是性能标准。
