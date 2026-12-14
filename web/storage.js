// The Pages build changes this flag. The desktop version still uses the local game server.
export const hosted = false;
const rosterKey = 'steel-duel.characters';

export async function listCharacters() {
  if (hosted) return JSON.parse(localStorage.getItem(rosterKey) ?? '[]');
  const response = await fetch('/api/characters', { cache: 'no-store' });
  if (!response.ok) throw new Error('Could not load the character roster.');
  return response.json();
}

export async function saveCharacter(character) {
  if (hosted) {
    const roster = await listCharacters();
    const index = roster.findIndex(row => row.id === character.id);
    if (index === -1) roster.push(character);
    else roster[index] = character;
    localStorage.setItem(rosterKey, JSON.stringify(roster));
    return;
  }
  const response = await fetch('/api/characters', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(character),
  });
  if (!response.ok) throw new Error('Could not save character. ' + await response.text());
}

export async function deleteCharacter(id) {
  if (hosted) {
    const roster = await listCharacters();
    localStorage.setItem(rosterKey, JSON.stringify(roster.filter(character => character.id !== id)));
    return;
  }
  const response = await fetch(`/api/characters/${encodeURIComponent(id)}`, { method: 'DELETE' });
  if (!response.ok) throw new Error('Could not delete character.');
}

export async function saveReplay(replay) {
  if (hosted) {
    localStorage.setItem('steel-duel.lastReplay', JSON.stringify(replay));
    return { saved: 'This browser · latest series', grown: [] };
  }
  const response = await fetch('/api/replay', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(replay),
  });
  if (!response.ok) throw new Error('Replay was not saved');
  return response.json();
}
