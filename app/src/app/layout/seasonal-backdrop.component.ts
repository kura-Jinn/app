import { Component, inject } from '@angular/core';
import { ThemeService } from '../core/theme.service';

interface Snowflake {
  id: number;
  left: number;
  size: number;
  duration: number;
  delay: number;
  opacity: number;
  drift: number;
}

interface TwinkleStar {
  id: number;
  top: number;
  left: number;
  size: number;
  duration: number;
  delay: number;
}

interface ShootingStar {
  id: number;
  top: number;
  left: number;
  duration: number;
  delay: number;
}

/**
 * Niet-interactieve seizoensachtergrond die meeschakelt met het thema:
 * - Licht thema (#eaf4ff): zacht vallende sneeuwvlokken
 * - Donker thema (#3c096c): twinkelende sterrenhemel met vallende sterren (shooting stars)
 */
@Component({
  selector: 'app-seasonal-backdrop',
  template: `
    <div class="seasonal-layer" aria-hidden="true">
      @if (theme.isDark()) {
        <!-- Sterrenhemel + shooting stars in het donkere thema -->
        @for (star of stars; track star.id) {
          <span
            class="twinkle-star"
            [style.top.%]="star.top"
            [style.left.%]="star.left"
            [style.width.px]="star.size"
            [style.height.px]="star.size"
            [style.animationDuration.s]="star.duration"
            [style.animationDelay.s]="star.delay"
          ></span>
        }
        @for (meteor of shootingStars; track meteor.id) {
          <span
            class="shooting-star"
            [style.top.%]="meteor.top"
            [style.left.%]="meteor.left"
            [style.animationDuration.s]="meteor.duration"
            [style.animationDelay.s]="meteor.delay"
          ></span>
        }
      } @else {
        <!-- Vallende sneeuw in het lichte winterthema -->
        @for (flake of snowflakes; track flake.id) {
          <span
            class="snowflake"
            [style.left.%]="flake.left"
            [style.fontSize.px]="flake.size"
            [style.opacity]="flake.opacity"
            [style.animationDuration.s]="flake.duration"
            [style.animationDelay.s]="flake.delay"
            [style.--drift.px]="flake.drift"
          >
            ❄
          </span>
        }
      }
    </div>
  `,
  styles: `
    .seasonal-layer {
      position: fixed;
      inset: 0;
      pointer-events: none;
      overflow: hidden;
      z-index: 0;
    }

    /* Sneeuwvlokken (Licht thema) */
    .snowflake {
      position: absolute;
      top: -28px;
      color: #7ab3f0;
      text-shadow: 0 0 6px rgba(255, 255, 255, 0.95);
      user-select: none;
      will-change: transform;
      animation-name: snowfall;
      animation-timing-function: linear;
      animation-iteration-count: infinite;
    }

    @keyframes snowfall {
      0% {
        transform: translate3d(0, -10px, 0) rotate(0deg);
      }
      50% {
        transform: translate3d(var(--drift, 24px), 52vh, 0) rotate(180deg);
      }
      100% {
        transform: translate3d(0, 108vh, 0) rotate(360deg);
      }
    }

    /* Twinkelende sterren (Donker thema) */
    .twinkle-star {
      position: absolute;
      border-radius: 50%;
      background: #f5d0fe;
      box-shadow: 0 0 8px rgba(245, 208, 254, 0.85);
      animation: twinkle ease-in-out infinite;
    }

    @keyframes twinkle {
      0%,
      100% {
        opacity: 0.25;
        transform: scale(0.85);
      }
      50% {
        opacity: 0.95;
        transform: scale(1.25);
      }
    }

    /* Vallende sterren / Shooting stars (Donker thema) */
    .shooting-star {
      position: absolute;
      width: 135px;
      height: 2px;
      border-radius: 999px;
      background: linear-gradient(90deg, rgba(255, 255, 255, 0) 0%, #e0aaff 55%, #ffffff 100%);
      box-shadow: 0 0 10px rgba(224, 170, 255, 0.9);
      opacity: 0;
      transform: rotate(28deg);
      will-change: transform, opacity;
      animation-name: shoot;
      animation-timing-function: ease-out;
      animation-iteration-count: infinite;
    }

    .shooting-star::after {
      content: '';
      position: absolute;
      right: 0;
      top: 50%;
      width: 5px;
      height: 5px;
      border-radius: 50%;
      background: #ffffff;
      transform: translateY(-50%);
      box-shadow: 0 0 12px 3px rgba(255, 255, 255, 0.95);
    }

    @keyframes shoot {
      0% {
        opacity: 0;
        transform: translate3d(-120px, -60px, 0) rotate(28deg) scaleX(0.4);
      }
      8% {
        opacity: 1;
      }
      26% {
        opacity: 0;
        transform: translate3d(520px, 280px, 0) rotate(28deg) scaleX(1.1);
      }
      100% {
        opacity: 0;
        transform: translate3d(520px, 280px, 0) rotate(28deg) scaleX(1.1);
      }
    }

    @media (prefers-reduced-motion: reduce) {
      .snowflake,
      .twinkle-star,
      .shooting-star {
        display: none;
      }
    }
  `,
})
export class SeasonalBackdropComponent {
  protected readonly theme = inject(ThemeService);

  // Deterministische vlokken zodat de animatie direct vloeiend opstart zonder random jumps
  protected readonly snowflakes: Snowflake[] = [
    { id: 1, left: 4, size: 13, duration: 11, delay: -2, opacity: 0.72, drift: 26 },
    { id: 2, left: 10, size: 17, duration: 14, delay: -7, opacity: 0.6, drift: -22 },
    { id: 3, left: 16, size: 11, duration: 9.5, delay: -4, opacity: 0.78, drift: 18 },
    { id: 4, left: 22, size: 19, duration: 15.5, delay: -11, opacity: 0.52, drift: -30 },
    { id: 5, left: 29, size: 14, duration: 12, delay: -1, opacity: 0.68, drift: 24 },
    { id: 6, left: 35, size: 12, duration: 10, delay: -6, opacity: 0.75, drift: -18 },
    { id: 7, left: 42, size: 18, duration: 13.5, delay: -9, opacity: 0.58, drift: 28 },
    { id: 8, left: 48, size: 11, duration: 10.5, delay: -3, opacity: 0.8, drift: -20 },
    { id: 9, left: 55, size: 16, duration: 14.5, delay: -12, opacity: 0.62, drift: 25 },
    { id: 10, left: 61, size: 13, duration: 11.5, delay: -5, opacity: 0.7, drift: -24 },
    { id: 11, left: 68, size: 20, duration: 16, delay: -8, opacity: 0.5, drift: 30 },
    { id: 12, left: 74, size: 12, duration: 9.8, delay: -2.5, opacity: 0.76, drift: -16 },
    { id: 13, left: 81, size: 15, duration: 13, delay: -10, opacity: 0.65, drift: 22 },
    { id: 14, left: 87, size: 11, duration: 10.2, delay: -4.5, opacity: 0.78, drift: -22 },
    { id: 15, left: 93, size: 17, duration: 14.2, delay: -6.5, opacity: 0.58, drift: 20 },
    { id: 16, left: 26, size: 15, duration: 12.6, delay: -8.5, opacity: 0.64, drift: -25 },
    { id: 17, left: 52, size: 14, duration: 11.8, delay: -3.5, opacity: 0.68, drift: 20 },
    { id: 18, left: 78, size: 16, duration: 15, delay: -13, opacity: 0.55, drift: -28 },
  ];

  protected readonly stars: TwinkleStar[] = [
    { id: 1, top: 8, left: 14, size: 3, duration: 3.4, delay: 0.2 },
    { id: 2, top: 15, left: 32, size: 2, duration: 4.1, delay: 1.1 },
    { id: 3, top: 6, left: 51, size: 3, duration: 2.9, delay: 0.7 },
    { id: 4, top: 18, left: 68, size: 2, duration: 3.8, delay: 1.8 },
    { id: 5, top: 10, left: 85, size: 3, duration: 3.2, delay: 0.4 },
    { id: 6, top: 28, left: 23, size: 2, duration: 4.5, delay: 2.0 },
    { id: 7, top: 34, left: 46, size: 3, duration: 3.6, delay: 0.9 },
    { id: 8, top: 26, left: 77, size: 2, duration: 4.0, delay: 1.5 },
    { id: 9, top: 44, left: 91, size: 3, duration: 3.1, delay: 2.4 },
    { id: 10, top: 58, left: 19, size: 2, duration: 3.9, delay: 1.3 },
    { id: 11, top: 64, left: 62, size: 3, duration: 4.2, delay: 0.6 },
    { id: 12, top: 76, left: 82, size: 2, duration: 3.5, delay: 1.9 },
    { id: 13, top: 84, left: 38, size: 3, duration: 4.4, delay: 2.7 },
    { id: 14, top: 72, left: 12, size: 2, duration: 3.3, delay: 0.8 },
  ];

  protected readonly shootingStars: ShootingStar[] = [
    { id: 1, top: 10, left: 16, duration: 6.5, delay: 0.8 },
    { id: 2, top: 22, left: 54, duration: 8.2, delay: 3.4 },
    { id: 3, top: 38, left: 28, duration: 9.6, delay: 6.1 },
    { id: 4, top: 14, left: 70, duration: 7.4, delay: 4.8 },
  ];
}
