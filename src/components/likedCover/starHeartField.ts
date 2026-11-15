// src/components/likedCover/starHeartField.ts
// 「我喜欢」星空封面上的星点：沿心形参数曲线撒点，带抖动与亮度分布，供 canvas 逐帧闪烁。
// 纯函数、固定种子，所以同一张卡每次刷新星位一致，单测也能锁住它。

export type StarPoint = {
    /** 归一化坐标，0–1，画的时候再乘盒子尺寸。 */
    x: number;
    y: number;
    /** 半径（CSS px）。 */
    radius: number;
    alpha: number;
    /** 闪烁相位与速度。 */
    phase: number;
    speed: number;
    /** 0–1，越大越亮、越带光晕。 */
    weight: number;
};

/** mulberry32：32 位状态的确定性伪随机，够小够快，不需要密码学强度。 */
const createRng = (seed: number) => {
    let state = seed >>> 0;
    return () => {
        state = (state + 0x6d2b79f5) >>> 0;
        let t = state;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
};

/**
 * 经典心形参数方程（t 从 0 到 2π）：x 落在 ±16，y 落在约 −17..12。
 * 返回的是这个坐标系里的点，由调用方归一化 —— 换比例时只动归一化，不动曲线。
 */
const heartAt = (t: number) => ({
    x: 16 * Math.pow(Math.sin(t), 3),
    y: 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t),
});

const HEART_X_EXTENT = 16;
const HEART_Y_MIN = -17;
const HEART_Y_MAX = 12;

/** 把心形坐标映到 0–1 的盒子里（y 轴翻转：曲线里 y 越大越靠上）。 */
const normalize = (point: { x: number; y: number }) => ({
    x: 0.5 + point.x / (HEART_X_EXTENT * 2),
    y: 0.5 - point.y / (HEART_Y_MAX - HEART_Y_MIN),
});

export type StarFieldOptions = {
    /** 轮廓上的星点数。 */
    outline?: number;
    /** 轮廓内散点数（给一点纵深，不让心形读成一条虚线）。 */
    interior?: number;
    seed?: number;
};

/**
 * 生成星点。轮廓点沿曲线均匀取参后加角度抖动， interior 点在心形内部按「缩放半径」取，
 * 所以疏密跟着曲线走，不会在凹陷处叠成一团。
 */
export const createStarHeartField = (options: StarFieldOptions = {}): StarPoint[] => {
    const outline = options.outline ?? 96;
    const interior = options.interior ?? 22;
    const rng = createRng(options.seed ?? 0x5eed);
    const points: StarPoint[] = [];

    const emit = (rawX: number, rawY: number, weight: number) => {
        // 抖动会把心形最宽处的点推出盒子（曲线在那里正好贴着 0 与 1），所以先夹回来：
        // 画的时候按盒子尺寸乘算，越界就是贴边被裁掉半颗星。
        const x = Math.min(1, Math.max(0, rawX));
        const y = Math.min(1, Math.max(0, rawY));
        points.push({
            x,
            y,
            radius: 0.7 + weight * 1.6 + rng() * 0.5,
            alpha: 0.45 + weight * 0.5,
            phase: rng() * Math.PI * 2,
            speed: 0.5 + rng() * 1.4,
            weight,
        });
    };

    for (let index = 0; index < outline; index += 1) {
        const t = (index / outline) * Math.PI * 2 + (rng() - 0.5) * 0.05;
        const placed = normalize(heartAt(t));
        emit(
            placed.x + (rng() - 0.5) * 0.012,
            placed.y + (rng() - 0.5) * 0.012,
            0.35 + rng() * 0.65,
        );
    }

    // 内部点：取同一个心形在 0.35–0.85 缩放下的轮廓，再往中心随机收一点。
    for (let index = 0; index < interior; index += 1) {
        const t = rng() * Math.PI * 2;
        const shrink = 0.35 + rng() * 0.5;
        const edge = heartAt(t);
        const placed = normalize({ x: edge.x * shrink, y: edge.y * shrink + (1 - shrink) * 2 });
        emit(placed.x, placed.y, 0.15 + rng() * 0.35);
    }

    return points;
};

/** 一帧的亮度：正弦闪烁，静态模式（reduced motion）下调用方直接传固定 time。 */
export const starAlphaAt = (point: StarPoint, timeSeconds: number): number => {
    const twinkle = 0.72 + 0.28 * Math.sin(timeSeconds * point.speed + point.phase);
    return Math.max(0, Math.min(1, point.alpha * twinkle));
};
