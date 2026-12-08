import type { RawData, WebSocket } from 'ws';
import { encodeMessage, parseClientMessage, type ServerMessage } from '@cybershoot/shared/protocol';

/** Atiende los mensajes de un cliente conectado. */
export function handleConnection(ws: WebSocket, log: (message: string) => void): void {
  const send = (message: ServerMessage): void => {
    if (ws.readyState === ws.OPEN) ws.send(encodeMessage(message));
  };

  ws.on('message', (data: RawData, isBinary: boolean) => {
    if (isBinary) return; // por ahora el protocolo es solo JSON de texto
    const message = parseClientMessage(rawDataToString(data));
    if (!message) return; // mensaje inválido: se ignora

    switch (message.t) {
      case 'ping':
        send({ t: 'pong', sentAt: message.sentAt, serverTime: Date.now() });
        break;
    }
  });

  // Sin este listener, un error de un cliente (p. ej. un mensaje demasiado grande)
  // tumbaría el proceso entero. ws cierra la conexión por su cuenta.
  ws.on('error', (error) => log(`[ws] error de un cliente: ${error.message}`));
}

function rawDataToString(data: RawData): string {
  if (Buffer.isBuffer(data)) return data.toString('utf8');
  if (Array.isArray(data)) return Buffer.concat(data).toString('utf8');
  return Buffer.from(data).toString('utf8');
}
