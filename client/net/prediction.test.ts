import { describe, expect, it } from 'vitest';
import { Block } from '@cybershoot/shared/blocks';
import { VOXEL_SIZE_M } from '@cybershoot/shared/constants';
import { spawnBody, type PlayerBody } from '@cybershoot/shared/physics';
import { applyCommand, CommandButton, quantizeCommand, type InputCommand } from '@cybershoot/shared/playerCommand';
import { VoxelGrid } from '@cybershoot/shared/voxelGrid';
import { reconcile } from './prediction';

// Mundo de prueba: piso de 4 voxeles y una pared al este.
const world = new VoxelGrid(200, 16, 64);
world.fill(0, 0, 0, 200, 4, 64, Block.CONCRETE_DARK);
world.fill(150, 4, 0, 152, 16, 64, Block.CONCRETE_DARK);
const V = VOXEL_SIZE_M;

let seq = 0;
function command(input: Partial<InputCommand> = {}): InputCommand {
  return quantizeCommand({ seq: ++seq, forward: 1, strafe: 0, yaw: -Math.PI / 2, pitch: 0, buttons: 0, speedMult: 1, ...input });
}

/** Aplica los comandos sobre una copia (applyCommand modifica el cuerpo que recibe). */
function run(body: PlayerBody, commands: readonly InputCommand[]): PlayerBody {
  return commands.reduce((b, c) => applyCommand(b, c, world).body, { ...body });
}

describe('predicción y reconciliación', () => {
  it('si el servidor llegó al mismo lugar, la reconciliación no mueve nada', () => {
    const start = spawnBody(world, 20 * V, 6 * V, 32 * V);
    const commands = Array.from({ length: 40 }, (_, i) => command({ buttons: i === 10 ? CommandButton.jump : 0 }));
    const predicted = run(start, commands);
    // El servidor ya aplicó los primeros 25.
    const server = run(start, commands.slice(0, 25));
    const result = reconcile(server, commands[24]!.seq, commands, world);
    expect(result.pending.map((c) => c.seq)).toEqual(commands.slice(25).map((c) => c.seq));
    expect(result.body).toEqual(predicted);
  });

  it('si el servidor dice otra cosa, se rehace desde su cuerpo con los comandos pendientes', () => {
    const start = spawnBody(world, 20 * V, 6 * V, 32 * V);
    const commands = Array.from({ length: 30 }, () => command());
    // El servidor lo tiene 1 m más al sur (por ejemplo, descartó un teletransporte de prueba).
    const server = { ...run(start, commands.slice(0, 10)) };
    server.z += 1;
    const result = reconcile(server, commands[9]!.seq, commands, world);
    const expected = run(server, commands.slice(10));
    expect(result.body).toEqual(expected);
    expect(result.body.z).toBeCloseTo(run(start, commands).z + 1, 6);
  });

  it('con todo confirmado queda el cuerpo del servidor tal cual', () => {
    const start = spawnBody(world, 20 * V, 6 * V, 32 * V);
    const commands = Array.from({ length: 5 }, () => command());
    const server = run(start, commands);
    const result = reconcile(server, commands.at(-1)!.seq, commands, world);
    expect(result.pending).toEqual([]);
    expect(result.body).toEqual(server);
    expect(result.body).not.toBe(server);
  });
});
