import type { SimEvent } from '../types/Event';
import type { TrafficPattern } from '../load/TrafficPattern';

/** A virtual user sends about one request a second. */
const THINK_TIME_MS = 1000;
const DEFAULT_RAMP_MS = 10000;

/**
 * Every virtual user runs its own timeline, side by side with the others, so more users means
 * more requests per second: 100 users give about 100 a second.
 */
export class RequestGenerator {
  public static generateEvents(
    virtualUsers: number,
    requestsPerVu: number,
    pattern: TrafficPattern,
    clientNodeId: string
  ): SimEvent[] {
    const users = Math.max(1, Math.floor(virtualUsers));
    const perUser = Math.max(0, Math.floor(requestsPerVu));
    // Users join over one think time, or over the whole ramp when traffic ramps up.
    const joinWindow =
      pattern.type === 'rampUp' ? (pattern.rampUpDurationMs ?? DEFAULT_RAMP_MS) : THINK_TIME_MS;
    const events: SimEvent[] = [];

    for (let user = 0; user < users; user++) {
      let time = (user / users) * joinWindow;
      for (let n = 0; n < perUser; n++) {
        // The panels read the user number from the second part of the id.
        const id = `req-${user + 1}-${n + 1}`;
        events.push({
          id: `evt-start-${id}`,
          time,
          type: 'REQUEST_CREATED',
          requestId: id,
          nodeId: clientNodeId,
        });
        time += thinkTime(pattern, perUser > 1 ? n / (perUser - 1) : 0);
      }
    }

    return events.sort((a, b) => a.time - b.time);
  }
}

/** The pause after a request, where `progress` (0..1) is how far the user is through its requests. */
function thinkTime(pattern: TrafficPattern, progress: number): number {
  switch (pattern.type) {
    case 'spike':
      return progress >= 0.4 && progress <= 0.6 ? THINK_TIME_MS / 10 : THINK_TIME_MS;
    case 'wave':
      return THINK_TIME_MS * (1 + 0.8 * Math.sin(progress * Math.PI * 4));
    default:
      return THINK_TIME_MS;
  }
}
