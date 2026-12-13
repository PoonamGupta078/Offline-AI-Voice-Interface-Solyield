export class StreamingAudioPlayer {
  private ctx: AudioContext | null = null;
  private nextTime = 0;
  private activeSources = new Set<AudioBufferSourceNode>();
  private stopped = false;
  private firstStarted = false;

  reset(): void {
    this.stop();
    this.stopped = false;
    this.firstStarted = false;
  }

  enqueue(
    samples: Float32Array,
    sampleRate: number,
    onFirstStart?: () => void
  ): Promise<void> {
    if (this.stopped || samples.length === 0) {
      return Promise.resolve();
    }

    if (!this.ctx || this.ctx.state === 'closed') {
      this.ctx = new AudioContext({ sampleRate });
      this.nextTime = this.ctx.currentTime;
    }

    const ctx = this.ctx;
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }

    const buffer = ctx.createBuffer(1, samples.length, sampleRate);
    buffer.getChannelData(0).set(samples);

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);

    const startAt = Math.max(ctx.currentTime, this.nextTime);
    this.nextTime = startAt + buffer.duration;
    this.activeSources.add(source);

    if (!this.firstStarted) {
      this.firstStarted = true;
      onFirstStart?.();
    }

    return new Promise<void>((resolve) => {
      source.onended = () => {
        this.activeSources.delete(source);
        resolve();
      };
      source.start(startAt);
    });
  }

  stop(): void {
    this.stopped = true;
    for (const source of this.activeSources) {
      try {
        source.stop();
        source.disconnect();
      } catch {
        // already stopped
      }
    }
    this.activeSources.clear();
    if (this.ctx) {
      this.nextTime = this.ctx.currentTime;
    }
  }

  async dispose(): Promise<void> {
    this.stop();
    if (this.ctx && this.ctx.state !== 'closed') {
      await this.ctx.close();
      this.ctx = null;
    }
  }
}
