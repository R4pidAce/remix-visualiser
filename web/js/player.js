// Plays the finished remix with play, pause and seek.
export class Player {
  constructor(onEnded) {
    this.onEnded = onEnded;
    this.context = null;
    this.buffer = null;
    this.source = null;
    this.offset = 0;
    this.startedAt = 0;
  }

  get playing() {
    return !!this.source;
  }

  get time() {
    if (!this.source) return this.offset;
    return Math.min(this.buffer.duration, Math.max(this.offset, this.offset + this.context.currentTime - this.startedAt));
  }

  load(channels, sampleRate) {
    this.pause();
    this.context ||= new AudioContext();
    this.buffer = this.context.createBuffer(channels.length, channels[0].length, sampleRate);
    channels.forEach((data, ch) => this.buffer.copyToChannel(data, ch));
    this.offset = 0;
  }

  unload() {
    this.pause();
    this.buffer = null;
    this.offset = 0;
  }

  play() {
    if (!this.buffer || this.source) return;
    this.context.resume();
    if (this.offset >= this.buffer.duration - 0.05) this.offset = 0;
    const source = this.context.createBufferSource();
    source.buffer = this.buffer;
    source.connect(this.context.destination);
    source.onended = () => {
      if (this.source !== source) return;
      this.source = null;
      this.offset = this.buffer.duration;
      this.onEnded();
    };
    this.startedAt = this.context.currentTime;
    source.start(0, this.offset);
    this.source = source;
  }

  pause() {
    if (!this.source) return;
    this.offset = this.time;
    const source = this.source;
    this.source = null;
    source.stop();
  }

  seek(seconds) {
    if (!this.buffer) return;
    const resume = this.playing;
    this.pause();
    this.offset = Math.min(this.buffer.duration, Math.max(0, seconds));
    if (resume) this.play();
  }
}
