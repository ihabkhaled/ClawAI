import 'katex/dist/katex.min.css';

import rehypeKatex from 'rehype-katex';
import remarkMath from 'remark-math';

import { MATH_RENDER_OPTIONS } from '@/constants/markdown-math.constants';
import type { MathPlugins } from '@/types/markdown-math.types';

// The one place KaTeX is imported. Loaded on demand, only for an answer with maths.
export const mathPlugins: MathPlugins = {
  remark: [remarkMath],
  rehype: [[rehypeKatex, MATH_RENDER_OPTIONS]],
};
