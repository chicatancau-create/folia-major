# `src/` 代码地图

这份文档只回答“功能应该先去哪里看”。先找第一入口，再沿一层 import/call chain 追实现；不要因为 `src/App.tsx` 是主入口就全文阅读它。

## 启动与渲染入口

```text
src/index.tsx
  -> 安装 Buffer 与 visualizer frame-rate limiter
  -> src/bootstrap.tsx
       -> index.css / i18n
       -> /obs、?remote=1 等特殊入口
       -> App.tsx
```

`src/bootstrap.tsx` 根据 URL 选择：

- 普通应用：`src/App.tsx`
- OBS 歌词：`components/obs/ObsBrowserSourceApp.tsx`
- OBS Now Playing：`components/obs/ObsNowPlayingSourceApp.tsx`
- OBS PlayerCap：`components/obs/ObsPlayerCapSourceApp.tsx`
- Remote：`components/remote/RemoteControlApp.tsx`

普通应用的主要装配关系：

```text
App.tsx
  -> AppShell（窗口 chrome + audio 节点）
  -> Home（GridViewOverlayHost + Grid3D）
  -> VisualizerRenderer（registry mode + background + harmony overlay）
  -> AppOverlays（搜索、浮动控制、debug）
  -> PlayerPanel（UnifiedPanel 的 app-level model）
  -> AppDialogs（设置、歌词匹配、替代歌曲、toast 等）
  -> CommandPalette / ThemeQuickEditorHost / UserGuideModal
```

`App.tsx` 是历史大型编排文件。新功能优先放到下列相邻目录，通过 model/builder、hook、store 或 service 接入，不要继续复制大段 JSX、请求和副作用。

## App-level 目录

| 功能 | 第一入口 | 继续看 |
| --- | --- | --- |
| 应用壳和窗口行为 | `components/app/AppShell.tsx` | `TitlebarDragZone.tsx`、`WindowControls.tsx` |
| 首页 | `components/app/Home.tsx` | `home/buildHomeModel.ts`、`library/app/GridViewOverlayHost.tsx` |
| Player panel | `components/app/PlayerPanel.tsx` | `player-panel/buildPlayerPanelModel.ts`、`createQueueMutations.ts` |
| overlays | `components/app/overlays/AppOverlays.tsx` | `buildAppOverlaysModel.ts`、`search/*` |
| dialogs | `components/app/dialogs/AppDialogs.tsx` | `buildAppDialogsModel.ts`、`buildSettingsDialogModel.ts` |
| Home 导航和 surface | `components/app/home/*` | `gridViewCollectionAdapters.ts`；本地 / Navidrome 首页在 `library/suites/grid/home/` |
| 播放恢复和 URL | `components/app/playback/*` | `restorePlaybackSource.ts`、`createOnlineRecoveryController.ts` |
| 搜索 | `components/app/search/SearchWorkspace.tsx` | `SearchResultsList.tsx`、`searchTrackActions.ts` |
| app-level 导航 | `components/app/navigation/*` | `createLocalLibraryNavigation.ts`、`createPanelNavigation.ts` |
| 展示派生 | `components/app/presentation/*` | style、visualizer theme、player flags、debug snapshot |

## UI / 状态 / 数据层

### Components

- 基础/遗留展示组件：`src/components/*.tsx`，例如 `UnifiedPanel.tsx`、`FloatingPlayerControls.tsx`。
- 集合浏览（Library）：`src/library/`——`core/`（契约、纯变换、资源、状态、hooks）、`suites/grid/`（`Grid3D`、`GridView`、`GridMap`、`ArtistGridView`、hex 视口与卡片、打开转场）、`suites/tui/`、`app/`（集合宿主与端口）。
- 本地库实体编辑：`src/components/local-library-entity/*`。
- 命令面板：`src/components/command-palette/*`。
- 设置和业务弹窗：`src/components/modal/*`、`src/components/modal/settings/*`。
- 右侧 panel tabs：`src/components/panelTab/*`。
- 复用对话框、列表、选择器和 OBS URL 控件：`src/components/shared/*`。
- 外部显示/控制：`src/components/obs/*`、`src/components/remote/*`。

### Hooks and stores

- 播放桥接：`usePlaybackAudioBridge`、`usePlaybackTransportController`、`usePlaybackQueueController`、`usePlaybackInteractionBridge`、`usePlaybackUiEffects`、`usePlaybackVisualizerBridge`。
- 本地和在线库：`useLocalLibraryCatalog`、`useNeteaseLibrary`、`useKugouLibrary`、`useQqLibrary`；在线账户的扫码登录、选平台、切换确认与登出在 Library Core 的账户 controller（`library/app/useLibraryAccountController`、`library/core/services/providerAccountController`）。
- 外部 surface：`useStagePlaybackController`、`useNowPlayingSource`、`usePlayerCapSource`、`useObsBrowserSourcePublisher`。
- 恢复、主题和窗口：`useSessionRestoreController`、`useThemeController`、`useAppPreferences`、Electron bridge hooks。
- 导航/搜索/集合：`useAppNavigation.ts`、`useSearchNavigationStore.ts`、`useCollectionNavigationStore.ts`。
- 设置按领域拆分：`useThemeSettingsStore.ts`、`useTypographySettingsStore.ts`、`useLyricSettingsStore.ts`、`useVisualizerSettingsStore.ts`、`useVisualizerAssetStore.ts`、`usePlayerChromeSettingsStore.ts`、`useHomeLayoutSettingsStore.ts`、`useAutomixSettingsStore.ts`、`useAudioSettingsStore.ts`、`useDesktopSettingsStore.ts`、`useStageSettingsStore.ts`、`useSleepTimerStore.ts`、`useSettingsModalStore.ts`。
- 账户/quick editor：`useOnlineProviderAccountStore.ts`、`useThemeQuickEditorStore.ts`。

### Services

