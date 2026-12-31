// The new event name on a REAL RabbitMQ: the previous chat-service image, still running beside this one, has no queue
// for it and receives nothing. Runs only when DEEP_RESEARCH_RABBIT_URL names a THROWAWAY broker; the previous release
// also needs DEEP_RESEARCH_PREVIOUS_CHAT_SRC (its `src` folder).
import { randomUUID } from 'node:crypto';

import { RabbitMQService } from '@claw/shared-rabbitmq';
import { EventPattern } from '@claw/shared-types';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { DeepResearchReportConsumer } from '../deep-research-report.consumer';

const URL = process.env['DEEP_RESEARCH_RABBIT_URL'];
const PREVIOUS = process.env['DEEP_RESEARCH_PREVIOUS_CHAT_SRC'];
const SERVICE = 'chat-service';

describe.skipIf(URL === undefined || PREVIOUS === undefined)(
  'two chat images on one broker',
  () => {
    const buses: RabbitMQService[] = [];
    // Its own exchange and its own queue names per image, so what each image receives can be told apart.
    const exchangeName = `deep-research-${randomUUID()}`;
    const start = async (Consumer: typeof DeepResearchReportConsumer, image: string) => {
      const bus = new RabbitMQService({
        url: URL as string,
        serviceName: SERVICE,
        exchangeName,
        queuePrefix: `${exchangeName}.${image}`,
      });
      buses.push(bus);
      await bus.onModuleInit();
      const writer = { handle: vi.fn(async () => 'written') };
      const consumer = new Consumer(bus, writer as never);
      await consumer.onModuleInit();
      bus.onApplicationBootstrap();
      return { bus, writer, consumer };
    };
    afterEach(async () => {
      await Promise.all(buses.map((bus) => bus.onModuleDestroy()));
    });

    it('gives the previous image the old event only, and this image writes the new one as paid by the job', async () => {
      const { DeepResearchReportConsumer: Old } = (await import(
        /* @vite-ignore */ `${PREVIOUS}/modules/chat-messages/services/deep-research-report.consumer`
      )) as { DeepResearchReportConsumer: typeof DeepResearchReportConsumer };
      const previous = await start(Old, 'previous');
      const current = await start(DeepResearchReportConsumer, 'current');
      const ids = { ownerId: 'u1', threadId: null, assistantMessageId: null };

      await current.bus.publishConfirmed(EventPattern.RESEARCH_DEEP_JOB_PRICED_SOURCES_READY, {
        ...ids,
        jobId: 'newer',
        pricePolicyVersion: 2,
      });
      // Sent after it on the same channel: once the old image has this one, the first was never coming.
      await current.bus.publishConfirmed(EventPattern.RESEARCH_DEEP_JOB_SOURCES_READY, {
        ...ids,
        jobId: 'older',
      });
      await vi.waitFor(() => {
        expect(previous.writer.handle).toHaveBeenCalledTimes(1);
        expect(current.writer.handle).toHaveBeenCalledTimes(2);
      });

      for (const { writer } of [previous, current]) {
        expect(writer.handle).toHaveBeenCalledWith(expect.objectContaining({ jobId: 'older' }));
      }
      expect(current.writer.handle).toHaveBeenCalledWith(
        expect.objectContaining({ jobId: 'newer', priced: true }),
      );
    });
  },
);
