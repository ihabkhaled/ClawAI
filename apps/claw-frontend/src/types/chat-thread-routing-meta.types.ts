import type { RoutingMode } from '@/enums';

export type ChatThreadRoutingMetaProps = {
  routingMode: RoutingMode;
  lastModel: string | null;
};
