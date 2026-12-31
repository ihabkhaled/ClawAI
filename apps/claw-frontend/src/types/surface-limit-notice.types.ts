import type { ChatLimitNotice } from '@/types/chat-limit-notice.types';

export type SurfaceLimitNoticeState = {
  notice: ChatLimitNotice | null;
  setNotice: (notice: ChatLimitNotice | null) => void;
};
