import makeWASocket, {
  DisconnectReason,
  fetchLatestWaWebVersion,
  Browsers,
  delay,
  initAuthCreds,
  BufferJSON,
  proto
} from '@whiskeysockets/baileys';
import pino from 'pino';
import qrcode from 'qrcode-terminal';
import { createClient } from '@supabase/supabase-js';
import { config } from '../../config/env.js';

const supabase = createClient(config.supabaseUrl, config.supabaseAnonKey);

// Tu número de WhatsApp para recibir el código de vinculación (sin el '+')
const PHONE_NUMBER = '51914443022'; 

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

  // ✅ FIX: Obtener la versión más reciente de WhatsApp Web directamente
  let version;
  try {
    const result = await fetchLatestWaWebVersion();
    if (result.isLatest) {
      version = result.version;
      console.log(`📡 Usando versión de WhatsApp Web (live) v${version.join('.')}`);
    } else {
      // Respaldo manual con una versión reciente conocida
      version = [2, 3000, 1056109635]; 
      console.log(`📡 Usando versión de respaldo v${version.join('.')}`);
    }
  } catch (error) {
    console.log('⚠️ No se pudo obtener la versión, usando respaldo manual.');
    version = [2, 3000, 1056109635];
  }
  
  const { state, saveCreds } = await useSupabaseAuthState();

  sock = makeWASocket({
    version,
    logger: pino({ level: 'silent' }),
    printQRInTerminal: false,
    auth: state,
    // ✅ FIX CLAVE: Forzar plataforma MACOS para evitar el rechazo de WhatsApp
    browser: Browsers.macOS('Chrome'), 
  });

  sock.ev.on('creds.update', saveCreds);

  sock.ev.on('connection.update', async (update) => {
    const { connection, lastDisconnect, qr } = update;

    if (qr) {
      console.log('\n📱 QR RECIBIDO. Si prefieres usar código de vinculación...');
      qrcode.generate(qr, { small: true }); 

      if (!sock.authState.creds.registered) {
        setTimeout(async () => {
          try {
            const code = await sock.requestPairingCode(PHONE_NUMBER);
            console.log(`\n🔑 CÓDIGO DE VINCULACIÓN: ${code}`);
            console.log(`👉 Abre WhatsApp > Dispositivos vinculados > Vincular con número de teléfono e ingresa: ${code}\n`);
          } catch (error) {
            console.error('❌ Error solicitando código de vinculación:', error.message);
          }
        }, 3000);
      }
    }

    if (connection === 'open') {
      console.log('✅ ¡Conectado a WhatsApp exitosamente!');
    }

    if (connection === 'close') {
      const statusCode = lastDisconnect?.error?.output?.statusCode;

      // ✅ FIX: Detener el bucle si es error 405
      if (statusCode === 405) {
        console.error('❌ Error 405: WhatsApp rechazó la conexión. Se detiene el bucle.');
        return;
      }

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
        if (!msg.key.fromHome) {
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