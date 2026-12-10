import { foldCjkSearchText } from '../lib/cjkSearch.mjs';
import { PASSPORT_MAX_SONGS, PASSPORT_SONG_LIMIT, signatureSongLabel } from '../lib/observerPassport.mjs';

const recordPath = (path) => path.replace(/^\/[^/]+\//, '/').replace(/\/$/, '');
const trimSong = (text) => text.replace(/[\u0000-\u001f\u007f-\u009f]/gu, ' ').trim().slice(0, PASSPORT_SONG_LIMIT);

export function mountPassportSongs(root, { catalog, artists, copy, getSongs, getLibrary, update, action }) {
  const input = root.querySelector('[data-song-query]');
  const list = root.querySelector('#passport-song-options');
  const selected = root.querySelector('[data-songs]');
  const hint = root.querySelector('[data-song-hint]');
  const songIndex = catalog.songs.map(({ id, title, romanized, artistIds, releaseDate, url }) => {
    const performers = artistIds.map((id) => artists.get(id)).filter(Boolean);
    const song = { songId: id, title: trimSong(title), artist: trimSong(performers.map(({ name }) => name).join(' / ')) };
    const label = [signatureSongLabel(song), releaseDate?.slice(0, 4)].filter(Boolean).join(' · ');
    const search = foldCjkSearchText([title, romanized, song.artist, ...performers.map(({ romanized }) => romanized)].join(' '));
    return { song, label, search, path: recordPath(url) };
  });

  let options = [];
  let active = -1;
  let composing = false;

  function highlight(index) {
    active = index;
    [...list.children].forEach((node, i) => node.setAttribute('aria-selected', String(i === index)));
    if (index < 0) input.removeAttribute('aria-activedescendant');
    else {
      input.setAttribute('aria-activedescendant', list.children[index].id);
      list.children[index].scrollIntoView({ block: 'nearest' });
    }
  }

  function close() {
    highlight(-1);
    list.hidden = true;
    input.setAttribute('aria-expanded', 'false');
  }

  function choose(index) {
    const current = getSongs();
    if (!options[index] || current.length >= PASSPORT_MAX_SONGS) return;
    input.value = '';
    close();
    const next = [...current, options[index].song];
    update(next, next.length === PASSPORT_MAX_SONGS ? next.length - 1 : undefined);
  }

  function search() {
    const query = trimSong(input.value);
    if (input.disabled || composing) return;
    const words = foldCjkSearchText(query).split(' ').filter(Boolean);
    const current = getSongs();
    const chosen = new Set(current.map(({ songId }) => songId));
    const saved = new Set((getLibrary()?.items ?? []).map(({ path }) => recordPath(path)));
    const matches = songIndex.filter(({ song, search }) => !chosen.has(song.songId) &&
      words.every((word) => search.includes(word)));
    options = [...matches.filter(({ path }) => saved.has(path)), ...matches.filter(({ path }) => !saved.has(path))].slice(0, 8);
    if (query && !current.some(({ songId, title }) => songId === null && title === query)) {
      options.push({ song: { songId: null, title: query, artist: '' }, label: copy.songCustom.replace('{title}', () => query) });
    }

    list.replaceChildren(...options.map(({ label }, index) => {
      const node = document.createElement('li');
      node.id = `passport-song-option-${index}`;
      node.setAttribute('role', 'option');
      node.setAttribute('aria-selected', 'false');
      node.textContent = label;
      node.addEventListener('mousedown', (event) => event.preventDefault());
      node.addEventListener('click', () => {
        choose(index);
        if (!input.disabled) input.focus();
      });
      return node;
    }));
    highlight(-1);
    list.hidden = !options.length;
    input.setAttribute('aria-expanded', String(!list.hidden));
  }

  input.addEventListener('compositionstart', () => {
    composing = true;
    close();
  });
  input.addEventListener('compositionend', () => {
    composing = false;
    search();
  });
  input.addEventListener('input', (event) => { if (!event.isComposing) search(); });
  input.addEventListener('blur', () => {
    // A tap can blur the input before the option's synthesized click.
    setTimeout(() => { if (document.activeElement !== input) close(); }, 150);
  });
  input.addEventListener('keydown', (event) => {
    if (composing || event.isComposing || event.keyCode === 229) return;
    if (event.key === 'Escape' && !list.hidden) {
      event.preventDefault();
      close();
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (list.hidden) search();
      if (!options.length) return;
      const index = event.key === 'ArrowDown' ? active + 1 : active < 0 ? options.length - 1 : active - 1;
      highlight((index + options.length) % options.length);
    }
    if (event.key === 'Enter' && !list.hidden) {
      event.preventDefault();
      // Preserve free-form input when no catalog option has been explicitly highlighted.
      choose(active >= 0 ? active : options.findIndex(({ song }) => song.songId === null));
    }
  });

  function sync(focusIndex) {
    const songs = getSongs();
    input.disabled = songs.length >= PASSPORT_MAX_SONGS;
    hint.textContent = input.disabled ? copy.songFull : copy.songHint;
    close();
    selected.replaceChildren(...songs.map((song, index) => {
      const row = document.createElement('li');
      const name = document.createElement('span');
      const label = signatureSongLabel(song);
      name.textContent = label;
      if (index === 0) name.className = 'passport-first';
      const actions = document.createElement('div');
      actions.className = 'passport-oshi-actions';
      const others = () => getSongs().filter((_song, i) => i !== index);
      if (index > 0) actions.append(action(copy.makeFirst, () => update([song, ...others()], 0), label));
      actions.append(action(copy.remove, () => update(others(), Math.min(index, songs.length - 2)), label));
      row.append(name, actions);
      return row;
    }));
    if (focusIndex !== undefined) (selected.children[focusIndex]?.querySelector('button') ?? input).focus();
  }
  return { sync };
}
