import type { PlayerBody, VoxelSource } from '@cybershoot/shared/physics';
import { applyCommand, type InputCommand } from '@cybershoot/shared/playerCommand';

// Predicción y reconciliación del jugador propio (docs/red-y-salas.md): el cliente aplica cada
// comando enseguida, sin esperar al servidor. Cuando llega un snapshot con el cuerpo que calculó
// el servidor hasta el comando `ack`, se parte de ese cuerpo y se vuelven a aplicar los comandos
// que el servidor todavía no procesó. Como los dos usan la misma física, casi siempre se llega
// al mismo lugar; si no (el servidor descartó algo), el cuerpo queda corregido.

export interface Reconciled {
  body: PlayerBody;
  /** Comandos que el servidor todavía no confirmó. */
  pending: InputCommand[];
}

export function reconcile(serverBody: PlayerBody, ack: number, pending: readonly InputCommand[], world: VoxelSource): Reconciled {
  const stillPending = pending.filter((c) => c.seq > ack);
  let body: PlayerBody = { ...serverBody };
  for (const command of stillPending) body = applyCommand(body, command, world).body;
  return { body, pending: stillPending };
}
