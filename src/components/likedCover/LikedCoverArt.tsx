import React, { useEffect, useMemo, useRef } from 'react';
import { getLocalCoverAssetUrl } from '../../services/localCoverAssetUrl';
import { useReducedMotionFor } from '../../hooks/useReducedMotionFor';
import { createStarHeartField, starAlphaAt } from './starHeartField';
import { useDesktopWallpaperCover } from './useDesktopWallpaperCover';

// src/components/likedCover/LikedCoverArt.tsx
// 「我喜欢」磁贴的封面：铺用户桌面当前那张星空（Wallpaper Engine 桥给的本地资产），
// 上面用星点排成一个心形。取不到壁纸时只换底——退回主题强调色渐变，星点心形照旧，
// 所以纯 web 运行时和没开 WE 远程请求的机器上这张卡仍然是同一张心形，不会变成灰盘。

/** 没有壁纸可铺时的底：强调色 145° 收到「混进底色」的深端，与 bravais 的 fallbackBackground 同方向。 */
const FALLBACK_COVER_BACKGROUND = [
    'radial-gradient(115% 80% at 50% 18%, color-mix(in srgb, var(--text-accent) 62%, var(--text-primary, #f7f4ee)) 0%, transparent 58%)',
    'linear-gradient(145deg, color-mix(in srgb, var(--text-accent) 88%, var(--bg-color, #070707)), color-mix(in srgb, var(--text-accent) 38%, var(--bg-color, #070707)))',
].join(', ');

/** 心形占盒子的比例；剩下的留白让星点不贴着圆角。 */
const HEART_SCALE = 0.62;

const drawStarHeart = (
    context: CanvasRenderingContext2D,
    width: number,
    height: number,
    stars: ReturnType<typeof createStarHeartField>,
    timeSeconds: number,
) => {
    context.clearRect(0, 0, width, height);
    const scale = Math.min(width, height) * HEART_SCALE;
    const centerX = width / 2;
    // 心形的视觉重心比几何中心略高，往下挪一点才像「在中间」。
    const centerY = height / 2 + scale * 0.06;
    context.save();
    context.globalCompositeOperation = 'lighter';
    for (const star of stars) {
        const x = centerX + (star.x - 0.5) * scale;
        const y = centerY + (star.y - 0.5) * scale;
        const alpha = starAlphaAt(star, timeSeconds);
        if (alpha <= 0.02) continue;
        if (star.weight > 0.72) {
            context.shadowBlur = star.radius * 3.4;
            context.shadowColor = `rgba(255, 238, 206, ${alpha * 0.85})`;
        } else {
            context.shadowBlur = 0;
        }
        context.fillStyle = `rgba(255, 251, 240, ${alpha})`;
        context.beginPath();
        context.arc(x, y, star.radius, 0, Math.PI * 2);
        context.fill();
    }
    context.restore();
};

export const LikedCoverArt: React.FC<{ className?: string }> = ({ className }) => {
    const assetId = useDesktopWallpaperCover();
    const coverUrl = assetId ? getLocalCoverAssetUrl(assetId, 1024) : null;
    const reduceMotion = useReducedMotionFor('uiMicroMotion');
    const hostRef = useRef<HTMLDivElement | null>(null);
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const stars = useMemo(() => createStarHeartField(), []);

    useEffect(() => {
        const host = hostRef.current;
        const canvas = canvasRef.current;
        if (!host || !canvas) return;
        const context = canvas.getContext('2d');
        if (!context) return;

        let frame = 0;
        const startedAt = performance.now();

        const paint = (timeSeconds: number) => {
            const rect = host.getBoundingClientRect();
            if (rect.width < 2 || rect.height < 2) return;
            const dpr = Math.min(window.devicePixelRatio || 1, 2);
            const pixelWidth = Math.round(rect.width * dpr);
            const pixelHeight = Math.round(rect.height * dpr);
            if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
                canvas.width = pixelWidth;
                canvas.height = pixelHeight;
            }
            context.setTransform(dpr, 0, 0, dpr, 0, 0);
            drawStarHeart(context, rect.width, rect.height, stars, timeSeconds);
        };

        if (reduceMotion) {
            // 静态档：只画一帧，不起循环（尺寸变化时由 ResizeObserver 再补一帧）。
            const observer = new ResizeObserver(() => paint(0.4));
            observer.observe(host);
            paint(0.4);
            return () => observer.disconnect();
        }

        const loop = (now: number) => {
            paint((now - startedAt) / 1000);
            frame = requestAnimationFrame(loop);
        };
        frame = requestAnimationFrame(loop);
        return () => cancelAnimationFrame(frame);
    }, [stars, reduceMotion]);

    return (
        <div ref={hostRef} className={`relative w-full h-full overflow-hidden ${className ?? ''}`}>
            {coverUrl ? (
                <>
                    <img
                        src={coverUrl}
                        alt=""
                        aria-hidden
                        draggable={false}
                        className="absolute inset-0 w-full h-full object-cover pointer-events-none select-none"
                    />
                    {/* 轻微压暗：星点要读得出来，卡片自己的标题也要有对比。 */}
                    <span className="absolute inset-0 bg-black/25 pointer-events-none" />
                </>
            ) : (
                <span className="absolute inset-0" style={{ background: FALLBACK_COVER_BACKGROUND }} />
            )}
            <canvas ref={canvasRef} aria-hidden className="absolute inset-0 w-full h-full pointer-events-none" />
        </div>
    );
};

export default LikedCoverArt;
