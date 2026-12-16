import dgram from 'dgram';

/**
 * Sends a standard Wake-on-LAN magic packet (6x 0xFF followed by 16x MAC address).
 */
export function sendWakeOnLan(macAddress: string, broadcastAddr = '255.255.255.255', port = 9): Promise<void> {
  const cleanHex = macAddress.replace(/[^0-9a-fA-F]/g, '');
  if (cleanHex.length !== 12) {
    return Promise.reject(new Error(`无效的 MAC 地址：${macAddress}`));
  }
  const macBytes = Buffer.from(cleanHex, 'hex');
  const packet = Buffer.alloc(6 + 16 * 6);
  packet.fill(0xff, 0, 6);
  for (let i = 0; i < 16; i++) {
    macBytes.copy(packet, 6 + i * 6);
  }

  return new Promise((resolve, reject) => {
    const socket = dgram.createSocket('udp4');
    socket.once('error', (err) => {
      try {
        socket.close();
      } catch {
        // ignore
      }
      reject(err);
    });
    socket.bind(0, () => {
      try {
        socket.setBroadcast(true);
        socket.send(packet, 0, packet.length, port, broadcastAddr || '255.255.255.255', (err) => {
          socket.close();
          if (err) reject(err);
          else resolve();
        });
      } catch (err) {
        socket.close();
        reject(err);
      }
    });
  });
}
