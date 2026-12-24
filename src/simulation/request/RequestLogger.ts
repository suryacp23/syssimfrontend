import { SimRequest, RequestLog } from './SimRequest';

export class RequestLogger {
  public static append(
    request: SimRequest,
    timestamp: number,
    nodeId: string,
    event: string,
    duration?: number,
    metadata?: Record<string, unknown>
  ): void {
    const log: RequestLog = {
      timestamp,
      nodeId,
      event,
      duration,
      metadata,
    };

    request.logs.push(log);
  }
}
