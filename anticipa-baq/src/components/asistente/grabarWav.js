// Graba el micrófono y lo entrega como WAV mono de 16 kHz (lo que pide Whisper).
// Todo pasa en el navegador; el audio no sale del equipo salvo hacia el puente local.
export async function iniciarGrabacion() {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const rec = new MediaRecorder(stream);
  const trozos = [];
  rec.ondataavailable = (e) => e.data.size && trozos.push(e.data);
  rec.start();
  return {
    detener: () => new Promise((resolver) => {
      rec.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const datos = await new Blob(trozos).arrayBuffer();
        resolver(await aWav16k(datos));
      };
      rec.stop();
    }),
    cancelar: () => { try { rec.stop(); } catch { /* ya detenido */ } stream.getTracks().forEach((t) => t.stop()); },
  };
}

async function aWav16k(datos) {
  const ctx = new AudioContext();
  const audio = await ctx.decodeAudioData(datos);
  ctx.close();
  const off = new OfflineAudioContext(1, Math.ceil(audio.duration * 16000), 16000);
  const src = off.createBufferSource();
  src.buffer = audio; src.connect(off.destination); src.start();
  const m = (await off.startRendering()).getChannelData(0);

  const buf = new ArrayBuffer(44 + m.length * 2);
  const v = new DataView(buf);
  const txt = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  txt(0, 'RIFF'); v.setUint32(4, 36 + m.length * 2, true); txt(8, 'WAVE');
  txt(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, 16000, true); v.setUint32(28, 32000, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  txt(36, 'data'); v.setUint32(40, m.length * 2, true);
  for (let i = 0; i < m.length; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, m[i])) * 0x7fff, true);
  return new Blob([buf], { type: 'audio/wav' });
}
