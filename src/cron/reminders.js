import cron from 'node-cron';
import http from 'http';
import fs from 'fs';
import path from 'path';
import { config } from '../config/env.js';
import { sendText } from '../services/whatsapp/client.js';
import {
  getToday,
  getTomorrow,
  getClassesForDay,
} from '../syllabus/schedule.js';
import {
  getCurrentWeek,
  getTopicForWeek,
  getNextWeekTopics,
} from '../syllabus/topics.js';
import {
  createStudyConfirmation,
  getPendingTasks,
  getRecentMessages,
  getFlashcards,
  getStudyStats,
} from '../memory/store.js';
import {
  getWeather,
  formatWeatherMorning,
  formatWeatherMidday,
  formatWeatherEvening,
  formatWeatherTomorrow,
} from '../services/weather/forecast.js';

const DAYS_ES = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

/**
 * Envía un mensaje a todos los owners (número + LID, sin duplicados).
 */
async function broadcast(text) {
  const targets = config.ownerLids.length > 0 ? config.ownerLids : config.owners;

  for (const owner of targets) {
    try {
      await sendText(owner, text);
      console.log(`📤 Recordatorio enviado a ${owner}`);
    } catch (err) {
      console.error(`❌ Error enviando a ${owner}:`, err.message);
    }
  }
}

function todayISO() {
  const d = new Date();
  return d.toISOString().slice(0, 10);
}

function tomorrowISO() {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  return d.toISOString().slice(0, 10);
}

/**
 * Fusiona bloques consecutivos del mismo curso (por el refrigerio).
 */
function mergeAdjacentClasses(classes) {
  const out = [];
  for (const c of classes) {
    const last = out[out.length - 1];
    if (last && last.courseKey === c.courseKey) {
      const hasBreak = last.end !== c.start;
      last.end = c.end;
      last.blocks = (last.blocks || 0) + c.blocks;
      if (hasBreak) last.hasBreak = true;
    } else {
      out.push({ ...c, hasBreak: false });
    }
  }
  return out;
}

/* ============================================================
 *  06:00 — Clima mañana + clases del día (Modificado a las 6 AM)
 * ============================================================ */
async function reminderToday() {
  console.log('\n☀️ [CRON] Recordatorio de hoy (06:00)');

  const today = new Date();
  const dayName = DAYS_ES[today.getDay()];
  const classes = getToday();

  const weather = await getWeather();
  const weatherMorning = formatWeatherMorning(weather);

  const lines = [`☀️ *Buenos días, mi amor*\n`];

  if (weatherMorning) {
    lines.push(weatherMorning);
    lines.push('');
  }

  if (classes.length === 0) {
    lines.push(`Hoy ${dayName} no tienes clases. ¡Descansa!`);
  } else {
    const merged = mergeAdjacentClasses(classes);
    lines.push(`📚 *Tus clases de hoy:*\n`);

    const week = getCurrentWeek();
    for (const c of merged) {
      const timeRange = c.hasBreak
        ? `${c.start} - ${c.end} (con refrigerio)`
        : `${c.start} - ${c.end}`;
      lines.push(`⏰ ${timeRange}`);
      lines.push(`📖 ${c.course.name}`);
      lines.push(`👨‍🏫 ${c.course.teacher}`);

      const topic = getTopicForWeek(c.courseKey, week);
      if (topic) {
        lines.push(`📌 SEM-${String(week).padStart(2, '0')}: ${topic.topic}`);
      }
      lines.push('');
    }

    lines.push('¡Mucho éxito hoy, corazón! 💪');
  }

  await broadcast(lines.join('\n'));
}

/* ============================================================
 *  12:00 — Clima mediodía + tarde
 * ============================================================ */
async function middayWeather() {
  console.log('\n🌤️ [CRON] Clima mediodía (12:00)');

  const weather = await getWeather();
  const weatherMidday = formatWeatherMidday(weather);

  if (!weatherMidday) {
    console.log('   Sin datos de clima, saltando');
    return;
  }

  const lines = [
    `🌤️ *Clima de mediodía*`,
    '',
    weatherMidday,
    '',
    'Cuídate del sol si sales, mi amor 😎',
  ];

  await broadcast(lines.join('\n'));
}

/* ============================================================
 *  19:00 — Clima noche + mañana + clases mañana + pregunta
 * ============================================================ */
async function reminderTomorrow() {
  console.log('\n🌙 [CRON] Recordatorio de mañana (19:00)');

  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  const dayName = DAYS_ES[tomorrow.getDay()];
  const classes = getTomorrow();

  const weather = await getWeather();
  const weatherEvening = formatWeatherEvening(weather);

  const lines = [`🌙 *Recordatorio para mañana* (${dayName})\n`];

  if (weatherEvening) {
    lines.push(weatherEvening);
    lines.push('');
  }

  if (classes.length === 0) {
    lines.push(`Mañana no tienes clases. Descansa 😴`);
    await broadcast(lines.join('\n'));
    return;
  }

  const merged = mergeAdjacentClasses(classes);
  lines.push(`📚 *Tus clases de mañana:*\n`);

  const week = getCurrentWeek() + 1;
  const toConfirm = [];

  for (const c of merged) {
    const timeRange = c.hasBreak
      ? `${c.start} - ${c.end} (con refrigerio)`
      : `${c.start} - ${c.end}`;
    lines.push(`⏰ ${timeRange}`);
    lines.push(`📖 ${c.course.name}`);

    const topic = getTopicForWeek(c.courseKey, week);
    if (topic) {
      lines.push(`📌 SEM-${String(week).padStart(2, '0')}: ${topic.topic}`);
      toConfirm.push({ courseKey: c.courseKey, courseName: c.course.name });
    }

    lines.push('');
  }

  lines.push('¿Ya repasaste algo para mañana, mi amor?');
  lines.push('✅ *sí estudié*');
  lines.push('❌ *no estudié*');

  const targets = config.ownerLids.length > 0 ? config.ownerLids : config.owners;
  for (const owner of targets) {
    for (const tc of toConfirm) {
      try {
        await createStudyConfirmation(owner, tc.courseKey, tomorrowISO());
      } catch (err) {
        console.error('Error guardando confirmación:', err.message);
      }
    }
  }

  await broadcast(lines.join('\n'));
}

/* ============================================================
 *  20:30 — Repaso nocturno
 * ============================================================ */
async function eveningReview() {
  console.log('\n🌜 [CRON] Repaso nocturno (20:30)');

  const today = new Date();
  const weather = await getWeather();
  const weatherTomorrow = formatWeatherTomorrow(weather);
  const classesTomorrow = getTomorrow();
  const week = getCurrentWeek() + 1;

  const lines = [`🌜 *Repaso del día*\n`];

  try {
    const lastMessages = await getRecentMessages(config.owners[0], 30);
    const userMessages = lastMessages
      .filter((m) => m.role === 'user')
      .map((m) => m.content)
      .slice(-15);

    if (userMessages.length > 0) {
      lines.push(`📝 *Hoy hablamos de:*`);
      for (const msg of userMessages.slice(-5)) {
        const clean = msg.replace(/\s+/g, ' ').trim();
        const short = clean.length > 100 ? clean.slice(0, 100) + '...' : clean;
        lines.push(`• ${short}`);
      }
      lines.push('');
    }
  } catch (err) {
    console.error('Error obteniendo resumen:', err.message);
  }

  try {
    const pendingTasks = await getPendingTasks(config.owners[0]);
    if (pendingTasks.length > 0) {
      lines.push(`📋 *Tienes ${pendingTasks.length} tarea(s) pendiente(s):*`);
      for (const task of pendingTasks.slice(0, 5)) {
        const due = task.due_date ? ` (vence: ${task.due_date})` : '';
        lines.push(`• ${task.title}${due}`);
      }
      lines.push('');
    }
  } catch (err) {
    console.error('Error obteniendo tareas:', err.message);
  }

  if (weatherTomorrow) {
    lines.push(weatherTomorrow);
    lines.push('');
  }

  if (classesTomorrow.length > 0) {
    const merged = mergeAdjacentClasses(classesTomorrow);
    lines.push(`📚 *Mañana (${DAYS_ES[(today.getDay() + 1) % 7]}):*`);
    for (const c of merged) {
      const topic = getTopicForWeek(c.courseKey, week);
      lines.push(`⏰ ${c.start} ${c.course.short}`);
      if (topic) {
        lines.push(`📌 ${topic.topic}`);
      }
    }
    lines.push('');
  } else {
    lines.push(`📚 Mañana no tienes clases.`);
    lines.push('');
  }

  lines.push('Que descanses, mi amor 😴');

  await broadcast(lines.join('\n'));
}

/* ============================================================
 *  Domingo 20:00 — Preparando el lunes
 * ============================================================ */
export async function sendSundayPrep() {
  console.log('\n🌙 [CRON] Preparando el lunes (domingo 20:00)');

  const now = new Date();
  const tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  const lunesIdx = tomorrow.getDay();
  const lunesName = DAYS_ES[lunesIdx];

  const lunesClasses = getClassesForDay(lunesIdx);
  const nextWeek = getCurrentWeek() + 1;

  let weatherBlock = '';
  try {
    const weather = await getWeather();
    if (weather?.tomorrow) {
      const m = weather.tomorrow;
      const lines = [
        '🌤️ *Clima mañana*',
        `Mañana: ${m.morning.temp}°C · Tarde: ${m.noon.temp}°C`,
      ];
      if (m.morning.rainProb >= 40) {
        lines.push(`☔ Probabilidad de lluvia: ${m.morning.rainProb}% — lleva paraguas`);
      }
      weatherBlock = lines.join('\n');
    }
  } catch (err) {
    console.error('Error clima en sendSundayPrep:', err.message);
  }

  let classesBlock = '';
  if (lunesClasses.length === 0) {
    classesBlock = `📚 Mañana ${lunesName} no tienes clases. ¡Descansa! 🎉`;
  } else {
    const merged = mergeAdjacentClasses(lunesClasses);
    const lines = [
      `📚 *Tus clases del ${lunesName}* (SEM-${String(nextWeek).padStart(2, '0')})`,
      '',
    ];

    for (const c of merged) {
      const timeRange = c.hasBreak
        ? `${c.start} - ${c.end} (con refrigerio)`
        : `${c.start} - ${c.end}`;
      lines.push(`⏰ ${timeRange}`);
      lines.push(`📖 ${c.course.name}`);
      lines.push(`👨‍🏫 ${c.course.teacher}`);

      const topic = getTopicForWeek(c.courseKey, nextWeek);
      if (topic) lines.push(`📌 ${topic.topic}`);
      lines.push('');
    }
    classesBlock = lines.join('\n').trim();
  }

  const previewLines = [];
  for (let i = 2; i <= 6; i++) {
    const dayIdx = (lunesIdx + (i - 1)) % 7;
    const classes = getClassesForDay(dayIdx);
    if (classes.length > 0) {
      const unique = [...new Set(classes.map((c) => c.course.short))];
      const dayShort = DAYS_ES[dayIdx].slice(0, 3);
      previewLines.push(
        `• ${dayShort.charAt(0).toUpperCase() + dayShort.slice(1)}: ${unique.join(' + ')}`
      );
    }
  }

  let taskLine = '';
  try {
    const tasks = await getPendingTasks(config.owners[0]);
    if (tasks.length > 0) {
      const word = tasks.length === 1 ? 'tarea pendiente' : 'tareas pendientes';
      taskLine = `📝 Tienes *${tasks.length}* ${word} — usa !pendientes`;
    }
  } catch (err) {
    console.error('Error tareas en sendSundayPrep:', err.message);
  }

  const parts = ['🌙 *Preparando el lunes*'];
  if (weatherBlock) parts.push('', weatherBlock);
  if (classesBlock) parts.push('', classesBlock);
  if (previewLines.length > 0) {
    parts.push('', `📅 *Semana ${nextWeek} — resto de días*`, ...previewLines);
  }
  if (taskLine) parts.push('', taskLine);
  parts.push('', 'Que descanses, mi amor 😴');

  await broadcast(parts.join('\n'));
}

/* ============================================================
 *  🧹 LIMPIADOR AUTOMÁTICO DE CARPETA TMP (Cada hora)
 * ============================================================ */
function cleanTmpFolder() {
  console.log('🧹 [CRON] Limpiando archivos temporales viejos...');
  const tmpDir = path.join(process.cwd(), 'data', 'tmp');
  
  if (!fs.existsSync(tmpDir)) return;

  const now = Date.now();
  const ONE_HOUR = 60 * 60 * 1000; // 1 hora en milisegundos

  fs.readdir(tmpDir, (err, files) => {
    if (err) return console.error('Error leyendo carpeta tmp:', err);
    
    let deletedCount = 0;
    files.forEach(file => {
      const filePath = path.join(tmpDir, file);
      fs.stat(filePath, (err, stats) => {
        if (err) return;
        // Si el archivo tiene más de 1 hora, lo borramos
        if (now - stats.mtimeMs > ONE_HOUR) {
          fs.unlink(filePath, (err) => {
            if (!err) deletedCount++;
          });
        }
      });
    });
    if (deletedCount > 0) console.log(`   🗑️ Se eliminaron ${deletedCount} archivos temporales.`);
  });
}


/* ============================================================
 *  Self-ping anti-dormir Render
 * ============================================================ */
function startSelfPing() {
  const PORT = process.env.PORT || 3000;
  const ping = () => {
    const req = http.get(
      { host: 'localhost', port: PORT, path: '/health', timeout: 5000 },
      (res) => {
        res.resume();
      }
    );
    req.on('error', () => {});
    req.on('timeout', () => req.destroy());
  };

  setInterval(ping, 10 * 60 * 1000);
  console.log('🔄 Self-ping activo cada 10 min');
}

/* ============================================================
 *  Arranque de todos los cron jobs
 * ============================================================ */
export function startCronJobs() {
  // 👇 Cambiado a las 06:00 AM
  cron.schedule('0 6 * * *', reminderToday, { timezone: 'America/Lima' });
  cron.schedule('0 12 * * *', middayWeather, { timezone: 'America/Lima' });
  cron.schedule('0 19 * * *', reminderTomorrow, { timezone: 'America/Lima' });
  cron.schedule('30 20 * * *', eveningReview, { timezone: 'America/Lima' });
  cron.schedule('0 20 * * 0', sendSundayPrep, { timezone: 'America/Lima' });
  
  // 👇 Limpiador automático cada hora (minuto 0)
  cron.schedule('0 * * * *', cleanTmpFolder, { timezone: 'America/Lima' });

  console.log('⏰ Cron jobs activos:');
  console.log('   • 06:00 diario → clima mañana + clases del día (Actualizado)');
  console.log('   • 12:00 diario → clima mediodía + tarde');
  console.log('   • 19:00 diario → clima noche + mañana + clases mañana');
  console.log('   • 20:30 diario → repaso nocturno');
  console.log('   • Domingo 20:00 → 🌙 Preparando el lunes');
  console.log('   • Cada hora → 🧹 Limpieza de archivos temporales');

  startSelfPing();
}

export {
  reminderToday,
  reminderTomorrow,
  eveningReview,
  middayWeather,
  sendSundayPrep,
};