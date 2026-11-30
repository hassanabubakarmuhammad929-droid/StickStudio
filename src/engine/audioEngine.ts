import type {
  AudioMixConfig,
  CharacterAction,
  ObstacleType,
  SfxCueType,
  SoundscapePresetId,
  StoryboardScene,
  VoiceFxPreset,
} from '../types/studio';

const HARD_STOP_OBSTACLES = new Set<ObstacleType>([
  'broken-bridge',
  'cliff',
  'sinkhole',
  'locked-door',
  'damaged-elevator',
  'collapsed-building',
  'fire',
  'river',
]);

function isMovingAction(action: CharacterAction): boolean {
  return (
    action === 'walking' ||
    action === 'running' ||
    action === 'sprinting' ||
    action === 'escaping-danger' ||
    action === 'injured-walking' ||
    action === 'exhausted-walking' ||
    action === 'carrying' ||
    action === 'swimming' ||
    action === 'crawling' ||
    action === 'jumping' ||
    action === 'sliding' ||
    action === 'climbing' ||
    action === 'climbing-ladders' ||
    action === 'climbing-barrier' ||
    action === 'climbing-window'
  );
}

function isCyclingAction(action: CharacterAction): boolean {
  return action === 'cycling' || action === 'fast-cycling';
}

class StudioAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;

  private voiceBuffer: AudioBuffer | null = null;
  private voiceBlob: Blob | null = null;
  private customBgmBuffer: AudioBuffer | null = null;
  private customBgmBlob: Blob | null = null;

  private activeVoiceSource: AudioBufferSourceNode | null = null;
  private activeBgmSource: AudioBufferSourceNode | null = null;
  private ambienceCleanup: (() => void) | null = null;
  private ambienceTimer: number | null = null;

  private micRecorder: MediaRecorder | null = null;
  private micChunks: Blob[] = [];
  private micStream: MediaStream | null = null;
  private micAnalyserInterval: number | null = null;

  private ensureContext(): AudioContext {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0.95;
      this.masterGain.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  public unlockOnGesture(): void {
    this.ensureContext();
  }

  public getVoiceBlob(): Blob | null {
    return this.voiceBlob;
  }

  public getCustomBgmBlob(): Blob | null {
    return this.customBgmBlob;
  }

  public extractPeaks(buffer: AudioBuffer, bars = 160): number[] {
    const channel = buffer.getChannelData(0);
    const step = Math.max(1, Math.floor(channel.length / bars));
    const peaks: number[] = [];
    for (let i = 0; i < bars; i++) {
      let max = 0;
      const start = i * step;
      const end = Math.min(channel.length, start + step);
      const stride = Math.max(1, Math.floor((end - start) / 64));
      for (let j = start; j < end; j += stride) {
        const val = Math.abs(channel[j]);
        if (val > max) max = val;
      }
      peaks.push(Math.min(1, max * 1.35));
    }
    return peaks;
  }

  public extractEnergyEnvelope(buffer: AudioBuffer, buckets = 720): number[] {
    const channel = buffer.getChannelData(0);
    const step = Math.max(1, Math.floor(channel.length / buckets));
    const envelope: number[] = [];
    for (let i = 0; i < buckets; i++) {
      let sumSq = 0;
      let count = 0;
      const start = i * step;
      const end = Math.min(channel.length, start + step);
      const stride = Math.max(1, Math.floor((end - start) / 48));
      for (let j = start; j < end; j += stride) {
        const v = channel[j];
        sumSq += v * v;
        count++;
      }
      const rms = count > 0 ? Math.sqrt(sumSq / count) : 0;
      envelope.push(Math.min(1, rms * 2.8));
    }
    return envelope;
  }

  public async decodeBlob(
    blob: Blob
  ): Promise<{ buffer: AudioBuffer; peaks: number[]; energyEnvelope: number[] }> {
    const ctx = this.ensureContext();
    const arr = await blob.arrayBuffer();
    const buffer = await ctx.decodeAudioData(arr);
    return {
      buffer,
      peaks: this.extractPeaks(buffer, 160),
      energyEnvelope: this.extractEnergyEnvelope(buffer, 720),
    };
  }

  public async decodeFile(
    file: File
  ): Promise<{ buffer: AudioBuffer; peaks: number[]; energyEnvelope: number[] }> {
    return this.decodeBlob(file);
  }

  public setVoiceAudio(buffer: AudioBuffer | null, blob: Blob | null): void {
    this.voiceBuffer = buffer;
    this.voiceBlob = blob;
  }

  public setCustomBgmAudio(buffer: AudioBuffer | null, blob: Blob | null): void {
    this.customBgmBuffer = buffer;
    this.customBgmBlob = blob;
  }

  public async startMicRecording(onLevel: (level: number) => void): Promise<void> {
    const ctx = this.ensureContext();
    this.micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    this.micChunks = [];

    const source = ctx.createMediaStreamSource(this.micStream);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 256;
    source.connect(analyser);
    const data = new Uint8Array(analyser.frequencyBinCount);

    this.micAnalyserInterval = window.setInterval(() => {
      analyser.getByteTimeDomainData(data);
      let sum = 0;
      for (let i = 0; i < data.length; i++) {
        const v = (data[i] - 128) / 128;
        sum += v * v;
      }
      onLevel(Math.min(1, Math.sqrt(sum / data.length) * 3.5));
    }, 50);

    const recorder = new MediaRecorder(this.micStream);
    recorder.ondataavailable = (ev) => {
      if (ev.data.size > 0) this.micChunks.push(ev.data);
    };
    this.micRecorder = recorder;
    recorder.start(100);
  }

  public async stopMicRecording(): Promise<{
    blob: Blob;
    buffer: AudioBuffer;
    peaks: number[];
    energyEnvelope: number[];
  }> {
    return new Promise((resolve, reject) => {
      const recorder = this.micRecorder;
      if (!recorder) {
        reject(new Error('No active microphone recording'));
        return;
      }

      recorder.onstop = async () => {
        try {
          if (this.micAnalyserInterval !== null) {
            clearInterval(this.micAnalyserInterval);
            this.micAnalyserInterval = null;
          }
          if (this.micStream) {
            this.micStream.getTracks().forEach((t) => t.stop());
            this.micStream = null;
          }
          const blob = new Blob(this.micChunks, { type: recorder.mimeType || 'audio/webm' });
          const decoded = await this.decodeBlob(blob);
          this.voiceBuffer = decoded.buffer;
          this.voiceBlob = blob;
          resolve({ blob, ...decoded });
        } catch (err) {
          reject(err);
        }
      };

      recorder.stop();
    });
  }

  public startPlayback(offsetSeconds: number, mix: AudioMixConfig): void {
    this.stopPlayback();
    const ctx = this.ensureContext();
    if (!this.masterGain) return;

    if (this.voiceBuffer && !mix.narrationMuted && offsetSeconds < this.voiceBuffer.duration) {
      const src = ctx.createBufferSource();
      src.buffer = this.voiceBuffer;
      const gain = ctx.createGain();
      gain.gain.value = mix.narrationVolume;

      let tail: AudioNode = src;
      tail = this.applyVoiceFx(ctx, tail, src, mix.voiceFx);

      tail.connect(gain);
      gain.connect(this.masterGain);
      src.start(0, Math.max(0, offsetSeconds));
      this.activeVoiceSource = src;
    }

    if (!mix.bgmMuted && mix.soundscapeId !== 'none') {
      if (mix.soundscapeId === 'custom' && this.customBgmBuffer) {
        const bgmSrc = ctx.createBufferSource();
        bgmSrc.buffer = this.customBgmBuffer;
        bgmSrc.loop = true;
        const bgmGain = ctx.createGain();
        bgmGain.gain.value = mix.bgmVolume * 0.45;
        bgmSrc.connect(bgmGain);
        bgmGain.connect(this.masterGain);
        bgmSrc.start(0, offsetSeconds % Math.max(0.5, this.customBgmBuffer.duration));
        this.activeBgmSource = bgmSrc;
      } else {
        this.startProceduralSoundscape(mix.soundscapeId, mix.bgmVolume);
      }
    }
  }

  private applyVoiceFx(
    ctx: AudioContext,
    input: AudioNode,
    src: AudioBufferSourceNode,
    preset: VoiceFxPreset
  ): AudioNode {
    if (preset === 'deep') {
      src.playbackRate.value = 0.92;
      const lowShelf = ctx.createBiquadFilter();
      lowShelf.type = 'lowshelf';
      lowShelf.frequency.value = 240;
      lowShelf.gain.value = 5.5;
      input.connect(lowShelf);
      return lowShelf;
    }
    if (preset === 'radio') {
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 1400;
      bp.Q.value = 1.8;
      input.connect(bp);
      return bp;
    }
    if (preset === 'cavern') {
      const dry = ctx.createGain();
      dry.gain.value = 0.88;
      const delay = ctx.createDelay();
      delay.delayTime.value = 0.24;
      const fb = ctx.createGain();
      fb.gain.value = 0.32;
      const merger = ctx.createGain();
      input.connect(dry);
      dry.connect(merger);
      input.connect(delay);
      delay.connect(fb);
      fb.connect(delay);
      delay.connect(merger);
      return merger;
    }
    if (preset === 'robot') {
      const bp = ctx.createBiquadFilter();
      bp.type = 'peaking';
      bp.frequency.value = 900;
      bp.Q.value = 4;
      bp.gain.value = 6;
      input.connect(bp);
      return bp;
    }
    return input;
  }

  public stopPlayback(): void {
    if (this.activeVoiceSource) {
      try {
        this.activeVoiceSource.stop();
      } catch {
        // ignore
      }
      this.activeVoiceSource = null;
    }
    if (this.activeBgmSource) {
      try {
        this.activeBgmSource.stop();
      } catch {
        // ignore
      }
      this.activeBgmSource = null;
    }
    if (this.ambienceTimer !== null) {
      clearInterval(this.ambienceTimer);
      this.ambienceTimer = null;
    }
    if (this.ambienceCleanup) {
      this.ambienceCleanup();
      this.ambienceCleanup = null;
    }
  }

  public triggerFootstep(
    action: CharacterAction,
    volume: number,
    muted: boolean,
    opts?: { isRain?: boolean; stepIndex?: number }
  ): void {
    if (muted || volume <= 0.01) return;
    if (isCyclingAction(action)) {
      this.triggerCycleTick(action, volume, muted);
      return;
    }
    if (!isMovingAction(action)) {
      return;
    }
    const ctx = this.ensureContext();
    if (!this.masterGain || ctx.state !== 'running') return;

    const now = ctx.currentTime;
    const isRunning = action === 'running';
    const isSprinting = action === 'sprinting' || action === 'escaping-danger';
    const out = ctx.createGain();
    out.gain.value = volume * (isSprinting ? 0.34 : isRunning ? 0.31 : 0.26);
    out.connect(this.masterGain);
    this.scheduleFootstepAtTime(ctx, out, now, {
      isWater: action === 'swimming',
      isRunning,
      isSprinting,
      isRain: Boolean(opts?.isRain),
      stepIndex: opts?.stepIndex ?? 0,
    });
  }

  public triggerSubtleZombieVoice(
    intensity: number,
    volume: number,
    muted: boolean,
    variant = 0
  ): void {
    if (muted || volume <= 0.01) return;
    const ctx = this.ensureContext();
    if (!this.masterGain || ctx.state !== 'running') return;

    const out = ctx.createGain();
    out.gain.value = volume * (0.14 + Math.min(0.1, intensity * 0.08));
    out.connect(this.masterGain);
    this.scheduleZombieVoiceAtTime(ctx, out, ctx.currentTime, intensity, variant);
  }

  public triggerSubtleBreath(
    intensity: number,
    volume: number,
    muted: boolean
  ): void {
    if (muted || volume <= 0.01) return;
    const ctx = this.ensureContext();
    if (!this.masterGain || ctx.state !== 'running') return;

    const out = ctx.createGain();
    out.gain.value = volume * (0.13 + Math.min(0.08, intensity * 0.06));
    out.connect(this.masterGain);
    this.scheduleBreathAtTime(ctx, out, ctx.currentTime);
  }

  public triggerCycleTick(action: CharacterAction, volume: number, muted: boolean): void {
    if (muted || volume <= 0.01 || !isCyclingAction(action)) return;
    const ctx = this.ensureContext();
    if (!this.masterGain || ctx.state !== 'running') return;

    const out = ctx.createGain();
    out.gain.value = volume * 0.22;
    out.connect(this.masterGain);
    this.scheduleCycleTickAtTime(ctx, out, ctx.currentTime, action === 'fast-cycling');
  }

  private scheduleCycleTickAtTime(
    ctx: BaseAudioContext,
    out: AudioNode,
    t: number,
    fast: boolean
  ): void {
    // Subtle bicycle chain/freewheel click + tire asphalt roll
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(fast ? 1650 : 1220, t);
    osc.frequency.exponentialRampToValueAtTime(640, t + 0.025);
    g.gain.setValueAtTime(0.08, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.03);
    osc.connect(g);
    g.connect(out);
    osc.start(t);
    osc.stop(t + 0.035);

    const noise = this.createNoiseSource(ctx, 0.09);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = fast ? 520 : 360;
    bp.Q.value = 1.4;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.06, t);
    ng.gain.exponentialRampToValueAtTime(0.001, t + 0.085);
    noise.connect(bp);
    bp.connect(ng);
    ng.connect(out);
    noise.start(t);
    noise.stop(t + 0.09);
  }

  private scheduleFootstepAtTime(
    ctx: BaseAudioContext,
    out: AudioNode,
    t: number,
    opts:
      | boolean
      | {
          isWater?: boolean;
          isRunning?: boolean;
          isSprinting?: boolean;
          isRain?: boolean;
          stepIndex?: number;
        }
  ): void {
    const cfg = typeof opts === 'boolean' ? { isWater: opts } : opts;
    const isWater = Boolean(cfg.isWater);
    const isRain = Boolean(cfg.isRain);
    const isFast = Boolean(cfg.isRunning || cfg.isSprinting);
    const alt = (cfg.stepIndex ?? 0) % 2 === 0 ? 1.0 : 0.93;

    // 1. Heel-strike low-mid sole impact (punchier when running/sprinting)
    const osc = ctx.createOscillator();
    const stepG = ctx.createGain();
    osc.type = 'triangle';
    const startHz = (isWater ? 148 : cfg.isSprinting ? 132 : cfg.isRunning ? 116 : 96) * alt;
    osc.frequency.setValueAtTime(startHz, t);
    osc.frequency.exponentialRampToValueAtTime(34, t + (isFast ? 0.055 : 0.072));
    stepG.gain.setValueAtTime(cfg.isSprinting ? 0.3 : cfg.isRunning ? 0.26 : 0.2, t);
    stepG.gain.exponentialRampToValueAtTime(0.001, t + (isFast ? 0.068 : 0.085));
    osc.connect(stepG);
    stepG.connect(out);
    osc.start(t);
    osc.stop(t + 0.095);

    // 2. Asphalt / gravel sole scuff burst
    const scuffDur = isWater ? 0.14 : isRain ? 0.105 : isFast ? 0.06 : 0.07;
    const noise = this.createNoiseSource(ctx, scuffDur);
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = (isWater ? 1350 : isRain ? 1480 : isFast ? 1120 : 860) * alt;
    filter.Q.value = isRain || isWater ? 0.95 : 1.3;
    const nGain = ctx.createGain();
    const scuffGain = isWater ? 0.24 : isRain ? 0.17 : cfg.isSprinting ? 0.16 : 0.11;
    nGain.gain.setValueAtTime(scuffGain, t);
    nGain.gain.exponentialRampToValueAtTime(0.001, t + scuffDur * 0.92);
    noise.connect(filter);
    filter.connect(nGain);
    nGain.connect(out);
    noise.start(t);
    noise.stop(t + scuffDur);
  }

  private scheduleZombieVoiceAtTime(
    ctx: BaseAudioContext,
    out: AudioNode,
    t: number,
    intensity: number,
    variant = 0
  ): void {
    const dur = 0.62 + (variant % 3) * 0.18;
    const baseHz = 74 + (variant % 5) * 9;

    // Dual slightly-detuned vocal folds routed through dual throat/mouth bandpass formants
    const throatBp = ctx.createBiquadFilter();
    throatBp.type = 'bandpass';
    throatBp.frequency.value = 285 + (variant % 3) * 35;
    throatBp.Q.value = 2.4;

    const mouthBp = ctx.createBiquadFilter();
    mouthBp.type = 'bandpass';
    mouthBp.frequency.value = 610 + (variant % 4) * 55;
    mouthBp.Q.value = 1.9;

    const warmLp = ctx.createBiquadFilter();
    warmLp.type = 'lowpass';
    warmLp.frequency.value = 880;
    throatBp.connect(warmLp);
    mouthBp.connect(warmLp);
    warmLp.connect(out);

    const oscA = ctx.createOscillator();
    const oscB = ctx.createOscillator();
    const g = ctx.createGain();
    oscA.type = 'sawtooth';
    oscB.type = 'triangle';
    oscA.frequency.setValueAtTime(baseHz, t);
    oscA.frequency.linearRampToValueAtTime(baseHz * 1.24, t + dur * 0.28);
    oscA.frequency.exponentialRampToValueAtTime(Math.max(46, baseHz * 0.68), t + dur);
    oscB.frequency.setValueAtTime(baseHz * 1.045, t);
    oscB.frequency.exponentialRampToValueAtTime(Math.max(48, baseHz * 0.72), t + dur);

    const peak = 0.14 + Math.min(0.09, intensity * 0.08);
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(peak, t + 0.12);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);

    oscA.connect(g);
    oscB.connect(g);
    g.connect(throatBp);
    g.connect(mouthBp);
    oscA.start(t);
    oscB.start(t);
    oscA.stop(t + dur + 0.03);
    oscB.stop(t + dur + 0.03);

    // Subtle breathy guttural air rasp
    const rasp = this.createNoiseSource(ctx, dur);
    const rg = ctx.createGain();
    rg.gain.setValueAtTime(0.001, t);
    rg.gain.linearRampToValueAtTime(0.055, t + 0.14);
    rg.gain.exponentialRampToValueAtTime(0.001, t + dur * 0.95);
    rasp.connect(rg);
    rg.connect(mouthBp);
    rasp.start(t);
    rasp.stop(t + dur);
  }

  private scheduleBreathAtTime(
    ctx: BaseAudioContext,
    out: AudioNode,
    t: number
  ): void {
    const noise = this.createNoiseSource(ctx, 0.28);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(640, t);
    bp.frequency.exponentialRampToValueAtTime(420, t + 0.25);
    bp.Q.value = 1.7;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.001, t);
    ng.gain.linearRampToValueAtTime(0.11, t + 0.06);
    ng.gain.exponentialRampToValueAtTime(0.001, t + 0.26);
    noise.connect(bp);
    bp.connect(ng);
    ng.connect(out);
    noise.start(t);
    noise.stop(t + 0.28);
  }

  public triggerSfx(type: SfxCueType, volume: number, muted: boolean): void {
    if (muted || volume <= 0.01 || type === 'none') return;
    const ctx = this.ensureContext();
    if (!this.masterGain || ctx.state !== 'running') return;

    if (type === 'footsteps') {
      this.triggerFootstep('walking', volume, muted);
      return;
    }

    const out = ctx.createGain();
    out.gain.value = volume * 0.42;
    out.connect(this.masterGain);
    this.scheduleSfxAtTime(ctx, out, type, ctx.currentTime);
  }

  private scheduleSfxAtTime(
    ctx: BaseAudioContext,
    out: AudioNode,
    type: SfxCueType,
    startTime: number
  ): void {
    const now = startTime;

    if (type === 'distant-siren') {
      // Subtle, distant, echoing civil-defense wail attenuated so narration stays dominant
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 720;

      const dry = ctx.createGain();
      dry.gain.value = 0.72;
      const delay = ctx.createDelay(1.0);
      delay.delayTime.value = 0.34;
      const fb = ctx.createGain();
      fb.gain.value = 0.36;
      const wet = ctx.createGain();
      wet.gain.value = 0.38;

      lp.connect(dry);
      dry.connect(out);
      lp.connect(delay);
      delay.connect(fb);
      fb.connect(delay);
      delay.connect(wet);
      wet.connect(out);

      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(380, now);
      osc.frequency.linearRampToValueAtTime(545, now + 1.45);
      osc.frequency.linearRampToValueAtTime(360, now + 3.2);
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.16, now + 0.65);
      g.gain.setValueAtTime(0.14, now + 1.8);
      g.gain.exponentialRampToValueAtTime(0.001, now + 3.4);
      osc.connect(g);
      g.connect(lp);
      osc.start(now);
      osc.stop(now + 3.45);
      return;
    }

    if (type === 'warning-alarm') {
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 640;
      const delay = ctx.createDelay(1.0);
      delay.delayTime.value = 0.28;
      const wet = ctx.createGain();
      wet.gain.value = 0.32;
      lp.connect(out);
      lp.connect(delay);
      delay.connect(wet);
      wet.connect(out);

      for (let p = 0; p < 2; p++) {
        const t0 = now + p * 1.15;
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(280, t0);
        osc.frequency.linearRampToValueAtTime(245, t0 + 0.65);
        g.gain.setValueAtTime(0.001, t0);
        g.gain.linearRampToValueAtTime(0.15, t0 + 0.08);
        g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.72);
        osc.connect(g);
        g.connect(lp);
        osc.start(t0);
        osc.stop(t0 + 0.75);
      }
      return;
    }

    if (type === 'car-alarm') {
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 920;
      lp.connect(out);
      for (let p = 0; p < 3; p++) {
        const t0 = now + p * 0.42;
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(760, t0);
        osc.frequency.linearRampToValueAtTime(620, t0 + 0.18);
        g.gain.setValueAtTime(0.001, t0);
        g.gain.linearRampToValueAtTime(0.11, t0 + 0.02);
        g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.2);
        osc.connect(g);
        g.connect(lp);
        osc.start(t0);
        osc.stop(t0 + 0.22);
      }
      return;
    }

    if (type === 'metal-creak') {
      const osc = ctx.createOscillator();
      const bp = ctx.createBiquadFilter();
      const g = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(165, now);
      osc.frequency.linearRampToValueAtTime(235, now + 0.45);
      osc.frequency.exponentialRampToValueAtTime(125, now + 1.1);
      bp.type = 'bandpass';
      bp.frequency.value = 460;
      bp.Q.value = 3.2;
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.18, now + 0.2);
      g.gain.exponentialRampToValueAtTime(0.001, now + 1.15);
      osc.connect(bp);
      bp.connect(g);
      g.connect(out);
      osc.start(now);
      osc.stop(now + 1.2);
      return;
    }

    if (type === 'distant-thunder') {
      const noise = this.createNoiseSource(ctx, 1.9);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(175, now);
      lp.frequency.exponentialRampToValueAtTime(55, now + 1.7);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.32, now + 0.14);
      g.gain.exponentialRampToValueAtTime(0.001, now + 1.85);
      noise.connect(lp);
      lp.connect(g);
      g.connect(out);
      noise.start(now);
      noise.stop(now + 1.9);
      return;
    }

    if (type === 'birds') {
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 1600;
      lp.connect(out);
      for (let b = 0; b < 3; b++) {
        const t0 = now + b * 0.26;
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(980 + b * 70, t0);
        osc.frequency.exponentialRampToValueAtTime(620, t0 + 0.14);
        g.gain.setValueAtTime(0.001, t0);
        g.gain.linearRampToValueAtTime(0.12, t0 + 0.025);
        g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.16);
        osc.connect(g);
        g.connect(lp);
        osc.start(t0);
        osc.stop(t0 + 0.18);
      }
      return;
    }

    if (type === 'bicycle') {
      for (let i = 0; i < 4; i++) {
        this.scheduleCycleTickAtTime(ctx, out, now + i * 0.24, false);
      }
      return;
    }

    if (type === 'bike-crash') {
      const noise = this.createNoiseSource(ctx, 0.55);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1100, now);
      bp.frequency.exponentialRampToValueAtTime(240, now + 0.5);
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.38, now);
      ng.gain.exponentialRampToValueAtTime(0.001, now + 0.52);
      noise.connect(bp);
      bp.connect(ng);
      ng.connect(out);
      noise.start(now);
      noise.stop(now + 0.55);

      const clang = ctx.createOscillator();
      const cg = ctx.createGain();
      clang.type = 'triangle';
      clang.frequency.setValueAtTime(420, now);
      clang.frequency.exponentialRampToValueAtTime(140, now + 0.36);
      cg.gain.setValueAtTime(0.26, now);
      cg.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
      clang.connect(cg);
      cg.connect(out);
      clang.start(now);
      clang.stop(now + 0.4);
      return;
    }

    if (type === 'zombie-growl') {
      this.scheduleZombieVoiceAtTime(ctx, out, now, 0.75, Math.floor(now * 10) % 5);
      return;
    }

    if (type === 'heavy-breathing') {
      for (let b = 0; b < 3; b++) {
        const t0 = now + b * 0.72;
        const noise = this.createNoiseSource(ctx, 0.32);
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = 580;
        bp.Q.value = 1.6;
        const ng = ctx.createGain();
        ng.gain.setValueAtTime(0.001, t0);
        ng.gain.linearRampToValueAtTime(0.14, t0 + 0.08);
        ng.gain.exponentialRampToValueAtTime(0.001, t0 + 0.3);
        noise.connect(bp);
        bp.connect(ng);
        ng.connect(out);
        noise.start(t0);
        noise.stop(t0 + 0.32);
      }
      return;
    }

    if (type === 'breaking-glass') {
      for (let s = 0; s < 4; s++) {
        const t0 = now + s * 0.06;
        const noise = this.createNoiseSource(ctx, 0.18);
        const hp = ctx.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.value = 2400 + s * 450;
        const ng = ctx.createGain();
        ng.gain.setValueAtTime(0.24 - s * 0.04, t0);
        ng.gain.exponentialRampToValueAtTime(0.001, t0 + 0.16);
        noise.connect(hp);
        hp.connect(ng);
        ng.connect(out);
        noise.start(t0);
        noise.stop(t0 + 0.18);
      }
      return;
    }

    if (type === 'distant-scream') {
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 900;
      lp.connect(out);
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(340, now);
      osc.frequency.linearRampToValueAtTime(510, now + 0.35);
      osc.frequency.exponentialRampToValueAtTime(220, now + 1.25);
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.12, now + 0.16);
      g.gain.exponentialRampToValueAtTime(0.001, now + 1.28);
      osc.connect(g);
      g.connect(lp);
      osc.start(now);
      osc.stop(now + 1.32);
      return;
    }

    if (type === 'rumble' || type === 'roar') {
      const osc = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const g = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(type === 'rumble' ? 68 : 138, now);
      osc.frequency.exponentialRampToValueAtTime(28, now + 0.75);
      filter.type = 'lowpass';
      filter.frequency.value = type === 'rumble' ? 190 : 520;
      g.gain.setValueAtTime(0.01, now);
      g.gain.linearRampToValueAtTime(0.45, now + 0.09);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.8);
      osc.connect(filter);
      filter.connect(g);
      g.connect(out);
      osc.start(now);
      osc.stop(now + 0.82);
    } else if (type === 'splash') {
      const noise = this.createNoiseSource(ctx, 0.35);
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1600, now);
      filter.frequency.exponentialRampToValueAtTime(480, now + 0.32);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.01, now);
      g.gain.linearRampToValueAtTime(0.38, now + 0.04);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
      noise.connect(filter);
      filter.connect(g);
      g.connect(out);
      noise.start(now);
      noise.stop(now + 0.35);
    } else if (type === 'door-creak') {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(220, now);
      osc.frequency.linearRampToValueAtTime(340, now + 0.18);
      osc.frequency.exponentialRampToValueAtTime(160, now + 0.45);
      g.gain.setValueAtTime(0.01, now);
      g.gain.linearRampToValueAtTime(0.2, now + 0.08);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.46);
      osc.connect(g);
      g.connect(out);
      osc.start(now);
      osc.stop(now + 0.48);
    } else if (type !== 'none' && type !== 'footsteps') {
      const noise = this.createNoiseSource(ctx, 0.36);
      const filter = ctx.createBiquadFilter();
      filter.type = type === 'fire' ? 'highpass' : 'bandpass';
      filter.frequency.setValueAtTime(type === 'fire' ? 1100 : 420, now);
      if (type !== 'fire') {
        filter.frequency.exponentialRampToValueAtTime(1250, now + 0.15);
        filter.frequency.exponentialRampToValueAtTime(300, now + 0.34);
      }
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.01, now);
      g.gain.linearRampToValueAtTime(0.3, now + 0.08);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.35);
      noise.connect(filter);
      filter.connect(g);
      g.connect(out);
      noise.start(now);
      noise.stop(now + 0.36);
    }
  }

  public async renderAmbienceLoopWav(id: SoundscapePresetId): Promise<Blob | null> {
    if (id === 'none' || id === 'custom') return null;

    const sampleRate = 22050;
    const loopSeconds = 12;
    const offline = new OfflineAudioContext(1, sampleRate * loopSeconds, sampleRate);
    const bus = offline.createGain();
    bus.gain.value = 0.28;
    bus.connect(offline.destination);

    if (id === 'jungle-drums') {
      const beatSec = 0.625;
      for (let t = 0; t < loopSeconds - 0.1; t += beatSec) {
        const osc = offline.createOscillator();
        const g = offline.createGain();
        const isAccent = Math.round(t / beatSec) % 4 === 0;
        osc.type = 'sine';
        osc.frequency.setValueAtTime(isAccent ? 105 : 74, t);
        osc.frequency.exponentialRampToValueAtTime(34, t + 0.18);
        g.gain.setValueAtTime(isAccent ? 0.45 : 0.26, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
        osc.connect(g);
        g.connect(bus);
        osc.start(t);
        osc.stop(t + 0.24);
      }
    } else {
      const len = sampleRate * loopSeconds;
      const noiseBuf = offline.createBuffer(1, len, sampleRate);
      const d = noiseBuf.getChannelData(0);
      let lastOut = 0;
      for (let i = 0; i < len; i++) {
        const white = Math.random() * 2 - 1;
        d[i] = ((lastOut + 0.04 * white) / 1.04) * 2.4;
        lastOut = d[i];
      }
      const noise = offline.createBufferSource();
      noise.buffer = noiseBuf;
      const filter = offline.createBiquadFilter();
      filter.type = id === 'cave-fire' || id === 'subterranean-drip' ? 'lowpass' : 'bandpass';
      filter.frequency.value =
        id === 'flooded-rain'
          ? 1250
          : id === 'arctic-gale'
          ? 740
          : id === 'wasteland-wind'
          ? 380
          : 260;
      filter.Q.value = id === 'arctic-gale' ? 2.1 : 0.9;

      const lfo = offline.createOscillator();
      lfo.frequency.value = 1 / 6;
      const lfoGain = offline.createGain();
      lfoGain.gain.value = id === 'arctic-gale' ? 240 : 110;
      lfo.connect(lfoGain);
      lfoGain.connect(filter.frequency);

      noise.connect(filter);
      filter.connect(bus);
      noise.start(0);
      lfo.start(0);
    }

    const rendered = await offline.startRendering();
    return this.audioBufferToWavBlob(rendered);
  }

  public async renderTimelineSfxWav(scenes: StoryboardScene[], totalDuration: number): Promise<Blob> {
    const sampleRate = 11025;
    const dur = Math.max(1, Math.min(2400, totalDuration));
    const offline = new OfflineAudioContext(1, Math.ceil(sampleRate * dur), sampleRate);

    const stepBus = offline.createGain();
    stepBus.gain.value = 0.29;
    stepBus.connect(offline.destination);

    const hordeBus = offline.createGain();
    hordeBus.gain.value = 0.19;
    hordeBus.connect(offline.destination);

    const breathBus = offline.createGain();
    breathBus.gain.value = 0.14;
    breathBus.connect(offline.destination);

    const sfxBus = offline.createGain();
    sfxBus.gain.value = 0.46;
    sfxBus.connect(offline.destination);

    for (const sc of scenes) {
      const sStart = Math.max(0, sc.startTime);
      const sEnd = Math.min(dur, sc.endTime);
      const sDur = sEnd - sStart;
      if (sDur <= 0.1) continue;

      const isRain = Boolean(sc.environmentalActivity?.includes('rain-puddles'));
      const isRunning = sc.action === 'running';
      const isSprinting = sc.action === 'sprinting' || sc.action === 'escaping-danger';

      if (sc.sfxCue !== 'none' && sc.sfxCue !== 'footsteps') {
        const isDistantCue =
          sc.sfxCue === 'distant-siren' ||
          sc.sfxCue === 'warning-alarm' ||
          sc.sfxCue === 'car-alarm' ||
          sc.sfxCue === 'distant-thunder' ||
          sc.sfxCue === 'birds';
        const cueTime = Math.min(sEnd - 0.5, sStart + (isDistantCue ? 1.1 : 0.35));
        if (cueTime > sStart) {
          this.scheduleSfxAtTime(offline, sfxBus, sc.sfxCue, cueTime);
        }
      }

      if (isCyclingAction(sc.action)) {
        const pedalInterval = sc.action === 'fast-cycling' ? 0.24 : 0.34;
        for (let t = sStart + 0.12; t < sEnd - 0.12; t += pedalInterval) {
          this.scheduleCycleTickAtTime(offline, stepBus, t, sc.action === 'fast-cycling');
        }
      } else if (isMovingAction(sc.action)) {
        const hasHardStop = HARD_STOP_OBSTACLES.has(sc.obstacles[0] || 'none');
        const activeWalkEnd = hasHardStop ? sStart + sDur * 0.62 : sEnd;
        const stepInterval = isSprinting ? 0.34 : isRunning ? 0.42 : 0.6;
        let stepIdx = 0;
        for (let t = sStart + 0.15; t < activeWalkEnd - 0.15; t += stepInterval) {
          const localT = (t - sStart) / sDur;
          const isSirenPaused =
            (sc.sfxCue === 'distant-siren' || sc.sfxCue === 'warning-alarm' || sc.sfxCue === 'car-alarm') &&
            sDur >= 5 &&
            localT >= 0.22 &&
            localT <= 0.38;
          if (!isSirenPaused) {
            this.scheduleFootstepAtTime(offline, stepBus, t, {
              isWater: sc.action === 'swimming',
              isRunning,
              isSprinting,
              isRain,
              stepIndex: stepIdx++,
            });
          }
        }
      }

      // Subtle continuous chasing zombie murmurs / groans across pursuit scenes
      const hasZombies = (sc.zombies?.length || 0) > 0 || (sc.hordeSwarmCount || 0) > 0;
      if (hasZombies) {
        const pursuitStart = sc.hordeConfig?.pursuitStartTime ?? sStart;
        const zStart = Math.max(sStart + 0.6, pursuitStart + 0.25);
        const interval = (sc.hordeSwarmCount || 0) >= 24 || (sc.hordeConfig?.minSwarmSize || 0) >= 24 ? 2.4 : 3.4;
        let zv = sc.sceneNumber;
        for (let t = zStart; t < sEnd - 0.75; t += interval) {
          this.scheduleZombieVoiceAtTime(offline, hordeBus, t, sc.emotionalIntensity ?? 0.7, zv++);
        }
      }

      // Subtle heavy breathing during sprints or exhausted moments
      if (isSprinting || sc.action === 'exhausted-walking' || sc.action === 'resting-knees') {
        for (let t = sStart + 0.9; t < sEnd - 0.4; t += 1.85) {
          this.scheduleBreathAtTime(offline, breathBus, t);
        }
      }
    }

    const rendered = await offline.startRendering();
    return this.audioBufferToWavBlob(rendered);
  }

  public async renderSubtleFootstepsLoopWav(): Promise<Blob> {
    const sampleRate = 22050;
    const loopSeconds = 12;
    const offline = new OfflineAudioContext(1, sampleRate * loopSeconds, sampleRate);
    const bus = offline.createGain();
    bus.gain.value = 0.24;
    bus.connect(offline.destination);

    for (let t = 0.1; t < loopSeconds - 0.15; t += 0.52) {
      const osc = offline.createOscillator();
      const g = offline.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(98, t);
      osc.frequency.exponentialRampToValueAtTime(34, t + 0.075);
      g.gain.setValueAtTime(0.24, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.085);
      osc.connect(g);
      g.connect(bus);
      osc.start(t);
      osc.stop(t + 0.09);
    }

    const rendered = await offline.startRendering();
    return this.audioBufferToWavBlob(rendered);
  }

  private audioBufferToWavBlob(buffer: AudioBuffer): Blob {
    const numChannels = buffer.numberOfChannels;
    const sampleRate = buffer.sampleRate;
    const length = buffer.length * numChannels * 2 + 44;
    const arrayBuffer = new ArrayBuffer(length);
    const view = new DataView(arrayBuffer);

    const writeStr = (offset: number, str: string) => {
      for (let i = 0; i < str.length; i++) {
        view.setUint8(offset + i, str.charCodeAt(i));
      }
    };

    writeStr(0, 'RIFF');
    view.setUint32(4, length - 8, true);
    writeStr(8, 'WAVE');
    writeStr(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, numChannels, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * numChannels * 2, true);
    view.setUint16(32, numChannels * 2, true);
    view.setUint16(34, 16, true);
    writeStr(36, 'data');
    view.setUint32(40, buffer.length * numChannels * 2, true);

    const ch = buffer.getChannelData(0);
    let offset = 44;
    for (let i = 0; i < ch.length; i++) {
      const s = Math.max(-1, Math.min(1, ch[i]));
      view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
      offset += 2;
    }

    return new Blob([arrayBuffer], { type: 'audio/wav' });
  }

  private startProceduralSoundscape(id: SoundscapePresetId, volume: number): void {
    const ctx = this.ensureContext();
    if (!this.masterGain) return;

    const bus = ctx.createGain();
    bus.gain.value = volume * 0.35;
    bus.connect(this.masterGain);

    const stopNodes: Array<{ stop: () => void }> = [];

    if (id === 'jungle-drums') {
      let tick = 0;
      this.ambienceTimer = window.setInterval(() => {
        const now = ctx.currentTime;
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        const isAccent = tick % 4 === 0;
        osc.frequency.setValueAtTime(isAccent ? 105 : 74, now);
        osc.frequency.exponentialRampToValueAtTime(34, now + 0.18);
        g.gain.setValueAtTime(isAccent ? 0.45 : 0.25, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
        osc.connect(g);
        g.connect(bus);
        osc.start(now);
        osc.stop(now + 0.24);
        tick++;
      }, 625);
    } else {
      const noise = this.createNoiseSource(ctx, 4, true);
      const filter = ctx.createBiquadFilter();
      filter.type = id === 'cave-fire' || id === 'subterranean-drip' ? 'lowpass' : 'bandpass';
      filter.frequency.value =
        id === 'flooded-rain'
          ? 1250
          : id === 'arctic-gale'
          ? 740
          : id === 'wasteland-wind'
          ? 380
          : 260;
      filter.Q.value = id === 'arctic-gale' ? 2.1 : 0.9;

      const lfo = ctx.createOscillator();
      lfo.frequency.value = id === 'arctic-gale' ? 0.24 : 0.12;
      const lfoGain = ctx.createGain();
      lfoGain.gain.value = id === 'arctic-gale' ? 250 : 110;
      lfo.connect(lfoGain);
      lfoGain.connect(filter.frequency);

      noise.connect(filter);
      filter.connect(bus);
      noise.start();
      lfo.start();
      stopNodes.push(noise, lfo);

      if (id === 'subterranean-drip') {
        this.ambienceTimer = window.setInterval(() => {
          const now = ctx.currentTime;
          const osc = ctx.createOscillator();
          const g = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(1100 + Math.random() * 450, now);
          osc.frequency.exponentialRampToValueAtTime(1600, now + 0.06);
          g.gain.setValueAtTime(0.14, now);
          g.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
          osc.connect(g);
          g.connect(bus);
          osc.start(now);
          osc.stop(now + 0.12);
        }, 1450);
      }
    }

    this.ambienceCleanup = () => {
      stopNodes.forEach((n) => {
        try {
          n.stop();
        } catch {
          // ignore
        }
      });
      bus.disconnect();
    };
  }

  private createNoiseSource(ctx: BaseAudioContext, seconds: number, loop = false): AudioBufferSourceNode {
    const sampleRate = ctx.sampleRate;
    const length = Math.floor(sampleRate * seconds);
    const buffer = ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    let lastOut = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      data[i] = (lastOut + 0.04 * white) / 1.04;
      lastOut = data[i];
      data[i] *= 2.6;
    }
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = loop;
    return src;
  }
}

export const audioEngine = new StudioAudioEngine();
