import { createInitialState } from '../src/lib/game-initial.server';
import { randomUUID } from 'node:crypto';
import { applyGameAction, type Actor, type GameAction } from '../src/lib/game-engine';
import { type GameState } from '../src/lib/game-model';

export const host: Actor = { role: 'admin', username: 'admin' };
export function initial(count = 4): GameState {
  return createInitialState(randomUUID(), Array.from({ length: count }, (_, i) => ({ teamNumber: i + 1, teamCode: String.fromCharCode(65 + i).repeat(4), teamName: `Team ${i + 1}` })));
}
export function join(state: GameState, teamNumber: number, id = randomUUID()): { state: GameState; actor: Extract<Actor, { role: 'player' }> } {
  const next = applyGameAction(state, { type: 'join', teamNumber, deviceId: id, code: state.generatedTeams.find(t => t.teamNumber === teamNumber)!.teamCode }, { role: 'public' });
  return { state: next, actor: { role: 'player', id, teamNumber, gameId: next.gameId } };
}
export function started(count = 4) {
  let state = initial(count);
  const actors: Extract<Actor, { role: 'player' }>[] = [];
  for (let n = 1; n <= count; n++) { const result = join(state, n); state = result.state; actors.push(result.actor); }
  state = applyGameAction(state, { type: 'startGame' }, host);
  return { state, actors };
}
export function act(state: GameState, action: GameAction, actor: Actor = host, now?: number) { return applyGameAction(state, action, actor, now); }
