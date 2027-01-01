Date.prototype.stdTimezoneOffset = function () {
  var jan = new Date(this.getFullYear(), 0, 1);
  var jul = new Date(this.getFullYear(), 6, 1);
  return Math.max(jan.getTimezoneOffset(), jul.getTimezoneOffset());
}

Date.prototype.isDstObserved = function () {
  return this.getTimezoneOffset() < this.stdTimezoneOffset();
}

if ("serviceWorker" in navigator) {
  window.addEventListener("load", function() {
    navigator.serviceWorker
      .register("/wwp/serviceWorker.js")
      .then(res => console.log("service worker registered"))
      .catch(err => console.log("service worker not registered", err))
  })
}

const settings = {
  urlParams: null,
  bId: document.getElementById('bsettings'),
  sId: document.getElementById('settings'),
  timeId: document.getElementById('time'),
  
  // refresh rates in ms; 0 is live, i.e. drawn on every screen frame
  rates: [0, 500, 1000, 2000, 3000, 4000, 5000],
  live: false,
  rate: 2000,
  
  sunPos: 'auto',
  humidity: 'auto',
  clouds: 'auto',
  cloudsLow: 'auto',
  rain: 'auto',
  moon: 'auto',
  wind: 'auto',
  xoffset: 0.0,
  
  init: function(){
    this.urlParams = new URLSearchParams(window.location.search);
    // ?live=ms takes precedence over the rate chosen in the settings
    const rate = parseInt(this.urlParams.get('live') ?? localStorage.getItem('wwp-rate'));
    if (rate >= 0)
      this.rate = rate;
    if (!this.rates.includes(this.rate))
      this.rates = [...this.rates, this.rate].sort((a, b) => a - b);
    this.bId.addEventListener('change', settings.toggleSettings);
    if (this.urlParams.get('info'))
      this.bId.click();
    let d = document.getElementById('sinput');
    d.replaceChildren();
    settings.add(d, "sun position", -1, 100, -1, (v,l) => {
      settings.sunPos = v < 0 ? 'auto' : Math.PI * (v - 50) / 100.0;
      l.innerHTML = "sunposition: " +  (v < 0 ? "auto" : ((180/Math.PI) * settings.sunPos).toFixed(1) + "º");
    });
    settings.add(d, "humidity", -1, 100, -1, (v,l) => {
      settings.humidity = v < 0 ? 'auto' : v / 100.0;
      l.innerHTML = "humidity: " + (v < 0 ? "auto" : v + "%");
    });
    settings.add(d, "clouds", -1, 100, -1, (v,l) => {
      settings.clouds = v < 0 ? 'auto' : v / 100.0;
      l.innerHTML = "clouds: " + (v < 0 ? "auto" : v + "%");
    });
    settings.add(d, "clouds low", -1, 100, -1, (v,l) => {
      settings.cloudsLow = v < 0 ? 'auto' : v / 100.0;
      l.innerHTML = "clouds low: " + (v < 0 ? "auto" : v + "%");
    });
    settings.add(d, "rain", -1, 100, -1, (v,l) => {
      settings.rain = v < 0 ? 'auto' : v / 10.0;
      l.innerHTML = "rain: " + settings.rain + (v < 0 ? "" : " mm");
    });
    settings.add(d, "moon", -1, 100, -1, (v,l) => {
      settings.moon = v < 0 ? 'auto' : v / 100.0;
      l.innerHTML = "moon: " + (v < 0 ? "auto" : (settings.moon * 29.53).toFixed(1) + " d");
    });
    settings.add(d, "wind", -1, 200, -1, (v,l) => {
      settings.wind = v < 0 ? 'auto' : v;
      l.innerHTML = "wind: " + settings.wind + (v < 0 ? "" : " km/h");
    });
    settings.add(d, "offset", 0, 100,0, (v,l) => {
      settings.xoffset = v / 100.0;
      l.innerHTML = "x offset: " + settings.xoffset.toFixed(2);
    });
    settings.add(d, "refresh rate", 0, settings.rates.length - 1, settings.rates.indexOf(settings.rate), (v,l) => {
      settings.rate = settings.rates[v];
      settings.live = settings.rate === 0;
      l.innerHTML = "refresh rate: " + (settings.live ? "live" : settings.rate + " ms");
      if (webGl) {
        localStorage.setItem('wwp-rate', settings.rate);
        startRefresh();
      }
    });
    this.toggleSettings();
  },
  
  toggleSettings: function(){
    settings.sId.style.display = settings.bId.checked ? 'inline' : 'none';
  },
  
  add: function(d,lab,min,max,def, onchangeListener){
    let n = d.childElementCount + 1;
    let s = document.createElement('input');
    s.type = 'range';
    s.min = min;
    s.max = max;
    s.step = 1;
    s.value = def;
    s.id = 's' + n;
    let l = document.createElement('label');
    l.id = 'l' + n;
    l.setAttribute('for', 's' + n);
    d.appendChild(l);
    d.appendChild(s);
    // "input" also fires while dragging, so the sky follows the slider
    s.addEventListener('input', (e) => {
      onchangeListener(e.target.value, l);
      if (webGl)
        upd();
    });
    onchangeListener(def, l);
  }
}

const wwprov = {
  home: "https://open-meteo.com/",
  docs: "https://open-meteo.com/en/docs",
  flds: [ "temperature_2m", "relative_humidity_2m", "rain", "cloud_cover", "cloud_cover_low", "cloud_cover_mid", "cloud_cover_high", "visibility","wind_speed_10m" ],
  kind: 'hourly', //'current',
  timestamp: 0,
  timeout: 24 * 60 * 60 * 1000,
  status: document.getElementById('webstatus'),

  url: function(kind, fields){
    const f = fields.join();
    return `https://api.open-meteo.com/v1/forecast?latitude=${wwprov.pos.latitude}&longitude=${wwprov.pos.longitude}&${kind}=${f}`;
  },
  
  pos: {
    latitude: 0,
    longitude: 0,
    update: function(callback){
      navigator.geolocation.getCurrentPosition(position => {
        wwprov.pos.latitude = position.coords.latitude;
        wwprov.pos.longitude = position.coords.longitude;
        if (callback) callback();
      });  
    }
  },
  
  sun: {
    elevRad: 0,
    elevAbs: 0,
    sunset: 0,
    sunrise: 0,
    moon: 0,
    update: function(){
      const date = new Date();
      const times = SunCalc.getTimes(date, wwprov.pos.latitude, wwprov.pos.longitude);
      //if (!date.isDstObserved())
      //  date.setHours(date.getHours() + 1);
      const sunPosition = SunCalc.getPosition(date, wwprov.pos.latitude, wwprov.pos.longitude);
      wwprov.sun.moon = SunCalc.getMoonIllumination(date).phase;
      wwprov.sun.elevRad = sunPosition.altitude;
      wwprov.sun.elevAbs = wwprov.sun.elevRad / Math.PI * 2.0;
      wwprov.sun.sunrise = times.sunrise.toLocaleTimeString();
      wwprov.sun.sunset = times.sunset.toLocaleTimeString();
    }
  },
  
  wth: {
    data: {},
    timestamp: 0,
    timeout: 24 * 60 * 60 * 1000, 
    getData: function(callback){
      let url = wwprov.url('hourly', wwprov.flds);
      var xhr = new XMLHttpRequest();
      xhr.open('GET', url, true);
      xhr.responseType = 'json';
      wwprov.status.style.background = '#0c0';
      xhr.onload = function() {
        var status = xhr.status;
        if (status === 200) {
          wwprov.wth.data = JSON.parse(JSON.stringify(xhr.response));
          wwprov.wth.timestamp = Date.now();
          wwprov.save();
          wwprov.status.style.background = 'transparent';
          if (callback) callback();
        } else {
          wwprov.status.style.background = '#c00';
        }
      };
      xhr.send();
    },
    update: function(callback){
      if (Date.now() - wwprov.wth.timestamp > wwprov.wth.timeout){
        wwprov.wth.getData(callback);
      }
    },
    get: function(field){
      let i = wwprov.wth.data.hourly.time.indexOf(new Date().toISOString().substring(0,14)+"00");
      return i < 0 ? 0 : wwprov.wth.data.hourly[field][i];
    }
  },
  
  update: function(callback){
    wwprov.pos.update(() => {
      wwprov.sun.update();
      wwprov.wth.update(callback);
    });
  },
  
  load: function(callback){
    let cache = localStorage.getItem('wwprov');
    if (cache){
      cache = JSON.parse(cache);
      wwprov.wth.timestamp = cache.timestamp;
      wwprov.pos.latitude = cache.latitude;
      wwprov.pos.longitude = cache.longitude;
      wwprov.wth.data = cache.wwdata;
      if (callback) callback();
      // Show the saved forecast right away, then replace it if it is outdated
      if (Date.now() - wwprov.wth.timestamp > wwprov.wth.timeout)
        wwprov.update(updateInfo);
    } else {
      wwprov.update(callback);
    }
  },
  
  save: function(){
    let cache = {
      timestamp: wwprov.wth.timestamp,
      latitude: wwprov.pos.latitude,
      longitude: wwprov.pos.longitude,
      wwdata: wwprov.wth.data
    }
    localStorage.setItem('wwprov', JSON.stringify(cache));
  },
  
  clearCache: function(){
    localStorage.removeItem('wwprov');
  }
}

let glcanvas = document.getElementById('gl-canvas');
let webGl;

function init(gl){
  webGl = gl;
  setUniforms();
  webGl.start(false);
  startRefresh();
  // GlCanvas assigns its resize method unbound, so it does nothing on rotation
  window.onresize = () => {
    webGl.resize();
    if (!settings.live)
      webGl.render();
  };
}

let refreshTimer, liveFrame;

function startRefresh(){
  clearInterval(refreshTimer);
  cancelAnimationFrame(liveFrame);
  // when live, the timer only keeps the sun and weather values up to date
  refreshTimer = setInterval(upd, settings.live ? 1000 : settings.rate);
  if (settings.live)
    drawLive();
}

// GlCanvas cannot stop its own loop, so the live one runs here
function drawLive(){
  webGl.render();
  liveFrame = requestAnimationFrame(drawLive);
}

function upd(){
  setUniforms();
  if (!settings.live)
    webGl.render();
}

const info = document.getElementById('info');
function setUniforms(){
  wwprov.sun.update();
  let elev = settings.sunPos === 'auto' ? wwprov.sun.elevRad : settings.sunPos;
  webGl.uniforms.uSunPosition.data = [elev];
  let clds = settings.clouds === 'auto' ? wwprov.wth.get('cloud_cover') / 100.0 : settings.clouds;
  webGl.uniforms.uClouds.data = [clds];
  let cldL = settings.cloudsLow === 'auto' ? wwprov.wth.get('cloud_cover_low') / 100.0 : settings.cloudsLow;
  webGl.uniforms.uCloudLow.data = [cldL];
  let hum = settings.humidity === 'auto' ? wwprov.wth.get('relative_humidity_2m') / 100.0 : settings.humidity; //wwprov.wth.get('relative_humidity_2m') / 100.0;
  webGl.uniforms.uHumidity.data = [hum];
  let moon = settings.moon === 'auto' ? wwprov.sun.moon : settings.moon; //wwprov.sun.moon;
  webGl.uniforms.uMoon.data = [moon];
  let rain = settings.rain === 'auto' ? wwprov.wth.get('rain'): settings.rain; //wwprov.wth.get('precipitation') / 100.0;
  webGl.uniforms.uRain.data = [rain];
  let temp = wwprov.wth.get('temperature_2m');
  webGl.uniforms.uTemperature.data = [temp + 273.15];
  let wind10 = settings.wind === 'auto' ? wwprov.wth.get('wind_speed_10m') : settings.wind;
  webGl.uniforms.uWind.data = [wind10];
  webGl.uniforms.uOffsetX.data = [settings.xoffset];
  updateNow(elev.toFixed(4),moon.toFixed(1),temp.toFixed(1),hum*100,clds*100,cldL*100,rain, wind10);
}

function androidSetWpOffset(offset){
  settings.xoffset = offset;
  if (webGl && !settings.live){
    webGl.uniforms.uOffsetX.data = [offset];
    webGl.render();
  }
}

function reset(){
  let d = document.getElementById('reset');
  d.style.color = '#bb0';
  wwprov.clearCache();
  wwprov.update(() => {
    d.style.color = '#0b0';
    updateInfo();
  });
}

function updateInfo(){
  let i = document.getElementById('wwp-info');
  i.innerHTML = `last update: ${new Date(wwprov.wth.timestamp).toISOString()}<br>
  gps: lat: ${wwprov.pos.latitude.toFixed(4)} long: ${wwprov.pos.longitude.toFixed(4)}<br>
  data from: ${wwprov.wth.data.hourly.time[0]} to ${wwprov.wth.data.hourly.time[wwprov.wth.data.hourly.time.length - 1]}`
}


function updateNow(elev, moon, temp, hum, clds, cldL, rain, wind){
  let i = document.getElementById('wwp-now');
  let deg = elev * 57.2957795;
  i.innerHTML = `solar elevation: ${elev} rad, ${deg.toFixed(2)}º<br>
  moon age: ${moon * 29.5}d<br>
  temp.: ${temp}ºC<br>
  Relative Humidity: ${hum.toFixed(1)}%<br>
  Cloudiness (total): ${clds.toFixed(1)}%<br>
  Low clouds: ${cldL.toFixed(1)}%<br>
  Precipitation mm: ${rain.toFixed(1)}<br>
  Wind km/h: ${wind.toFixed(1)}`
}

window.onload = function(){
  settings.init();
  wwprov.status.addEventListener('click', () => reset());
  let w = new GlCanvas('gl-canvas');
  wwprov.load(() => {
    updateInfo();
    w.load({
      fragmentAsset: 'shaders/default.frag',
      uniforms: {
        uSunPosition: { type: 'float' },
        uClouds:      { type: 'float' },
        uCloudLow:    { type: 'float' },
        uHumidity:    { type: 'float' },
        uMoon:        { type: 'float' },
        uRain:        { type: 'float' },
        uTemperature: { type: 'float' },
        uWind:        { type: 'float' },
        uOffsetX:     { type: 'float' }
      }
     }, gl => init(gl))
  });
}

/*
SHADERS
https://github.com/shff/opengl_sky
https://www.shadertoy.com/view/tltGDM (this)
https://www.shadertoy.com/view/wtlyzB
https://www.shadertoy.com/view/wsfGWH
https://www.shadertoy.com/view/Ntd3Ws (simple, no sun)
https://www.shadertoy.com/view/4tVSRt (simple, with sun)
https://www.shadertoy.com/view/WdByDV
https://www.shadertoy.com/view/tsXBzM (terrain)
https://www.shadertoy.com/view/wllyW4 (nice colors)
https://www.shadertoy.com/view/fsdGWf (terrain lightning)
*/