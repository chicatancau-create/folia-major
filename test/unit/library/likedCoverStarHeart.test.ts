import { describe, expect, it } from 'vitest';
import { createStarHeartField, starAlphaAt } from '../../../src/components/likedCover/starHeartField';

// 星点心形是「我喜欢」封面的全部画面，且每帧都重画，所以锁三件事：同种子必须完全确定
// （换帧不能重排星位）、点全落在盒子里、亮度永远在 0–1。
describe('liked cover star heart field', () => {
    it('is deterministic for a given seed', () => {
        expect(createStarHeartField({ seed: 7 })).toEqual(createStarHeartField({ seed: 7 }));
        expect(createStarHeartField({ seed: 7 })).not.toEqual(createStarHeartField({ seed: 8 }));
    });

    it('keeps every point inside the unit box', () => {
        for (const star of createStarHeartField()) {
            expect(star.x).toBeGreaterThanOrEqual(0);
            expect(star.x).toBeLessThanOrEqual(1);
            expect(star.y).toBeGreaterThanOrEqual(0);
            expect(star.y).toBeLessThanOrEqual(1);
            expect(star.radius).toBeGreaterThan(0);
        }
    });

    it('reads as a heart: symmetric about the middle and closed at the bottom point', () => {
        const stars = createStarHeartField();
        const meanX = stars.reduce((sum, star) => sum + star.x, 0) / stars.length;
        expect(Math.abs(meanX - 0.5)).toBeLessThan(0.03);
        // 心形下端收成一个尖：最低那一小撮点的横向散布要明显小于整体的横向散布。
        const lowest = [...stars].sort((a, b) => b.y - a.y).slice(0, 6);
        const spread = (list: typeof stars) => Math.max(...list.map(s => s.x)) - Math.min(...list.map(s => s.x));
        expect(spread(lowest)).toBeLessThan(spread(stars) * 0.6);
    });

    it('counts the requested outline and interior points', () => {
        expect(createStarHeartField({ outline: 40, interior: 10 })).toHaveLength(50);
        expect(createStarHeartField({ outline: 12, interior: 0 })).toHaveLength(12);
    });

    it('never lets twinkle leave the 0–1 range', () => {
        const stars = createStarHeartField();
        for (let time = 0; time < 40; time += 0.37) {
            for (const star of stars) {
                const alpha = starAlphaAt(star, time);
                expect(alpha).toBeGreaterThanOrEqual(0);
                expect(alpha).toBeLessThanOrEqual(1);
            }
        }
    });
});
