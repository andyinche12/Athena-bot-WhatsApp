import makeWASocket, {
  DisconnectReason,
  useMultiFileAuthState,
  fetchLatestBaileysVersion,
  Browsers,
  delay,
} from '@whiskeysockets/baileys';
import pino from 'pino';
import QRCode from 'qrcode-terminal';
import { supabase } from '../../config/supabase.js';

// --- ¡CONFIGURA AQUÍ TU NÚMERO DE WHATSAPP! ---
// Escribe tu número con el código de país, sin el signo +.
// Ejemplo para Perú: '51914443022'
const PHONE_NUMBER = '51914443022'; 
// ---------------------------------------------

let sock = null;

async function useSupabaseAuthState() {
  try {
    const { data: rows, error } = await supabase
      .from('baileys_auth')
      .select('*')
      .limit(1);

    if (error) throw error;
    if (rows && rows.length > 0) {
      return { state: rows[0].data, saveCreds: async () => {} };
    }
  } catch (e) {
    console.log('⚠️ No se pudo cargar la sesión de Supabase, creando una nueva...');
  }
  return { state: null, saveCreds: async () => {} };
}

export async function startWhatsApp(onMessage) {
  console.log('🚀 Iniciando conexión con WhatsApp...');

  const { state, saveCreds } = await useSupabaseAuthState();
  const { version, isLatest } = await fetchLatestBaileysVersion();
  console.log(`📡 Usando Baileys v${version.join('.')}, isLatest: ${isLatest}`);

  sock = makeWASocket({
    version,
    logger: pino({ level: 'silent' }),
    printQRInTerminal: false,
    auth: state,
    // Esta es la configuración clave para evitar el error 405
    browser: Browsers.macOS('Desktop'), 
  });

  sock.ev.on('creds.update', saveCreds);

  sock.ev.on('connection.update', async (update) => {
    const { connection, lastDisconnect, qr } = update;

    // Genera el código QR si es necesario
    if (qr) {
      console.log('📱 Escanea este código QR desde tu WhatsApp:');
      QRCode.generate(qr, { small: true });
    }

    if (connection === 'open') {
      console.log('✅ ¡Conectado a WhatsApp exitosamente!');
    }

    if (connection === 'close') {
      const statusCode = lastDisconnect?.error?.output?.statusCode;
      const shouldReconnect = statusCode !== DisconnectReason.loggedOut;

      console.log(`🔌 Conexión cerrada. Código: ${statusCode}. Reconectar: ${shouldReconnect}`);

      if (shouldReconnect) {
        // Si el código es 405, intentamos generar un código de vinculación
        if (statusCode === 405) {
          console.log('💡 Solicitando código de vinculación por número de teléfono...');
          try {
            const code = await sock.requestPairingCode(PHONE_NUMBER);
            console.log(`🔑 Tu código de vinculación es: ${code}`);
            console.log('👉 Ve a WhatsApp > Dispositivos vinculados > Vincular con número de teléfono e ingrésalo.');
          } catch (error) {
            console.error('❌ Error al solicitar el código de vinculación:', error);
          }
        }
        // Reintenta la conexión después de un breve delay
        await delay(5000);
        startWhatsApp(onMessage);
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
}import makeWASocket, {
  DisconnectReason,
  useMultiFileAuthState,
  fetchLatestBaileysVersion,
  Browsers,
  delay,
} from '@whiskeysockets/baileys';
import pino from 'pino';
import QRCode from 'qrcode-terminal';
import { supabase } from '../../config/supabase.js';

// --- ¡CONFIGURA AQUÍ TU NÚMERO DE WHATSAPP! ---
// Escribe tu número con el código de país, sin el signo +.
// Ejemplo para Perú: '51914443022'
const PHONE_NUMBER = '51914443022'; 
// ---------------------------------------------

let sock = null;

async function useSupabaseAuthState() {
  try {
    const { data: rows, error } = await supabase
      .from('baileys_auth')
      .select('*')
      .limit(1);

    if (error) throw error;
    if (rows && rows.length > 0) {
      return { state: rows[0].data, saveCreds: async () => {} };
    }
  } catch (e) {
    console.log('⚠️ No se pudo cargar la sesión de Supabase, creando una nueva...');
  }
  return { state: null, saveCreds: async () => {} };
}

export async function startWhatsApp(onMessage) {
  console.log('🚀 Iniciando conexión con WhatsApp...');

  const { state, saveCreds } = await useSupabaseAuthState();
  const { version, isLatest } = await fetchLatestBaileysVersion();
  console.log(`📡 Usando Baileys v${version.join('.')}, isLatest: ${isLatest}`);

  sock = makeWASocket({
    version,
    logger: pino({ level: 'silent' }),
    printQRInTerminal: false,
    auth: state,
    // Esta es la configuración clave para evitar el error 405
    browser: Browsers.macOS('Desktop'), 
  });

  sock.ev.on('creds.update', saveCreds);

  sock.ev.on('connection.update', async (update) => {
    const { connection, lastDisconnect, qr } = update;

    // Genera el código QR si es necesario
    if (qr) {
      console.log('📱 Escanea este código QR desde tu WhatsApp:');
      QRCode.generate(qr, { small: true });
    }

    if (connection === 'open') {
      console.log('✅ ¡Conectado a WhatsApp exitosamente!');
    }

    if (connection === 'close') {
      const statusCode = lastDisconnect?.error?.output?.statusCode;
      const shouldReconnect = statusCode !== DisconnectReason.loggedOut;

      console.log(`🔌 Conexión cerrada. Código: ${statusCode}. Reconectar: ${shouldReconnect}`);

      if (shouldReconnect) {
        // Si el código es 405, intentamos generar un código de vinculación
        if (statusCode === 405) {
          console.log('💡 Solicitando código de vinculación por número de teléfono...');
          try {
            const code = await sock.requestPairingCode(PHONE_NUMBER);
            console.log(`🔑 Tu código de vinculación es: ${code}`);
            console.log('👉 Ve a WhatsApp > Dispositivos vinculados > Vincular con número de teléfono e ingrésalo.');
          } catch (error) {
            console.error('❌ Error al solicitar el código de vinculación:', error);
          }
        }
        // Reintenta la conexión después de un breve delay
        await delay(5000);
        startWhatsApp(onMessage);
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