export type WorkerStatus = {
  name: string;
  running: boolean;
  intervalMs: number;
  lastTickAt: string | null;
  lastError: string | null;
};

export class PollingWorker {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private running = false;
  lastTickAt: string | null = null;
  lastError: string | null = null;

  constructor(
    readonly name: string,
    readonly intervalMs: number,
    private readonly tick: () => Promise<void>,
  ) {}

  status(): WorkerStatus {
    return {
      name: this.name,
      running: this.running,
      intervalMs: this.intervalMs,
      lastTickAt: this.lastTickAt,
      lastError: this.lastError,
    };
  }

  start(): void {
    if (this.running) {
      return;
    }
    this.running = true;
    void this.loop();
  }

  stop(): void {
    this.running = false;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  private async loop(): Promise<void> {
    while (this.running) {
      try {
        await this.tick();
        this.lastError = null;
      } catch (err) {
        this.lastError = err instanceof Error ? err.message : "Worker tick failed.";
      }
      this.lastTickAt = new Date().toISOString();
      await this.sleep(this.intervalMs);
    }
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => {
      this.timer = setTimeout(resolve, ms);
    });
  }
}