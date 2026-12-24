if ("serviceWorker" in navigator) {
  window.addEventListener("load", function() {
    navigator.serviceWorker
      .register("/tnk/serviceWorker.js")
      .then(res => console.log("service worker registered"))
      .catch(err => console.log("service worker not registered", err))
  })
}



const tnk = {
  sefer: 0,
  perek: 1,
  pasuk: 1,
  book: 'Bereshit',
  seferim: ["Bereshit", "Shemot", "Vayikra", "Bamidbar", "Devarim"],
  psukim: [
    [ // Bereshit
      [31], [25], [24], [26], [32], [22], [24], [22], [29], [32],
      [32], [20], [18], [24], [21], [16], [27], [33], [38], [34],
      [18], [34], [20], [67], [34], [35], [46], [22], [35], [43],
      [55], [32], [20], [31], [29], [43], [36], [30], [23], [23],
      [57], [38], [34], [34], [28], [34], [31], [22], [26], [26]
    ],
    [ // Shemot
      [22], [25], [22], [31], [23], [30], [25], [32], [35], [29],
      [10], [51], [16], [31], [27], [36], [16], [27], [25], [26],
      [36], [31], [33], [18], [40], [37], [21], [43], [46], [38],
      [18], [35], [23], [35], [35], [38], [24], [31], [43], [38]
    ],
    [ // Vayikra
      [17], [16], [17], [35], [26], [23], [38], [36], [24], [20],
      [47],  [8], [59], [57], [33], [34], [16], [30], [37], [27],
      [24], [33], [44], [23], [55], [46], [34]
    ],
    [ // Bamidbar
      [54], [34], [51], [49], [31], [27], [89], [26], [23], [36],
      [35], [16], [33], [45], [41], [50], [13], [32], [22], [29],
      [35], [41], [30], [25], [18], [65], [23], [31], [39], [17],
      [54], [42], [56], [29], [34], [13]
    ],
    [ // Devarim
      [46], [37], [29], [49], [33], [25], [26], [20], [29], [22],
      [32], [32], [18], [29], [23], [22], [20], [22], [21], [20],
      [23], [30], [25], [22], [19], [19], [26], [69], [28], [20],
      [30], [52], [29], [12]
    ]
  ],
  parshiot: [
    { "Bereshit": "0;1:1–6:8" },
    { "Noach": "0;6:9–11:32" },
    { "Lech-Lecha": "0;12:1–17:27" },
    { "Vayera": "0;18:1–22:24" },
    { "Chayei Sara": "0;23:1–25:18" },
    { "Toldot": "0;25:19–28:9" },
    { "Vayetzei": "0;28:10–32:3" },
    { "Vayishlach": "0;32:4–36:43" },
    { "Vayeshev": "0;37:1–40:23" },
    { "Miketz": "0;41:1–44:17" },
    { "Vayigash": "0;44:18–47:27" },
    { "Vayechi": "0;47:28–50:26" },
    { "Shemot": "1;1:1–6:1" },
    { "Vaera": "1;6:2–9:35" },
    { "Bo": "1;10:1–13:16" },
    { "Beshalach": "1;13:17–17:16" },
    { "Yitro": "1;18:1–20:23" },
    { "Mishpatim": "1;21:1–24:18" },
    { "Terumah": "1;25:1–27:19" },
    { "Tetzaveh": "1;27:20–30:10" },
    { "Ki Tisa": "1;30:11–34:35" },
    { "Vayakhel": "1;35:1–38:20" },
    { "Pekudei": "1;38:21–40:38" },
    { "Vayikra": "2;1:1–5:26" },
    { "Tzav": "2;6:1–8:36" },
    { "Shmini": "2;9:1–11:47" },
    { "Tazria": "2;12:1–13:59" },
    { "Metzora": "2;14:1–15:33" },
    { "Acharei Mot": "2;16:1–18:30" },
    { "Kedoshim": "2;19:1–20:27" },
    { "Acharei Mot-Kedoshim": "2;16:1–20:27" },
    { "Emor": "2;21:1–24:23" },
    { "Behar": "2;25:1–26:2" },
    { "Bechukotai": "2;26:3–27:34" },
    { "Behar-Bechukotai": "2;25:1–27:34" },
    { "Bamidbar": "3;1:1–4:20" },
    { "Nasso": "3;4:21–7:89" },
    { "Behaalotecha": "3;8:1–12:16" },
    { "Beha’alotcha": "3;8:1–12:16" },
    { "Shelach": "3;13:1–15:41" },
    { "Sh’lach": "3;13:1–15:41" },
    { "Korach": "3;16:1–18:32" },
    { "Chukat": "3;19:1–22:1" },
    { "Balak": "3;22:2–25:9" },
    { "Chukat-Balak": "3;19:1–25:9" },
    { "Pinchas": "3;25:10–30:1" },
    { "Matot": "3;30:2–32:42" },
    { "Masei": "3;33:1–36:13" },
    { "Matot-Masei": "3;30:2–36:13" },
    { "Devarim": "4;1:1–3:22" },
    { "Vaetchanan": "4;3:23–7:11" },
    { "Eikev": "4;7:12–11:25" },
    { "Re’eh": "4;11:26–16:17" },
    { "Shoftim": "4;16:18–21:9" },
    { "Ki Teitzei": "4;21:10–25:19" },
    { "Ki Tavo": "4;26:1–29:8" },
    { "Nitzavim": "4;29:9–30:20" },
    { "Vayeilech": "4;31:1–31:30" },
    { "Nitzavim-Vayeilech": "4;29:9–31:30" },
    { "Ha’azinu": "4;32:1–32:52" },
    { "Vezot Haberakhah": "4;33:1–34:12" }
  ],
  transLang: 'portuguese',
  ref: 'Bereshit 1.1',
  text: [],
  transl: '',
  otSeq: '',
  txtMode: 1,
  setText: function(t){
    this.text[0] = t;
    this.text[1] = KBLH.removeTaamim(t);
    this.text[2] = KBLH.removeNikud(t);
    let tt = t.lastIndexOf('׃');
    this.otSeq = KBLH.getOtiot(tt > 0 ? t.substring(0,tt) : t);
  },
  wrapNotes: function(t){
    // span substrings between parentisis
    return t.replace(/\(.*?\)/gs,(match) => `<span class="span-notes">${match}</span>`);;
  },
  getText: function(mode=this.txtMode){
    return this.text[mode].replace(/{.*}/g,(match) => `<span class="span-sup">${match}</span>`);;
  },
  countMilim: function(){
    return this.text[2] ? KBLH.countMilim(this.text[2]) : 0;
  },
  countOtiot: function(){
    return this.otSeq ? this.otSeq.length : 0;
  },
  nextPasuk: function(){
    if (tnk.pasuk < tnk.psukim[tnk.sefer][tnk.perek-1][0]){
      tnk.pasuk++;
    } else {
      if (tnk.perek < tnk.psukim[tnk.sefer].length){
        tnk.perek++;
        tnk.pasuk = 1;
      } else {
        if (tnk.sefer < tnk.seferim.length-1){
          tnk.sefer++;
          tnk.perek = 1;
          tnk.pasuk = 1;
        }
      }
    }
  },
  // parsha with the latest start at or before the current pasuk (on ties, the
  // single parsha is listed before the combined one)
  getParsha: function(){
    const pos = (s, p, v) => s * 1e6 + p * 1e3 + v;
    const here = pos(tnk.sefer, tnk.perek, tnk.pasuk);
    let name = '', best = -1;
    tnk.parshiot.forEach(p => {
      const [n, range] = Object.entries(p)[0];
      const start = pos(...range.split(/[:;.–-]/).map(x => parseInt(x)).slice(0, 3));
      if (start <= here && start > best){
        name = n;
        best = start;
      }
    });
    return name;
  },
  prevPasuk: function(){
    if (tnk.pasuk > 1){
      tnk.pasuk--;
    } else {
      if (tnk.perek > 1){
        tnk.perek--;
        tnk.pasuk = tnk.psukim[tnk.sefer][tnk.perek-1][0];
      } else {
        if (tnk.sefer > 0){
          tnk.sefer--;
          tnk.perek = tnk.psukim[tnk.sefer].length;
          tnk.pasuk = tnk.psukim[tnk.sefer][tnk.perek-1][0];
        }
      }
    }
  }
}

const localCache = {
  cache: null,
  zman: {},
  load: function(){
    if (window.localStorage){
      const c = window.localStorage.getItem('tnk');
      this.cache = c ? JSON.parse(c) : {}; 
      const z = window.localStorage.getItem('zman');
      if (z){
        this.zman = z;
        zmanim.loadCache();
      }
    }
  },
  update: function(){
    if (window.localStorage){
      this.cache[tnk.ref] = {"heb": tnk.text[0], "transl": tnk.transl};
      localStorage.setItem("tnk", JSON.stringify(this.cache)); 
    }
  },
  updateZmanim: function(){
    if (window.localStorage){
      this.zman = {
        lat: zmanim.latitude,
        lng: zmanim.longitude,
        alt: zmanim.elevation,
        hd: zmanim.heb_day,
        hm: zmanim.heb_month,
        hy: zmanim.heb_year,
        prsh: zmanim.parsha
      }  
      localStorage.setItem("zman", JSON.stringify(this.zman)); 
    }
  },
  hasRef: function(ref=tnk.ref){
    return this.cache && this.cache[ref];
  },
  setTnk: function(ref){
    if (this.hasRef(ref)){
      tnk.setText(this.cache[ref].heb);
      tnk.transl = tnk.wrapNotes(this.cache[ref].transl);
    }
  }
}

const zmanim = {
  latitude: 0,
  longitude: 0,
  elevation: 0,
  data: {},
  parsha: 'Bereshit',
  // menu label -> torahcalc.com field, in chronological order
  navGroups: {
    'Morning': [
      ['Alot (16.1°)', 'alos16Point1'],
      ['Alot (72 min)', 'alos72'],
      ['Misheyakir', 'misheyakir'],
      ['Misheyakir Machmir', 'misheyakirMachmir'],
      ['Netz (sunrise)', 'sunrise'],
      ['Sof Zman Shema (MGA)', 'sofZmanShmaMGA'],
      ['Sof Zman Shema (GRA)', 'sofZmanShmaGRA'],
      ['Sof Zman Tefila (MGA)', 'sofZmanTefillaMGA'],
      ['Sof Zman Tefila (GRA)', 'sofZmanTefillaGRA']
    ],
    'Afternoon': [
      ['Chatzot', 'chatzos'],
      ['Mincha Gedola', 'minchaGedola'],
      ['Mincha Ketana', 'minchaKetana'],
      ['Plag HaMincha', 'plagHamincha']
    ],
    'Evening': [
      ['Shkia (sunset)', 'sunset'],
      ['Tzeit (3 medium stars)', 'tzeis3MediumStars'],
      ['Tzeit (3 small stars)', 'tzeis3Stars'],
      ['Tzeit (72 min)', 'tzeis72']
    ]
  },
  loadCache: function(){
    this.latitude = localCache.zman.lat || 0;
    this.longitude = localCache.zman.lng || 0;
    this.elevation = localCache.zman.alt || 0;
    this.parsha = localCache.zman.prsh || 'Bereshit';
    this.heb_day = localCache.zman.hd || 1;
    this.heb_month = localCache.zman.hm || 'Tishrei';
    this.heb_year = localCache.zman.hy || 5786;
  },
  queryHebCal: function(d, sunsetTime, callback){
    const s = new Date(sunsetTime);
    const gs = d > s ? '1': '0';
    const q = `gd=${d.getDate()}&gm=${d.getMonth()+1}&gy=${d.getFullYear()}&g2h=1&gs=${gs}`;
    fetchJson(`https://www.hebcal.com/converter/?cfg=json&${q}`, (j) => {
      if (j){
        console.dir(j);
        if (j.events){
          j.events.forEach((ev) => {
            if (ev.includes('Parashat')){
              zmanim.parsha = ev.replace('Parashat ','').trim();
              navToParsha(zmanim.parsha);
            }
          })
        }
        zmanim.heb_day = j['hd'];
        zmanim.heb_month = j['hm'];
        zmanim.heb_year = j['hy'];
        localCache.updateZmanim();
        if (callback)
          callback();
      }
    });
  },
  updatePosition: function(position){
    zmanim.latitude = position.coords.latitude;
    zmanim.longitude = position.coords.longitude;
    zmanim.elevation = position.coords.altitude || 0;
  },
  fetchZmanim: function(callback){
    fetchJson(`https://www.torahcalc.com/api/zmanim?latitude=${zmanim.latitude}&longitude=${zmanim.longitude}`, (j) => {
      zmanim.data = j;
      console.dir(j);
      zmanim.timezone = j.data.timezone;
      zmanim.addNavZmanim('nav-zmanim');
      zmanim.queryHebCal(new Date(), new Date(j.data.zmanim.sunset.time), callback);
    });
  },
  refresh: function(callback){
    navigator.geolocation.getCurrentPosition(position => {
      zmanim.updatePosition(position);  
      zmanim.fetchZmanim(callback);
    });
  },
  getParshaOfTheWeek: function(){
    return zmanim.parsha;
  },
  getHebrewDate: function(){
    return `${this.heb_day} ${this.heb_month} ${this.heb_year}`;
  },
  addNavZmanim: function(id){
    const z = zmanim.data.data && zmanim.data.data.zmanim;
    if (!z)
      return;
    // some zmanim do not occur at high latitudes
    const has = ([, field]) => z[field] && z[field].time;
    const now = Date.now();
    const next = Object.values(this.navGroups).flat().filter(has)
      .map(([, field]) => field)
      .filter(field => new Date(z[field].time) > now)
      .sort((a, b) => new Date(z[a].time) - new Date(z[b].time))[0];
    let html = '';
    for (const [group, items] of Object.entries(this.navGroups)){
      const rows = items.filter(has)
        .map(([name, field]) => this.getZmanimHtml(name, z[field].time, field === next));
      if (rows.length)
        html += `<div class="zm-group">${group}</div>${rows.join('')}`;
    }
    document.getElementById(id).innerHTML = html;
  },
  getZmanimHtml: function(name, time, isNext){
    // ISO time carries the local offset of the location: show its HH:MM:SS as is
    return `<div class="zm${isNext ? ' zm-next' : ''}"><span>${name}</span><span class="zm-time">${time.substring(11,19)}</span></div>`;
  }
}

const searchPanel = {
  panSearch: document.getElementById('pan-search'),
  selSefer: document.getElementById('sel-sefer'),
  selPerek: document.getElementById('sel-perek'),
  selPasuk: document.getElementById('sel-pasuk'),
  selParsha: document.getElementById('sel-parsha'),
  btnGo: document.getElementById('pan-go'),
  init: function(){
    document.getElementById('nav-search').addEventListener('click',() => this.show());
    document.getElementById('verse2').addEventListener('click', () => this.show());
    this.selParsha.addEventListener('change',() => navToParsha(this.selParsha.value));
    this.btnGo.addEventListener('click',() => {
      refresh();
      closeDialog('pan-search');
    });

    this.selSefer.addEventListener('change',() => {
      tnk.sefer = parseInt(searchPanel.selSefer.value);
      tnk.perek = 1;
      tnk.pasuk = 1;
      this.populatePerek();
    });

    this.selPerek.addEventListener('change',() => {
      tnk.perek = parseInt(searchPanel.selPerek.value);
      tnk.pasuk = 1;
      this.populatePasuk();
    });

    this.selPasuk.addEventListener('change',() => {
      tnk.pasuk = parseInt(searchPanel.selPasuk.value);
    });

    this.populateParshiot();
    this.populateSefer();
  },
  show: function(){
    showDialog('pan-search');
  },
  populateParshiot: function (){
    tnk.parshiot.forEach(p => {
      const name = Object.keys(p)[0];
      const option = document.createElement('option');
      option.value = name;
      option.text = name;
      searchPanel.selParsha.add(option);
    });
  },
  populateSefer: function(){
    this.selSefer.innerHTML = '';
    tnk.seferim.forEach((s,i) => {
      const option = document.createElement('option');
      option.value = i;
      option.text = s;
      searchPanel.selSefer.add(option);
    });
    this.selSefer.value = tnk.sefer;
    this.populatePerek();
  },
  populatePerek: function(){
    this.selPerek.innerHTML = '';
    const numPerekim = tnk.psukim[tnk.sefer].length;
    for (let i = 1; i <= numPerekim; i++){
      const option = document.createElement('option');
      option.value = i;
      option.text = i;
      this.selPerek.add(option);
    }
    this.selPerek.value = tnk.perek;
    this.populatePasuk();
  },
  populatePasuk: function(){
    this.selPasuk.innerHTML = '';
    const numPsukim = tnk.psukim[tnk.sefer][tnk.perek-1][0];
    for (let i = 1; i <= numPsukim; i++){
      const option = document.createElement('option');
      option.value = i;refreshEntry
      option.text = i;
      this.selPasuk.add(option);
    }
    this.selPasuk.value = tnk.pasuk;
  }
}

const gematria = {
  idMatrix: document.getElementById('matrix'),
  matrixShowSofit: false,
  perekInfo: function(){
    this.idMatrix.replaceChildren();
    let nfo =`words: ${tnk.countMilim()}`;
    nfo += ` · letters: ${tnk.countOtiot()}`;
    nfo += ` · gematria: ${KBLH.getGematria(tnk.otSeq)}`;
    nfo += this.matrixInfo();
    return nfo;
  },
  matrixInfo: function(){
    const matrix = KBLH.getMatrixDimArray(3, tnk.otSeq);
    let out = '';
    if (matrix.str){
      for (let i=0; i < matrix.array.length; i++){
        out += `<span class="matrix-span" onclick="sm(this, event)">${matrix.array[i][0]}x${matrix.array[i][1]}</span>`;
      }
      return `<p>matrix: ${out}</p>`;
    }
    return '';
  },
  showMatrix: function(element, event){
    const rootVars = getComputedStyle(document.documentElement); 
    const rootSpanBg = rootVars.getPropertyValue('--fade-border').trim();
    const rootAccent = rootVars.getPropertyValue('--accent').trim();
    
    event.stopPropagation();
    const m = element.innerText.split('x').map(x => parseInt(x));

    showDialog('pan-matrix');
    
    const hdr = document.getElementById('pan-matrix-head');
    hdr.innerHTML = `<span id="matrix-sofit" class="matrix-span">sofit</span>  `
    if (m[0] !== m[1])
      hdr.innerHTML += `transpose <span class="matrix-span" onclick="sm(this, event)">${m[1]}x${m[0]}</span>`;
    hdr.innerHTML += `<p id="matrix-span-info"></p>`;

    const idinfo = document.getElementById('matrix-span-info');
    const igtgSofit = document.getElementById('matrix-sofit');
    igtgSofit.addEventListener('click', () => {
      gematria.matrixShowSofit = !gematria.matrixShowSofit;
      igtgSofit.style.background = gematria.matrixShowSofit ? rootSpanBg : rootAccent;
      this.showMatrix(element, event);
    });

    const e = document.getElementById('pan-matrix-body');
    e.replaceChildren();
    
    const grid = document.createElement('div');
    grid.className = 'matrix-grid';
    grid.style.gridTemplateColumns = `repeat(${m[1]}, auto)`;
    let clz = 'matrix-span-cell-'+(Math.max(m[1],m[0])/7 & 0xff);
    for (let i=0; i < tnk.otSeq.length; i++){
      const span = document.createElement('span');
      span.className = clz;
      span.innerText = gematria.matrixShowSofit ? tnk.otSeq[i] : KBLH.removeSofit(tnk.otSeq[i]);
      span.addEventListener('click',()=> idinfo.innerHTML = `pos: ${i + 1} of ${tnk.otSeq.length} gem: ${KBLH.mispar[tnk.otSeq[i]]}`);
      grid.appendChild(span);
    }
    e.appendChild(grid);
    e.style.display = 'block';
  }
}


function fetchJson(url, callback){
  fetch(url, {method: 'GET', headers: {accept: 'application/json'}})
    .then(res => res.json())
    .then(json => callback(json));
}

function prev(){
  tnk.prevPasuk();
  refresh();
}

function next(){
  tnk.nextPasuk();
  refresh();
}

function fetchSefaria(ref, v, callback, onError){
  const opts = {method: 'GET', headers: {accept: 'application/json'}};
  fetch(`https://www.sefaria.org/api/v3/texts/${ref}?version=${v}`, opts)
    .then(res => res.json())
    .then(json => callback(json))
    .catch(onError);
}

function download(ref, callback){
  // the user may move on before a download ends: only use it if still wanted
  const stale = () => ref !== tnk.ref;
  const get = (v) => new Promise((resolve, reject) => {
    fetchSefaria(ref, v, resolve, reject);
  }).then(j => j.versions[0].text);
  webStat.style.opacity = 1;
  Promise.all([get('source'), get(tnk.transLang)])
    .then(([heb, transl]) => {
      if (stale())
        return;
      tnk.setText(heb);
      tnk.transl = transl;
      callback();
      webStat.style.opacity = 0;
    })
    .catch(err => {
      console.log('download failed', ref, err);
      if (stale())
        return;
      webStat.style.opacity = 0;
      if (shownPasuk){ // stay on the verse that is on screen
        Object.assign(tnk, shownPasuk);
        localCache.setTnk(tnk.ref);
      }
      verseSwipe.settle();
      showMessage('Could not load this verse. Check your connection and try again.');
    });
}

function refresh(){
  tnk.book = tnk.seferim[tnk.sefer];
  tnk.ref = `${tnk.book} ${tnk.perek}.${tnk.pasuk}`;
  if (localCache.hasRef()){
    localCache.setTnk(tnk.ref);
    updateUi();
  } else {
    refreshEntry();  
  };
}

function refreshEntry(){
  download(tnk.ref,() => {
    localCache.update();
    updateUi();
  });
}

function sm(id,ev){
  gematria.showMatrix(id,ev)
}

let shownPasuk = null; // position of the verse on screen

// Touch: drag the verse sideways. As in a Hebrew book, the next verse comes
// from the left (swipe right) and the previous one from the right.
const verseSwipe = {
  el: document.getElementById('container'),
  start: null,
  dragging: false,
  busy: false,  // sliding or waiting for the new verse
  leaving: 0,   // 1: old verse left to the right (next), -1: to the left (prev)
  init: function(){
    const opts = {passive: true};
    document.addEventListener('touchstart', e => this.onStart(e), opts);
    document.addEventListener('touchmove', e => this.onMove(e), opts);
    document.addEventListener('touchend', e => this.onEnd(e), opts);
    document.addEventListener('touchcancel', () => this.cancel(), opts);
  },
  move: function(x, opacity, ms){
    const slow = ms && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.el.style.transition = slow ? `transform ${ms}ms ease-out, opacity ${ms}ms ease-out` : 'none';
    this.el.style.transform = x ? `translateX(${x}px)` : '';
    this.el.style.opacity = opacity;
  },
  canGo: function(dir){
    const {sefer, perek, pasuk, psukim} = tnk;
    if (dir < 0)
      return sefer > 0 || perek > 1 || pasuk > 1;
    const lastSefer = psukim.length - 1;
    const lastPerek = psukim[lastSefer].length;
    return sefer < lastSefer || perek < lastPerek || pasuk < psukim[lastSefer][lastPerek-1][0];
  },
  onStart: function(e){
    if (e.touches.length > 1)
      return this.cancel();
    const t = e.touches[0];
    const onPage = e.target === document.documentElement || e.target === document.body || this.el.contains(e.target);
    // the screen edges belong to the system back gesture
    if (this.busy || !onPage || t.clientX < 20 || t.clientX > window.innerWidth - 20)
      return;
    this.start = {x: t.clientX, y: t.clientY, time: e.timeStamp};
  },
  onMove: function(e){
    if (!this.start)
      return;
    const dx = e.touches[0].clientX - this.start.x;
    const dy = e.touches[0].clientY - this.start.y;
    if (!this.dragging){
      if (Math.hypot(dx, dy) < 10)
        return;
      if (Math.abs(dx) < 1.5 * Math.abs(dy)){ // vertical: not a swipe
        this.start = null;
        return;
      }
      this.dragging = true;
    }
    this.move(this.canGo(Math.sign(dx)) ? dx : dx * 0.2, 1 - Math.min(Math.abs(dx) / window.innerWidth, 1) * 0.5);
  },
  onEnd: function(e){
    if (!this.dragging){
      this.start = null;
      return;
    }
    const dx = e.changedTouches[0].clientX - this.start.x;
    const speed = Math.abs(dx) / Math.max(e.timeStamp - this.start.time, 1);
    const dir = Math.sign(dx);
    this.start = null;
    this.dragging = false;
    if (this.canGo(dir) && (Math.abs(dx) > window.innerWidth / 4 || (speed > 0.4 && Math.abs(dx) > 30)))
      this.leave(dir);
    else
      this.settle();
  },
  cancel: function(){
    if (this.dragging)
      this.settle();
    this.start = null;
    this.dragging = false;
  },
  leave: function(dir){
    this.busy = true;
    this.move(dir * window.innerWidth, 0, 150);
    setTimeout(() => {
      this.leaving = dir;
      dir > 0 ? next() : prev(); // updateUi() calls enter()
    }, 150);
  },
  enter: function(){
    if (!this.leaving)
      return;
    this.move(-this.leaving * window.innerWidth / 2, 0);
    void this.el.offsetWidth;
    this.settle();
  },
  settle: function(){
    this.leaving = 0;
    this.busy = false;
    this.move(0, 1, 200);
  }
}

const wgem = document.getElementById('gem-content');

function updateUi(){
  wgem.innerText = '';
  let heTxt = KBLH.htmlSpanWords(tnk.getText(),'hewClick');
  fadeInText(he, heTxt);
  fadeInText(lg, tnk.transl);
  const sef = document.getElementById('href-sefaria');
  sef.href = `https://www.sefaria.org/${tnk.book}.${tnk.perek}?lang=bi&with=Translations&lang2=en`;
  fadeInText(refId, tnk.ref);
  document.getElementById('bar-parsha').innerText = tnk.getParsha();
  document.getElementById('bar-ref').innerText = tnk.ref;
  rf.innerText = tnk.ref;
  info.innerHTML = gematria.perekInfo();
  shownPasuk = {sefer: tnk.sefer, perek: tnk.perek, pasuk: tnk.pasuk, book: tnk.book, ref: tnk.ref};
  verseSwipe.enter();
}

function hewClick(element, event){  
  const v = KBLH.removeNikud(element.innerText);
  const g = KBLH.getGematria(v);
  let html = `<span class='gem-text'>${v}</span><span class='gem-eng'><b>ot:</b> ${KBLH.countOtiot(v)} <b>gematria:</b> ${g}</span><br>`;
  fetchJson(`https://www.torahcalc.com/api/gematriasearch?value=${g}`,(j) => {
    if (j.data['TORAH_WORDS']){
      html += `<p class='gem-eng'>Other Torah words matching gematria of ${g}</p>`
      j.data['TORAH_WORDS'].forEach(e => html += `<span class='gem-text-small'>${e} </span>`)  
    }
    wgem.innerHTML = html;
    //console.dir(j);
  });
}

function about(){
  showDialog('pan-about');
}

function fadeInText(element, newText){
  element.style.opacity = 0;
  element.style.animation = 'none';
  void element.offsetWidth;
  element.innerHTML = newText;
  element.style.animation = 'fadeIn 0.5s ease-in-out forwards';
}

function neq(){
  const cap = [ 'אָ֗','אֱ','א' ];
  const id = document.getElementById('nav-neq');
  tnk.txtMode = (tnk.txtMode + 1) % 3;
  id.innerText = `${cap[tnk.txtMode]}`;
  refresh();
}

function showMessage(text){
  document.getElementById('pan-message-text').innerText = text;
  showDialog('pan-message');
}

// Download the app files again, bypassing every cache, then restart.
// Saved texts (localStorage) are kept.
async function reloadFromSource(){
  webStat.style.opacity = 1;
  try {
    const urls = ['./', './index.html', './style.css', './main.js', './kblh.js', location.href];
    document.querySelectorAll('script[src], link[rel="stylesheet"]').forEach(e => urls.push(e.src || e.href));
    // the query misses the service worker cache: check the server is reachable
    // before deleting the offline copy
    const probe = await fetch(`./index.html?reload=${Date.now()}`, {cache: 'no-store'});
    if (!probe.ok)
      throw new Error(probe.status);
    if ('serviceWorker' in navigator){
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg)
        await reg.unregister();
    }
    if (window.caches){
      const keys = await caches.keys();
      await Promise.all(keys.filter(k => k.startsWith('tnk-')).map(k => caches.delete(k)));
    }
    await Promise.all(urls.map(u => fetch(u, {cache: 'reload'})));
    location.reload();
  } catch (err) {
    console.log('reload failed', err);
    webStat.style.opacity = 0;
    showMessage('Could not reach the server. Check your connection and try again.');
  }
}

let installPrompt = null;

window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  installPrompt = event;
});

function hideInstall(){
  document.getElementById('abmi-install').style.display = 'none';
}

window.addEventListener('appinstalled', hideInstall);
if (window.matchMedia('(display-mode: standalone)').matches || navigator.standalone)
  hideInstall();

function installPwa(){
  if (installPrompt){
    installPrompt.prompt();
    installPrompt = null; // a prompt can only be used once
  } else {
    showMessage('To install, open your browser menu and choose "Install app" or "Add to Home Screen". If it is not there, the app may already be installed or this browser may not support it.');
  }
}

function settings(){

}

function setNavOpen(open) {
  document.getElementById('mySidenav').classList.toggle('open', open);
  document.getElementById('nav-scrim').classList.toggle('open', open);
}

function openNav() {
  zmanim.addNavZmanim('nav-zmanim'); // update the highlighted next zman
  setNavOpen(true);
}

function closeNav() {
  setNavOpen(false);
}


localCache.load();

document.getElementById('pasuk-prev').addEventListener('click',prev);
document.getElementById('pasuk-next').addEventListener('click',next);
document.getElementById('nav-prev').addEventListener('click',prev);
document.getElementById('nav-next').addEventListener('click',next);
document.getElementById('nav-neq').addEventListener('click',neq);

const he = document.getElementById('heb-content');
const lg =  document.getElementById('eng-content');
const rf = document.getElementById('pasuk-ref');;
const refId = document.getElementById('pasuk-ref');
const info = document.getElementById('info-content');
const webStat = document.getElementById('web-stat');
const bkgBlur = document.getElementById('bkg-blur');

refresh();

zmanim.refresh(() => {  
  const m = zmanim.getHebrewDate();
  const parsha = document.getElementById('parsha-hashavua');
  document.getElementById('parsha-name').innerText = zmanim.parsha;
  document.getElementById('parsha-date').innerText = m;
  parsha.addEventListener('click',() => {
    navToParsha(zmanim.parsha);
    closeNav();
  });
});

function navToParsha(i){
  const p = tnk.parshiot.find(p => Object.keys(p)[0] === i);
  if (p){
    const [sefer,perek,pasuk] = p[i].split(/[:;.-]/).map(x => parseInt(x));
    tnk.sefer = sefer;
    tnk.perek = perek;
    tnk.pasuk = pasuk;
    searchPanel.populateSefer();
    refresh();
  }
}

document.getElementById('nav-home').addEventListener('click',() => {
  tnk.sefer = 0;
  tnk.perek = 1;
  tnk.pasuk = 1;
  refresh();
});

function showDialog(id){
  bkgBlur.style.display = 'block';
  bkgBlur.style.opacity = 1;
  const pid = document.getElementById(id);
  pid.style.display = 'block';
}

function closeDialog(id){
  bkgBlur.style.opacity = 0;
  const pid = document.getElementById(id);
  pid.style.display = 'none';
  setTimeout(() => {
    bkgBlur.style.display = 'none';
  }, 700);
}

searchPanel.init();
verseSwipe.init();

const appBarMenuButton = document.getElementById('app-bar-menu-button');
const dropdown = document.getElementById('app-bar-menu');

appBarMenuButton.addEventListener('click', () => {
  dropdown.classList.toggle('show');
});

// Close dropdown when clicking outside
document.addEventListener('click', (event) => {
  if (!appBarMenuButton.contains(event.target))
    dropdown.classList.remove('show');
  // keep the drawer open while expanding or reading the zmanim
  const inNav = document.getElementById('mySidenav').contains(event.target) && !event.target.closest('a');
  if (!inNav && !document.getElementById("app-bar-menu-side").contains(event.target)){
    closeNav();
  }
});

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape')
    closeNav();
});
