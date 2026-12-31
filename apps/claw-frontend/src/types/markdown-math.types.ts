import type { PluggableList } from 'unified';

export type PreparedMarkdownMath = {
  markdown: string;
  hasMath: boolean;
};

export type MathPlugins = {
  remark: PluggableList;
  rehype: PluggableList;
};
