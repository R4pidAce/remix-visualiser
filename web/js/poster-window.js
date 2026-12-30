// The poster window: draws the poster and lets you change its cover art.
import { findCovers, readTags, songNames } from './covers.js';
import { makePoster, sameArtwork } from './poster.js';

const $ = (id) => document.getElementById(id);
const remembered = new Map(); // per song: what was found and chosen, so reopening is instant

let current = null; // { track, state }
let file = null; // the poster as a file, for saving and sharing
let drawing = 0;
let search = null;

const namesText = ({ artist, song }) => (artist ? `${artist} - ${song}` : song);

async function draw() {
  const { track, state } = current;
  const mine = ++drawing;
  const names = songNames($('posterName').value.trim() || track.title);
  const blob = await makePoster(track, { ...names, cover: state.covers[state.chosen]?.image ?? null });
  if (mine !== drawing) return; // a newer choice is being drawn
  file = new File([blob], `${track.title} (${track.styleName} poster).jpg`, { type: 'image/jpeg' });
  URL.revokeObjectURL($('posterImage').src);
  $('posterImage').src = $('posterSave').href = URL.createObjectURL(blob);
  $('posterSave').download = file.name;
  $('posterShare').hidden = !navigator.canShare?.({ files: [file] });
}

const redraw = () => draw().catch((err) => { $('posterStatus').textContent = `The poster could not be made: ${err.message}`; });

function showChoices() {
  const { state } = current;
  const choices = [{ label: 'No cover' }, ...state.covers];
  $('posterCovers').replaceChildren(...choices.map((cover, i) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.title = cover.label;
    button.setAttribute('aria-label', cover.label);
    button.setAttribute('aria-pressed', String(i - 1 === state.chosen));
    if (cover.url) {
      const image = document.createElement('img');
      image.src = cover.url;
      image.alt = '';
      button.append(image);
    } else button.textContent = 'None';
    button.addEventListener('click', () => {
      state.chosen = i - 1;
      state.picked = true; // chosen by hand, so later results don't change it
      showChoices();
      redraw();
    });
    return button;
  }));
}

// A tiny copy of a picture, for comparing artwork.
function thumbprint(image) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 16;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(image, 0, 0, 16, 16);
  return ctx.getImageData(0, 0, 16, 16).data;
}

// Adds a picture to the choices. Returns its place, or -1 if it isn't a usable image.
async function addCover(state, blob, label) {
  try {
    const image = await createImageBitmap(blob);
    return state.covers.push({ image, label, url: URL.createObjectURL(blob) }) - 1;
  } catch {
    return -1;
  }
}

async function lookUp(state, names) {
  search?.abort();
  const controller = (search = new AbortController());
  const show = (text) => { if (current?.state === state) $('posterStatus').textContent = text; };
  show('Looking for the cover…');
  try {
    let adding = Promise.resolve();
    let classic = null; // Wikipedia's picture: the cover people know
    const count = await findCovers(names, ({ blob, label, priority }) => {
      adding = adding.then(async () => {
        const at = await addCover(state, blob, label);
        if (at < 0 || current?.state !== state) return;
        const print = thumbprint(state.covers[at].image);
        if (label.startsWith('Wikipedia')) classic = print;
        // Other releases can look quite different, so only a sharper copy of the classic cover replaces it.
        const rankNow = label.startsWith('Wikipedia') ? 2 : classic && sameArtwork(classic, print) ? 3 : priority;
        // A better picture takes over, unless one was already chosen by hand.
        const use = !state.picked && rankNow > state.priority;
        if (use) Object.assign(state, { chosen: at, priority: rankNow });
        show('Looking for sharper covers…');
        showChoices();
        if (use) await draw();
      });
    }, controller.signal);
    await adding;
    state.searched = true;
    show(count ? 'Tap a picture to change the cover.' : 'No cover found. Check the name above, or use your own picture.');
  } catch (err) {
    if (!controller.signal.aborted) show(err instanceof TypeError ? 'No internet, so the cover could not be looked up.' : err.message);
  }
}

/** Opens the poster window for a finished remix of `song`. */
export async function openPoster(track, song) {
  let state = remembered.get(song.id);
  const first = !state;
  if (first) {
    state = { covers: [], chosen: -1, priority: -1, name: namesText(songNames(song.name)) };
    remembered.set(song.id, state);
  }
  current = { track, state };
  if (first) {
    const tags = await readTags(song.file);
    state.name = namesText(songNames(song.name, tags));
    if (tags.cover) {
      state.chosen = await addCover(state, tags.cover, 'Picture from your file');
      state.priority = 0;
    }
  }
  $('posterName').value = state.name;
  $('posterStatus').textContent = '';
  $('posterOnline').checked = localStorage.getItem('posterOnline') !== 'false';
  showChoices();
  await draw();
  $('posterDialog').showModal();
  if ($('posterOnline').checked && !state.searched) lookUp(state, songNames(state.name));
}

/** Wires up the poster window's controls. */
export function setupPoster() {
  $('posterSearch').addEventListener('submit', (event) => {
    event.preventDefault();
    const { state } = current;
    state.name = $('posterName').value.trim();
    // A new search replaces the old results but keeps pictures from the file or your device.
    state.covers = state.covers.filter((c) => c.label.startsWith('Picture') || c.label.startsWith('Your'));
    state.chosen = state.covers.length - 1;
    state.priority = state.covers.length ? 0 : -1;
    state.picked = false;
    showChoices();
    redraw();
    if ($('posterOnline').checked && state.name) lookUp(state, songNames(state.name));
  });
  $('posterOnline').addEventListener('change', (event) => {
    localStorage.setItem('posterOnline', String(event.target.checked));
    if (event.target.checked && !current.state.searched) lookUp(current.state, songNames(current.state.name));
    else if (!event.target.checked) {
      search?.abort();
      $('posterStatus').textContent = '';
    }
  });
  $('posterOwn').addEventListener('change', async (event) => {
    const picture = event.target.files[0];
    event.target.value = '';
    if (!picture) return;
    const { state } = current;
    const at = await addCover(state, picture, 'Your picture');
    if (at < 0) {
      $('posterStatus').textContent = 'That file is not a picture this browser can read.';
      return;
    }
    state.chosen = at;
    state.picked = true;
    showChoices();
    redraw();
  });
  // Closing the share sheet without sharing also rejects, which needs no message.
  $('posterShare').addEventListener('click', () => navigator.share({ files: [file] }).catch(() => {}));
}
