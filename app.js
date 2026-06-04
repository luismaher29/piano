/* =========================================================================
   Piano Virtual Ultra Realista — app.js
   -------------------------------------------------------------------------
   Motor de audio (Tone.js Sampler), entrada MIDI (Web MIDI API),
   entrada por teclado del computador, gestión de pedal sustain (CC64),
   polifonía, sensibilidad a velocity y control de interfaz.
   ========================================================================= */

'use strict';

/* =========================================================================
   1. CONFIGURACIÓN GLOBAL
   ========================================================================= */

const CONFIG = {
  // Rango de octavas que se dibuja en pantalla (inclusive).
  visibleOctaveStart: 3,
  visibleOctaveEnd:   5,

  // Octava base del teclado del computador al iniciar.
  defaultKeyboardOctave: 4,

  // Carpeta de samples locales del usuario.
  localSamplesBaseUrl: './samples/piano/',

  // Samples reales de respaldo (Salamander Grand Piano, licencia CC).
  // Se usan si no existen samples locales.
  salamanderBaseUrl: 'https://tonejs.github.io/audio/salamander/',

  // lookAhead bajo = menor latencia para tocar en vivo.
  lookAhead: 0.01,
};

// Las 7 notas naturales que el usuario provee como WAV locales (C3..C5).
// Tone.Sampler interpola las notas intermedias (incluidas las negras).
const LOCAL_SAMPLE_NOTES = [
  'C3', 'D3', 'E3', 'F3', 'G3', 'A3', 'B3',
  'C4', 'D4', 'E4', 'F4', 'G4', 'A4', 'B4',
  'C5',
];

// Subconjunto del Salamander para buena interpolación en todo el teclado.
// Clave = nota (notación Tone.js), valor = archivo en el CDN.
const SALAMANDER_MAP = {
  'A0': 'A0.mp3',  'C1': 'C1.mp3',  'D#1': 'Ds1.mp3', 'F#1': 'Fs1.mp3',
  'A1': 'A1.mp3',  'C2': 'C2.mp3',  'D#2': 'Ds2.mp3', 'F#2': 'Fs2.mp3',
  'A2': 'A2.mp3',  'C3': 'C3.mp3',  'D#3': 'Ds3.mp3', 'F#3': 'Fs3.mp3',
  'A3': 'A3.mp3',  'C4': 'C4.mp3',  'D#4': 'Ds4.mp3', 'F#4': 'Fs4.mp3',
  'A4': 'A4.mp3',  'C5': 'C5.mp3',  'D#5': 'Ds5.mp3', 'F#5': 'Fs5.mp3',
  'A5': 'A5.mp3',  'C6': 'C6.mp3',  'D#6': 'Ds6.mp3', 'F#6': 'Fs6.mp3',
  'A6': 'A6.mp3',  'C7': 'C7.mp3',  'D#7': 'Ds7.mp3', 'F#7': 'Fs7.mp3',
  'A7': 'A7.mp3',  'C8': 'C8.mp3',
};

// Mapeo del teclado físico -> semitono relativo a C de la octava base.
// Fila inferior = octava base; fila superior = octava base + 1.
const KEY_MAP = {
  // Fila inferior (octava base)
  'KeyZ': 0,  'KeyS': 1,  'KeyX': 2,  'KeyD': 3,  'KeyC': 4,
  'KeyV': 5,  'KeyG': 6,  'KeyB': 7,  'KeyH': 8,  'KeyN': 9,
  'KeyJ': 10, 'KeyM': 11,
  // Fila superior (octava base + 1)
  'KeyQ': 12, 'Digit2': 13, 'KeyW': 14, 'Digit3': 15, 'KeyE': 16,
  'KeyR': 17, 'Digit5': 18, 'KeyT': 19, 'Digit6': 20, 'KeyY': 21,
  'Digit7': 22, 'KeyU': 23,
};

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];


/* =========================================================================
   2. ESTADO DE LA APLICACIÓN
   ========================================================================= */

const state = {
  audioReady: false,
  keyboardOctave: CONFIG.defaultKeyboardOctave,
  sustainActive: false,

  // Notas que suenan porque su tecla/MIDI sigue presionada.
  heldNotes: new Set(),
  // Notas que se soltaron pero siguen sonando por el pedal sustain.
  sustainedNotes: new Set(),
  // Teclas físicas actualmente presionadas (evita auto-repeat).
  pressedPhysicalKeys: new Set(),

  // Ajustes de sonido (valores que aplica el slider).
  pedalReleaseTime: 1.2, // cola al soltar el pedal sustain (s)
};


/* =========================================================================
   3. CADENA DE AUDIO (Tone.js)
   ========================================================================= */

let sampler = null;     // Tone.Sampler con muestras reales (o síntesis fallback)
let volumeNode = null;  // Tone.Volume — volumen general
let reverbNode = null;  // Tone.Reverb — ambiente sala/concierto
let meterNode = null;   // Tone.Meter — medidor visual
let usingSynthFallback = false;

/**
 * Comprueba si existe al menos un sample local (HEAD a C4.wav).
 * Devuelve true si el navegador puede acceder a los WAV del usuario.
 */
async function localSamplesAvailable() {
  try {
    const res = await fetch(CONFIG.localSamplesBaseUrl + 'C4.wav', { method: 'HEAD' });
    return res.ok;
  } catch {
    return false;
  }
}

/**
 * Construye y conecta toda la cadena de audio.
 * Estrategia de samples: locales -> Salamander (CDN) -> síntesis.
 */
async function buildAudioChain() {
  // Efectos compartidos: Volumen -> Reverb -> Medidor -> Salida.
  volumeNode = new Tone.Volume(percentToDb(0.75));
  reverbNode = new Tone.Reverb({ decay: 3.2, preDelay: 0.02, wet: 0.25 });
  meterNode  = new Tone.Meter({ smoothing: 0.85 });

  await reverbNode.generate(); // genera la respuesta de impulso de la reverb

  volumeNode.connect(reverbNode);
  reverbNode.connect(meterNode);
  reverbNode.toDestination();

  // Decide la fuente de samples.
  const hasLocal = await localSamplesAvailable();

  let urls, baseUrl;
  if (hasLocal) {
    setLoadingText('Cargando tus samples locales…');
    urls = {};
    for (const note of LOCAL_SAMPLE_NOTES) urls[note] = note + '.wav';
    baseUrl = CONFIG.localSamplesBaseUrl;
  } else {
    setLoadingText('Cargando piano de concierto (samples reales)…');
    urls = SALAMANDER_MAP;
    baseUrl = CONFIG.salamanderBaseUrl;
  }

  // Intenta crear el Sampler. Si la carga falla, cae a síntesis.
  await new Promise((resolve) => {
    let settled = false;

    sampler = new Tone.Sampler({
      urls,
      baseUrl,
      attack: 0.005,
      release: 0.8,
      onload: () => {
        if (settled) return;
        settled = true;
        sampler.connect(volumeNode);
        resolve();
      },
      onerror: (err) => {
        console.warn('Fallo al cargar samples, usando síntesis de respaldo.', err);
        if (settled) return;
        settled = true;
        buildSynthFallback();
        resolve();
      },
    });

    // Salvaguarda: si en 15 s no cargó nada, usa síntesis.
    setTimeout(() => {
      if (!settled) {
        settled = true;
        console.warn('Tiempo de carga agotado, usando síntesis de respaldo.');
        buildSynthFallback();
        resolve();
      }
    }, 15000);
  });
}

/**
 * Sintetizador de respaldo: PolySynth con envolvente pianística.
 * Suena si no hay ningún sample disponible (sin conexión, sin WAV).
 */
function buildSynthFallback() {
  usingSynthFallback = true;
  if (sampler) { try { sampler.dispose(); } catch {} }

  sampler = new Tone.PolySynth(Tone.Synth, {
    oscillator: { type: 'triangle' },
    envelope: { attack: 0.005, decay: 1.6, sustain: 0.1, release: 0.8 },
  });
  sampler.connect(volumeNode);
}


/* =========================================================================
   4. NÚCLEO DE NOTAS (note on / off / sustain / panic)
   ========================================================================= */

/**
 * Dispara una nota. velocity en rango 0..1.
 * Evita re-disparar una nota que ya está sonando como sostenida.
 */
function noteOn(note, velocity = 0.8) {
  if (!state.audioReady || !sampler) return;

  // Si estaba en cola del pedal y se vuelve a tocar, libérala antes de re-atacar.
  if (state.sustainedNotes.has(note)) {
    state.sustainedNotes.delete(note);
  }

  state.heldNotes.add(note);

  try {
    sampler.triggerAttack(note, Tone.now(), clamp(velocity, 0.001, 1));
  } catch (e) {
    console.warn('No se pudo disparar la nota', note, e);
  }

  highlightKey(note, true);
  updateNoteReadout(note);
}

/**
 * Suelta una nota. Si el pedal sustain está activo, la nota se mueve a
 * la cola sostenida y sigue sonando hasta que se levante el pedal.
 */
function noteOff(note) {
  if (!sampler) return;

  state.heldNotes.delete(note);

  if (state.sustainActive) {
    // El pedal mantiene la nota: no la liberamos todavía.
    state.sustainedNotes.add(note);
    highlightKey(note, false); // se apaga el realce visual, pero el sonido continúa
    return;
  }

  releaseNote(note);
  highlightKey(note, false);
}

/** Libera el sonido de una nota con el release configurado. */
function releaseNote(note, releaseTime) {
  try {
    if (usingSynthFallback) {
      sampler.triggerRelease(note, Tone.now());
    } else {
      sampler.triggerRelease(note, Tone.now() + (releaseTime || 0));
    }
  } catch (e) {
    console.warn('No se pudo liberar la nota', note, e);
  }
}

/** Activa o desactiva el pedal sustain (tecla espacio o MIDI CC64). */
function setSustain(active) {
  if (active === state.sustainActive) return;
  state.sustainActive = active;
  updateSustainStatus(active);

  if (!active) {
    // Al levantar el pedal, apaga suavemente todas las notas sostenidas
    // que ya no estén físicamente presionadas.
    for (const note of state.sustainedNotes) {
      if (!state.heldNotes.has(note)) {
        releaseNote(note, state.pedalReleaseTime);
        highlightKey(note, false);
      }
    }
    state.sustainedNotes.clear();
  }
}

/** Panic / All Notes Off: silencia y limpia todo el estado. */
function panic() {
  if (!sampler) return;
  try {
    sampler.releaseAll();
  } catch (e) {
    console.warn('releaseAll falló', e);
  }
  state.heldNotes.clear();
  state.sustainedNotes.clear();
  state.pressedPhysicalKeys.clear();
  document.querySelectorAll('.active').forEach((el) => el.classList.remove('active'));
  updateNoteReadout(null);
}


/* =========================================================================
   5. ENTRADA POR TECLADO DEL COMPUTADOR
   ========================================================================= */

/** Convierte un semitono (desde C de la octava base) a notación científica. */
function semitoneToNote(semitone) {
  const total = state.keyboardOctave * 12 + semitone;
  const octave = Math.floor(total / 12);
  const name = NOTE_NAMES[((total % 12) + 12) % 12];
  return name + octave;
}

function handleKeyDown(e) {
  // Controles globales del teclado.
  switch (e.code) {
    case 'ArrowUp':    e.preventDefault(); changeOctave(1);  return;
    case 'ArrowDown':  e.preventDefault(); changeOctave(-1); return;
    case 'Space':      e.preventDefault(); if (!e.repeat) setSustain(true); return;
    case 'Escape':     e.preventDefault(); panic(); return;
    case 'Equal':      // tecla +
    case 'NumpadAdd':  e.preventDefault(); nudgeVolume(5);  return;
    case 'Minus':      // tecla -
    case 'NumpadSubtract': e.preventDefault(); nudgeVolume(-5); return;
  }

  // Notas. Evita auto-repeat del sistema operativo.
  if (e.repeat) return;
  const semitone = KEY_MAP[e.code];
  if (semitone === undefined) return;
  if (state.pressedPhysicalKeys.has(e.code)) return;

  state.pressedPhysicalKeys.add(e.code);
  noteOn(semitoneToNote(semitone), 0.85); // velocity fija al tocar con teclado
}

function handleKeyUp(e) {
  if (e.code === 'Space') { setSustain(false); return; }

  const semitone = KEY_MAP[e.code];
  if (semitone === undefined) return;

  state.pressedPhysicalKeys.delete(e.code);
  noteOff(semitoneToNote(semitone));
}

/** Cambia la octava base del teclado físico (limitada a un rango sensato). */
function changeOctave(delta) {
  const next = clamp(state.keyboardOctave + delta, 1, 7);
  if (next === state.keyboardOctave) return;
  state.keyboardOctave = next;
  document.getElementById('octave-readout').textContent = next;
  refreshKeyCaps();
}


/* =========================================================================
   6. ENTRADA MIDI (Web MIDI API)
   ========================================================================= */

let midiAccess = null;
let activeMidiInput = null;

async function initMIDI() {
  if (!navigator.requestMIDIAccess) {
    document.getElementById('midi-warning').hidden = false;
    setMidiStatus(false, 'No soportado');
    populateMidiSelect([]);
    return;
  }

  try {
    midiAccess = await navigator.requestMIDIAccess({ sysex: false });
    refreshMidiInputs();
    midiAccess.onstatechange = refreshMidiInputs;
  } catch (err) {
    console.error('No se pudo acceder a MIDI:', err);
    setMidiStatus(false, 'Permiso denegado');
  }
}

/** Lee la lista de entradas MIDI y rellena el selector. */
function refreshMidiInputs() {
  const inputs = midiAccess ? Array.from(midiAccess.inputs.values()) : [];
  populateMidiSelect(inputs);

  // Reconecta automáticamente al dispositivo seleccionado si sigue presente.
  const select = document.getElementById('midi-select');
  const wanted = select.value;
  const match = inputs.find((i) => i.id === wanted);
  selectMidiInput(match ? match.id : (inputs[0] ? inputs[0].id : ''));
}

function populateMidiSelect(inputs) {
  const select = document.getElementById('midi-select');
  select.innerHTML = '';
  if (inputs.length === 0) {
    const opt = document.createElement('option');
    opt.value = '';
    opt.textContent = 'Sin dispositivos MIDI';
    select.appendChild(opt);
    return;
  }
  for (const input of inputs) {
    const opt = document.createElement('option');
    opt.value = input.id;
    opt.textContent = input.name || 'Dispositivo MIDI';
    select.appendChild(opt);
  }
}

/** Asocia los mensajes de un input concreto y libera los anteriores. */
function selectMidiInput(id) {
  if (midiAccess) {
    midiAccess.inputs.forEach((input) => { input.onmidimessage = null; });
  }
  activeMidiInput = null;

  if (!id || !midiAccess) { setMidiStatus(false, 'Desconectado'); return; }

  const input = midiAccess.inputs.get(id);
  if (!input) { setMidiStatus(false, 'Desconectado'); return; }

  input.onmidimessage = handleMidiMessage;
  activeMidiInput = input;
  document.getElementById('midi-select').value = id;
  setMidiStatus(true, input.name || 'Conectado');
}

/** Interpreta los mensajes MIDI entrantes. */
function handleMidiMessage(message) {
  const [status, data1, data2] = message.data;
  const command = status & 0xf0;

  switch (command) {
    case 0x90: // Note On
      if (data2 > 0) {
        noteOn(midiNoteToName(data1), data2 / 127);
      } else {
        noteOff(midiNoteToName(data1)); // Note On con velocity 0 = Note Off
      }
      break;

    case 0x80: // Note Off
      noteOff(midiNoteToName(data1));
      break;

    case 0xb0: // Control Change
      if (data1 === 64) { // CC64 = pedal sustain
        setSustain(data2 >= 64);
      }
      break;
  }
}

/** Convierte número de nota MIDI (0..127) a notación científica. */
function midiNoteToName(midiNumber) {
  const octave = Math.floor(midiNumber / 12) - 1;
  const name = NOTE_NAMES[midiNumber % 12];
  return name + octave;
}


/* =========================================================================
   7. INTERFAZ — TECLADO VISUAL
   ========================================================================= */

const BLACK_AFTER = { 0: true, 2: true, 5: true, 7: true, 9: true }; // C,D,F,G,A llevan negra a la derecha

/** Dibuja el teclado visual en el rango de octavas configurado. */
function buildKeyboard() {
  const kb = document.getElementById('keyboard');
  kb.innerHTML = '';

  const whiteKeys = []; // referencia para colocar las negras encima

  for (let oct = CONFIG.visibleOctaveStart; oct <= CONFIG.visibleOctaveEnd; oct++) {
    for (let i = 0; i < 12; i++) {
      const isBlack = NOTE_NAMES[i].includes('#');
      const note = NOTE_NAMES[i] + oct;
      if (isBlack) continue; // las negras se posicionan después

      const key = document.createElement('div');
      key.className = 'key-white';
      key.dataset.note = note;
      if (NOTE_NAMES[i] === 'C') {
        key.classList.add('note-c');
        const tag = document.createElement('span');
        tag.className = 'key-name';
        tag.textContent = note;
        key.appendChild(tag);
      }
      attachPointer(key, note);
      kb.appendChild(key);
      whiteKeys.push({ el: key, semitone: i, octave: oct });
    }
  }

  // Coloca las teclas negras sobre las blancas correspondientes.
  requestAnimationFrame(() => {
    whiteKeys.forEach((w) => {
      if (!BLACK_AFTER[w.semitone]) return;
      const blackName = NOTE_NAMES[w.semitone + 1] + w.octave;
      const black = document.createElement('div');
      black.className = 'key-black';
      black.dataset.note = blackName;
      // Posición: en el borde derecho de la tecla blanca actual.
      const left = w.el.offsetLeft + w.el.offsetWidth;
      black.style.left = left + 'px';
      attachPointer(black, blackName);
      kb.appendChild(black);
    });
    refreshKeyCaps();
  });
}

/** Conecta eventos de ratón/táctil a una tecla visual. */
function attachPointer(el, note) {
  const down = (ev) => { ev.preventDefault(); noteOn(note, 0.85); };
  const up   = (ev) => { ev.preventDefault(); noteOff(note); };
  el.addEventListener('mousedown', down);
  el.addEventListener('mouseup', up);
  el.addEventListener('mouseleave', (ev) => { if (ev.buttons) up(ev); });
  el.addEventListener('touchstart', down, { passive: false });
  el.addEventListener('touchend', up, { passive: false });
}

/** Enciende/apaga el realce visual de una tecla por su nota. */
function highlightKey(note, on) {
  const el = document.querySelector(`[data-note="${cssEscape(note)}"]`);
  if (el) el.classList.toggle('active', on);
}

/** Muestra qué tecla física dispara cada nota según la octava actual. */
function refreshKeyCaps() {
  // Limpia etiquetas previas.
  document.querySelectorAll('.key-cap').forEach((c) => c.remove());
  document.querySelectorAll('.key-mapped').forEach((k) => k.classList.remove('key-mapped'));

  const codeToLabel = {
    KeyZ:'Z', KeyS:'S', KeyX:'X', KeyD:'D', KeyC:'C', KeyV:'V', KeyG:'G',
    KeyB:'B', KeyH:'H', KeyN:'N', KeyJ:'J', KeyM:'M',
    KeyQ:'Q', Digit2:'2', KeyW:'W', Digit3:'3', KeyE:'E', KeyR:'R',
    Digit5:'5', KeyT:'T', Digit6:'6', KeyY:'Y', Digit7:'7', KeyU:'U',
  };

  for (const [code, semitone] of Object.entries(KEY_MAP)) {
    const note = semitoneToNote(semitone);
    const el = document.querySelector(`[data-note="${cssEscape(note)}"]`);
    if (!el) continue;
    el.classList.add('key-mapped');
    const cap = document.createElement('span');
    cap.className = 'key-cap';
    cap.textContent = codeToLabel[code];
    el.appendChild(cap);
  }
}


/* =========================================================================
   8. INTERFAZ — CONTROLES Y MEDIDOR
   ========================================================================= */

function bindControls() {
  // Volumen
  const vol = document.getElementById('ctrl-volume');
  vol.addEventListener('input', () => {
    const p = vol.value / 100;
    if (volumeNode) volumeNode.volume.value = percentToDb(p);
    document.getElementById('val-volume').textContent = vol.value + '%';
  });

  // Reverb (wet)
  const rev = document.getElementById('ctrl-reverb');
  rev.addEventListener('input', () => {
    const p = rev.value / 100;
    if (reverbNode) reverbNode.wet.value = p;
    document.getElementById('val-reverb').textContent = rev.value + '%';
  });

  // Ataque (0 a 1.5 s)
  const atk = document.getElementById('ctrl-attack');
  atk.addEventListener('input', () => {
    const sec = (atk.value / 100) * 1.5;
    if (sampler && 'attack' in sampler) sampler.attack = sec;
    document.getElementById('val-attack').textContent = sec.toFixed(2) + ' s';
  });

  // Release al soltar tecla (0 a 4 s)
  const rel = document.getElementById('ctrl-release');
  rel.addEventListener('input', () => {
    const sec = (rel.value / 100) * 4;
    if (sampler && 'release' in sampler) sampler.release = sec;
    document.getElementById('val-release').textContent = sec.toFixed(1) + ' s';
  });

  // Sustain = cola al levantar el pedal (0 a 4 s)
  const sus = document.getElementById('ctrl-sustain');
  sus.addEventListener('input', () => {
    const sec = (sus.value / 100) * 4;
    state.pedalReleaseTime = sec;
    document.getElementById('val-sustain').textContent = sec.toFixed(1) + ' s';
  });

  // Botones
  document.getElementById('octave-up').addEventListener('click', () => changeOctave(1));
  document.getElementById('octave-down').addEventListener('click', () => changeOctave(-1));
  document.getElementById('panic').addEventListener('click', panic);

  // Selector MIDI
  document.getElementById('midi-select').addEventListener('change', (e) => {
    selectMidiInput(e.target.value);
  });

  // Dispara los valores iniciales una vez existe la cadena de audio.
  vol.dispatchEvent(new Event('input'));
  rev.dispatchEvent(new Event('input'));
  atk.dispatchEvent(new Event('input'));
  rel.dispatchEvent(new Event('input'));
  sus.dispatchEvent(new Event('input'));
}

/** Sube/baja el volumen desde el teclado (+ / -). */
function nudgeVolume(delta) {
  const vol = document.getElementById('ctrl-volume');
  vol.value = clamp(parseInt(vol.value, 10) + delta, 0, 100);
  vol.dispatchEvent(new Event('input'));
}

/** Bucle de animación del medidor de nivel. */
function startMeterLoop() {
  const fill = document.getElementById('meter-fill');
  function tick() {
    if (meterNode) {
      const db = meterNode.getValue(); // dB (negativo)
      const value = typeof db === 'number' ? db : -Infinity;
      // Mapea -48..0 dB a 0..100%.
      const pct = clamp(((value + 48) / 48) * 100, 0, 100);
      fill.style.width = pct + '%';
    }
    requestAnimationFrame(tick);
  }
  tick();
}


/* =========================================================================
   9. INDICADORES DE ESTADO
   ========================================================================= */

function setMidiStatus(connected, label) {
  const el = document.getElementById('midi-status');
  el.textContent = label;
  el.className = 'status-value ' + (connected ? 'status-on' : 'status-off');
}

function updateNoteReadout(note) {
  document.getElementById('note-readout').textContent = note || '—';
}

function updateSustainStatus(active) {
  const el = document.getElementById('sustain-status');
  el.textContent = active ? 'ON' : 'OFF';
  el.className = 'status-value ' + (active ? 'status-sustain-on' : 'status-off');
}


/* =========================================================================
   10. UTILIDADES
   ========================================================================= */

function clamp(v, min, max) { return Math.max(min, Math.min(max, v)); }

/** Convierte 0..1 (lineal) a decibelios para Tone.Volume. */
function percentToDb(p) {
  if (p <= 0) return -Infinity;
  return 20 * Math.log10(p);
}

/** Escapa caracteres especiales (#) para usar la nota en un selector CSS. */
function cssEscape(str) {
  return str.replace('#', '\\#');
}

function setLoadingText(text) {
  const el = document.getElementById('loading-text');
  if (el) el.textContent = text;
}

function setLoadingProgress(pct) {
  const fill = document.getElementById('loading-fill');
  if (fill) fill.style.width = pct + '%';
}


/* =========================================================================
   11. ARRANQUE
   ========================================================================= */

async function startApp() {
  const startBtn = document.getElementById('start-btn');
  const loading = document.getElementById('loading-status');

  startBtn.disabled = true;
  startBtn.style.display = 'none';
  loading.hidden = false;
  setLoadingProgress(15);

  try {
    // Web Audio requiere un gesto del usuario para arrancar.
    await Tone.start();
    Tone.getContext().lookAhead = CONFIG.lookAhead; // baja latencia
    setLoadingProgress(35);

    await buildAudioChain();
    setLoadingProgress(85);

    state.audioReady = true;

    // Interfaz e inputs.
    buildKeyboard();
    bindControls();
    startMeterLoop();
    await initMIDI();

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('resize', () => buildKeyboard());

    setLoadingProgress(100);

    // Revela la app y oculta el overlay.
    const overlay = document.getElementById('start-overlay');
    const app = document.getElementById('app');
    overlay.classList.add('hidden');
    app.setAttribute('aria-hidden', 'false');
    app.classList.add('ready');
    setTimeout(() => { overlay.style.display = 'none'; }, 500);

    if (usingSynthFallback) {
      console.info('Reproduciendo con síntesis de respaldo (no se hallaron samples).');
    }
  } catch (err) {
    console.error('Error al iniciar el instrumento:', err);
    setLoadingText('Error al iniciar el audio. Revisa la consola y recarga la página.');
    startBtn.style.display = 'inline-block';
    startBtn.disabled = false;
  }
}

// Punto de entrada.
document.addEventListener('DOMContentLoaded', () => {
  document.getElementById('start-btn').addEventListener('click', startApp);

  // Aviso temprano si el navegador no soporta Web MIDI (informativo).
  if (!navigator.requestMIDIAccess) {
    document.getElementById('midi-warning').hidden = false;
  }
});
