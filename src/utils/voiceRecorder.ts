// Clean 16kHz Mono 16-bit PCM WAV recorder for Electron renderer
// Produces gold-standard WAV compatible with macOS SFSpeechRecognizer AND OpenAI/Groq/local Whisper

function downsampleBuffer(buffer: Float32Array, inputRate: number, outputRate: number): Int16Array {
  if (outputRate >= inputRate) {
    const out = new Int16Array(buffer.length);
    for (let i = 0; i < buffer.length; i++) {
      const s = Math.max(-1, Math.min(1, buffer[i]));
      out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
    return out;
  }
  const ratio = inputRate / outputRate;
  const newLength = Math.round(buffer.length / ratio);
  const result = new Int16Array(newLength);
  let offsetResult = 0;
  let offsetBuffer = 0;
  while (offsetResult < result.length) {
    const nextOffsetBuffer = Math.round((offsetResult + 1) * ratio);
    let accum = 0;
    let count = 0;
    for (let i = offsetBuffer; i < nextOffsetBuffer && i < buffer.length; i++) {
      accum += buffer[i];
      count++;
    }
    const sample = count > 0 ? accum / count : 0;
    const clamped = Math.max(-1, Math.min(1, sample));
    result[offsetResult] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
    offsetResult++;
    offsetBuffer = nextOffsetBuffer;
  }
  return result;
}

function encodeWavFromInt16(samples: Int16Array, sampleRate: number): Uint8Array {
  const byteLength = 44 + samples.length * 2;
  const buffer = new ArrayBuffer(byteLength);
  const view = new DataView(buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + samples.length * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // Byte rate
  view.setUint16(32, 2, true); // Block align
  view.setUint16(34, 16, true); // Bits per sample
  writeStr(36, 'data');
  view.setUint32(40, samples.length * 2, true);

  let offset = 44;
  for (let i = 0; i < samples.length; i++) {
    view.setInt16(offset, samples[i], true);
    offset += 2;
  }

  return new Uint8Array(buffer);
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const sub = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...sub);
  }
  return btoa(binary);
}

export class VoiceRecorder {
  private stream: MediaStream | null = null;
  private audioCtx: AudioContext | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private processor: ScriptProcessorNode | null = null;
  private chunks: Float32Array[] = [];
  private sampleRate = 48000;
  private isRecording = false;

  public async start(onLevel?: (level: number) => void): Promise<void> {
    if (this.isRecording) return;

    // Ask macOS cleanly for microphone permission via Electron Main
    const perm = await window.you.requestMicrophoneAccess();
    if (!perm.granted) {
      throw new Error(
        window.you.platform === 'darwin'
          ? 'Microphone access was denied. Enable Microphone for YOU in macOS System Settings > Privacy & Security.'
          : 'Microphone access was denied. Please enable microphone permissions for YOU in your system privacy settings.'
      );
    }

    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });

    this.audioCtx = new AudioContext();
    this.sampleRate = this.audioCtx.sampleRate;
    this.source = this.audioCtx.createMediaStreamSource(this.stream);
    this.processor = this.audioCtx.createScriptProcessor(4096, 1, 1);
    this.chunks = [];

    this.processor.onaudioprocess = (e) => {
      if (!this.isRecording) return;
      const input = e.inputBuffer.getChannelData(0);
      this.chunks.push(new Float32Array(input));

      if (onLevel) {
        let sum = 0;
        for (let i = 0; i < input.length; i += 8) {
          sum += input[i] * input[i];
        }
        const rms = Math.sqrt(sum / (input.length / 8));
        onLevel(Math.min(1, rms * 5.5));
      }
    };

    this.source.connect(this.processor);
    this.processor.connect(this.audioCtx.destination);
    this.isRecording = true;
  }

  public async stop(): Promise<string> {
    if (!this.isRecording) return '';
    this.isRecording = false;

    try {
      this.processor?.disconnect();
      this.source?.disconnect();
      this.stream?.getTracks().forEach((t) => t.stop());
      await this.audioCtx?.close();
    } catch {
      // ignore cleanup errors
    }

    this.processor = null;
    this.source = null;
    this.stream = null;
    this.audioCtx = null;

    const totalLength = this.chunks.reduce((acc, c) => acc + c.length, 0);
    if (totalLength === 0) return '';

    const merged = new Float32Array(totalLength);
    let offset = 0;
    for (const c of this.chunks) {
      merged.set(c, offset);
      offset += c.length;
    }
    this.chunks = [];

    const targetRate = 16000;
    const pcm16 = downsampleBuffer(merged, this.sampleRate, targetRate);
    const wavBytes = encodeWavFromInt16(pcm16, targetRate);
    return uint8ToBase64(wavBytes);
  }

  public cancel(): void {
    this.isRecording = false;
    try {
      this.processor?.disconnect();
      this.source?.disconnect();
      this.stream?.getTracks().forEach((t) => t.stop());
      this.audioCtx?.close();
    } catch {
      // ignore
    }
    this.chunks = [];
    this.processor = null;
    this.source = null;
    this.stream = null;
    this.audioCtx = null;
  }
}
