/** Which allowance a row spends. platform_media is charged in tokens and takes no daily file slot. */
export enum FilePlanGate {
  FILE_GENERATION = 'file_generation',
  FILE_TRANSFORM = 'file_transform',
  LINK_FETCH = 'link_fetch',
  PLATFORM_MEDIA = 'platform_media',
}
