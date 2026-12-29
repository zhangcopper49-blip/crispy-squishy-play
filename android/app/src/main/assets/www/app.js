(function () {
  "use strict";

  var DATA = window.CRISPY_DATA;
  var FOODS = DATA.foods;
  var RARITIES = ["classic", "crystal", "aurora"];
  var SHELL_SWATCHES = ["#f43f5e", "#dc2626", "#d97706", "#f3d583", "#472515", "#7e22ce", "#cad8d4", "#f5ebe0"];
  var OOZE_SWATCHES = ["#fb7185", "#f59e0b", "#fef08a", "#4ade80", "#c084fc", "#ea580c", "#7c2d12", "#ffffff"];
  var MATERIALS = [
    { id: "glass", label: "Candy Glass" },
    { id: "choco", label: "Chocolate" },
    { id: "wax", label: "Wax Butter" },
    { id: "pastry", label: "Crispy Pastry" },
    { id: "sugar", label: "Torched Sugar" },
    { id: "egg", label: "Roast / Egg" },
    { id: "icing", label: "Royal Icing" }
  ];

  var STORE_KEY = "crispy.pwa.save.v1";

  function detectLocale() {
    var nav = (navigator.language || "zh-CN").toLowerCase();
    if (nav.indexOf("ko") === 0) return "ko";
    if (nav.indexOf("zh-tw") === 0 || nav.indexOf("zh-hk") === 0 || nav.indexOf("zh-hant") === 0) return "zh-Hant";
    if (nav.indexOf("zh") === 0) return "zh-Hans";
    return "en";
  }

  function todayKey(d) {
    var dt = d || new Date();
    var y = dt.getFullYear();
    var m = String(dt.getMonth() + 1).padStart(2, "0");
    var day = String(dt.getDate()).padStart(2, "0");
    return y + "-" + m + "-" + day;
  }

  function loadSave() {
    var starterStamps = DATA.starters.map(function (id) { return id + ":classic"; });
    var def = {
      locale: detectLocale(),
      theme: "light",
      soundOn: true,
      vibeOn: true,
      stars: 120,
      crystals: 0,
      totalCracks: 0,
      stamps: starterStamps,
      diyList: [],
      calmLog: {},
      activeId: "strawberry_tanghulu",
      activeRarity: "classic",
      activeDiyId: null
    };
    try {
      var raw = localStorage.getItem(STORE_KEY);
      if (!raw) return def;
      var parsed = JSON.parse(raw);
      return Object.assign(def, parsed);
    } catch (e) {
      return def;
    }
  }

  var save = loadSave();
  function persist() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(save)); } catch (e) {}
  }

  function T() { return DATA.ui[save.locale] || DATA.ui["zh-Hans"]; }

  /* ---------- Audio & Haptic Sensory Engine (WebAudio Stereo + WAV Fallback + Native Android Bridge + iOS Switch) ---------- */
  var audioCtx = null, masterBus = null, noiseBuffer = null, wavPool = {};
  var lastHapticAt = 0, lastKneadAudioAt = 0;

  function encodeWavDataUri(samples, sr) {
    var n = samples.length, buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf);
    function ws(o, s) { for (var i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); }
    ws(0, "RIFF"); v.setUint32(4, 36 + n * 2, true); ws(8, "WAVE"); ws(12, "fmt ");
    v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
    ws(36, "data"); v.setUint32(40, n * 2, true);
    for (var i = 0; i < n; i++) {
      var s = Math.max(-1, Math.min(1, samples[i]));
      v.setInt16(44 + i * 2, s < 0 ? s * 32768 : s * 32767, true);
    }
    var bytes = new Uint8Array(buf), bin = "";
    for (var j = 0; j < bytes.length; j++) bin += String.fromCharCode(bytes[j]);
    return "data:audio/wav;base64," + btoa(bin);
  }

  function initWavFallbacks() {
    var sr = 22050;
    function snap(dur, freq, bursts) {
      var n = Math.floor(sr * dur), out = new Float32Array(n);
      for (var b = 0; b < bursts; b++) {
        var st = Math.floor(b * sr * 0.017), prev = 0;
        for (var i = st; i < n; i++) {
          var t = (i - st) / sr, env = Math.exp(-t * 46), raw = Math.random() * 2 - 1;
          var hp = raw - prev * 0.65; prev = raw;
          out[i] += (hp * 0.92 + Math.sin(2 * Math.PI * freq * t * Math.exp(-t * 14)) * 0.6) * env * 0.85;
        }
      }
      return encodeWavDataUri(out, sr);
    }
    wavPool.crack = snap(0.14, 410, 3);
    wavPool.shatter = snap(0.22, 490, 5);
    wavPool.peel = snap(0.08, 740, 2);
  }

  function ensureAudio() {
    if (!save.soundOn) return null;
    if (!audioCtx) {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      audioCtx = new AC();
      var comp = audioCtx.createDynamicsCompressor();
      comp.threshold.value = -12; comp.ratio.value = 8;
      var mg = audioCtx.createGain(); mg.gain.value = 2.0;
      mg.connect(comp); comp.connect(audioCtx.destination);
      masterBus = mg;
      var len = Math.floor(audioCtx.sampleRate * 1.1);
      noiseBuffer = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
      var ch = noiseBuffer.getChannelData(0);
      for (var i = 0; i < len; i++) ch[i] = Math.random() * 2 - 1;
    }
    if (audioCtx.state === "suspended") { try { audioCtx.resume(); } catch (e) {} }
    return audioCtx;
  }

  function panNode(ctx, pan) {
    if (ctx.createStereoPanner) {
      var p = ctx.createStereoPanner();
      p.pan.value = Math.max(-0.85, Math.min(0.85, pan || 0));
      p.connect(masterBus);
      return p;
    }
    return masterBus;
  }

  function withAudio(fn, fbKey) {
    if (!save.soundOn) return;
    var ctx = ensureAudio();
    if (!ctx || !noiseBuffer) {
      if (fbKey && wavPool[fbKey]) { try { new Audio(wavPool[fbKey]).play().catch(function(){}); } catch(e){} }
      return;
    }
    if (ctx.state === "running") fn(ctx);
    else ctx.resume().then(function () { fn(ctx); }).catch(function () {});
  }

  function playCrackAudio(mat, intensity, pan) {
    withAudio(function (ctx) {
      var now = ctx.currentTime, dest = panNode(ctx, pan);
      var prof = {
        glass:  { f: 4250, q: 1.8, b: 5, d: 0.036, p: 560 },
        choco:  { f: 1850, q: 1.1, b: 3, d: 0.055, p: 220 },
        egg:    { f: 3300, q: 1.5, b: 4, d: 0.042, p: 420 },
        sugar:  { f: 2950, q: 1.4, b: 4, d: 0.048, p: 350 },
        icing:  { f: 2450, q: 1.3, b: 3, d: 0.050, p: 280 },
        pastry: { f: 2150, q: 0.9, b: 5, d: 0.058, p: 250 },
        wax:    { f: 2600, q: 1.2, b: 4, d: 0.052, p: 300 }
      }[mat] || { f: 2600, q: 1.2, b: 4, d: 0.05, p: 280 };

      var count = Math.max(2, Math.round(prof.b * (0.75 + intensity * 0.65)));
      for (var i = 0; i < count; i++) {
        var t = now + i * (0.011 + Math.random() * 0.014);
        var src = ctx.createBufferSource(); src.buffer = noiseBuffer;
        var flt = ctx.createBiquadFilter(); flt.type = "bandpass";
        flt.frequency.setValueAtTime(prof.f * (0.82 + Math.random() * 0.42), t);
        flt.Q.value = prof.q;
        var g = ctx.createGain();
        g.gain.setValueAtTime(0.001, t);
        g.gain.linearRampToValueAtTime((0.72 + intensity * 0.55) * (1 - i * 0.09), t + 0.002);
        g.gain.exponentialRampToValueAtTime(0.001, t + prof.d);
        src.connect(flt); flt.connect(g); g.connect(dest);
        src.start(t, Math.random() * 0.5, prof.d + 0.02);
      }
      var osc = ctx.createOscillator(); osc.type = "triangle";
      osc.frequency.setValueAtTime(prof.p, now);
      osc.frequency.exponentialRampToValueAtTime(68, now + 0.05);
      var og = ctx.createGain();
      og.gain.setValueAtTime(0.38 * (0.65 + intensity * 0.5), now);
      og.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
      osc.connect(og); og.connect(dest); osc.start(now); osc.stop(now + 0.06);
    }, intensity >= 0.95 ? "shatter" : "crack");
  }

  function playPeelAudio(pan) {
    withAudio(function (ctx) {
      var now = ctx.currentTime, dest = panNode(ctx, pan);
      var src = ctx.createBufferSource(); src.buffer = noiseBuffer;
      var flt = ctx.createBiquadFilter(); flt.type = "highpass"; flt.frequency.value = 2900 + Math.random() * 1200;
      var g = ctx.createGain();
      g.gain.setValueAtTime(0.001, now); g.gain.linearRampToValueAtTime(0.42, now + 0.004);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
      src.connect(flt); flt.connect(g); g.connect(dest);
      src.start(now, Math.random() * 0.5, 0.055);
    }, "peel");
  }

  function playSquishAudio(pan, isOoze, softGrain) {
    withAudio(function (ctx) {
      var now = ctx.currentTime, dest = panNode(ctx, pan);
      var src = ctx.createBufferSource(); src.buffer = noiseBuffer;
      var flt = ctx.createBiquadFilter(); flt.type = "bandpass";
      flt.frequency.setValueAtTime(isOoze ? 640 : (softGrain ? 340 : 430), now);
      flt.frequency.exponentialRampToValueAtTime(isOoze ? 1320 : 210, now + (softGrain ? 0.09 : 0.16));
      flt.Q.value = isOoze ? 2.3 : 1.2;
      var g = ctx.createGain();
      var pk = isOoze ? 0.58 : (softGrain ? 0.18 : 0.40);
      g.gain.setValueAtTime(0.001, now); g.gain.linearRampToValueAtTime(pk, now + 0.016);
      g.gain.exponentialRampToValueAtTime(0.001, now + (softGrain ? 0.10 : 0.18));
      src.connect(flt); flt.connect(g); g.connect(dest);
      src.start(now, Math.random() * 0.4, 0.2);
    });
  }

  function fireHaptic(type, distRatio, mat, intensity) {
    if (!save.vibeOn) return;
    var nowMs = Date.now();
    if (nowMs - lastHapticAt < (type === "knead" ? 42 : 18)) return;
    lastHapticAt = nowMs;
    var dr = Math.max(0, Math.min(1, distRatio || 0.35));
    var inten = Math.max(0.2, Math.min(1.0, intensity || 0.75));

    // 1. Native Android APK Linear Motor Bridge (VibrationEffect waveform amplitudes)
    try {
      if (window.AndroidHaptics && typeof window.AndroidHaptics.trigger === "function") {
        window.AndroidHaptics.trigger(type, inten, dr, mat || "glass");
        return;
      }
    } catch (e) {}

    // 2. Web Vibration API (Android Chrome / WebView fallback)
    try {
      if (navigator.vibrate) {
        var pat = type === "shatter" ? [22, 20, 15, 16, 10]
          : type === "crack" ? [12, 14, 8]
          : type === "ooze" ? [12, 22, 16]
          : type === "peel" ? [7] : [5];
        navigator.vibrate(pat);
      }
    } catch (e) {}

    // 3. iOS 17.4+/18+ Safari <input switch> Taptic click
    try {
      var lbl = document.getElementById("iosHapticLabel");
      if (lbl) lbl.click();
    } catch (e) {}
  }

  /* ---------- Active Food / DIY Profile Resolution ---------- */
  function darkenHex(hex, factor) {
    var c = hex.replace("#", "");
    var r = Math.max(0, Math.min(255, Math.round(parseInt(c.slice(0, 2), 16) * factor)));
    var g = Math.max(0, Math.min(255, Math.round(parseInt(c.slice(2, 4), 16) * factor)));
    var b = Math.max(0, Math.min(255, Math.round(parseInt(c.slice(4, 6), 16) * factor)));
    return "#" + [r, g, b].map(function (v) { return v.toString(16).padStart(2, "0"); }).join("");
  }

  function activeProfile() {
    if (save.activeDiyId) {
      var diy = save.diyList.find(function (d) { return d.id === save.activeDiyId; });
      if (diy) {
        return {
          id: diy.id, isDiy: true, shape: diy.shape, sound: diy.sound, gloss: 0.56,
          rebound: diy.rebound, rarity: diy.rarity,
          name: diy.name, desc: T().diyTitle + " · " + diy.oozeName, oozeLabel: diy.oozeName,
          shell: { base: diy.shellCol, hi: "#ffffff", rim: darkenHex(diy.shellCol, 0.58), specks: "#fde047", count: 24 },
          core: { base: "#fff5eb", hi: "#ffffff", shade: "#e5d2c0" },
          ooze: { color: diy.oozeCol, hi: "#ffffff" }
        };
      }
    }
    var f = FOODS.find(function (x) { return x.id === save.activeId; }) || FOODS[0];
    var cp = f.copy[save.locale] || f.copy["zh-Hans"];
    return {
      id: f.id, isDiy: false, shape: f.shape, sound: f.sound, gloss: f.gloss,
      rebound: f.rebound, rarity: save.activeRarity || "classic",
      name: cp.name, desc: cp.desc, oozeLabel: cp.ooze,
      shell: f.shell, core: f.core, ooze: f.ooze
    };
  }

  /* ---------- 2.5D Voronoi Fracture & Kelvin-Voigt Viscoelastic Memory-Foam Stage ---------- */
  var canvas = document.getElementById("squishCanvas");
  var ctx2d = canvas.getContext("2d");
  var W = 400, H = 370, CX = 200, CY = 182, R = 112;

  var st = {
    phase: "crack",
    crackProgress: 0,
    impactSeeds: [],
    cracks: [],
    shards: [],
    fallen: [],
    crumbs: [],
    dimples: [],
    oozeLevel: 0,
    oozeBlobs: [],
    specks: [],
    scaleX: 1, scaleY: 1, velX: 0, velY: 0,
    pointerDown: false,
    recoatAnim: 0,
    cycleAwarded: false,
    trayExpanded: false
  };

  function buildSpecks(prof) {
    var arr = [], s = String(prof.id).length * 997 + 131;
    function rnd() { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; }
    for (var i = 0; i < prof.shell.count; i++) {
      var a = rnd() * Math.PI * 2, rad = Math.sqrt(rnd()) * 0.82;
      arr.push({ nx: Math.cos(a) * rad, ny: Math.sin(a) * rad, r: 1.6 + rnd() * 3.4, rot: rnd() * Math.PI });
    }
    return arr;
  }

  function resetStage(animate) {
    var prof = activeProfile();
    st.phase = "crack"; st.crackProgress = 0; st.impactSeeds = [];
    st.cracks = []; st.shards = []; st.fallen = []; st.crumbs = [];
    st.dimples = []; st.oozeLevel = 0; st.oozeBlobs = [];
    st.specks = buildSpecks(prof);
    st.recoatAnim = animate ? 1 : 0;
    st.scaleX = animate ? 0.93 : 1; st.scaleY = animate ? 1.07 : 1;
    st.cycleAwarded = false;
    syncStageUI();
  }

  function traceFoodPath(c, shape, r) {
    c.beginPath();
    if (shape === "icebar") {
      c.roundRect(-r * 0.59, -r * 0.88, r * 1.18, r * 1.58, [r * 0.44, r * 0.44, r * 0.22, r * 0.22]);
    } else if (shape === "stick") {
      c.roundRect(-r * 0.48, -r * 0.91, r * 0.96, r * 1.66, r * 0.36);
    } else if (shape === "butter") {
      c.roundRect(-r * 1.12, -r * 0.58, r * 2.24, r * 1.16, r * 0.22);
    } else if (shape === "egg") {
      c.moveTo(0, -r * 1.14);
      c.bezierCurveTo(r * 0.78, -r * 1.12, r * 0.96, -r * 0.05, r * 0.88, r * 0.46);
      c.bezierCurveTo(r * 0.82, r * 0.98, r * 0.42, r * 1.12, 0, r * 1.12);
      c.bezierCurveTo(-r * 0.42, r * 1.12, -r * 0.82, r * 0.98, -r * 0.88, r * 0.46);
      c.bezierCurveTo(-r * 0.96, -r * 0.05, -r * 0.78, -r * 1.12, 0, -r * 1.14);
    } else if (shape === "croissant") {
      c.moveTo(-r * 1.08, r * 0.32);
      c.bezierCurveTo(-r * 1.02, -r * 0.72, -r * 0.35, -r * 0.98, 0, -r * 0.94);
      c.bezierCurveTo(r * 0.35, -r * 0.98, r * 1.02, -r * 0.72, r * 1.08, r * 0.32);
      c.bezierCurveTo(r * 1.08, r * 0.68, r * 0.68, r * 0.76, r * 0.48, r * 0.42);
      c.bezierCurveTo(r * 0.25, r * 0.1, -r * 0.25, r * 0.1, -r * 0.48, r * 0.42);
      c.bezierCurveTo(-r * 0.68, r * 0.76, -r * 1.08, r * 0.68, -r * 1.08, r * 0.32);
    } else if (shape === "lemon") {
      c.moveTo(-r * 1.18, 0);
      c.bezierCurveTo(-r * 1.02, -r * 0.76, -r * 0.46, -r * 0.88, 0, -r * 0.88);
      c.bezierCurveTo(r * 0.46, -r * 0.88, r * 1.02, -r * 0.76, r * 1.18, 0);
      c.bezierCurveTo(r * 1.02, r * 0.76, r * 0.46, r * 0.88, 0, r * 0.88);
      c.bezierCurveTo(-r * 0.46, r * 0.88, -r * 1.02, r * 0.76, -r * 1.18, 0);
    } else if (shape === "apple") {
      c.moveTo(0, -r * 0.86);
      c.bezierCurveTo(r * 0.56, -r * 1.12, r * 1.12, -r * 0.58, r * 0.96, r * 0.25);
      c.bezierCurveTo(r * 0.82, r * 0.92, r * 0.35, r * 1.08, 0, r * 0.94);
      c.bezierCurveTo(-r * 0.35, r * 1.08, -r * 0.82, r * 0.92, -r * 0.96, r * 0.25);
      c.bezierCurveTo(-r * 1.12, -r * 0.58, -r * 0.56, -r * 1.12, 0, -r * 0.86);
    } else if (shape === "strawberry") {
      c.moveTo(0, -r * 0.95);
      c.bezierCurveTo(r * 0.96, -r * 0.92, r * 1.02, -r * 0.1, r * 0.62, r * 0.64);
      c.bezierCurveTo(r * 0.32, r * 1.08, -r * 0.32, r * 1.08, -r * 0.62, r * 0.64);
      c.bezierCurveTo(-r * 1.02, -r * 0.1, -r * 0.96, -r * 0.92, 0, -r * 0.95);
    } else if (shape === "donut") {
      c.arc(0, 0, r * 0.98, 0, Math.PI * 2, false);
      c.moveTo(r * 0.34, 0);
      c.arc(0, 0, r * 0.34, 0, Math.PI * 2, true);
    } else if (shape === "pudding") {
      c.moveTo(-r * 0.74, -r * 0.78);
      c.quadraticCurveTo(0, -r * 0.92, r * 0.74, -r * 0.78);
      c.lineTo(r * 0.98, r * 0.64);
      c.quadraticCurveTo(0, r * 0.94, -r * 0.98, r * 0.64);
    } else if (shape === "sweetpotato") {
      c.ellipse(0, 0, r * 1.14, r * 0.62, -0.22, 0, Math.PI * 2);
    } else if (shape === "bun") {
      c.ellipse(0, r * 0.04, r * 1.06, r * 0.88, 0, 0, Math.PI * 2);
    } else if (shape === "burger") {
      c.moveTo(-r * 1.04, r * 0.1);
      c.bezierCurveTo(-r * 1.04, -r * 0.88, r * 1.04, -r * 0.88, r * 1.04, r * 0.1);
      c.lineTo(r * 1.04, r * 0.56);
      c.quadraticCurveTo(0, r * 0.82, -r * 1.04, r * 0.56);
    } else if (shape === "grape" || shape === "roundball") {
      c.arc(0, 0, r * 0.94, 0, Math.PI * 2);
    } else {
      c.ellipse(0, r * 0.05, r * 1.06, r * 0.86, 0, 0, Math.PI * 2);
    }
    c.closePath();
  }

  function isInsideFood(lx, ly) {
    ctx2d.save();
    ctx2d.setTransform(1, 0, 0, 1, 0, 0);
    traceFoodPath(ctx2d, activeProfile().shape, R);
    var hit = ctx2d.isPointInPath(lx, ly, "evenodd");
    ctx2d.restore();
    return hit;
  }

  function clipHalfPlane(poly, px, py, nx, ny) {
    if (poly.length < 3) return [];
    var out = [], prev = poly[poly.length - 1];
    var prevD = (prev.x - px) * nx + (prev.y - py) * ny;
    for (var i = 0; i < poly.length; i++) {
      var cur = poly[i];
      var curD = (cur.x - px) * nx + (cur.y - py) * ny;
      if (curD >= -1e-4) {
        if (prevD < -1e-4) {
          var t1 = prevD / (prevD - curD);
          out.push({ x: prev.x + t1 * (cur.x - prev.x), y: prev.y + t1 * (cur.y - prev.y) });
        }
        out.push(cur);
      } else if (prevD >= -1e-4) {
        var t2 = prevD / (prevD - curD);
        out.push({ x: prev.x + t2 * (cur.x - prev.x), y: prev.y + t2 * (cur.y - prev.y) });
      }
      prev = cur; prevD = curD;
    }
    return out;
  }

  function shatterIntoVoronoiShards() {
    var prof = activeProfile();
    st.phase = "peel";
    save.totalCracks += 1;
    persist();

    var seeds = st.impactSeeds.slice(0, 5);
    var tries = 0;
    while (seeds.length < 13 && tries < 300) {
      tries++;
      var cand = { x: (Math.random() * 2.2 - 1.1) * R, y: (Math.random() * 2.2 - 1.1) * R };
      if (!isInsideFood(cand.x, cand.y)) continue;
      if (seeds.every(function (s) { return Math.hypot(s.x - cand.x, s.y - cand.y) > R * 0.33; })) {
        seeds.push(cand);
      }
    }

    var B = R * 1.35;
    var box = [{ x: -B, y: -B }, { x: B, y: -B }, { x: B, y: B }, { x: -B, y: B }];
    st.shards = [];

    seeds.forEach(function (si, i) {
      var cell = box;
      for (var j = 0; j < seeds.length; j++) {
        if (i === j) continue;
        var sj = seeds[j];
        var dx = sj.x - si.x, dy = sj.y - si.y;
        var len = Math.hypot(dx, dy) || 1;
        var mx = (si.x + sj.x) * 0.5 - (dx / len) * 1.2;
        var my = (si.y + sj.y) * 0.5 - (dy / len) * 1.2;
        cell = clipHalfPlane(cell, mx, my, -dx, -dy);
        if (cell.length < 3) break;
      }
      if (cell.length < 3) return;
      var cx = 0, cy = 0;
      cell.forEach(function (p) { cx += p.x; cy += p.y; });
      cx /= cell.length; cy /= cell.length;
      if (!isInsideFood(cx, cy) && !isInsideFood(si.x, si.y)) return;
      var localPoly = cell.map(function (p) { return { x: p.x - si.x, y: p.y - si.y }; });
      st.shards.push({
        x: si.x, y: si.y, poly: localPoly, peeled: false, rot: (Math.random() - 0.5) * 0.06
      });
    });

    spawnCrumbs(0, 0, 22, prof.shell.base);
    playCrackAudio(prof.sound, 1.0, 0);
    fireHaptic("shatter", 0.1, prof.sound, 1.0);
    syncStageUI();
  }

  function spawnCrumbs(lx, ly, count, col) {
    for (var i = 0; i < count; i++) {
      var a = Math.random() * Math.PI * 2, spd = 1.5 + Math.random() * 4.2;
      st.crumbs.push({
        x: CX + lx, y: CY + ly, vx: Math.cos(a) * spd, vy: Math.sin(a) * spd - 1.8,
        sz: 2.2 + Math.random() * 4.2, rot: Math.random() * 6.28, col: col, life: 1
      });
    }
  }

  function peelShard(sh, vx, vy, pan) {
    if (sh.peeled) return;
    sh.peeled = true;
    var spd = Math.hypot(vx || 0, vy || 0);
    var ang = spd > 4 ? Math.atan2(vy, vx) : Math.atan2(sh.y, sh.x) + (Math.random() - 0.5) * 0.4;
    var dist = R * (1.18 + Math.random() * 0.22);
    st.fallen.push({
      x: CX + sh.x, y: CY + sh.y,
      tx: CX + Math.cos(ang) * dist, ty: CY + Math.sin(ang) * dist * 0.85,
      poly: sh.poly, rot: sh.rot, trot: sh.rot + (Math.random() - 0.5) * 2.0, t: 0
    });
    spawnCrumbs(sh.x, sh.y, 4, activeProfile().shell.base);
    playPeelAudio(pan);
    fireHaptic("peel", Math.hypot(sh.x, sh.y) / R, activeProfile().sound, 0.55);

    var rem = st.shards.filter(function (s) { return !s.peeled; });
    if (rem.length <= 1) {
      rem.forEach(function (r) {
        r.peeled = true;
        var a2 = Math.atan2(r.y, r.x);
        st.fallen.push({
          x: CX + r.x, y: CY + r.y, tx: CX + Math.cos(a2) * R * 1.24, ty: CY + Math.sin(a2) * R * 1.0,
          poly: r.poly, rot: r.rot, trot: r.rot + 1.1, t: 0
        });
      });
      st.phase = "squish";
    }
    syncStageUI();
  }

  function addMemoryDimple(lx, ly, force) {
    st.dimples.forEach(function (d) { d.held = false; });
    var near = st.dimples.find(function (d) { return Math.hypot(d.x - lx, d.y - ly) < R * 0.16; });
    if (near) {
      near.x = near.x * 0.4 + lx * 0.6;
      near.y = near.y * 0.4 + ly * 0.6;
      near.fast = Math.max(near.fast, 0.35 * force);
      near.mem = Math.min(0.65, near.mem + 0.25 * force);
      near.held = true;
    } else {
      if (st.dimples.length >= 6) st.dimples.shift();
      st.dimples.push({ x: lx, y: ly, fast: 0.35 * force, mem: 0.32 * force, held: true });
    }
  }

  function awardCompletedCycle() {
    if (st.cycleAwarded) return;
    st.cycleAwarded = true;
    var tk = todayKey();
    var wasFirstToday = !save.calmLog[tk];
    save.calmLog[tk] = (save.calmLog[tk] || 0) + 1;
    var earned = wasFirstToday ? 65 : 15;
    save.stars += earned;
    persist();
    syncHeaderStars();
    showToast(wasFirstToday ? T().toastDailyBonus : T().toastCycleDone);
  }

  function onStageDown(lx, ly, pan) {
    var prof = activeProfile();
    var dr = Math.min(1, Math.hypot(lx, ly) / Math.max(1, R));
    if (!isInsideFood(lx, ly)) {
      if (Math.hypot(lx, ly) <= R * 1.52) fireHaptic("plate", 1, prof.sound, 0.3);
      return;
    }

    if (st.phase === "crack") {
      st.velX += 0.08; st.velY -= 0.08;
      if (st.impactSeeds.every(function (s) { return Math.hypot(s.x - lx, s.y - ly) > R * 0.22; })) {
        st.impactSeeds.push({ x: lx, y: ly });
      }
      var branches = 3 + Math.floor(Math.random() * 3);
      for (var b = 0; b < branches; b++) {
        var ang = (Math.PI * 2 * b) / branches + (Math.random() - 0.5) * 0.6;
        var pts = [{ x: lx, y: ly }], cx = lx, cy = ly;
        for (var s = 0; s < 4; s++) {
          ang += (Math.random() - 0.5) * 0.6;
          var nx = cx + Math.cos(ang) * (15 + Math.random() * 20);
          var ny = cy + Math.sin(ang) * (15 + Math.random() * 20);
          if (!isInsideFood(nx, ny)) break;
          pts.push({ x: nx, y: ny }); cx = nx; cy = ny;
        }
        if (pts.length >= 2) st.cracks.push({ pts: pts, w: 1.5 + Math.random() * 1.2 });
      }
      spawnCrumbs(lx, ly, 6, prof.shell.base);
      st.crackProgress = Math.min(100, st.crackProgress + 27 + Math.random() * 8);
      if (st.crackProgress >= 100) {
        shatterIntoVoronoiShards();
      } else {
        playCrackAudio(prof.sound, 0.55 + st.crackProgress / 160, pan);
        fireHaptic("crack", dr, prof.sound, 0.75);
        syncStageUI();
      }
    } else if (st.phase === "peel") {
      for (var i = st.shards.length - 1; i >= 0; i--) {
        var sh = st.shards[i];
        if (!sh.peeled && Math.hypot(lx - sh.x, ly - sh.y) < R * 0.42) {
          peelShard(sh, 0, 0, pan);
          break;
        }
      }
    } else if (st.phase === "squish") {
      st.velX += 0.13; st.velY -= 0.14;
      addMemoryDimple(lx, ly, 1.0);
      var wasOoze = st.oozeLevel >= 0.25;
      st.oozeLevel = Math.min(1, st.oozeLevel + 0.26);
      if (st.oozeLevel >= 0.25 && st.oozeBlobs.length < 7) {
        var oa = Math.random() * Math.PI * 2;
        st.oozeBlobs.push({
          x: lx * 0.5 + Math.cos(oa) * 12, y: ly * 0.5 + Math.sin(oa) * 12,
          r: 14 + Math.random() * 15, curR: 3
        });
      }
      if (st.oozeLevel >= 0.25) awardCompletedCycle();
      playSquishAudio(pan, !wasOoze && st.oozeLevel >= 0.25, false);
      fireHaptic(st.oozeLevel >= 0.25 ? "ooze" : "squish", dr, prof.sound, 0.85);
      syncStageUI();
    }
  }

  function resizeCanvas() {
    var wrap = document.getElementById("canvasWrap");
    if (!wrap) return;
    var rect = wrap.getBoundingClientRect();
    if (rect.width < 40) return;
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = Math.round(rect.width); H = Math.round(rect.height);
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    ctx2d.setTransform(dpr, 0, 0, dpr, 0, 0);
    CX = W * 0.5; CY = H * 0.49; R = Math.min(W, H) * 0.305;
  }

  function drawPlate(c) {
    var th = save.theme;
    c.save();
    c.beginPath(); c.ellipse(CX, CY + 11, R * 1.48, R * 1.24, 0, 0, Math.PI * 2);
    c.fillStyle = th === "light" ? "rgba(54,37,22,0.13)" : "rgba(0,0,0,0.56)";
    c.shadowColor = c.fillStyle; c.shadowBlur = 24; c.shadowOffsetY = 10; c.fill();
    c.restore();

    var rg = c.createLinearGradient(CX - R * 1.4, CY - R * 1.2, CX + R * 1.4, CY + R * 1.2);
    if (th === "light") { rg.addColorStop(0, "#ffffff"); rg.addColorStop(1, "#e5ddd0"); }
    else if (th === "dark") { rg.addColorStop(0, "#332e29"); rg.addColorStop(1, "#191614"); }
    else { rg.addColorStop(0, "#24201d"); rg.addColorStop(1, "#100e0d"); }

    c.beginPath(); c.ellipse(CX, CY + 4, R * 1.46, R * 1.22, 0, 0, Math.PI * 2);
    c.fillStyle = rg; c.fill();

    if (th === "obsidian") {
      c.strokeStyle = "#f5c451"; c.lineWidth = 2.6;
      c.beginPath(); c.ellipse(CX, CY + 4, R * 1.40, R * 1.16, 0, 0, Math.PI * 2); c.stroke();
    }

    var wg = c.createRadialGradient(CX - R * 0.25, CY - R * 0.2, R * 0.1, CX, CY + 4, R * 1.26);
    if (th === "light") { wg.addColorStop(0, "#fffdf9"); wg.addColorStop(1, "#efe8dc"); }
    else { wg.addColorStop(0, "#26221e"); wg.addColorStop(1, "#171412"); }
    c.beginPath(); c.ellipse(CX, CY + 4, R * 1.22, R * 1.0, 0, 0, Math.PI * 2);
    c.fillStyle = wg; c.fill();
  }

  function drawShellFill(c, prof, nowSec) {
    var sg = c.createRadialGradient(-R * 0.32, -R * 0.38, R * 0.06, 0, 0, R * 1.25);
    sg.addColorStop(0, prof.shell.hi); sg.addColorStop(0.55, prof.shell.base); sg.addColorStop(1, prof.shell.rim);
    c.fillStyle = sg; c.fillRect(-R * 1.4, -R * 1.4, R * 2.8, R * 2.8);

    if (prof.shape === "bun") {
      c.strokeStyle = "rgba(120,53,15,0.32)"; c.lineWidth = 2.4;
      for (var d = -R * 1.4; d <= R * 1.4; d += R * 0.36) {
        c.beginPath(); c.moveTo(d, -R); c.lineTo(d + R * 0.9, R); c.stroke();
        c.beginPath(); c.moveTo(d + R * 0.9, -R); c.lineTo(d, R); c.stroke();
      }
    } else if (prof.shape === "burger") {
      c.fillStyle = "#16a34a"; c.fillRect(-R * 1.2, R * 0.14, R * 2.4, R * 0.11);
      c.fillStyle = "#facc15"; c.fillRect(-R * 1.2, R * 0.24, R * 2.4, R * 0.11);
      c.fillStyle = "#5c240c"; c.fillRect(-R * 1.2, R * 0.34, R * 2.4, R * 0.15);
    }

    var spCols = ["#f472b6", "#38bdf8", "#facc15", "#4ade80", "#ffffff"];
    st.specks.forEach(function (sp, idx) {
      c.save(); c.translate(sp.nx * R, sp.ny * R); c.rotate(sp.rot);
      c.fillStyle = prof.shape === "donut" ? spCols[idx % 5] : prof.shell.specks;
      c.globalAlpha = prof.id === "salted_egg" ? 0.4 : 0.82;
      c.beginPath(); c.ellipse(0, 0, sp.r, sp.r * 0.62, 0, 0, Math.PI * 2); c.fill();
      c.restore();
    });

    // Rarity visual shaders (Crystal sparkles / Aurora thin-film iridescence)
    if (prof.rarity === "aurora") {
      var ag = c.createLinearGradient(-R, -R, R, R);
      ag.addColorStop(0, "rgba(56,189,248,0.25)");
      ag.addColorStop(0.5, "rgba(244,114,182,0.24)");
      ag.addColorStop(1, "rgba(250,204,21,0.32)");
      c.fillStyle = ag; c.fillRect(-R * 1.3, -R * 1.3, R * 2.6, R * 2.6);
    }
    if (prof.rarity === "crystal" || prof.rarity === "aurora") {
      c.fillStyle = "#fffdf5";
      for (var k = 0; k < 12; k++) {
        var tw = 0.35 + 0.65 * Math.max(0, Math.sin(nowSec * 3.4 + k * 2.1));
        var sx = Math.cos(k * 1.9) * R * (0.25 + (k % 3) * 0.22);
        var sy = Math.sin(k * 2.3) * R * (0.22 + (k % 4) * 0.16);
        c.globalAlpha = tw * 0.85;
        c.beginPath(); c.arc(sx, sy, 2.2 * tw, 0, Math.PI * 2); c.fill();
      }
      c.globalAlpha = 1;
    }

    c.fillStyle = "rgba(255,255,255," + prof.gloss + ")";
    c.beginPath(); c.ellipse(-R * 0.34, -R * 0.44, R * 0.45, R * 0.16, -0.58, 0, Math.PI * 2); c.fill();

    if (st.recoatAnim > 0.01) {
      var sx2 = (1 - st.recoatAnim) * R * 3.2 - R * 1.6;
      var wg = c.createLinearGradient(sx2 - 40, -R, sx2 + 40, R);
      wg.addColorStop(0, "rgba(255,255,255,0)"); wg.addColorStop(0.5, "rgba(255,255,255,0.58)"); wg.addColorStop(1, "rgba(255,255,255,0)");
      c.fillStyle = wg; c.fillRect(-R * 1.4, -R * 1.4, R * 2.8, R * 2.8);
    }
  }

  var lastFrameMs = performance.now();
  function renderLoop(nowMs) {
    var dt = Math.min(0.05, Math.max(0.004, (nowMs - lastFrameMs) / 1000));
    lastFrameMs = nowMs;
    var nowSec = nowMs / 1000;
    var prof = activeProfile();

    // Spring squash + Kelvin-Voigt dual-timescale memory-foam decay
    var tx = st.pointerDown ? (st.phase === "squish" ? 1.065 : 1.028) : 1;
    var ty = st.pointerDown ? (st.phase === "squish" ? 0.920 : 0.965) : 1;
    st.velX = (st.velX + (tx - st.scaleX) * 0.12) * 0.80;
    st.velY = (st.velY + (ty - st.scaleY) * 0.12) * 0.80;
    st.scaleX += st.velX; st.scaleY += st.velY;

    var tauMem = Math.max(0.35, (prof.rebound || 1.8) / 2.1);
    for (var dIdx = st.dimples.length - 1; dIdx >= 0; dIdx--) {
      var dm = st.dimples[dIdx];
      if (!dm.held) {
        dm.fast *= Math.exp(-dt / 0.08);
        dm.mem *= Math.exp(-dt / tauMem);
        if (dm.fast + dm.mem < 0.015) st.dimples.splice(dIdx, 1);
      }
    }

    if (st.recoatAnim > 0) st.recoatAnim = Math.max(0, st.recoatAnim - dt * 2.2);
    st.oozeBlobs.forEach(function (b) { b.curR += (b.r - b.curR) * 0.12; });

    ctx2d.clearRect(0, 0, W, H);
    drawPlate(ctx2d);

    // Fallen shards on plate
    st.fallen.forEach(function (fs) {
      fs.t = Math.min(1, fs.t + dt * 4.2);
      var ease = 1 - Math.pow(1 - fs.t, 3);
      var fx = fs.x + (fs.tx - fs.x) * ease;
      var fy = fs.y + (fs.ty - fs.y) * ease - Math.sin(fs.t * Math.PI) * 15;
      ctx2d.save(); ctx2d.translate(fx, fy); ctx2d.rotate(fs.rot + (fs.trot - fs.rot) * ease); ctx2d.scale(0.62, 0.62);
      ctx2d.beginPath();
      fs.poly.forEach(function (p, i) { if (i === 0) ctx2d.moveTo(p.x, p.y); else ctx2d.lineTo(p.x, p.y); });
      ctx2d.closePath();
      ctx2d.fillStyle = prof.shell.base; ctx2d.fill();
      ctx2d.strokeStyle = "rgba(255,255,255,0.42)"; ctx2d.lineWidth = 1.4; ctx2d.stroke();
      ctx2d.restore();
    });

    ctx2d.save();
    ctx2d.translate(CX, CY);
    ctx2d.scale(st.scaleX, st.scaleY);

    // Food contact shadow
    ctx2d.save(); ctx2d.translate(4, 13);
    traceFoodPath(ctx2d, prof.shape, R * 0.98);
    ctx2d.fillStyle = "rgba(0,0,0,0.22)"; ctx2d.shadowColor = "rgba(0,0,0,0.24)"; ctx2d.shadowBlur = 16;
    ctx2d.fill("evenodd"); ctx2d.restore();

    // Wooden stick / bamboo skewer
    if (prof.shape === "icebar" || prof.shape === "stick") {
      ctx2d.fillStyle = "#d6a874";
      ctx2d.beginPath(); ctx2d.roundRect(-12, R * 0.56, 24, R * 0.62, 11); ctx2d.fill();
    } else if (prof.shape === "strawberry" || prof.shape === "apple" || prof.shape === "grape") {
      ctx2d.fillStyle = "#d6ad79"; ctx2d.beginPath(); ctx2d.roundRect(-4.5, -R * 1.34, 9, R * 0.58, 4.5); ctx2d.fill();
      ctx2d.fillStyle = "#4d7c0f";
      ctx2d.beginPath(); ctx2d.ellipse(15, -R * 0.93, 14, 6, -0.38, 0, Math.PI * 2); ctx2d.fill();
      if (prof.shape === "strawberry") {
        ctx2d.beginPath(); ctx2d.ellipse(-15, -R * 0.92, 14, 6, 0.38, 0, Math.PI * 2); ctx2d.fill();
      }
    }

    // Soft memory-foam core + lingering finger dimples + glossy ooze droplets
    ctx2d.save();
    traceFoodPath(ctx2d, prof.shape, R);
    ctx2d.clip("evenodd");
    var cg = ctx2d.createRadialGradient(-R * 0.28, -R * 0.34, R * 0.08, 0, 0, R * 1.25);
    cg.addColorStop(0, prof.core.hi); cg.addColorStop(0.58, prof.core.base); cg.addColorStop(1, prof.core.shade);
    ctx2d.fillStyle = cg; ctx2d.fillRect(-R * 1.4, -R * 1.4, R * 2.8, R * 2.8);

    st.dimples.forEach(function (dm) {
      var amp = Math.min(1, dm.fast + dm.mem);
      var dg = ctx2d.createRadialGradient(dm.x, dm.y, 2, dm.x, dm.y, R * 0.42);
      dg.addColorStop(0, "rgba(25,12,5," + (0.30 * amp).toFixed(3) + ")");
      dg.addColorStop(0.62, "rgba(255,255,255," + (0.16 * amp).toFixed(3) + ")");
      dg.addColorStop(1, "rgba(0,0,0,0)");
      ctx2d.fillStyle = dg; ctx2d.fillRect(-R * 1.4, -R * 1.4, R * 2.8, R * 2.8);
    });

    st.oozeBlobs.forEach(function (b) {
      var og = ctx2d.createRadialGradient(b.x - b.curR * 0.25, b.y - b.curR * 0.25, 1, b.x, b.y, b.curR);
      og.addColorStop(0, prof.ooze.hi); og.addColorStop(0.65, prof.ooze.color); og.addColorStop(1, prof.ooze.color);
      ctx2d.fillStyle = og; ctx2d.beginPath(); ctx2d.arc(b.x, b.y, b.curR, 0, Math.PI * 2); ctx2d.fill();
      ctx2d.fillStyle = "rgba(255,255,255,0.58)";
      ctx2d.beginPath(); ctx2d.ellipse(b.x - b.curR * 0.28, b.y - b.curR * 0.3, b.curR * 0.26, b.curR * 0.14, -0.5, 0, Math.PI * 2); ctx2d.fill();
    });
    ctx2d.restore();

    // Intact shell OR clipped Voronoi bevel shards
    if (st.phase === "crack") {
      ctx2d.save();
      traceFoodPath(ctx2d, prof.shape, R); ctx2d.clip("evenodd");
      drawShellFill(ctx2d, prof, nowSec);
      st.cracks.forEach(function (cr) {
        ctx2d.beginPath(); ctx2d.moveTo(cr.pts[0].x + 1.2, cr.pts[0].y + 1.2);
        for (var i = 1; i < cr.pts.length; i++) ctx2d.lineTo(cr.pts[i].x + 1.2, cr.pts[i].y + 1.2);
        ctx2d.strokeStyle = "rgba(255,255,255,0.65)"; ctx2d.lineWidth = cr.w + 0.6; ctx2d.lineCap = "round"; ctx2d.stroke();
        ctx2d.beginPath(); ctx2d.moveTo(cr.pts[0].x, cr.pts[0].y);
        for (var j = 1; j < cr.pts.length; j++) ctx2d.lineTo(cr.pts[j].x, cr.pts[j].y);
        ctx2d.strokeStyle = "rgba(20,10,4,0.84)"; ctx2d.lineWidth = cr.w; ctx2d.stroke();
      });
      ctx2d.restore();
    } else if (st.phase === "peel") {
      ctx2d.save();
      traceFoodPath(ctx2d, prof.shape, R); ctx2d.clip("evenodd");
      st.shards.forEach(function (sh) {
        if (sh.peeled) return;
        ctx2d.save(); ctx2d.translate(sh.x, sh.y); ctx2d.rotate(sh.rot);
        ctx2d.beginPath();
        sh.poly.forEach(function (p, i) { if (i === 0) ctx2d.moveTo(p.x, p.y); else ctx2d.lineTo(p.x, p.y); });
        ctx2d.closePath();
        ctx2d.shadowColor = "rgba(0,0,0,0.32)"; ctx2d.shadowBlur = 6; ctx2d.shadowOffsetX = 1.5; ctx2d.shadowOffsetY = 2.5;
        ctx2d.fillStyle = prof.shell.base; ctx2d.fill(); ctx2d.shadowColor = "transparent";
        ctx2d.clip(); ctx2d.translate(-sh.x, -sh.y);
        drawShellFill(ctx2d, prof, nowSec);
        ctx2d.restore();

        ctx2d.save(); ctx2d.translate(sh.x, sh.y); ctx2d.rotate(sh.rot);
        ctx2d.beginPath();
        sh.poly.forEach(function (p, i) { if (i === 0) ctx2d.moveTo(p.x, p.y); else ctx2d.lineTo(p.x, p.y); });
        ctx2d.closePath();
        ctx2d.strokeStyle = "rgba(255,252,245,0.62)"; ctx2d.lineWidth = 1.6; ctx2d.stroke();
        ctx2d.restore();
      });
      ctx2d.restore();
    }
    ctx2d.restore();

    // Flying crumbs
    for (var ci = st.crumbs.length - 1; ci >= 0; ci--) {
      var cr = st.crumbs[ci];
      cr.x += cr.vx; cr.y += cr.vy; cr.vy += 0.22; cr.life -= 0.026;
      if (cr.life <= 0) { st.crumbs.splice(ci, 1); continue; }
      ctx2d.save(); ctx2d.globalAlpha = cr.life; ctx2d.translate(cr.x, cr.y); ctx2d.rotate(cr.rot);
      ctx2d.fillStyle = cr.col; ctx2d.fillRect(-cr.sz * 0.5, -cr.sz * 0.35, cr.sz, cr.sz * 0.7);
      ctx2d.restore();
    }

    requestAnimationFrame(renderLoop);
  }

  /* ---------- UI Rendering & 4-Tab Views ---------- */
  function rarityText(r) {
    return r === "aurora" ? T().rarityAurora : (r === "crystal" ? T().rarityCrystal : T().rarityClassic);
  }

  function hasFoodUnlocked(foodId) {
    return RARITIES.some(function (r) { return save.stamps.indexOf(foodId + ":" + r) >= 0; });
  }

  function bestRarityFor(foodId) {
    if (save.stamps.indexOf(foodId + ":aurora") >= 0) return "aurora";
    if (save.stamps.indexOf(foodId + ":crystal") >= 0) return "crystal";
    return "classic";
  }

  function syncHeaderStars() {
    document.getElementById("starBalance").textContent = String(save.stars);
    document.getElementById("crystalBadge").textContent = "❖ " + save.crystals + "/50";
    document.getElementById("stampCountTxt").textContent = save.stamps.length + " / 48";
    document.getElementById("pullStarBtn").disabled = save.stars < 60;
  }

  function syncStageUI() {
    var t = T(), prof = activeProfile();
    document.getElementById("foodName").textContent = prof.name;
    document.getElementById("foodDesc").textContent = prof.desc;
    var badge = document.getElementById("foodRarityBadge");
    badge.textContent = rarityText(prof.rarity);
    badge.className = "rarity-badge " + prof.rarity;
    document.getElementById("crackCounter").textContent = "×" + save.totalCracks;

    document.getElementById("step1").className = "step-item" + (st.phase === "crack" ? " active" : " done");
    document.getElementById("step2").className = "step-item" + (st.phase === "peel" ? " active" : (st.phase === "squish" ? " done" : ""));
    document.getElementById("step3").className = "step-item" + (st.phase === "squish" ? " active" : "");

    var cue = document.getElementById("stageCue");
    var peelBtn = document.getElementById("peelAllBtn");
    if (st.phase === "crack") {
      cue.textContent = st.crackProgress > 0 ? t.cueCrackProg(Math.round(st.crackProgress)) : t.cueCrackInit;
      peelBtn.hidden = true;
    } else if (st.phase === "peel") {
      var rem = st.shards.filter(function (s) { return !s.peeled; }).length;
      cue.textContent = t.cuePeel(rem);
      peelBtn.hidden = false;
      peelBtn.textContent = t.peelAll;
    } else {
      cue.textContent = st.oozeLevel >= 0.25 ? t.cueSquishOoze(prof.oozeLabel) : t.cueSquishInit;
      peelBtn.hidden = true;
    }
  }

  function renderTray() {
    var t = T();
    var unlocked = FOODS.filter(function (f) { return hasFoodUnlocked(f.id); });
    document.getElementById("trayHeaderTxt").textContent = unlocked.length + "/16 · " + t.trayLabel;
    document.getElementById("trayExpandBtn").textContent = st.trayExpanded ? t.collapse : t.expand;
    var tray = document.getElementById("foodTray");
    tray.classList.toggle("expanded", st.trayExpanded);

    var html = unlocked.map(function (f) {
      var cp = f.copy[save.locale] || f.copy["zh-Hans"];
      var active = !save.activeDiyId && save.activeId === f.id;
      var rar = bestRarityFor(f.id);
      return '<button type="button" class="food-pill' + (active ? " active" : "") + '" data-food="' + f.id + '">' +
        '<div class="pill-top"><span class="pill-swatch" style="background:' + f.shell.base + '"></span>' +
        '<span class="rarity-badge ' + rar + '">' + rarityText(rar) + '</span></div>' +
        '<div class="pill-name">' + cp.short + '</div>' +
        '<div class="pill-sub">' + cp.sub + '</div></button>';
    }).join("");

    html += save.diyList.map(function (d) {
      var active = save.activeDiyId === d.id;
      return '<button type="button" class="food-pill' + (active ? " active" : "") + '" data-diy="' + d.id + '">' +
        '<div class="pill-top"><span class="pill-swatch" style="background:' + d.shellCol + '"></span>' +
        '<span class="rarity-badge ' + d.rarity + '">DIY</span></div>' +
        '<div class="pill-name">' + d.name + '</div>' +
        '<div class="pill-sub">' + d.oozeName + '</div></button>';
    }).join("");

    tray.innerHTML = html;
  }

  function renderCodex() {
    var grid = document.getElementById("codexGrid");
    var syms = { classic: "●", crystal: "✦", aurora: "♛" };
    grid.innerHTML = FOODS.map(function (f) {
      var cp = f.copy[save.locale] || f.copy["zh-Hans"];
      var any = hasFoodUnlocked(f.id);
      var btns = RARITIES.map(function (r) {
        var owned = save.stamps.indexOf(f.id + ":" + r) >= 0;
        return '<button type="button" class="stamp-btn' + (owned ? " owned" : "") + '" ' +
          (owned ? 'data-pick="' + f.id + ':' + r + '"' : "disabled") + '>' + syms[r] + '</button>';
      }).join("");
      return '<div class="codex-item">' +
        '<div style="display:flex;align-items:center;gap:7px;">' +
        '<span class="pill-swatch" style="background:' + (any ? f.shell.base : "var(--subtle-2)") + '"></span>' +
        '<strong style="font-size:13px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' + (any ? cp.short : "???") + '</strong></div>' +
        '<div class="stamp-row">' + btns + '</div></div>';
    }).join("");
  }

  var diyState = { shape: "strawberry", sound: "glass", rarity: "aurora", shellCol: "#f43f5e", oozeCol: "#fb7185", rebound: 1.8 };

  function renderDIYForm() {
    var t = T();
    var sel = document.getElementById("diyShapeSelect");
    sel.innerHTML = FOODS.map(function (f) {
      var cp = f.copy[save.locale] || f.copy["zh-Hans"];
      return '<option value="' + f.shape + '"' + (f.shape === diyState.shape ? " selected" : "") + '>' + cp.short + '</option>';
    }).join("");

    document.getElementById("diyMatChips").innerHTML = MATERIALS.map(function (m) {
      return '<button type="button" class="chip-btn' + (m.id === diyState.sound ? " active" : "") + '" data-mat="' + m.id + '">' + m.label + '</button>';
    }).join("");

    document.getElementById("diyRarityChips").innerHTML = RARITIES.map(function (r) {
      return '<button type="button" class="chip-btn' + (r === diyState.rarity ? " active" : "") + '" data-rar="' + r + '">' + rarityText(r) + '</button>';
    }).join("");

    document.getElementById("diyShellSwatches").innerHTML = SHELL_SWATCHES.map(function (c) {
      return '<button type="button" class="color-dot' + (c === diyState.shellCol ? " active" : "") + '" style="background:' + c + '" data-scol="' + c + '"></button>';
    }).join("");

    document.getElementById("diyOozeSwatches").innerHTML = OOZE_SWATCHES.map(function (c) {
      return '<button type="button" class="color-dot' + (c === diyState.oozeCol ? " active" : "") + '" style="background:' + c + '" data-ocol="' + c + '"></button>';
    }).join("");

    var nameIn = document.getElementById("diyNameInput");
    var oozeIn = document.getElementById("diyOozeInput");
    if (!nameIn.value) nameIn.value = t.diyDefaultName;
    if (!oozeIn.value) oozeIn.value = t.diyDefaultOoze;
  }

  function renderCalmAndSettings() {
    var days = [];
    for (var i = 27; i >= 0; i--) {
      var d = new Date(); d.setDate(d.getDate() - i);
      days.push(todayKey(d));
    }
    var activeDays = Object.keys(save.calmLog).length;
    document.getElementById("calmDaysBadge").textContent = activeDays + " d · ×" + save.totalCracks;
    document.getElementById("calmGrid").innerHTML = days.map(function (k) {
      var cnt = save.calmLog[k] || 0;
      return '<div class="cal-cell' + (cnt > 0 ? " hit" : "") + '">' + k.slice(-2) + '</div>';
    }).join("");

    // Hide APK download button when already running inside native Android APK shell
    if (window.AndroidHaptics) {
      document.getElementById("installCard").hidden = true;
    }

    var langs = [
      { id: "zh-Hans", label: "简体中文" },
      { id: "zh-Hant", label: "繁體中文" },
      { id: "ko", label: "한국어" },
      { id: "en", label: "English" }
    ];
    document.getElementById("langGrid").innerHTML = langs.map(function (l) {
      return '<button type="button" class="chip-btn' + (save.locale === l.id ? " active" : "") + '" style="padding:10px;" data-lang="' + l.id + '">' + l.label + '</button>';
    }).join("");
  }

  function applyLocaleStrings() {
    var t = T();
    document.documentElement.lang = save.locale;
    document.title = t.title + " · Crispy Squishy";
    document.getElementById("brandTitle").textContent = t.title;
    document.getElementById("brandSub").textContent = t.subtitle;
    document.getElementById("tabBtnStage").textContent = "✨ " + t.tabStage;
    document.getElementById("tabBtnBlind").textContent = "🎁 " + t.tabBlind;
    document.getElementById("tabBtnDIY").textContent = "🎨 " + t.tabDIY;
    document.getElementById("tabBtnCalm").textContent = "📅 " + t.tabCalm;
    document.getElementById("step1Txt").textContent = t.step1;
    document.getElementById("step2Txt").textContent = t.step2;
    document.getElementById("step3Txt").textContent = t.step3;
    document.getElementById("recoatTxt").textContent = t.recoat;
    document.getElementById("goBlindTxt").textContent = t.goBlind;
    document.getElementById("blindTitle").textContent = t.blindTitle;
    document.getElementById("blindHint").textContent = t.blindHint;
    document.getElementById("pullStarBtn").textContent = t.blindPullBtn;
    document.getElementById("pullBoostBtn").textContent = t.blindBoostBtn;
    document.getElementById("diyTitle").textContent = t.diyTitle;
    document.getElementById("lblDiyName").textContent = t.diyName;
    document.getElementById("lblDiyShape").textContent = t.diyShape;
    document.getElementById("lblDiyMat").textContent = t.diyMat;
    document.getElementById("lblDiyRarity").textContent = t.diyRarity;
    document.getElementById("lblDiyShellCol").textContent = t.diyShellCol;
    document.getElementById("lblDiyOozeCol").textContent = t.diyOozeCol;
    document.getElementById("lblDiyOozeName").textContent = t.diyOozeName;
    document.getElementById("lblDiyRebound").textContent = t.diyRebound;
    document.getElementById("diySaveBtn").textContent = t.diySave;
    document.getElementById("calmTitle").textContent = t.calmTitle;
    document.getElementById("installTitle").textContent = t.installTitle;
    document.getElementById("installIOSDesc").textContent = t.installIOS;
    document.getElementById("installAndroidTxt").textContent = t.installAndroidBtn;
    document.getElementById("breathTitle").textContent = t.breathTitle;
    document.getElementById("breathSub").textContent = t.breathSub;
    document.getElementById("breathClaimBtn").textContent = t.breathClaim;

    syncHeaderStars();
    syncStageUI();
    renderTray();
    renderCodex();
    renderDIYForm();
    renderCalmAndSettings();
  }

  /* ---------- Blind Bag Pull with 50-Crystal Soft Pity ---------- */
  function executeBlindBagPull(isFreeRare) {
    if (!isFreeRare) {
      if (save.stars < 60) return;
      save.stars -= 60;
    }
    var allStamps = [];
    FOODS.forEach(function (f) { RARITIES.forEach(function (r) { allStamps.push(f.id + ":" + r); }); });
    var unowned = allStamps.filter(function (s) { return save.stamps.indexOf(s) < 0; });

    var chosen;
    if (save.crystals >= 50 && unowned.length > 0) {
      save.crystals -= 50;
      chosen = unowned[Math.floor(Math.random() * unowned.length)];
    } else {
      var roll = Math.random();
      var rar = isFreeRare
        ? (roll < 0.35 ? "aurora" : (roll < 0.80 ? "crystal" : "classic"))
        : (roll < 0.10 ? "aurora" : (roll < 0.38 ? "crystal" : "classic"));
      var fPick = FOODS[Math.floor(Math.random() * FOODS.length)];
      chosen = fPick.id + ":" + rar;
    }

    var parts = chosen.split(":");
    var fObj = FOODS.find(function (x) { return x.id === parts[0]; }) || FOODS[0];
    var cp = fObj.copy[save.locale] || fObj.copy["zh-Hans"];
    var isNew = save.stamps.indexOf(chosen) < 0;

    if (isNew) {
      save.stamps.push(chosen);
      showToast("✨ NEW! " + cp.short + " · " + rarityText(parts[1]));
    } else {
      save.crystals += 25;
      showToast("❖ +25 (" + cp.short + ")");
    }
    save.activeDiyId = null;
    save.activeId = parts[0];
    save.activeRarity = parts[1];
    persist();
    playCrackAudio("glass", 1.0, 0);
    fireHaptic("shatter", 0.2, "glass", 1.0);
    syncHeaderStars();
    renderTray();
    renderCodex();
    resetStage(true);
  }

  var toastTimer = null;
  function showToast(msg) {
    var el = document.getElementById("toastEl");
    el.textContent = msg; el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.hidden = true; }, 2600);
  }

  function switchTab(tab) {
    ["stage", "blind", "diy", "calm"].forEach(function (k) {
      document.getElementById("view" + (k === "diy" ? "DIY" : k.charAt(0).toUpperCase() + k.slice(1))).hidden = (k !== tab);
      document.getElementById("tabBtn" + (k === "diy" ? "DIY" : k.charAt(0).toUpperCase() + k.slice(1))).classList.toggle("active", k === tab);
    });
    if (tab === "stage") setTimeout(resizeCanvas, 20);
  }

  function applyTheme(mode) {
    save.theme = mode; persist();
    document.documentElement.setAttribute("data-theme", mode);
    document.getElementById("themeBtn").textContent = mode === "light" ? "🌙" : (mode === "dark" ? "👑" : "☀️");
  }

  /* ---------- Event Wiring ---------- */
  function bindEvents() {
    ["touchstart", "mousedown", "click"].forEach(function (ev) {
      window.addEventListener(ev, function () { ensureAudio(); }, { passive: true, once: true });
    });

    var lastPt = { x: 0, y: 0 };
    function localPt(e) {
      var r = canvas.getBoundingClientRect();
      var x = e.clientX - r.left, y = e.clientY - r.top;
      return { lx: (x - CX) / st.scaleX, ly: (y - CY) / st.scaleY, pan: ((x / Math.max(1, r.width)) - 0.5) * 1.6 };
    }

    canvas.addEventListener("pointerdown", function (e) {
      e.preventDefault();
      st.pointerDown = true;
      var pt = localPt(e);
      lastPt = { x: pt.lx, y: pt.ly };
      onStageDown(pt.lx, pt.ly, pt.pan);
    });

    canvas.addEventListener("pointermove", function (e) {
      if (!st.pointerDown) return;
      var pt = localPt(e);
      var vx = pt.lx - lastPt.x, vy = pt.ly - lastPt.y;
      if (st.phase === "peel") {
        for (var i = st.shards.length - 1; i >= 0; i--) {
          var sh = st.shards[i];
          if (!sh.peeled && Math.hypot(pt.lx - sh.x, pt.ly - sh.y) < R * 0.40) {
            peelShard(sh, vx, vy, pt.pan);
            break;
          }
        }
      } else if (st.phase === "squish" && isInsideFood(pt.lx, pt.ly)) {
        addMemoryDimple(pt.lx, pt.ly, 0.85);
        if (Math.hypot(vx, vy) > 10) {
          fireHaptic("knead", Math.hypot(pt.lx, pt.ly) / R, activeProfile().sound, 0.45);
          var now = Date.now();
          if (now - lastKneadAudioAt >= 145) {
            lastKneadAudioAt = now;
            playSquishAudio(pt.pan, false, true);
          }
        }
      }
      lastPt = { x: pt.lx, y: pt.ly };
    });

    function endPtr() {
      st.pointerDown = false;
      st.dimples.forEach(function (d) { d.held = false; });
    }
    window.addEventListener("pointerup", endPtr);
    window.addEventListener("pointercancel", endPtr);
    window.addEventListener("resize", resizeCanvas);

    document.getElementById("recoatBtn").addEventListener("click", function () {
      playPeelAudio(0); fireHaptic("squish", 0.3, "glass", 0.5); resetStage(true);
    });
    document.getElementById("peelAllBtn").addEventListener("click", function () {
      st.shards.forEach(function (sh) { if (!sh.peeled) peelShard(sh, 0, 0, 0); });
    });
    document.getElementById("goBlindBtn").addEventListener("click", function () { switchTab("blind"); });
    document.getElementById("trayExpandBtn").addEventListener("click", function () {
      st.trayExpanded = !st.trayExpanded; renderTray();
    });

    document.getElementById("foodTray").addEventListener("click", function (e) {
      var fb = e.target.closest("[data-food]");
      if (fb) {
        var fid = fb.getAttribute("data-food");
        save.activeDiyId = null; save.activeId = fid; save.activeRarity = bestRarityFor(fid);
        persist(); renderTray(); resetStage(true); return;
      }
      var db = e.target.closest("[data-diy]");
      if (db) {
        save.activeDiyId = db.getAttribute("data-diy");
        persist(); renderTray(); resetStage(true);
      }
    });

    // Left-edge cumulative foil tear gesture
    var foil = document.getElementById("foilPack");
    var tearStart = null, tearProg = 0;
    function setTearUI(p) {
      tearProg = Math.max(0, Math.min(1, p));
      var w = foil.getBoundingClientRect().width - 28;
      document.getElementById("tearFill").style.width = Math.max(34, tearProg * w) + "px";
      document.getElementById("tearPctTxt").textContent = Math.round(tearProg * 100) + "%";
    }
    foil.addEventListener("pointerdown", function (e) {
      if (save.stars < 60) return;
      var r = foil.getBoundingClientRect();
      if (e.clientX - r.left <= r.width * 0.42) {
        tearStart = e.clientX;
        foil.setPointerCapture(e.pointerId);
      }
    });
    foil.addEventListener("pointermove", function (e) {
      if (tearStart === null) return;
      var r = foil.getBoundingClientRect();
      var p = (e.clientX - tearStart) / Math.max(1, r.width * 0.68);
      if (Math.floor(p * 6) > Math.floor(tearProg * 6)) {
        playPeelAudio((p - 0.5) * 1.2);
        fireHaptic("peel", 0.4, "glass", 0.5);
      }
      setTearUI(p);
    });
    foil.addEventListener("pointerup", function () {
      if (tearStart !== null && tearProg >= 0.72 && save.stars >= 60) {
        executeBlindBagPull(false);
      }
      tearStart = null; setTearUI(0);
    });

    document.getElementById("pullStarBtn").addEventListener("click", function () { executeBlindBagPull(false); });

    // 5-Second Mindful Breathing Modal
    var breathInterval = null;
    document.getElementById("pullBoostBtn").addEventListener("click", function () {
      var modal = document.getElementById("breathModal");
      var cd = document.getElementById("breathCountdown");
      var btn = document.getElementById("breathClaimBtn");
      var left = 5;
      cd.textContent = "5"; btn.disabled = true; modal.hidden = false;
      clearInterval(breathInterval);
      breathInterval = setInterval(function () {
        left -= 1;
        if (left <= 0) {
          clearInterval(breathInterval);
          cd.textContent = "✓"; btn.disabled = false;
          fireHaptic("squish", 0.3, "glass", 0.5);
        } else {
          cd.textContent = String(left);
        }
      }, 1000);
    });
    document.getElementById("breathClaimBtn").addEventListener("click", function () {
      document.getElementById("breathModal").hidden = true;
      executeBlindBagPull(true);
    });

    document.getElementById("codexGrid").addEventListener("click", function (e) {
      var b = e.target.closest("[data-pick]");
      if (!b) return;
      var parts = b.getAttribute("data-pick").split(":");
      save.activeDiyId = null; save.activeId = parts[0]; save.activeRarity = parts[1];
      persist(); renderTray(); resetStage(true); switchTab("stage");
    });

    // DIY Workshop events
    document.getElementById("diyShapeSelect").addEventListener("change", function (e) { diyState.shape = e.target.value; });
    document.getElementById("diyReboundRange").addEventListener("input", function (e) {
      diyState.rebound = parseFloat(e.target.value);
      document.getElementById("diyReboundVal").textContent = diyState.rebound.toFixed(1) + "s";
    });
    document.getElementById("viewDIY").addEventListener("click", function (e) {
      var m = e.target.closest("[data-mat]"); if (m) { diyState.sound = m.getAttribute("data-mat"); renderDIYForm(); return; }
      var r = e.target.closest("[data-rar]"); if (r) { diyState.rarity = r.getAttribute("data-rar"); renderDIYForm(); return; }
      var sc = e.target.closest("[data-scol]"); if (sc) { diyState.shellCol = sc.getAttribute("data-scol"); renderDIYForm(); return; }
      var oc = e.target.closest("[data-ocol]"); if (oc) { diyState.oozeCol = oc.getAttribute("data-ocol"); renderDIYForm(); return; }
    });
    document.getElementById("diySaveBtn").addEventListener("click", function () {
      var rec = {
        id: "diy_" + Date.now(),
        name: document.getElementById("diyNameInput").value.trim() || T().diyDefaultName,
        oozeName: document.getElementById("diyOozeInput").value.trim() || T().diyDefaultOoze,
        shape: diyState.shape, sound: diyState.sound, rarity: diyState.rarity,
        shellCol: diyState.shellCol, oozeCol: diyState.oozeCol, rebound: diyState.rebound
      };
      save.diyList.unshift(rec);
      if (save.diyList.length > 12) save.diyList.pop();
      save.activeDiyId = rec.id;
      persist(); renderTray(); resetStage(true); switchTab("stage");
      showToast(T().toastSavedDIY);
    });

    document.getElementById("langGrid").addEventListener("click", function (e) {
      var b = e.target.closest("[data-lang]");
      if (!b) return;
      save.locale = b.getAttribute("data-lang");
      persist(); applyLocaleStrings();
    });

    document.querySelector(".tabbar").addEventListener("click", function (e) {
      var b = e.target.closest("[data-tab]");
      if (b) switchTab(b.getAttribute("data-tab"));
    });

    document.getElementById("soundBtn").addEventListener("click", function () {
      save.soundOn = !save.soundOn; persist();
      var b = document.getElementById("soundBtn");
      b.classList.toggle("on", save.soundOn);
      b.textContent = save.soundOn ? "🔊" : "🔇";
    });
    document.getElementById("vibeBtn").addEventListener("click", function () {
      save.vibeOn = !save.vibeOn; persist();
      document.getElementById("vibeBtn").classList.toggle("on", save.vibeOn);
      if (save.vibeOn) fireHaptic("crack", 0.3, "glass", 0.8);
    });
    document.getElementById("themeBtn").addEventListener("click", function () {
      var next = save.theme === "light" ? "dark" : (save.theme === "dark" ? "obsidian" : "light");
      applyTheme(next);
    });
  }

  initWavFallbacks();
  document.getElementById("soundBtn").classList.toggle("on", save.soundOn);
  document.getElementById("soundBtn").textContent = save.soundOn ? "🔊" : "🔇";
  document.getElementById("vibeBtn").classList.toggle("on", save.vibeOn);
  applyTheme(save.theme || "light");
  applyLocaleStrings();
  resizeCanvas();
  resetStage(false);
  bindEvents();
  requestAnimationFrame(renderLoop);

  if ("serviceWorker" in navigator && location.protocol.indexOf("http") === 0) {
    window.addEventListener("load", function () {
      navigator.serviceWorker.register("./sw.js").catch(function () {});
    });
  }
})();
