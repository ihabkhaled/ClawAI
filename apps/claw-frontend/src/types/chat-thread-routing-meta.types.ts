import type { RoutingMode } from '@/enums';

export type ChatThreadRoutingMetaProps = {
  routingMode: RoutingMode;
  lastProvider: string | null;
  lastModel: string | null;
};
