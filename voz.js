// Las dos voces se generan dentro del teléfono (Piper). Corre aparte para no trabar la pantalla.
import * as ort from './voz/ort.mjs';
import createPiperPhonemize from './voz/fonemas.js';

const CACHE = 'perico-voz-1';  // Aparte del caché de la app, para no volver a descargar las voces.
const COMUNES = ['ort.wasm', 'fonemas.wasm', 'fonemas.data'];
const MB = { 'mujer.onnx': 60, 'hombre.onnx': 60, 'ort.wasm': 14, 'fonemas.wasm': 1, 'fonemas.data': 1 };

// Deja el archivo guardado en el teléfono y devuelve su respuesta.
async function bajar(nombre, avance) {
  const url = new URL('./voz/' + nombre, import.meta.url).href;
  const cache = await caches.open(CACHE);
  const guardado = await cache.match(url);
  if (guardado) return guardado;
  const r = await fetch(url);
  if (!r.ok) throw new Error(nombre + ': ' + r.status);
  const partes = [], lector = r.body.getReader();
  for (;;) {
    const { done, value } = await lector.read();
    if (done) break;
    partes.push(value);
    avance(value.length);
  }
  const blob = new Blob(partes);
  await cache.put(url, new Response(blob));
  return new Response(blob);
}

// Avance de la descarga, contando lo que ya estaba guardado.
const van = {}, enCurso = {};
let ultimo = -1;
function avisar() {
  const total = Object.values(MB).reduce((a, b) => a + b);
  const p = Math.min(99, Math.floor(Object.values(van).reduce((a, b) => a + b, 0) / total * 100));
  if (p !== ultimo) postMessage({ type: 'avance', p: ultimo = p });
}
function descargar(nombre) {
  return enCurso[nombre] ||= (async () => {
    let bytes = 0, nuevo = false;
    await bajar(nombre, n => { nuevo = true; bytes += n; van[nombre] = Math.min(MB[nombre], bytes / 1048576); avisar(); });
    van[nombre] = MB[nombre];
    if (nuevo) avisar();
  })().catch(e => { delete enCurso[nombre]; delete van[nombre]; throw e; });
}

// Solo una voz en memoria a la vez.
let actual = null;
const comunes = {};
async function cargar(voz) {
  if (actual?.voz === voz) return actual.sesion;
  const modelo = voz + '.onnx';
  for (const n of [...COMUNES, modelo]) await descargar(n);
  for (const n of COMUNES) comunes[n] ||= await (await bajar(n)).arrayBuffer();
  await actual?.sesion.release();
  actual = null;
  postMessage({ type: 'creando' });
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.wasmBinary = comunes['ort.wasm'];
  const datos = await (await bajar(modelo)).arrayBuffer();
  const sesion = await ort.InferenceSession.create(datos, { executionProviders: ['wasm'] });
  actual = { voz, sesion };
  return sesion;
}

async function fonemas(texto) {
  let ids, error = '';
  const m = await createPiperPhonemize({
    print: l => { ids = JSON.parse(l).phoneme_ids; },
    printErr: l => { error += l + '\n'; },
    wasmBinary: comunes['fonemas.wasm'],
    getPreloadedPackage: () => comunes['fonemas.data'],
  });
  // es-419: pronunciación latinoamericana
  m.callMain(['-l', 'es-419', '--input', JSON.stringify([{ text: texto }]), '--espeak_data', '/espeak-ng-data']);
  if (!ids) throw new Error(error || 'sin fonemas');
  return ids;
}

async function atender({ type, voz, texto, largo, de, ruido = 0.667, ritmo = 0.8 }) {
  let sesion;
  try {
    sesion = await cargar(voz);
  } catch (e) {
    return postMessage({ type: 'error', detalle: String(e) });
  }
  if (type === 'cargar') return postMessage({ type: 'lista', voz });
  try {
    const ids = await fonemas(texto);
    const salida = await sesion.run({
      input: new ort.Tensor('int64', BigInt64Array.from(ids, BigInt), [1, ids.length]),
      input_lengths: new ort.Tensor('int64', BigInt64Array.of(BigInt(ids.length)), [1]),
      scales: new ort.Tensor('float32', Float32Array.of(ruido, largo, ritmo), [3]),
    });
    const audio = Float32Array.from(salida.output.data);
    postMessage({ type: 'audio', de, texto, audio }, [audio.buffer]);
  } catch (e) {
    postMessage({ type: 'error_frase', de, texto, detalle: String(e) });
  }
}

let cola = Promise.resolve();
onmessage = async ({ data }) => {
  if (data.type !== 'bajar') { cola = cola.then(() => atender(data)); return; }
  try {
    for (const n of Object.keys(MB)) await descargar(n);
    postMessage({ type: 'bajada' });
  } catch (e) {
    postMessage({ type: 'sin_bajar', detalle: String(e) });
  }
};
