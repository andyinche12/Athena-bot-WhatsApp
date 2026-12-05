import makeWASocket, {
  DisconnectReason,
  fetchLatestBaileysVersion,
  Browsers,
  delay,
  initAuthCreds,
  BufferJSON,
  proto
} from '@whiskeysockets/baileys';
import pino from 'pino';
import { createClient } from '@supabase/supabase-js';
import { config } from '../../config/env.js';

// Conectamos con Supabase usando tus variables de entorno
const supabase = createClient(config.supabaseUrl, config.supabaseAnonKey);

// Sistema de guardado de sesión para que no se borre cuando Render reinicie
async function useSupabaseAuthState() {
  const writeData = async (data, id) => {
    try {
      await supabase.from('baileys_auth').upsert({ id, data: JSON.stringify(data, BufferJSON.replacer) });
    } catch (error) {
      console.error('Error writing auth data:', error);
    }
  };

  const readData = async (id) => {
    try {
      const { data, error } = await supabase.from('baileys_auth').select('data').eq('id', id).single();
      if (data && data.data) {
        return JSON.parse(data.data, BufferJSON.reviver);
      }
    } catch (error) {}
    return null;
  };

  const removeData = async (id) => {
    try {
      await supabase.from('baileys_auth').delete().eq('id', id);
    } catch (error) {}
  };

  const creds = (await readData('creds')) || initAuthCreds();

  return {
    state: {
      creds,
      keys: {
        get: async (type, ids) => {
          const data = {};
          await Promise.all(
            ids.map(async (id) => {
              let value = await readData(`${type}-${id}`);
              if (type === 'app-state-sync-key' && value) {
                value = proto.Message.AppStateSyncKeyData.fromObject(value);
              }
              data[id] = value;
            })
          );
          return data;
        },
        set: async (data) => {
          const tasks = [];
          for (const category in data) {
            for (const id in data[category]) {
              const value = data[category][id];
              const key = `${category}-${id}`;
              tasks.push(value ? writeData(value, key) : removeData(key));
            }
          }
          await Promise.all(tasks);
        },
      },
    },
    saveCreds: () => writeData(creds, 'creds'),
  };
}

let sock = null;

export async function startWhatsApp(onMessage) {
  console.log('🚀 Iniciando conexión con WhatsApp...');

  const { state, saveCreds } = await useSupabaseAuthState();
  const { version, isLatest } = await fetchLatestBaileysVersion();
  console.log(`📡 Usando Baileys v${version.join('.')}, isLatest: ${isLatest}`);

  sock = makeWASocket({
    version,
    logger: pino({ level: 'silent' }),
    printQRInTerminal: true, // Esto hará que el QR salga en los logs de Render
    auth: state,
    browser: Browsers.macOS('Desktop'), // ESTO ARREGLA EL ERROR 405 DE WHATSAPP
  });

  sock.ev.on('creds.update', saveCreds);

  sock.ev.on('connection.update', (update) => {
    const { connection, lastDisconnect } = update;

    if (connection === 'open') {
      console.log('✅ ¡Conectado a WhatsApp exitosamente!');
    }

    if (connection === 'close') {
      const statusCode = lastDisconnect?.error?.output?.statusCode;
      const shouldReconnect = statusCode !== DisconnectReason.loggedOut;

      console.log(`🔌 Conexión cerrada. Código: ${statusCode}. Reconectar: ${shouldReconnect}`);

      if (shouldReconnect) {
        setTimeout(() => startWhatsApp(onMessage), 5000);
      }
    }
  });

  sock.ev.on('messages.upsert', async (m) => {
    if (m.type === 'notify') {
      for (const msg of m.messages) {
        if (!msg.key.fromMe) {
          await onMessage(sock, msg);
        }
      }
    }
  });

  return sock;
}

export function getSocket() {
  return sock;
}

export async function sendText(jid, text) {
  if (!sock) return;
  try {
    await sock.sendMessage(jid, { text });
  } catch (e) {
    console.error('Error enviando texto:', e);
  }
}

export async function sendAudio(jid, buffer) {
  if (!sock) return;
  try {
    await sock.sendMessage(jid, { audio: buffer, mimetype: 'audio/mp4' });
  } catch (e) {
    console.error('Error enviando audio:', e);
  }
}