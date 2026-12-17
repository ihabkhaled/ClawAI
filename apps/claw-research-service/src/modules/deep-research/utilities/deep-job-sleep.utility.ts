/** Waits `ms` milliseconds (a seam so tests never wait). */
export const sleepFor = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
