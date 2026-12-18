/** What the browser container hands to Patchright when it starts Chromium (TD-047). */
export type HeadlessLaunchOptions = {
  headless: true;
  proxy: { server: string; bypass: string };
  args: string[];
};

/** The part of Patchright's `BrowserServer` the supervisor uses; a test supplies a fake. */
export type HeadlessBrowserServerHandle = {
  process: () => {
    pid?: number | undefined;
    once: (event: 'exit', listener: () => void) => unknown;
  };
  close: () => Promise<void>;
};

export type HeadlessRecycleResult = { recycled: boolean; rssMb: number };
