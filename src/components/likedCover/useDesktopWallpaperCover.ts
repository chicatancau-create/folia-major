import { useEffect, useState } from 'react';

// src/components/likedCover/useDesktopWallpaperCover.ts
// 当前桌面壁纸对应的本地封面资产 id。整面墙会重复渲染同一批卡，所以取数只在模块级做一次，
// 主进程那边换壁纸推来的新 id 由同一份订阅者广播出去。
//
// null 是常态而不是错误：没装 Wallpaper Engine、没在 WE 设置里勾「允许远程请求」、
// 或纯 web 运行时（没有 electron 桥）都拿不到，调用方要退回自己画的封面。

type Listener = (assetId: string | null) => void;

const listeners = new Set<Listener>();

let cached: string | null | undefined;
let loading: Promise<string | null> | null = null;

const broadcast = (assetId: string | null) => {
    cached = assetId;
    for (const listener of listeners) listener(assetId);
};

const load = (): Promise<string | null> => {
    if (cached !== undefined) return Promise.resolve(cached);
    if (!loading) {
        loading = (async () => {
            let next: string | null = null;
            try {
                next = (await window.electron?.getDesktopWallpaperAsset?.()) ?? null;
            } catch {
                next = null;
            }
            loading = null;
            broadcast(next);
            return next;
        })();
    }
    return loading;
};

/** 主进程换壁纸时的推送通道；只挂一次，多个卡片共用。 */
let subscription: (() => void) | null = null;
const ensureSubscription = () => {
    if (subscription) return;
    const onChanged = window.electron?.onDesktopWallpaperChanged;
    if (typeof onChanged !== 'function') return;
    subscription = onChanged((assetId) => {
        // 主进程可能推 null（比如换成了一个抽不出贴图的场景），照样透传。
        cached = undefined;
        broadcast(assetId ?? null);
    }) ?? null;
};

export const useDesktopWallpaperCover = (): string | null => {
    const [assetId, setAssetId] = useState<string | null>(cached ?? null);

    useEffect(() => {
        const listener: Listener = (next) => setAssetId(next);
        listeners.add(listener);
        ensureSubscription();
        void load();
        return () => {
            listeners.delete(listener);
        };
    }, []);

    return assetId;
};
