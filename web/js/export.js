// Turns the remix into an MP3, or an MP4 video of the visualiser. Encoding happens in the browser.
import {
  AudioBufferSource, BufferTarget, CanvasSource, Mp3OutputFormat, Mp4OutputFormat, Output,
  canEncodeAudio, canEncodeVideo,
} from 'mediabunny';
import { registerMp3Encoder } from '../vendor/mp3-encoder.min.mjs';
import { Visualizer } from './visualizer.js';

const FPS = 30;
// Full HD: the clouds and star streaks need the pixels and the bitrate to stay crisp.
const VIDEO = { width: 1920, height: 1080, bitrate: 8e6 };
let mp3Ready = false;

async function needMp3() {
  if (!mp3Ready && !(await canEncodeAudio('mp3'))) registerMp3Encoder();
  mp3Ready = true;
}

// Lets the page repaint and react to clicks. Unlike setTimeout, this is not slowed in background tabs.
const breathe = () => new Promise((resolve) => {
  const channel = new MessageChannel();
  channel.port1.onmessage = () => {
    channel.port1.close();
    resolve();
  };
  channel.port2.postMessage(0);
});

/** The piece of the track from `from` to `to` (in samples) as an AudioBuffer. */
function slice(track, from, to) {
  const buffer = new AudioBuffer({ numberOfChannels: 2, length: to - from, sampleRate: track.sampleRate });
  for (let ch = 0; ch < 2; ch++) buffer.copyToChannel(track.channels[ch].subarray(from, to), ch);
  return buffer;
}

function check(signal) {
  if (signal.aborted) throw new DOMException('Export cancelled', 'AbortError');
}

export async function exportMp3(track, progress, signal) {
  await needMp3();
  const output = new Output({ format: new Mp3OutputFormat(), target: new BufferTarget() });
  const audio = new AudioBufferSource({ codec: 'mp3', bitrate: 192000 });
  output.addAudioTrack(audio);
  await output.start();
  const total = track.channels[0].length;
  const step = track.sampleRate;
  try {
    for (let from = 0; from < total; from += step) {
      check(signal);
      await audio.add(slice(track, from, Math.min(total, from + step)));
      progress(from / total);
      await breathe();
    }
    await output.finalize();
  } catch (err) {
    await output.cancel();
    throw err;
  }
  return new Blob([output.target.buffer], { type: 'audio/mpeg' });
}

async function pickCodecs() {
  let video = null;
  for (const codec of ['avc', 'vp9', 'av1']) {
    if (await canEncodeVideo(codec, VIDEO)) {
      video = codec;
      break;
    }
  }
  if (!video) throw new Error('This browser cannot make videos. Please use the latest Chrome or Edge, or download the MP3.');
  if (await canEncodeAudio('aac', { numberOfChannels: 2, sampleRate: 44100, bitrate: 192000 })) return { video, audio: 'aac' };
  await needMp3();
  return { video, audio: 'mp3' };
}

export async function exportMp4(track, progress, signal) {
  const codecs = await pickCodecs();
  const canvas = document.createElement('canvas');
  canvas.width = VIDEO.width;
  canvas.height = VIDEO.height;
  const ctx = canvas.getContext('2d', { alpha: false });
  const visual = new Visualizer();
  visual.setTrack(track);

  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target: new BufferTarget() });
  const video = new CanvasSource(canvas, { codec: codecs.video, bitrate: VIDEO.bitrate });
  const audio = new AudioBufferSource({ codec: codecs.audio, bitrate: 192000 });
  output.addVideoTrack(video, { frameRate: FPS });
  output.addAudioTrack(audio);
  await output.start();

  const frames = Math.ceil(track.duration * FPS);
  const total = track.channels[0].length;
  let sent = 0;
  try {
    for (let f = 0; f < frames; f++) {
      check(signal);
      // Sound is added a second at a time so it stays side by side with the pictures in the file.
      if (f % FPS === 0 && sent < total) {
        const to = Math.min(total, sent + track.sampleRate);
        await audio.add(slice(track, sent, to));
        sent = to;
      }
      visual.draw(ctx, f / FPS);
      await video.add(f / FPS, 1 / FPS);
      if (f % 5 === 0) {
        progress(f / frames);
        await breathe();
      }
    }
    await output.finalize();
  } catch (err) {
    await output.cancel();
    throw err;
  } finally {
    visual.dispose();
  }
  return new Blob([output.target.buffer], { type: 'video/mp4' });
}
