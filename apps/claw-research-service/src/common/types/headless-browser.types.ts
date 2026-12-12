/** What the browser container hands to Patchright when it starts Chromium (TD-047). */
export type HeadlessLaunchOptions = {
  headless: true;
  proxy: { server: string; bypass: string };
  args: string[];
};
