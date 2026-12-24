/** The video's current frame as a JPEG data address, or null when it cannot be drawn. */
export function captureVideoFrame(video: HTMLVideoElement, quality: number): string | null {
  if (video.videoWidth === 0 || video.videoHeight === 0) {
    return null;
  }
  const canvas = document.createElement('canvas');
  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  const context = canvas.getContext('2d');
  if (context === null) {
    return null;
  }
  context.drawImage(video, 0, 0);
  return canvas.toDataURL('image/jpeg', quality);
}
