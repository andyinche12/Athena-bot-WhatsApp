// src/services/weather/forecast.js

const LAT = -11.15; // Huancayo
const LON = -75.99;
const TZ = 'America/Lima';

// Función interna para obtener datos de Open-Meteo
async function fetchWeatherData() {
  try {
    // Pedimos 2 días para tener "hoy" y "mañana"
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${LAT}&longitude=${LON}&hourly=temperature_2m,precipitation_probability,weather_code&timezone=${encodeURIComponent(TZ)}&forecast_days=2`;
    
    const res = await fetch(url, { signal: AbortSignal.timeout(10000) });
    if (!res.ok) throw new Error(`HTTP Error: ${res.status}`);
    
    const data = await res.json();
    const now = new Date();
    const todayStr = now.toISOString().split('T')[0];
    const tomorrowStr = new Date(now.getTime() + 86400000).toISOString().split('T')[0];
    
    const hours = data.hourly;
    const times = hours.time;
    
    const getDataForHour = (dateStr, targetHour) => {
      const timeStr = `${dateStr}T${String(targetHour).padStart(2, '0')}:00`;
      const index = times.indexOf(timeStr);
      if (index === -1) return null;
      return {
        temp: hours.temperature_2m[index],
        rainProb: hours.precipitation_probability[index],
        code: hours.weather_code[index]
      };
    };

    return { 
      today: {
        morning: getDataForHour(todayStr, 8),
        noon: getDataForHour(todayStr, 13),
        night: getDataForHour(todayStr, 20)
      },
      tomorrow: {
        morning: getDataForHour(tomorrowStr, 8),
        noon: getDataForHour(tomorrowStr, 13),
        night: getDataForHour(tomorrowStr, 20)
      }
    };
  } catch (error) {
    console.error('❌ Error en fetchWeatherData:', error.message);
    return null;
  }
}

// Recomendación rápida
function getRec(data) {
  if (!data) return '';
  const recs = [];
  if (data.rainProb > 40) recs.push('☔ Lleva paraguas.');
  if (data.temp >= 24) recs.push('☀️ Usa bloqueador.');
  if (data.temp <= 12) recs.push('🧥 Abrígate bien.');
  return recs.length > 0 ? `\n👉 _${recs.join(' ')}_` : '';
}

// --- FUNCIONES QUE USA TU REMINDERS.JS ---

export async function getWeather() {
  return await fetchWeatherData();
}

export function formatWeatherMorning(weather) {
  if (!weather?.today?.morning) return '';
  const m = weather.today.morning;
  return `🌅 *Mañana:* ${m.temp}°C | 💧 Lluvia: ${m.rainProb}%${getRec(m)}`;
}

export function formatWeatherMidday(weather) {
  if (!weather?.today?.noon) return '';
  const n = weather.today.noon;
  return `🌞 *Mediodía:* ${n.temp}°C | 💧 Lluvia: ${n.rainProb}%${getRec(n)}`;
}

export function formatWeatherEvening(weather) {
  if (!weather?.today?.night) return '';
  const e = weather.today.night;
  return `🌙 *Noche:* ${e.temp}°C | 💧 Lluvia: ${e.rainProb}%${getRec(e)}`;
}

export function formatWeatherTomorrow(weather) {
  if (!weather?.tomorrow?.morning) return '';
  const m = weather.tomorrow.morning;
  const n = weather.tomorrow.noon;
  return `🌤️ *Mañana:* ${m.temp}°C a ${n.temp}°C | 💧 Lluvia: ${m.rainProb}%${getRec(m)}`;
}

// --- PARA EL COMANDO !clima DE TU INDEX.JS ---
export function formatWeatherFull(weather) {
  if (!weather) return '❌ No hay datos del clima.';
  return `🌤️ *Pronóstico de Hoy*\n\n` +
         `${formatWeatherMorning(weather)}\n\n` +
         `${formatWeatherMidday(weather)}\n\n` +
         `${formatWeatherEvening(weather)}`;
}