import { createBackdrop } from './backdrop.js';
import { originalOf, samePlace } from './compare.js';
import { STYLES } from './engine/styles.js';
import { exportMp3, exportMp4 } from './export.js';
import { setupInstall } from './install.js';
import { listSongs, removeSong, saveSong } from './library.js';
import { qrSvg, receiveFromPhone } from './phone-upload.js';
import { Player } from './player.js';
import { openPoster, setupPoster } from './poster-window.js';
import { Visualizer } from './visualizer.js';

const $ = (id) => document.getElementById(id);
const RATE = 44100;
const MAX_MINUTES = 10;
const onThisPc = ['localhost', '127.0.0.1'].includes(location.hostname);

const screen = $('screen').getContext('2d', { alpha: false });
const visual = new Visualizer();
const drawBackdrop = createBackdrop($('backdrop'));
const player = new Player(() => {
  updatePlayButton();
  // Playlist: carry on with the next song, unless a download is still being made.
  const at = playlist.findIndex((entry) => entry.id === song?.id);
  if ($('autoNext').checked && !exporting && at >= 0 && playlist[at + 1]) {
    playEntry(playlist[at + 1]);
    return;
  }
  for (const id of ['mp3', 'mp4']) {
    $(id).classList.remove('ready');
    void $(id).offsetWidth;
    $(id).classList.add('ready');
  }
  $('info').textContent = 'Your remix has finished. Download it below as MP3 or MP4, or try another style.';
});

let song = null; // decoded upload: { id, file, name, channels, sampleRate }
let track = null; // finished remix
let originalTrack = null; // the untouched song, made the first time it is asked for
let hearingOriginal = false;
let playlist = []; // saved songs, oldest first
let currentId = null;
let worker = null;
let making = ''; // the style and settings the running remix was asked for
let pending = null; // the short wait before a changed remix is started
let reading = Promise.resolve(); // the song being decoded
let wanted = 'auto';
let custom = {}; // sound settings the user has changed from the style's own
let exporting = null;
let loads = 0;

const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

function showError(message) {
  $('error').textContent = message;
  $('error').hidden = !message;
}

function busy(text, value) {
  $('busy').hidden = text === null;
  if (text === null) return;
  $('busyText').textContent = text;
  $('busyBar').style.width = `${value * 100}%`;
}

function updatePlayButton() {
  $('play').textContent = player.playing ? '❚❚' : '▶';
  $('play').setAttribute('aria-label', player.playing ? 'Pause' : 'Play');
}

function enable(ready) {
  $('play').disabled = $('seek').disabled = $('hearOriginal').disabled = $('hearRemix').disabled = !ready;
  $('mp3').disabled = $('mp4').disabled = !ready || !!exporting || !!worker;
  $('poster').disabled = !ready || !!worker;
  $('controls').disabled = !song;
}

// Whichever is being listened to: the remix, or the original for comparison.
const heard = () => (hearingOriginal ? originalTrack : track);

function markHeard() {
  $('hearOriginal').setAttribute('aria-pressed', String(hearingOriginal));
  $('hearRemix').setAttribute('aria-pressed', String(!hearingOriginal));
}

// Switches between the original and the remix without losing your place in the song.
function hear(wantOriginal) {
  if (!track || wantOriginal === hearingOriginal) return;
  const speeds = [1, track.settings.speed]; // original, remix
  const position = samePlace(player.time, speeds[hearingOriginal ? 0 : 1], speeds[wantOriginal ? 0 : 1]);
  const resume = player.playing;
  if (wantOriginal) originalTrack ||= originalOf(song, track);
  hearingOriginal = wantOriginal;
  const next = heard();
  visual.setTrack(next);
  player.load(next.channels, next.sampleRate);
  player.seek(position);
  if (resume) player.play();
  $('total').textContent = clock(next.duration);
  markHeard();
  updatePlayButton();
}

function reset() {
  clearTimeout(pending);
  worker?.terminate();
  worker = null;
  // A download already being made carries on; it has its own copy of that remix.
  player.unload();
  track = originalTrack = null;
  hearingOriginal = false;
  markHeard();
  visual.setTrack(null);
  $('total').textContent = '0:00';
  enable(false);
  updatePlayButton();
}

async function showPoster() {
  $('poster').disabled = true;
  showError('');
  try {
    await openPoster(track, song);
  } catch (err) {
    showError(`The poster could not be made: ${err.message}`);
  }
  $('poster').disabled = !track || !!worker;
}

// The file name without its ending or video-site clutter such as "(Official Video)", ", Full HD" or a video ID.
function cleanTitle(fileName) {
  const name = fileName.replace(/\.[^.]+$/, '');
  const cleaned = name
    .replace(/\s*[([][^)\]]*\b(video|hd|4k|remaster\w*|official|upscaled|lyrics?|audio)\b[^)\]]*[)\]]/gi, '')
    .replace(/[,|]\s*(full\s+)?(hd|4k)\b.*$/i, '')
    // An 11-character video ID in square brackets; ordinary words lack the digits or mid-word capitals.
    .replace(/\s*\[(?=[\w-]{11}\])(?=[^\]]*(\d|[a-z][A-Z]))[\w-]{11}\]\s*$/, '')
    .trim();
  return cleaned || name;
}

// Songs are decoded one at a time, so that tapping through the playlist can't fill a phone's memory.
function decodeInTurn(file, mine) {
  const decoding = reading.then(async () => {
    if (mine !== loads) return null;
    const data = await file.arrayBuffer();
    try {
      return await new OfflineAudioContext(2, 1, RATE).decodeAudioData(data);
    } catch {
      throw new Error(`"${file.name}" could not be read. Please choose an MP3, WAV, M4A, FLAC or OGG file.`);
    }
  });
  reading = decoding.catch(() => {});
  return decoding;
}

/** Loads a new file, or (with `saved`) a playlist entry, which brings back its style and settings. */
async function load(file, saved = null) {
  if (!file) return;
  const mine = ++loads;
  showError('');
  song = null;
  currentId = saved?.id ?? `${file.name}|${file.size}`;
  markCurrent();
  reset();
  $('drop').hidden = true;
  busy('Reading your song', 0.02);
  try {
    const audio = await decodeInTurn(file, mine);
    if (mine !== loads) return;
    if (audio.duration > MAX_MINUTES * 60) throw new Error(`Please choose a song shorter than ${MAX_MINUTES} minutes.`);
    const channels = Array.from({ length: Math.min(2, audio.numberOfChannels) }, (_, ch) => audio.getChannelData(ch).slice());
    song = { id: currentId, file, name: cleanTitle(file.name), channels, sampleRate: audio.sampleRate };
    if (saved) selectStyle(saved.style);
    custom = { ...saved?.custom };
    startRemix();
  } catch (err) {
    if (mine !== loads) return;
    busy(null);
    $('drop').hidden = false;
    showError(err.message);
  }
}

const asked = () => JSON.stringify([wanted, custom]);

// Each remix needs hundreds of megabytes, and iPhones close the app if several pile up. So quick taps
// are gathered into one, and a running remix finishes before the next one starts.
function changeSound() {
  showError('');
  if (track) $('info').textContent = 'Updating the sound…';
  if (worker) return;
  clearTimeout(pending);
  pending = setTimeout(startRemix, 300);
}

// Builds the remix. If this song is already remixed, the old version keeps playing until the new one is ready.
function startRemix() {
  making = asked();
  showError('');
  $('drop').hidden = true;
  if (track) $('info').textContent = 'Updating the sound…';
  else busy('Listening for the beat', 0.04);
  worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
  enable(!!track);
  const fail = (message) => {
    worker.terminate();
    worker = null;
    if (making !== asked()) return changeSound();
    busy(null);
    $('drop').hidden = !!track;
    enable(!!track);
    showError(message);
  };
  worker.onmessage = ({ data }) => {
    if (data.type === 'progress') {
      if (!track) busy(data.text, data.value);
    } else if (data.type === 'error') fail(data.message);
    else finish(data.result);
  };
  worker.onerror = () => fail('Something went wrong while remixing. Please try another file.');
  worker.postMessage({ song: { channels: song.channels, sampleRate: song.sampleRate }, style: wanted, settings: custom });
}

function finish(result) {
  worker.terminate();
  worker = null;
  // The style or sound was changed while this was being made, so make what is wanted now instead.
  if (making !== asked()) return changeSound();
  busy(null);
  const update = !!track;
  // The same moment of the song in the new version, allowing for a change of speed.
  const position = update ? samePlace(player.time, hearingOriginal ? 1 : track.settings.speed, result.settings.speed) : 0;
  const resume = update ? player.playing : true;
  // Let go of the old version before setting up the new one, so a phone never holds both.
  player.unload();
  visual.setTrack(null);
  track = { ...result, title: song.name };
  // A change to the sound is meant to be heard, so go back to the remix.
  originalTrack = null;
  hearingOriginal = false;
  markHeard();
  visual.setTrack(track);
  player.load(track.channels, track.sampleRate);
  player.seek(position);
  $('total').textContent = clock(track.duration);
  const auto = wanted === 'auto' ? 'Auto picked ' : '';
  const original = Math.round(track.originalBpm);
  const feel = original < 95 ? 'slow' : original < 125 ? 'medium' : 'fast';
  const now = Math.round(track.bpm) === original ? 'the same speed' : `${Math.round(track.bpm)} BPM`;
  const drums = track.settings.followSong && !track.followed
    ? ` Its kick drum pattern isn't regular enough to copy, so the drums play a ${track.drumSpeed === 'half' ? 'half-time' : 'steady'} beat in time with your song.`
    : '';
  $('info').textContent = `Your song is ${feel}, about ${original} BPM. ${auto}${track.styleName} at ${now}, ${clock(track.duration)} long.${drums}`;
  showSettings(track.settings);
  // Only some styles have synths to turn up or down. Those have no added bass and don't copy the song's drums.
  const synth = !!STYLES[track.style].hard;
  $('leadControl').hidden = !synth;
  for (const name of ['followSong', 'bass']) $('controls').querySelector(`[data-setting="${name}"]`).closest('label').hidden = synth;
  enable(true);
  if (resume) player.play();
  updatePlayButton();
  remember();
  // If the phone wouldn't start the sound by itself, wait paused so that tapping ▶ starts it.
  if (resume) {
    setTimeout(() => {
      if (!player.playing || player.audible) return;
      player.pause();
      updatePlayButton();
      $('info').textContent += ' Tap ▶ to hear it.';
    }, 500);
  }
}

const controls = () => $('controls').querySelectorAll('[data-setting]');

function labelSlider(input) {
  const output = input.closest('label').querySelector('output');
  if (!output) return;
  if (input.dataset.setting === 'speed') {
    // Speed is shown against the song's own tempo.
    const bpm = track ? ` · ${Math.round((track.originalBpm * input.value) / 100)} BPM` : '';
    output.textContent = `${input.value === '100' ? 'Original' : `${input.value}%`}${bpm}`;
  } else {
    output.textContent = input.value === '0' ? 'Off' : `${input.value}%`;
  }
}

// Sliders show percentages; the engine uses fractions.
function showSettings(values) {
  for (const input of controls()) {
    const value = values[input.dataset.setting];
    if (input.type === 'checkbox') input.checked = value;
    else if (input.type === 'range') {
      input.value = Math.round(value * 100);
      labelSlider(input);
    } else input.value = value;
  }
}

function readSettings() {
  return Object.fromEntries([...controls()].map((input) => {
    const value = input.type === 'checkbox' ? input.checked : input.type === 'range' ? input.value / 100 : input.value;
    return [input.dataset.setting, value];
  }));
}

function selectStyle(id) {
  // A saved song may use a style that no longer exists.
  wanted = STYLES[id] ? id : 'auto';
  for (const button of $('styles').children) button.setAttribute('aria-pressed', String(button.dataset.style === wanted));
}

// Saves the finished remix to the playlist, or updates its entry after a change of style or settings.
async function remember() {
  const existing = playlist.find((entry) => entry.id === song.id);
  const entry = {
    id: song.id,
    name: song.name,
    fileName: song.file.name,
    file: song.file,
    style: wanted,
    custom: { ...custom },
    styleName: track.styleName,
    bpm: Math.round(track.bpm),
    duration: track.duration,
    added: existing?.added ?? Date.now(),
  };
  try {
    await saveSong(entry);
    await showPlaylist();
  } catch {
    showError('This song could not be saved to your playlist. The browser may be blocking storage, or it is full.');
  }
}

async function showPlaylist() {
  playlist = await listSongs();
  $('songs').replaceChildren(...playlist.map((entry) => {
    const play = document.createElement('button');
    play.type = 'button';
    play.className = 'song';
    play.dataset.id = entry.id;
    play.title = entry.name;
    const name = document.createElement('b');
    name.textContent = entry.name;
    const details = document.createElement('span');
    details.textContent = `${entry.styleName} · ${entry.bpm} BPM · ${clock(entry.duration)}`;
    play.append(name, details);
    play.addEventListener('click', () => playEntry(entry));

    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'remove';
    remove.textContent = '✕';
    remove.setAttribute('aria-label', `Remove ${entry.name} from the playlist`);
    remove.addEventListener('click', async () => {
      await removeSong(entry.id);
      await showPlaylist();
    });

    const item = document.createElement('li');
    item.append(play, remove);
    return item;
  }));
  $('noSongs').hidden = playlist.length > 0;
  markCurrent();
}

function markCurrent() {
  for (const button of $('songs').querySelectorAll('.song')) {
    button.setAttribute('aria-current', String(button.dataset.id === currentId));
  }
}

function playEntry(entry) {
  if (entry.id === song?.id && track) togglePlay();
  else load(new File([entry.file], entry.fileName), entry);
}

function buildStyles() {
  const options = { auto: { name: 'Auto', blurb: 'Chooses the style that suits your song' }, ...STYLES };
  $('styles').replaceChildren(...Object.entries(options).map(([id, style]) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.style = id;
    button.setAttribute('aria-pressed', String(id === wanted));
    const name = document.createElement('b');
    name.textContent = style.name;
    const blurb = document.createElement('span');
    blurb.textContent = style.blurb;
    button.append(name, blurb);
    button.addEventListener('click', () => {
      if (id === wanted) return;
      selectStyle(id);
      custom = {};
      if (song) changeSound();
    });
    return button;
  }));
}

async function download(kind) {
  const current = track;
  const controller = new AbortController();
  exporting = controller;
  enable(true);
  showError('');
  $('export').hidden = false;
  const label = kind === 'mp3' ? 'Making your MP3' : 'Making your video (this takes a little while)';
  const progress = (value) => {
    $('exportText').textContent = `${label}: ${Math.round(value * 100)}%`;
    $('exportBar').style.width = `${value * 100}%`;
  };
  progress(0);
  try {
    const make = kind === 'mp3' ? exportMp3 : exportMp4;
    const blob = await make(current, progress, controller.signal);
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `${current.title} (${current.styleName} remix).${kind}`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60000);
    $('info').textContent = `Saved "${link.download}" to your Downloads folder.`;
  } catch (err) {
    if (err.name !== 'AbortError') showError(`The ${kind.toUpperCase()} could not be made: ${err.message}`);
  }
  exporting = null;
  $('export').hidden = true;
  enable(!!track);
}

function togglePlay() {
  // "Playing" but silent means the phone blocked it: the tap should start the sound, not pause it.
  if (player.playing && !player.audible) player.unlock();
  else if (player.playing) player.pause();
  else player.play();
  if (player.playing) $('info').textContent = $('info').textContent.replace(' Tap ▶ to hear it.', '');
  updatePlayButton();
}

for (const type of ['pointerup', 'touchend', 'click', 'keydown']) {
  window.addEventListener(type, () => player.unlock(), { capture: true });
}

let frameTime = 16;
let lastFrame = performance.now();

function frame() {
  const t = track ? player.time : performance.now() / 1000;
  const levels = visual.draw(screen, t);
  // While paused the sky settles down instead of holding the last beat.
  drawBackdrop(track && !player.playing ? { ...levels, uBass: 0.15, uPunch: 0 } : levels);
  // On a slower graphics card, draw fewer pixels on screen to stay smooth (downloads are not affected).
  const now = performance.now();
  if (!document.hidden) frameTime = frameTime * 0.96 + Math.min(100, now - lastFrame) * 0.04;
  lastFrame = now;
  if (frameTime > 28 && screen.canvas.height > 540) {
    const height = screen.canvas.height > 720 ? 720 : 540;
    screen.canvas.width = (height * 16) / 9;
    screen.canvas.height = height;
    frameTime = 16;
  }
  if (track) {
    $('now').textContent = clock(t);
    if (document.activeElement !== $('seek') || player.playing) $('seek').value = (t / heard().duration) * 1000;
  } else {
    $('now').textContent = '0:00';
    $('seek').value = 0;
  }
  requestAnimationFrame(frame);
}

let stopPhone = null;

function showSource(phone) {
  stopPhone?.();
  stopPhone = null;
  $('sourceChoices').hidden = phone;
  $('phonePanel').hidden = !phone;
  if (!$('source').open) $('source').showModal();
  if (!phone) return;
  $('qr').replaceChildren();
  $('phoneLink').textContent = '';
  $('phoneStatus').textContent = 'Making your code…';
  stopPhone = receiveFromPhone({
    onLink: (url) => {
      $('qr').innerHTML = qrSvg(url);
      $('phoneLink').textContent = url;
      $('phoneStatus').textContent = 'Scan this with your phone camera, then choose a song.';
    },
    onFile: (file) => {
      $('source').close();
      load(file);
    },
    onError: (message) => {
      $('qr').replaceChildren();
      $('phoneLink').textContent = '';
      $('phoneStatus').textContent = message;
    },
  });
}

function chooseFromComputer() {
  if ($('source').open) $('source').close();
  $('file').click();
}

$('file').addEventListener('change', (e) => {
  load(e.target.files[0]);
  e.target.value = '';
});
$('newSong').addEventListener('click', () => (onThisPc ? showSource(false) : chooseFromComputer()));
$('dropComputer').addEventListener('click', chooseFromComputer);
$('fromComputer').addEventListener('click', chooseFromComputer);
$('dropPhone').addEventListener('click', () => showSource(true));
$('fromPhone').addEventListener('click', () => showSource(true));
$('closeSource').addEventListener('click', () => $('source').close());
$('source').addEventListener('close', () => {
  // The close event arrives late, so ignore it if the dialog has been opened again meanwhile.
  if ($('source').open) return;
  stopPhone?.();
  stopPhone = null;
});
for (const type of ['dragover', 'dragleave', 'drop']) {
  window.addEventListener(type, (e) => {
    e.preventDefault();
    $('drop').classList.toggle('over', type === 'dragover');
    if (type === 'drop') {
      if ($('source').open) $('source').close();
      load(e.dataTransfer.files[0]);
    }
  });
}
$('play').addEventListener('click', togglePlay);
$('seek').addEventListener('input', (e) => track && player.seek((e.target.value / 1000) * heard().duration));
$('hearOriginal').addEventListener('click', () => hear(true));
$('hearRemix').addEventListener('click', () => hear(false));
$('screen').addEventListener('click', () => track && togglePlay());
const fullScreen = () => {
  if (document.fullscreenElement) document.exitFullscreen();
  else $('stage').requestFullscreen();
};
$('full').addEventListener('click', fullScreen);
$('screen').addEventListener('dblclick', fullScreen);
window.addEventListener('keydown', (e) => {
  if (e.code === 'Space' && track && !e.target.closest('button, input, label')) {
    e.preventDefault();
    togglePlay();
  }
  if (e.code === 'KeyB' && !e.repeat && !e.ctrlKey && !e.metaKey && !e.target.closest('input[type="text"], select, textarea, dialog')) {
    hear(!hearingOriginal);
  }
});
$('mp3').addEventListener('click', () => download('mp3'));
$('mp4').addEventListener('click', () => download('mp4'));
$('cancel').addEventListener('click', () => exporting?.abort());
$('poster').addEventListener('click', showPoster);
setupPoster();
for (const input of controls()) {
  input.addEventListener('input', () => input.type === 'range' && labelSlider(input));
  input.addEventListener('change', () => {
    // Only what was touched replaces the style's settings.
    custom[input.dataset.setting] = readSettings()[input.dataset.setting];
    changeSound();
  });
}
$('resetSound').addEventListener('click', () => {
  custom = {};
  changeSound();
});

// "Send from your phone" needs the app's own server. On a website, phones simply pick a file directly.
if (!onThisPc) {
  $('dropPhone').hidden = true;
  $('dropComputer').textContent = '♫ Choose a song';
  $('dropHint').textContent = 'or pick one from your device';
}

buildStyles();
setupInstall({ button: $('install'), help: $('installHelp') });
$('autoNext').checked = localStorage.getItem('autoNext') !== 'false';
$('autoNext').addEventListener('change', (e) => localStorage.setItem('autoNext', String(e.target.checked)));
showPlaylist().catch(() => { $('noSongs').textContent = 'The playlist needs browser storage, which is turned off here.'; });
showSettings(STYLES.club.defaults());
requestAnimationFrame(frame);
