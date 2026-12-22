# Voz de hombre (funciona dentro del teléfono)

- `hombre.onnx`: voz "davefx" de Piper (es_ES, datos CC0), usada con pronunciación es-419.
  https://github.com/k2-fsa/sherpa-onnx/releases/tag/tts-models
- `fonemas.*`: espeak-ng + piper-phonemize compilados a WebAssembly, del paquete npm
  `@diffusionstudio/piper-wasm` 1.0.0, con los datos recortados a español.
  espeak-ng tiene licencia GPL-3.0: https://github.com/espeak-ng/espeak-ng
  Código de la compilación: https://github.com/diffusion-studio/piper-wasm
- `ort.*`: onnxruntime-web 1.31.1 (MIT): https://github.com/microsoft/onnxruntime
