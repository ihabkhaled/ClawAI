// Stands in for chat-service's report writer: takes the "sources ready" message off RabbitMQ, reads the evidence the way
// the real writer does (service token, research-service's own route), and posts a report back. Counts what it saw per
// job so a lane can tell a second message from a second report. It never decides anything about money.
import amqp from 'amqplib';
import { PORTS, api } from './rig.mjs';

const EXCHANGE = 'claw.events';
const PATTERN = 'research.deep_job.sources_ready';

export async function startWriter({ queue = 'drfin-writer', delayMs = 0, mode = 'ok' } = {}) {
  const seen = new Map();
  const state = { mode, delayMs, writes: [] };
  const connection = await amqp.connect(`amqp://drfin:drfin@127.0.0.1:${PORTS.rabbit}`);
  const channel = await connection.createChannel();
  await channel.assertExchange(EXCHANGE, 'topic', { durable: true });
  await channel.assertQueue(queue, { durable: true });
  await channel.bindQueue(queue, EXCHANGE, PATTERN);
  await channel.consume(queue, async (message) => {
    if (message === null) return;
    const { data } = JSON.parse(message.content.toString('utf8'));
    seen.set(data.jobId, (seen.get(data.jobId) ?? 0) + 1);
    if (state.delayMs > 0) await new Promise((done) => setTimeout(done, state.delayMs));
    if (state.mode === 'drop') return channel.ack(message);
    const evidence = await api(
      'GET',
      `/internal/research/deep/jobs/${data.jobId}/evidence?userId=${data.ownerId}`,
      { service: true },
    );
    const first = evidence.json?.sources?.[0]?.index ?? 1;
    const body =
      state.mode === 'fail'
        ? { userId: data.ownerId, outcome: 'FAILED' }
        : {
            userId: data.ownerId,
            outcome: 'WRITTEN',
            provider: 'OPENAI',
            model: 'gpt-fake-good',
            markdown: `# Report\n\nThe sources agree on the main point [${first}] and one invented source [999].\n`,
          };
    const res = await api('POST', `/internal/research/deep/jobs/${data.jobId}/report`, {
      service: true,
      body,
    });
    state.writes.push({
      jobId: data.jobId,
      status: res.status,
      applied: res.json?.applied ?? null,
    });
    channel.ack(message);
  });
  return {
    seen,
    state,
    messagesFor: (jobId) => seen.get(jobId) ?? 0,
    appliedFor: (jobId) =>
      state.writes.filter((w) => w.jobId === jobId && w.applied === true).length,
    close: async () => {
      await channel.close().catch(() => {});
      await connection.close().catch(() => {});
    },
  };
}
