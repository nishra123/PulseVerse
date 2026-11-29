// WhatsApp-style emoji reactions: a quick bar of your most recent emoji,
// a full picker (Recent first, then categories) with search, and a body
// animation that matches the emoji.
//
// All buttons react on pointer events (not 'click'), so a second finger can
// fire an emote while the first one is still holding the joystick.

const RECENT_KEY = 'pulseverse.recentEmoji';
const DEFAULT_RECENT = ['💃', '👋', '🙌', '❤️', '😂', '🔥'];
const QUICK = 6;

const ANIM = {
  dance: '💃 🕺 🪩 🎶 🎵 🎧 🎤 🎸 🥁 👯 👯‍♀️ 👯‍♂️',
  wave: '👋 🤚 ✋ 🖐️ 🙋 🙋‍♀️ 🙋‍♂️ 🫡',
  cheer: '🙌 🎉 🥳 🤩 🔥 💯 🏆 ✨ ⚡ 🎊 💪 🚀 😎',
  heart: '❤️ 🧡 💛 💚 💙 💜 🖤 🤍 🤎 💖 💗 💓 💞 💕 💘 💝 😍 🥰 😘 🫶 😻 ❤️‍🔥',
  spin: '🌀 😵‍💫 🌪️ 💫',
  laugh: '😂 🤣 😆 😹 😁 😄 😅 😝 🤪',
  clap: '👏 🙏 🤝',
  shock: '😮 😱 😲 🤯 😳 🙀 😨 😯 🫨',
  sad: '😢 😭 🥺 😞 😔 💔 😿 😓 😩 😫',
  facepalm: '🤦 🤦‍♂️ 🤦‍♀️ 🙄 😑 😒',
  thumbs: '👍 👌 🤙 ✌️ 🤘 🫰 👊 🤞',
};
const animMap = new Map();
for (const [anim, list] of Object.entries(ANIM)) for (const e of list.split(' ')) animMap.set(e, anim);
export const animFor = emoji => animMap.get(emoji) || 'react';

function loadRecent() {
  try { const r = JSON.parse(localStorage.getItem(RECENT_KEY)); if (Array.isArray(r) && r.length) return r; } catch {}
  return [...DEFAULT_RECENT];
}
function saveRecent(list) { try { localStorage.setItem(RECENT_KEY, JSON.stringify(list)); } catch {} }

/** Tap = pointerdown + pointerup close together. Scrolling (pointercancel) never fires. */
function onTap(el, handler) {
  const downs = new Map();
  el.addEventListener('pointerdown', e => downs.set(e.pointerId, { x: e.clientX, y: e.clientY, t: performance.now(), target: e.target }));
  el.addEventListener('pointerup', e => {
    const d = downs.get(e.pointerId); downs.delete(e.pointerId);
    if (d && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 12 && performance.now() - d.t < 600) handler(d.target, e);
  });
  el.addEventListener('pointercancel', e => downs.delete(e.pointerId));
}

export function initEmotes({ bar, picker, onEmote }) {
  let recent = loadRecent();
  let groups = null;
  const grid = picker.querySelector('.ep-grid'), tabs = picker.querySelector('.ep-tabs'), search = picker.querySelector('.ep-search');

  function use(emoji) {
    onEmote(emoji, animFor(emoji));
    recent = [emoji, ...recent.filter(e => e !== emoji)].slice(0, 36); // most recent first, like WhatsApp
    saveRecent(recent);
    renderBar();
    if (!picker.hidden && !search.value) renderRecentSection();
  }

  function renderBar() {
    bar.replaceChildren();
    recent.slice(0, QUICK).forEach((e, i) => {
      const b = document.createElement('button');
      b.type = 'button'; b.dataset.e = e; b.textContent = e; b.title = `${e} (key ${i + 1})`;
      const k = document.createElement('kbd'); k.textContent = i + 1; b.append(k);
      bar.append(b);
    });
    const more = document.createElement('button');
    more.type = 'button'; more.className = 'ep-more'; more.textContent = '😀'; more.title = 'All emoji';
    const plus = document.createElement('i'); plus.textContent = '+'; more.append(plus);
    bar.append(more);
  }
  // pointerdown: instant, and works as a second finger while steering
  bar.addEventListener('pointerdown', e => {
    const b = e.target.closest('button'); if (!b) return;
    e.preventDefault();
    if (b.classList.contains('ep-more')) togglePicker(); else use(b.dataset.e);
  });

  async function loadGroups() {
    if (groups) return groups;
    groups = await (await fetch('/api/emoji')).json();
    return groups;
  }

  function section(id, title, list) {
    const wrap = document.createElement('section'); wrap.id = 'ep-' + id;
    const h = document.createElement('h4'); h.textContent = title; wrap.append(h);
    const cells = document.createElement('div'); cells.className = 'ep-cells';
    for (const [e, name] of list) { const b = document.createElement('button'); b.type = 'button'; b.textContent = e; b.dataset.e = e; if (name) b.title = name; cells.append(b); }
    wrap.append(cells);
    return wrap;
  }
  function renderRecentSection() {
    const old = grid.querySelector('#ep-recent');
    const fresh = section('recent', 'Recent', recent.map(e => [e, '']));
    if (old) old.replaceWith(fresh); else grid.prepend(fresh);
  }
  async function renderAll() {
    const g = await loadGroups();
    grid.replaceChildren(...g.map(x => section(x.id, x.name, x.emojis)));
    renderRecentSection();
    tabs.replaceChildren(...[{ id: 'recent', icon: '🕘', name: 'Recent' }, ...g].map(x => {
      const b = document.createElement('button'); b.type = 'button'; b.textContent = x.icon; b.title = x.name; b.dataset.id = x.id; return b;
    }));
  }
  onTap(tabs, t => { const b = t.closest('button'); if (b) grid.querySelector('#ep-' + b.dataset.id)?.scrollIntoView({ block: 'start' }); });
  onTap(grid, t => { const b = t.closest('button'); if (b?.dataset.e) use(b.dataset.e); });
  // highlight the tab of the section being viewed
  grid.addEventListener('scroll', () => {
    const top = grid.scrollTop + 8;
    let current = 'recent';
    for (const sec of grid.querySelectorAll('section')) if (sec.offsetTop - grid.offsetTop <= top) current = sec.id.slice(3);
    for (const b of tabs.children) b.classList.toggle('on', b.dataset.id === current);
  }, { passive: true });

  search.addEventListener('input', async () => {
    const q = search.value.trim().toLowerCase();
    if (!q) return renderAll();
    const g = await loadGroups();
    const hits = g.flatMap(x => x.emojis).filter(([, name]) => name.includes(q)).slice(0, 160);
    grid.replaceChildren(section('results', hits.length ? `Results for “${search.value.trim()}”` : 'No emoji found', hits));
  });
  search.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Escape') togglePicker(false); });

  async function togglePicker(force) {
    const open = force ?? picker.hidden;
    picker.hidden = !open;
    bar.querySelector('.ep-more')?.classList.toggle('on', open);
    if (open) { search.value = ''; await renderAll(); grid.scrollTop = 0; }
  }
  onTap(picker.querySelector('.ep-close'), () => togglePicker(false));

  renderBar();
  return {
    quick: i => recent[i] && use(recent[i]),
    toggle: togglePicker,
  };
}
