import { ArtMotion, ArtName } from './scene.enums';
import type { ArtDrawing, ArtPiece } from './scene.types';
import {
  block,
  cloud,
  disc,
  drop,
  gear,
  heart,
  line,
  person,
  shape,
  star,
  sunRays,
} from './art-shapes.utility';

const DAY: ArtDrawing['sky'] = ['#BFE4FF', '#EAF7FF'];
const GREY: ArtDrawing['sky'] = ['#8FA9C4', '#D5E2EF'];
const DUSK: ArtDrawing['sky'] = ['#1B2350', '#4A4E8F'];
const WARM: ArtDrawing['sky'] = ['#FFE3B0', '#FFF5DF'];
const MINT: ArtDrawing['sky'] = ['#CDEFE0', '#EFFBF4'];

const still = (body: string): ArtPiece => ({
  box: [0, 0, 400, 400],
  body,
  motion: ArtMotion.STILL,
});

const move = (
  box: ArtPiece['box'],
  body: string,
  motion: ArtMotion,
  amount: number,
  periodSec: number,
  phase = 0,
): ArtPiece => ({ box, body, motion, amount, periodSec, phase });

const hills = (back: string, front: string): string =>
  `${shape('M0 330Q100 270 200 318T400 300V400H0Z', back)}${shape('M0 360Q130 318 250 355T400 345V400H0Z', front)}`;

/** A band of water; the pattern repeats every `FLOW_TILE` units so that it can scroll. */
const FLOW_TILE = 100;
const wave = (y: number, fill: string): string =>
  shape(
    `M-100 ${String(y)}q25 -18 50 0t50 0t50 0t50 0t50 0t50 0t50 0t50 0t50 0t50 0t50 0t50 0V400H-100Z`,
    fill,
  );

const sunPieces = (x: number, y: number, r: number): ArtPiece[] => [
  move(
    [x - r * 2, y - r * 2, r * 4, r * 4],
    sunRays(x, y, r * 1.3, r * 1.85),
    ArtMotion.SPIN,
    0,
    14,
  ),
  move(
    [x - r * 1.3, y - r * 1.3, r * 2.6, r * 2.6],
    `${disc(x, y, r, '#FFC531')}${disc(x - r * 0.2, y - r * 0.2, r * 0.6, '#FFD96B')}`,
    ArtMotion.PULSE,
    0.05,
    3,
  ),
];

const rainStrip = (count: number, tile: number, colour: string): string =>
  Array.from({ length: count }, (_unused, index) =>
    drop(95 + ((index * 67) % 230), 180 + ((index * 41) % tile), 7, colour),
  ).join('');

const risingStrip = (): string =>
  [110, 200, 290]
    .map((x, index) =>
      line(
        `M${String(x)} ${String(270 - index * 15)}q-16 -18 0 -36t0 -36`,
        '#FFFFFF',
        9,
        'stroke-opacity="0.95"',
      ),
    )
    .join('');

const twinkles = [
  move([40, 40, 60, 60], star(70, 70, 22, '#FFE8A3'), ArtMotion.PULSE, 0.45, 2.2),
  move([300, 70, 40, 40], star(320, 90, 15, '#FFFFFF'), ArtMotion.PULSE, 0.45, 1.7, 0.4),
  move([230, 20, 36, 36], star(248, 38, 13, '#FFFFFF'), ArtMotion.PULSE, 0.45, 2.8, 0.7),
];

export const ART_DRAWINGS: ReadonlyMap<ArtName, ArtDrawing> = new Map<ArtName, ArtDrawing>([
  [
    ArtName.RAIN,
    {
      sky: GREY,
      ground: hills('#6FA37F', '#4C8363'),
      pieces: [
        {
          box: [85, 150, 250, 190],
          body: rainStrip(10, 80, '#2F80ED'),
          motion: ArtMotion.FALL,
          amount: 80,
          periodSec: 0.8,
        },
        move([20, 30, 200, 140], cloud(115, 105, 1.15, '#E7EEF6'), ArtMotion.DRIFT, 10, 5),
        move([150, 45, 240, 160], cloud(265, 120, 1.4, '#FFFFFF'), ArtMotion.DRIFT, 12, 6, 0.5),
      ],
    },
  ],
  [
    ArtName.VAPOR,
    {
      sky: DAY,
      ground: hills('#8CC084', '#5C9E6E'),
      pieces: [
        ...sunPieces(300, 90, 40),
        {
          box: [80, 130, 240, 160],
          body: risingStrip(),
          motion: ArtMotion.RISE,
          amount: 80,
          periodSec: 2,
        },
        move([0, 270, 400, 130], wave(315, '#3E93E6'), ArtMotion.FLOW, FLOW_TILE, 3),
      ],
    },
  ],
  [
    ArtName.SNOW,
    {
      sky: GREY,
      ground: hills('#DCE8F5', '#FFFFFF'),
      pieces: [
        {
          box: [40, 130, 320, 200],
          body: Array.from({ length: 16 }, (_unused, index) =>
            disc(
              50 + ((index * 83) % 300),
              140 + ((index * 29) % 100),
              5 + (index % 3) * 2,
              '#FFFFFF',
            ),
          ).join(''),
          motion: ArtMotion.FALL,
          amount: 100,
          periodSec: 2.6,
        },
        move([70, 30, 260, 150], cloud(200, 105, 1.5, '#F4F8FC'), ArtMotion.DRIFT, 12, 6),
      ],
    },
  ],
  [
    ArtName.STORM,
    {
      sky: ['#2F3E5C', '#7688A6'],
      ground: hills('#3E5A4C', '#2B4438'),
      pieces: [
        {
          box: [85, 160, 250, 190],
          body: rainStrip(9, 80, '#A9D2FF'),
          motion: ArtMotion.FALL,
          amount: 80,
          periodSec: 0.6,
        },
        move(
          [150, 130, 110, 160],
          shape('M215 140L165 225h32l-18 58l66 -90h-34l24 -53Z', '#FFD43B'),
          ArtMotion.PULSE,
          0.14,
          1.1,
        ),
        move([60, 40, 280, 160], cloud(200, 112, 1.6, '#C9D4E5'), ArtMotion.DRIFT, 10, 4),
      ],
    },
  ],
  [
    ArtName.CLOUD,
    {
      sky: DAY,
      ground: hills('#8CC084', '#5C9E6E'),
      pieces: [
        ...sunPieces(315, 80, 34),
        move([10, 60, 190, 130], cloud(100, 130, 1.1, '#FFFFFF'), ArtMotion.DRIFT, 18, 7),
        move([140, 130, 250, 165], cloud(262, 210, 1.5, '#FFFFFF'), ArtMotion.DRIFT, 14, 5, 0.5),
        move([40, 215, 150, 100], cloud(110, 265, 0.8, '#F1F8FF'), ArtMotion.DRIFT, 20, 6, 0.25),
      ],
    },
  ],
  [
    ArtName.PLANT,
    {
      sky: DAY,
      ground: `${hills('#A5D08C', '#7FB36B')}${shape('M80 400Q200 300 320 400Z', '#8A5A3B')}${disc(200, 372, 18, '#C58B4E')}`,
      pieces: [
        ...sunPieces(318, 82, 32),
        move(
          [100, 150, 200, 210],
          `${line('M200 355Q192 280 200 200', '#2F8F4E', 12)}${shape('M198 262Q120 268 112 208Q182 196 198 262Z', '#3FAE5C')}${shape('M202 232Q280 232 292 170Q214 164 202 232Z', '#52C26E')}${shape('M200 205Q170 165 200 152Q232 168 200 205Z', '#6AD07F')}`,
          ArtMotion.SWAY,
          0.07,
          3.2,
        ),
      ],
    },
  ],
  [
    ArtName.TREE,
    {
      sky: DAY,
      ground: `${hills('#A5D08C', '#6FA85F')}${block(185, 240, 30, 110, '#8A5A3B', 8)}`,
      pieces: [
        ...sunPieces(75, 80, 30),
        move(
          [70, 50, 260, 260],
          `${disc(200, 150, 80, '#2F9E55')}${disc(140, 200, 56, '#3FAE5C')}${disc(260, 200, 56, '#3FAE5C')}${disc(230, 130, 40, '#63C56F')}`,
          ArtMotion.SWAY,
          0.04,
          3.6,
        ),
        {
          box: [80, 190, 240, 140],
          body: [110, 170, 250, 300]
            .map((x, i) =>
              shape(`M${String(x)} ${String(200 + i * 20)}q14 -10 22 6q-16 10 -22 -6Z`, '#7CCB5B'),
            )
            .join(''),
          motion: ArtMotion.FALL,
          amount: 100,
          periodSec: 3.4,
        },
      ],
    },
  ],
  [
    ArtName.SUN,
    {
      sky: WARM,
      ground: hills('#C9D98A', '#8FB96A'),
      pieces: [
        ...sunPieces(200, 165, 66),
        move([10, 210, 160, 110], cloud(90, 265, 0.9, '#FFFFFF'), ArtMotion.DRIFT, 16, 6),
        move([230, 230, 160, 100], cloud(310, 280, 0.75, '#FFFFFF'), ArtMotion.DRIFT, 18, 7, 0.5),
      ],
    },
  ],
  [
    ArtName.WATER,
    {
      sky: DAY,
      ground: '',
      pieces: [
        ...sunPieces(310, 85, 36),
        move([0, 200, 400, 200], wave(240, '#8CC8F7'), ArtMotion.FLOW, FLOW_TILE, 4),
        move(
          [140, 130, 120, 140],
          `<g>${drop(200, 225, 34, '#2F80ED')}${disc(188, 215, 8, '#BFE0FF')}</g>`,
          ArtMotion.BOB,
          14,
          2,
        ),
        move([0, 250, 400, 150], wave(290, '#4DA3EF'), ArtMotion.FLOW, FLOW_TILE, 2.6, 0.3),
        move([0, 300, 400, 100], wave(340, '#1F6FD1'), ArtMotion.FLOW, FLOW_TILE, 2),
      ],
    },
  ],
  [
    ArtName.MOUNTAIN,
    {
      sky: DAY,
      ground: `${shape('M20 360L150 150L280 360Z', '#6C7A93')}${shape('M120 360L270 110L400 330V360Z', '#56657F')}${shape('M150 150L118 202L140 192L152 208L170 190L184 204Z', '#FFFFFF')}${shape('M270 110L238 164L260 154L274 172L290 152L308 170Z', '#FFFFFF')}${hills('#7FB36B', '#4F8A57')}`,
      pieces: [
        ...sunPieces(70, 75, 28),
        move([20, 90, 150, 100], cloud(90, 140, 0.8, '#FFFFFF'), ArtMotion.DRIFT, 24, 8),
        move([230, 60, 150, 100], cloud(300, 110, 0.7, '#FFFFFF'), ArtMotion.DRIFT, 18, 6, 0.5),
      ],
    },
  ],
  [
    ArtName.FIRE,
    {
      sky: DUSK,
      ground: `${block(100, 320, 200, 26, '#8A5A3B', 13, 'transform="rotate(8 200 333)"')}${block(100, 320, 200, 26, '#6E4429', 13, 'transform="rotate(-8 200 333)"')}`,
      pieces: [
        move(
          [110, 110, 180, 220],
          shape(
            'M200 120C250 190 285 215 285 260a85 70 0 0 1 -170 0c0 -45 35 -55 45 -90c20 20 30 30 30 45c10 -25 15 -55 10 -95Z',
            '#FF7A1A',
          ),
          ArtMotion.SWAY,
          0.06,
          0.9,
        ),
        move(
          [140, 185, 120, 145],
          shape('M205 195c25 35 45 55 45 85a48 45 0 0 1 -96 0c0 -30 30 -40 51 -85Z', '#FFC531'),
          ArtMotion.PULSE,
          0.1,
          0.7,
        ),
        {
          box: [120, 60, 160, 150],
          body: [150, 205, 250].map((x, i) => disc(x, 100 + i * 30, 5, '#FFC531')).join(''),
          motion: ArtMotion.RISE,
          amount: 90,
          periodSec: 1.6,
        },
      ],
    },
  ],
  [
    ArtName.NIGHT,
    {
      sky: DUSK,
      ground: hills('#2B3563', '#1A2247'),
      pieces: [
        ...twinkles,
        move(
          [110, 90, 180, 180],
          shape('M230 105a80 80 0 1 0 50 140a66 66 0 0 1 -50 -140Z', '#FFE8A3'),
          ArtMotion.BOB,
          9,
          4,
        ),
      ],
    },
  ],
  [
    ArtName.ROCKET,
    {
      sky: DUSK,
      ground: '',
      pieces: [
        {
          box: [0, 0, 400, 400],
          body: Array.from({ length: 18 }, (_unused, index) =>
            disc((index * 97) % 400, (index * 53) % 130, 2.5 + (index % 3), '#FFFFFF'),
          ).join(''),
          motion: ArtMotion.FALL,
          amount: 130,
          periodSec: 1.4,
        },
        move(
          [120, 60, 160, 290],
          `${shape('M200 70C250 115 252 200 232 262H168C148 200 150 115 200 70Z', '#F4F6FB')}${disc(200, 150, 23, '#4DA3EF')}${shape('M168 215L132 280L170 265Z', '#FF5C5C')}${shape('M232 215L268 280L230 265Z', '#FF5C5C')}${block(176, 262, 48, 16, '#8892AB', 5)}${shape('M180 280Q200 345 220 280Z', '#FFB21A')}`,
          ArtMotion.BOB,
          16,
          1.6,
        ),
      ],
    },
  ],
  [
    ArtName.HEART,
    {
      sky: ['#FFD6DE', '#FFF1F3'],
      ground: '',
      pieces: [
        move([80, 90, 240, 210], heart(200, 195, 190, '#F0436A'), ArtMotion.PULSE, 0.07, 1),
        move([40, 80, 80, 70], heart(80, 118, 55, '#FF8FA8'), ArtMotion.BOB, 14, 2.4),
        move([290, 250, 90, 80], heart(335, 292, 66, '#FF8FA8'), ArtMotion.BOB, 14, 2.8, 0.5),
        still(line('M40 355h90l20 -35l28 65l28 -90l22 60h132', '#F0436A', 9)),
      ],
    },
  ],
  [
    ArtName.MONEY,
    {
      sky: MINT,
      ground: [0, 1, 2]
        .map((column) =>
          Array.from({ length: 2 + column * 2 }, (_unused, row) =>
            block(
              70 + column * 95,
              340 - row * 24,
              70,
              20,
              row % 2 === 0 ? '#F5B301' : '#FFCA3A',
              9,
            ),
          ).join(''),
        )
        .join(''),
      pieces: [
        move(
          [60, 90, 100, 100],
          `${disc(110, 140, 42, '#FFC531')}${disc(110, 140, 28, '#FFD96B')}`,
          ArtMotion.BOB,
          14,
          2,
        ),
        move(
          [170, 40, 90, 90],
          `${disc(215, 85, 36, '#FFC531')}${disc(215, 85, 24, '#FFD96B')}`,
          ArtMotion.BOB,
          16,
          2.4,
          0.5,
        ),
      ],
    },
  ],
  [
    ArtName.GEAR,
    {
      sky: ['#DCE3F2', '#F2F5FB'],
      ground: '',
      pieces: [
        move([60, 90, 200, 200], gear(160, 190, 74, '#4C6FE0', '#F2F5FB'), ArtMotion.SPIN, 0, 8),
        move(
          [216, 206, 140, 140],
          gear(286, 276, 50, '#F59F00', '#F2F5FB'),
          ArtMotion.SPIN,
          0,
          -5.5,
        ),
        move([232, 62, 100, 100], gear(282, 112, 36, '#20A38A', '#F2F5FB'), ArtMotion.SPIN, 0, -4),
      ],
    },
  ],
  [
    ArtName.IDEA,
    {
      sky: WARM,
      ground: `${block(166, 268, 68, 20, '#8892AB', 6)}${block(166, 294, 68, 20, '#8892AB', 6)}${block(180, 320, 40, 16, '#6B748E', 8)}`,
      pieces: [
        move([60, 30, 280, 280], sunRays(200, 170, 108, 135), ArtMotion.PULSE, 0.07, 1.6),
        move(
          [105, 75, 190, 195],
          `${disc(200, 160, 80, '#FFD43B')}${shape('M160 225h80l-8 40h-64Z', '#FFD43B')}${line('M180 215V172l20 18l20 -18v43', '#E8890C', 7)}`,
          ArtMotion.BOB,
          8,
          2.6,
        ),
      ],
    },
  ],
  [
    ArtName.BOOK,
    {
      sky: MINT,
      ground: '',
      pieces: [
        move(
          [40, 180, 320, 170],
          `${shape('M200 225Q130 185 60 205V320Q130 300 200 340Z', '#FFFFFF', 'stroke="#2F6FDB" stroke-width="10"')}${shape('M200 225Q270 185 340 205V320Q270 300 200 340Z', '#FFFFFF', 'stroke="#2F6FDB" stroke-width="10"')}${line('M90 232q45 -8 80 8M90 258q45 -8 80 8M230 240q35 -16 80 -8M230 266q35 -16 80 -8', '#9DB4D8', 8)}`,
          ArtMotion.BOB,
          6,
          3,
        ),
        move([80, 40, 80, 80], star(120, 80, 30, '#F5B301'), ArtMotion.PULSE, 0.35, 1.8),
        move([250, 70, 70, 70], star(285, 105, 24, '#F0436A'), ArtMotion.PULSE, 0.35, 2.2, 0.5),
        move([160, 100, 80, 80], disc(200, 140, 18, '#20A38A'), ArtMotion.BOB, 20, 2.4, 0.2),
      ],
    },
  ],
  [
    ArtName.CITY,
    {
      sky: DAY,
      ground: `${block(40, 190, 80, 170, '#4C6FE0', 6)}${block(132, 120, 90, 240, '#33509E', 6)}${block(234, 220, 66, 140, '#F59F00', 6)}${block(310, 165, 60, 195, '#20A38A', 6)}${[0, 1, 2, 3, 4, 5].map((row) => `${block(148, 140 + row * 32, 20, 18, '#FFE8A3')}${block(186, 140 + row * 32, 20, 18, '#FFE8A3')}`).join('')}${[0, 1, 2, 3].map((row) => `${block(58, 210 + row * 34, 18, 18, '#FFFFFF')}${block(86, 210 + row * 34, 18, 18, '#FFFFFF')}`).join('')}${block(0, 355, 400, 45, '#5B6478')}`,
      pieces: [
        ...sunPieces(320, 70, 28),
        move([10, 40, 150, 100], cloud(80, 90, 0.8, '#FFFFFF'), ArtMotion.DRIFT, 24, 8),
        {
          box: [0, 362, 400, 30],
          body: [0, 100, 200, 300].map((x) => block(x + 15, 374, 55, 8, '#FFFFFF', 4)).join(''),
          motion: ArtMotion.FLOW,
          amount: 100,
          periodSec: 1.2,
        },
      ],
    },
  ],
  [
    ArtName.PEOPLE,
    {
      sky: WARM,
      ground: hills('#E9C58A', '#C99B63'),
      pieces: [
        move([20, 160, 130, 180], person(85, 260, 58, '#4C6FE0'), ArtMotion.BOB, 7, 2),
        move([250, 160, 130, 180], person(315, 260, 58, '#20A38A'), ArtMotion.BOB, 7, 2.3, 0.6),
        move([120, 130, 160, 230], person(200, 260, 72, '#F0436A'), ArtMotion.BOB, 9, 2.6, 0.3),
        move([160, 30, 80, 70], heart(200, 68, 56, '#F0436A'), ArtMotion.PULSE, 0.12, 1.2),
      ],
    },
  ],
  [
    ArtName.CLOCK,
    {
      sky: ['#DCE3F2', '#F2F5FB'],
      ground: `${disc(200, 200, 140, '#4C6FE0')}${disc(200, 200, 120, '#FFFFFF')}${Array.from({ length: 12 }, (_unused, index) => `<rect x="196" y="92" width="8" height="${index % 3 === 0 ? '22' : '12'}" rx="4" fill="#33509E" transform="rotate(${String(index * 30)} 200 200)"/>`).join('')}`,
      pieces: [
        move([90, 90, 220, 220], line('M200 200V112', '#1F2A44', 11), ArtMotion.SPIN, 0, 4),
        move([90, 90, 220, 220], line('M200 200h66', '#F0436A', 13), ArtMotion.SPIN, 0, 24),
        still(disc(200, 200, 13, '#1F2A44')),
      ],
    },
  ],
  [
    ArtName.PHONE,
    {
      sky: ['#E3DCFA', '#F6F3FF'],
      ground: `${block(125, 50, 150, 300, '#1F2A44', 26)}${block(137, 74, 126, 252, '#FFFFFF', 8)}`,
      pieces: [
        move([140, 90, 120, 60], block(150, 100, 100, 34, '#4C6FE0', 16), ArtMotion.DRIFT, 9, 2.4),
        move(
          [140, 150, 120, 60],
          block(150, 160, 80, 34, '#D9DEEA', 16),
          ArtMotion.DRIFT,
          9,
          2.4,
          0.33,
        ),
        move(
          [140, 210, 120, 60],
          block(150, 220, 100, 34, '#20A38A', 16),
          ArtMotion.DRIFT,
          9,
          2.4,
          0.66,
        ),
        move(
          [270, 60, 100, 100],
          `${disc(320, 110, 30, '#F59F00')}${line('M307 110l9 10l18 -20', '#FFFFFF', 8)}`,
          ArtMotion.PULSE,
          0.14,
          1.4,
        ),
      ],
    },
  ],
  [
    ArtName.SHIELD,
    {
      sky: MINT,
      ground: '',
      pieces: [
        move(
          [50, 40, 300, 320],
          `${shape('M200 70L320 112V205C320 280 265 325 200 345C135 325 80 280 80 205V112Z', '#2F6FDB')}${shape('M200 100L294 133V204C294 262 252 298 200 317C148 298 106 262 106 204V133Z', '#4C8BF0')}`,
          ArtMotion.PULSE,
          0.03,
          2.4,
        ),
        move(
          [120, 140, 170, 130],
          line('M145 205l40 40l75 -80', '#FFFFFF', 24),
          ArtMotion.PULSE,
          0.08,
          1.6,
        ),
      ],
    },
  ],
  [
    ArtName.FOOD,
    {
      sky: WARM,
      ground: `${block(0, 340, 400, 60, '#C99B63')}${shape('M100 200h180v70a90 70 0 0 1 -180 0Z', '#FFFFFF')}${line('M280 220h20a30 30 0 0 1 0 60h-28', '#FFFFFF', 18)}${block(105, 200, 170, 20, '#8A5A3B', 8)}${block(75, 335, 230, 14, '#FFFFFF', 7)}`,
      pieces: [
        {
          box: [100, 70, 210, 125],
          body: risingStrip().replaceAll('#FFFFFF', '#C9A27A'),
          motion: ArtMotion.RISE,
          amount: 80,
          periodSec: 2.2,
        },
      ],
    },
  ],
  [
    ArtName.CAR,
    {
      sky: DAY,
      ground: `${hills('#8CC084', '#5C9E6E')}${block(0, 320, 400, 80, '#5B6478')}`,
      pieces: [
        ...sunPieces(320, 75, 28),
        {
          box: [0, 340, 400, 40],
          body: [0, 100, 200, 300].map((x) => block(x + 15, 356, 55, 9, '#FFFFFF', 4)).join(''),
          motion: ArtMotion.FLOW,
          amount: 100,
          periodSec: 0.5,
        },
        move(
          [60, 180, 280, 160],
          `${shape('M85 285v-35q0 -18 20 -20l35 -5l30 -35q8 -10 22 -10h55q14 0 22 12l24 33q35 5 35 30v30Z', '#F0436A')}${shape('M165 225l23 -28h25v28ZM225 197h15q8 0 12 6l16 22h-43Z', '#CDEBFF')}${disc(140, 290, 30, '#1F2A44')}${disc(140, 290, 12, '#D9DEEA')}${disc(272, 290, 30, '#1F2A44')}${disc(272, 290, 12, '#D9DEEA')}`,
          ArtMotion.BOB,
          4,
          0.5,
        ),
      ],
    },
  ],
  [
    ArtName.GROWTH,
    {
      sky: MINT,
      ground: `${[0, 1, 2, 3].map((index) => block(60 + index * 78, 300 - index * 50, 54, 55 + index * 50, ['#8FD3B6', '#52BD96', '#20A38A', '#14806C'].at(index) ?? '#20A38A', 8)).join('')}${block(40, 355, 330, 10, '#5B6478', 5)}`,
      pieces: [
        move(
          [50, 40, 320, 240],
          `${line('M70 245L150 185L215 205L325 85', '#F59F00', 15)}${line('M275 80h52v52', '#F59F00', 15)}`,
          ArtMotion.BOB,
          9,
          2,
        ),
        move([60, 50, 70, 70], star(95, 85, 26, '#F5B301'), ArtMotion.PULSE, 0.35, 1.8),
      ],
    },
  ],
  [
    ArtName.GLOBE,
    {
      sky: DUSK,
      ground: `${disc(200, 205, 125, '#3E93E6')}${shape('M135 120q40 -18 70 4q-6 32 -34 34q-6 30 -30 28q-10 24 -36 14q-20 -40 30 -80ZM225 200q40 -12 68 10q-4 40 -34 62q-18 22 -28 -6q-30 -34 -6 -66Z', '#52C26E')}`,
      pieces: [
        ...twinkles,
        move(
          [40, 160, 320, 120],
          cloud(100, 215, 0.7, '#FFFFFF') + cloud(285, 240, 0.55, '#FFFFFF'),
          ArtMotion.DRIFT,
          24,
          6,
        ),
      ],
    },
  ],
]);
