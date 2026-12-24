import { SimEvent } from '../types/Event';
import { TrafficPattern } from '../load/TrafficPattern';

export class RequestGenerator {
  public static generateEvents(
    virtualUsers: number,
    requestsPerVu: number,
    pattern: TrafficPattern,
    clientNodeId: string
  ): SimEvent[] {
    const events: SimEvent[] = [];
    const safeVus = Math.max(1, virtualUsers);
    const totalRequests = Math.max(0, safeVus * Math.max(0, requestsPerVu));
    const baseIntervalMs = Math.max(1, pattern.rampUpDurationMs ?? 100);
    let timeAcc = 0;

    for (let i = 0; i < totalRequests; i++) {
      const vuId = i % safeVus;
      const id = `req-${vuId}-${i}`;
      const progress = totalRequests > 1 ? i / (totalRequests - 1) : 1;

      let delay: number;
      switch (pattern.type) {
        case 'spike': {
          const inSpike = progress > 0.4 && progress < 0.6;
          delay = inSpike ? Math.max(5, Math.round(baseIntervalMs * 0.1)) : baseIntervalMs;
          break;
        }
        case 'rampUp': {
          // Delay decreases smoothly from baseIntervalMs down toward 10% as traffic ramps up.
          delay = Math.max(5, Math.round(baseIntervalMs * (1 - progress * 0.9)));
          break;
        }
        case 'wave': {
          const wave = 0.5 + 0.45 * Math.sin(progress * Math.PI * 4);
          delay = Math.max(5, Math.round(baseIntervalMs * wave));
          break;
        }
        case 'constant':
        default:
          delay = baseIntervalMs;
          break;
      }

      timeAcc += delay;

      events.push({
        id: `evt-start-${id}`,
        time: timeAcc,
        type: 'REQUEST_CREATED',
        requestId: id,
        nodeId: clientNodeId,
      });
    }

    return events;
  }
}
