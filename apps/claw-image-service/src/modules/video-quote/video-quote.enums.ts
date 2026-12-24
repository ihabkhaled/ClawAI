export enum VideoStepKind {
  SHOT = 'SHOT',
  PICTURE = 'PICTURE',
  VOICE = 'VOICE',
  MUSIC = 'MUSIC',
}

export enum VideoEndReason {
  OUR_FAULT = 'OUR_FAULT',
  USER_STOP = 'USER_STOP',
  VENDOR_REFUSED = 'VENDOR_REFUSED',
}

export enum VideoEndAction {
  RETRY_ASSEMBLE = 'RETRY_ASSEMBLE',
  CLOSE = 'CLOSE',
}

export enum VideoRefundKind {
  NO_VIDEO = 'NO_VIDEO',
}
