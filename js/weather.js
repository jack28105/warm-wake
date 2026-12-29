// Real-time winter weather via free no-key Open-Meteo API + smart dressing tips

export const PRESET_CITIES = [
  { id: 'auto', name: '自动定位（推荐）', lat: 39.9042, lon: 116.4074 },
  { id: 'beijing', name: '北京', lat: 39.9042, lon: 116.4074 },
  { id: 'shanghai', name: '上海', lat: 31.2304, lon: 121.4737 },
  { id: 'hangzhou', name: '杭州', lat: 30.2741, lon: 120.1551 },
  { id: 'shenzhen', name: '深圳', lat: 22.5431, lon: 114.0579 },
  { id: 'guangzhou', name: '广州', lat: 23.1291, lon: 113.2644 },
  { id: 'chengdu', name: '成都', lat: 30.5728, lon: 104.0668 },
  { id: 'wuhan', name: '武汉', lat: 30.5928, lon: 114.3055 },
  { id: 'nanjing', name: '南京', lat: 32.0603, lon: 118.7969 },
  { id: 'xian', name: '西安', lat: 34.3416, lon: 108.9398 },
  { id: 'harbin', name: '哈尔滨', lat: 45.8038, lon: 126.5349 }
];

const WEATHER_CACHE_KEY = 'warmwake_weather_cache_v1';

function interpretWMO(code) {
  if (code === 0) return { icon: '☀️', desc: '晴朗冬阳' };
  if (code === 1 || code === 2) return { icon: '⛅', desc: '晴间多云' };
  if (code === 3) return { icon: '☁️', desc: '阴天微冷' };
  if (code === 45 || code === 48) return { icon: '🌫️', desc: '冬日晨雾' };
  if (code >= 51 && code <= 67) return { icon: '🌧️', desc: '湿冷小雨' };
  if (code >= 71 && code <= 77) return { icon: '❄️', desc: '冬日飘雪' };
  if (code >= 80 && code <= 82) return { icon: '🌦️', desc: '阵雨' };
  if (code >= 85 && code <= 86) return { icon: '🌨️', desc: '阵雪' };
  return { icon: '🌤️', desc: '冬日清晨' };
}

export function getWinterDressingTip(apparentTemp, weatherDesc) {
  if (apparentTemp <= -5) {
    return `体感仅 ${apparentTemp}°C，出门务必加厚羽绒服+围巾手套！下床前先把袜子和外套拉进被窝暖 30 秒。`;
  }
  if (apparentTemp <= 3) {
    return `体感 ${apparentTemp}°C（${weatherDesc}），房间内外温差大。起床立刻披上厚家居服，喝口热水再洗漱！`;
  }
  if (apparentTemp <= 10) {
    return `体感 ${apparentTemp}°C，典型的冬日微寒。毛衣叠穿防风外套刚刚好，离床后动起来 3 分钟就暖和了。`;
  }
  if (apparentTemp <= 16) {
    return `体感 ${apparentTemp}°C，冬日里很舒适的温度！穿件卫衣或薄大衣，早起去晒晒太阳吧。`;
  }
  return `体感 ${apparentTemp}°C，今天非常暖和，毫无赖床借口，快开启元气满满的一天！`;
}

function getBrowserCoords() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error('No geolocation'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ lat: pos.coords.latitude, lon: pos.coords.longitude }),
      (err) => reject(err),
      { timeout: 4500, maximumAge: 600000 }
    );
  });
}

export async function fetchWinterWeather(cityId = 'auto', force = false) {
  // Use cached value if < 20 minutes old and same city
  if (!force) {
    try {
      const cached = JSON.parse(localStorage.getItem(WEATHER_CACHE_KEY) || 'null');
      if (cached && cached.cityId === cityId && Date.now() - cached.fetchedAt < 20 * 60 * 1000) {
        return cached;
      }
    } catch {
      // ignore
    }
  }

  let lat = 39.9042;
  let lon = 116.4074;
  let cityName = '北京';

  if (cityId === 'auto') {
    try {
      const coords = await getBrowserCoords();
      lat = coords.lat;
      lon = coords.lon;
      cityName = '当前位置';
    } catch {
      // Fallback to Beijing smoothly
      cityName = '北京（默认）';
    }
  } else {
    const found = PRESET_CITIES.find((c) => c.id === cityId) || PRESET_CITIES[1];
    lat = found.lat;
    lon = found.lon;
    cityName = found.name;
  }

  try {
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(4)}&longitude=${lon.toFixed(4)}&current=temperature_2m,apparent_temperature,weather_code&timezone=auto`;
    const res = await fetch(url);
    if (!res.ok) throw new Error('Weather API error');
    const data = await res.json();
    const cur = data.current;
    const temp = Math.round(cur.temperature_2m);
    const feelsLike = Math.round(cur.apparent_temperature);
    const { icon, desc } = interpretWMO(cur.weather_code);
    const tip = getWinterDressingTip(feelsLike, desc);

    const payload = {
      cityId,
      cityName,
      temp,
      feelsLike,
      icon,
      desc,
      tip,
      fetchedAt: Date.now()
    };

    try {
      localStorage.setItem(WEATHER_CACHE_KEY, JSON.stringify(payload));
    } catch {
      // ignore
    }
    return payload;
  } catch {
    // Offline graceful winter fallback
    return {
      cityId,
      cityName,
      temp: 2,
      feelsLike: -1,
      icon: '❄️',
      desc: '冬日离线模式',
      tip: '离线状态也能准时早起！记得先把外套和袜子放床边，下床喝一杯温水暖暖身子。',
      fetchedAt: Date.now(),
      offline: true
    };
  }
}
