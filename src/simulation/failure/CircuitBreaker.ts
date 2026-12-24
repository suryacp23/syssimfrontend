export type CircuitState = 'CLOSED' | 'OPEN' | 'HALF_OPEN';

interface Circuit {
  state: CircuitState;
  consecutiveFailures: number;
  openedAt: number;
}

/**
 * One circuit per node. Three failures in a row open it, and requests are then refused at once.
 * After the reset time a single trial request is let through: success closes the circuit,
 * failure opens it again.
 */
export class CircuitBreaker {
  public static readonly FAILURE_THRESHOLD = 3;
  public static readonly RESET_TIMEOUT = 5000; // ms of virtual time

  private circuits = new Map<string, Circuit>();

  public reset(): void {
    this.circuits.clear();
  }

  /** Asks to send a request. This may use up the one trial, so call it once per request. */
  public tryPass(nodeId: string, now: number): boolean {
    const circuit = this.circuits.get(nodeId);
    if (!circuit || circuit.state === 'CLOSED') return true;
    if (this.isBlocking(nodeId, now)) return false;
    circuit.state = 'HALF_OPEN';
    return true;
  }

  /** Whether requests are being refused right now. Changes nothing, so it is safe for display. */
  public isBlocking(nodeId: string, now: number): boolean {
    const circuit = this.circuits.get(nodeId);
    if (!circuit || circuit.state === 'CLOSED') return false;
    if (circuit.state === 'HALF_OPEN') return true;
    return now - circuit.openedAt < CircuitBreaker.RESET_TIMEOUT;
  }

  public recordSuccess(nodeId: string): void {
    // A request accepted before the circuit opened may finish later. Only the trial may close it.
    if (this.getState(nodeId) !== 'OPEN') this.circuits.delete(nodeId);
  }

  /** Returns true when this failure opened the circuit. */
  public recordFailure(nodeId: string, now: number): boolean {
    const circuit: Circuit =
      this.circuits.get(nodeId) ?? { state: 'CLOSED', consecutiveFailures: 0, openedAt: 0 };
    this.circuits.set(nodeId, circuit);
    circuit.consecutiveFailures += 1;

    const opens =
      circuit.state === 'HALF_OPEN' ||
      (circuit.state === 'CLOSED' && circuit.consecutiveFailures >= CircuitBreaker.FAILURE_THRESHOLD);
    if (!opens) return false;
    circuit.state = 'OPEN';
    circuit.openedAt = now;
    return true;
  }

  public getState(nodeId: string): CircuitState {
    return this.circuits.get(nodeId)?.state ?? 'CLOSED';
  }
}
