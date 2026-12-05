// src/services/weather/forecast.js

const LAT = -11.15; // Huancayo
const LON = -75.99;
const TZ = 'America/Lima';

// Variables para la caché
let cacheData = null;
let cacheTime = 0;
const CACHE_TTL = 15 * 60 * 1000; // 15 minutos

// 1. API Principal (Open-Meteo)
async function fetchOpenMeteo() {
  try {
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${LAT}&longitude=${LON}&hourly=temperature_2m,precipitation_probability,weather_code&timezone=${encodeURIComponent(TZ)}&forecast_days=2`;
    const res = await fetch(url, { 
      headers: { 'User-Agent': 'AthenaBot/1.0' },
      signal: AbortSignal.timeout(8000) 
    });
    if (!res.ok) throw new Error(`HTTP Error: ${res.status}`);
    
    const data = await res.json();
    const now = new Date();
    const todayStr = now.toISOString().split('T')[0];
    const tomorrowStr = new Date(now.getTime() + 86400000).toISOString().split('T')[0];
    
    const getDataForHour = (dateStr, targetHour) => {
      const timeStr = `${dateStr}T${String(targetHour).padStart(2, '0')}:00`;
      const index = data.hourly.time.indexOf(timeStr);
      if (index === -1) return { temp: 15, rainProb: 0 };
      return {
        temp: data.hourly.temperature_2m[index],
        rainProb: data.hourly.precipitation_probability[index]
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
    console.log('⚠️ Open-Meteo falló:', error.message);
    return null;
  }
}

// 2. API de Respaldo (wttr.in)
async function fetchWttrIn() {
  try {
    console.log('🔄 Usando API de respaldo (wttr.in)...');
    const res = await fetch(`https://wttr.in/${LAT},${LON}?format=j1`, {
      headers: { 'User-Agent': 'curl/7.64.1' } // wttr.in prefiere este user-agent
    });
    if (!res.ok) throw new Error(`wttr.in HTTP Error: ${res.status}`);
    
    const data = await res.json();
    
    const parseDay = (dayData) => {
      const getHour = (timeStr) => {
        const h = dayData.hourly.find(x => x.time === timeStr);
        return {
          temp: h ? parseInt(h.tempC, 10) : 15,
          rainProb: h ? parseInt(h.chanceofrain, 10) : 0
        };
      };
      return {
        morning: getHour('900'),
        noon: getHour('1200'),
        night: getHour('2100')
      };
    };

    return {
      today: parseDay(data.weather[0]),
      tomorrow: parseDay(data.weather[1] || data.weather[0])
    };
  } catch (error) {
    console.error('❌ Fallback wttr.in también falló:', error.message);
    return null;
  }
}

// Función principal con caché
export async function getWeather() {
  const now = Date.now();
  
  if (cacheData && (now - cacheTime < CACHE_TTL)) {
    console.log('🌤️ Usando datos del clima en caché (rápido y sin errores)');
    return cacheData;
  }

  let data = await fetchOpenMeteo();
  
  if (!data) {
    console.log('🔄 Open-Meteo falló (error 429). Pasando a wttr.in...');
    data = await fetchWttrIn();
  }
  
  if (data) {
    cacheData = data;
    cacheTime = now;
  }

  return data;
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

// --- FUNCIONES DE FORMATO ---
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

export function formatWeatherFull(weather) {
  if (!weather) return '❌ No hay datos del clima.';
  return `🌤️ *Pronóstico de Hoy*\n\n` +
         `${formatWeatherMorning(weather)}\n\n` +
         `${formatWeatherMidday(weather)}\n\n` +
         `${formatWeatherEvening(weather)}`;
}