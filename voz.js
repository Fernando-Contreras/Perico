// Voz de hombre: se genera dentro del teléfono (Piper). Corre aparte para no trabar la pantalla.
import * as ort from './voz/ort.mjs';
import createPiperPhonemize from './voz/fonemas.js';

const CACHE = 'perico-voz-1';  // Aparte del caché de la app, para no volver a descargar la voz.
const ARCHIVOS = { 'hombre.onnx': 63, 'ort.wasm': 15, 'fonemas.wasm': 1, 'fonemas.data': 1 };  // MB aprox.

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

let bajada, listo;
function descargar() {
  return bajada ||= (async () => {
    const total = Object.values(ARCHIVOS).reduce((a, b) => a + b) * 1048576;
    let van = 0, ultimo = -1;
    const avance = n => {
      van += n;
      const p = Math.min(99, Math.floor(van / total * 100));
      if (p !== ultimo) postMessage({ type: 'avance', p: ultimo = p });
    };
    for (const n of Object.keys(ARCHIVOS)) await bajar(n, avance);
  })().catch(e => { bajada = undefined; throw e; });
}

async function cargar() {
  await descargar();
  const b = {};
  for (const n of Object.keys(ARCHIVOS)) b[n] = await (await bajar(n)).arrayBuffer();
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.wasmBinary = b['ort.wasm'];
  const sesion = await ort.InferenceSession.create(b['hombre.onnx'], { executionProviders: ['wasm'] });
  return { sesion, b };
}

async function fonemas(texto, b) {
  let ids, error = '';
  const m = await createPiperPhonemize({
    print: l => { ids = JSON.parse(l).phoneme_ids; },
    printErr: l => { error += l + '\n'; },
    wasmBinary: b['fonemas.wasm'],
    getPreloadedPackage: () => b['fonemas.data'],
  });
  // es-419: pronunciación latinoamericana
  m.callMain(['-l', 'es-419', '--input', JSON.stringify([{ text: texto }]), '--espeak_data', '/espeak-ng-data']);
  if (!ids) throw new Error(error || 'sin fonemas');
  return ids;
}

onmessage = async ({ data: { type, texto, largo } }) => {
  if (type === 'bajar') {
    try { await descargar(); postMessage({ type: 'bajada' }); }
    catch (e) { postMessage({ type: 'sin_bajar', detalle: String(e) }); }
    return;
  }
  let motor;
  try {
    motor = await (listo ||= cargar());
  } catch (e) {
    listo = undefined;
    return postMessage({ type: 'error', detalle: String(e) });
  }
  if (type === 'cargar') return postMessage({ type: 'lista' });
  try {
    const ids = await fonemas(texto, motor.b);
    const salida = await motor.sesion.run({
      input: new ort.Tensor('int64', BigInt64Array.from(ids, BigInt), [1, ids.length]),
      input_lengths: new ort.Tensor('int64', BigInt64Array.of(BigInt(ids.length)), [1]),
      scales: new ort.Tensor('float32', Float32Array.of(0.667, largo, 0.8), [3]),
    });
    const audio = Float32Array.from(salida.output.data);
    postMessage({ type: 'audio', texto, audio }, [audio.buffer]);
  } catch (e) {
    postMessage({ type: 'error_frase', texto, detalle: String(e) });
  }
};
