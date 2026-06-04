# Piano Virtual Ultra Realista

Instrumento de piano digital tocable en tiempo real desde el navegador, con
sonido basado en **samples reales**, baja latencia, polifonía completa,
sensibilidad a velocity, pedal sustain (MIDI CC64) y soporte tanto para
**controlador MIDI USB** como para el **teclado del computador**.

Construido con HTML5, CSS3, JavaScript moderno, **Web Audio API**, **Web MIDI API**
y **Tone.js** (sampler + efectos).

---

## 1. Cómo ejecutar el proyecto localmente

El navegador bloquea la carga de archivos locales (`file://`) por seguridad, así
que necesitas servirlo desde un servidor local. Cualquiera de estas opciones sirve:

**Con Python (ya viene en Mac):**
```bash
cd piano-virtual-ultra-realista
python3 -m http.server 8000
```
Luego abre: `http://localhost:8000`

**Con Node.js:**
```bash
npx serve .
```

**Con la extensión "Live Server" de VS Code:** clic derecho en `index.html` → *Open with Live Server*.

Al abrir la página, pulsa **"Iniciar instrumento"**. Web Audio exige un gesto del
usuario antes de poder sonar; ese botón también dispara la carga de samples.

> Sin samples locales, el motor descarga automáticamente un piano de concierto real
> (Salamander Grand Piano, licencia Creative Commons) desde un CDN. Necesitas conexión
> a internet la primera vez, salvo que coloques tus propios samples (ver sección 5).

---

## 2. Cómo conectar un controlador MIDI

1. Conecta tu controlador por **USB** antes o después de abrir la página.
2. En el panel, abre el selector **"Dispositivo MIDI"** y elige tu controlador.
3. El indicador **MIDI** se pondrá en verde con el nombre del dispositivo.
4. Toca: el instrumento responde a **note on/off**, a la **velocity** (intensidad)
   y al **pedal sustain** (MIDI CC64).

Si desconectas y reconectas el controlador, la app lo detecta automáticamente.

---

## 3. Qué navegador usar

- **Recomendado: Google Chrome de escritorio** (soporte completo de Web MIDI API).
- También funciona en **Microsoft Edge** y **Opera**.
- **Safari y Firefox** no soportan Web MIDI de forma nativa: podrás tocar con el
  teclado del computador, pero no se detectarán controladores MIDI. La app muestra
  un aviso claro en ese caso.

---

## 4. Cómo tocar con el teclado del computador

**Fila inferior (octava actual):**

| Tecla | Z | S | X | D | C | V | G | B | H | N | J | M |
|-------|---|---|---|---|---|---|---|---|---|---|---|---|
| Nota  | C | C#| D | D#| E | F | F#| G | G#| A | A#| B |

**Fila superior (octava siguiente):**

| Tecla | Q | 2 | W | 3 | E | R | 5 | T | 6 | Y | 7 | U |
|-------|---|---|---|---|---|---|---|---|---|---|---|---|
| Nota  | C | C#| D | D#| E | F | F#| G | G#| A | A#| B |

**Controles:**

| Acción | Tecla |
|--------|-------|
| Subir una octava | Flecha ↑ |
| Bajar una octava | Flecha ↓ |
| Sustain (mientras se mantiene) | Barra espaciadora |
| Detener todo (panic) | Escape |
| Subir / bajar volumen | `+` / `-` |

Las teclas mapeadas muestran su letra sobre la tecla visual y un punto ámbar.
Puedes tocar acordes pulsando varias teclas a la vez.

---

## 5. Cómo agregar nuevos samples

El motor busca **primero** tus samples locales y solo usa el piano de respaldo si
no los encuentra.

1. Coloca tus archivos en `samples/piano/` con estos nombres exactos:
   ```
   C3.wav D3.wav E3.wav F3.wav G3.wav A3.wav B3.wav
   C4.wav D4.wav E4.wav F4.wav G4.wav A4.wav B4.wav
   C5.wav
   ```
2. No necesitas grabar las notas negras: el sampler **interpola** las notas
   intermedias a partir de las que le des. Cuantas más notas reales pongas, más
   realista el resultado.
3. Recarga la página y pulsa "Iniciar instrumento". Verás en la consola el mensaje
   de carga de tus samples locales.

**Otros formatos:** si usas MP3 u OGG en vez de WAV, cambia la extensión en
`app.js`, en la constante `LOCAL_SAMPLE_NOTES` / la construcción del objeto `urls`
dentro de `buildAudioChain()` (busca `note + '.wav'`).

**Capas de velocity (soft / medium / loud):** Tone.Sampler asigna un sample por
nota. Para capas de velocidad reales, crea varios samplers (uno por capa) y
selecciónalos según la velocity en `noteOn()`. La estructura del motor ya separa
`noteOn`/`noteOff`, así que el cambio queda contenido en esas funciones. Por
defecto, la velocity controla la ganancia de cada nota, que ya da una respuesta
dinámica natural.

---

## 6. Cómo cambiar el mapeo de teclas

Edita el objeto `KEY_MAP` en `app.js`. Cada entrada usa el
[`KeyboardEvent.code`](https://developer.mozilla.org/docs/Web/API/KeyboardEvent/code)
de la tecla física y el **número de semitono** relativo a la C de la octava base
(0 = C, 1 = C#, 2 = D, … 12 = C de la octava siguiente):

```js
const KEY_MAP = {
  'KeyZ': 0,  // C
  'KeyS': 1,  // C#
  'KeyX': 2,  // D
  // …
};
```

Si añades o quitas teclas, actualiza también el objeto `codeToLabel` dentro de
`refreshKeyCaps()` para que la etiqueta visual coincida.

---

## 7. Solución de problemas comunes

**No suena nada**
- ¿Pulsaste "Iniciar instrumento"? El audio no arranca sin ese gesto.
- ¿Estás sirviendo por `http://localhost` y no abriendo el archivo con `file://`?
- Revisa la consola (F12). Si ves "síntesis de respaldo", no se hallaron samples ni
  hubo conexión al CDN: añade samples locales (sección 5) o conéctate a internet.
- Sube el slider de **Volumen**.

**No detecta el controlador MIDI**
- Usa Chrome/Edge de escritorio (Safari/Firefox no soportan Web MIDI).
- Conecta el controlador por USB y selecciónalo en el desplegable.
- Acepta el permiso MIDI si el navegador lo pide.
- Prueba a recargar tras conectarlo.

**Hay latencia / retraso al tocar**
- Cierra otras pestañas y apps de audio pesadas.
- Usa Chrome. El motor ya fija `lookAhead` bajo para tocar en vivo.
- En Mac, una interfaz de audio dedicada reduce mucho la latencia frente a la
  salida integrada.

**Las notas se cortan de golpe**
- Sube el slider **Release**. Para colas largas con pedal, sube **Sustain**.

**El pedal sustain no funciona**
- Debe enviar **MIDI CC64**. Verifica el mapeo del pedal en tu controlador.
- Con el teclado del computador, usa la **barra espaciadora**.

---

## 8. Preparado para una futura versión plugin VST3 / AU (JUCE + C++)

Este proyecto web es un prototipo del instrumento. Si más adelante se porta a un
plugin nativo con **JUCE/C++**, varias decisiones de diseño se reutilizan a nivel
conceptual (no el código JS literal, sino la arquitectura):

- **Motor de sampler:** la lógica de "una muestra por nota + interpolación por
  pitch-shift" equivale en JUCE a `juce::Synthesiser` con `SamplerSound` /
  `SamplerVoice`. El mapa de notas → archivos (`LOCAL_SAMPLE_NOTES` / `SALAMANDER_MAP`)
  se traduce a la asignación de rangos de notas por sonido.
- **Polifonía y voces:** el manejo de `heldNotes` / `sustainedNotes` se corresponde
  con la gestión de voces activas del `Synthesiser` y el `noteOn`/`noteOff` por voz.
- **Pedal sustain (CC64):** la máquina de estados de `setSustain()` (retener notas
  soltadas y liberarlas al levantar el pedal) se implementa igual escuchando el
  controller 64 en `handleMidiMessage` → `MidiMessage::isSustainPedalOn()`.
- **Velocity:** el mapeo `velocity (0..127) → ganancia/timbre` es directamente
  portable; en JUCE se aplica en `startNote()` de la voz.
- **Mapeo MIDI:** el parseo de status bytes (`0x90`, `0x80`, `0xB0`) se reemplaza por
  los helpers de `juce::MidiMessage`, pero la semántica es idéntica.
- **Efectos:** volumen + reverb + medidor se reconstruyen con `juce::dsp`
  (`Gain`, `Reverb`, medición de RMS/peak).
- **Mapeo del teclado del computador:** se conserva como modo de prueba opcional
  dentro del editor del plugin.

La parte **no** reutilizable es la interfaz (HTML/CSS) y las APIs de navegador
(Web Audio / Web MIDI), que en el plugin pasan a ser el `AudioProcessor`,
el `AudioProcessorEditor` y el manejo MIDI del host.

---

## Créditos

- **Tone.js** — motor de audio web (MIT).
- **Salamander Grand Piano** — samples de respaldo, por Alexander Holm
  (Creative Commons). Reemplázalos por tus propias muestras cuando quieras.
