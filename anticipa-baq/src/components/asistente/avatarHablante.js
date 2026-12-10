// Avatar que mueve la boca al hablar. Sin IA ni internet: abre la mandíbula
// estirando la parte de abajo de la imagen y habla con una voz local del equipo.
// Uso: const ava = crearAvatar(canvas, "avatar.png"); ava.hablar("Hola");

  // Medidas para la imagen de 740x740 (línea del labio y corbata).
  const LABIO = [[312, 447], [324, 458], [340, 466], [356, 471], [378, 473],
                 [396, 472], [412, 467], [428, 458], [444, 445]];
  const ABAJO = 578;      // donde empieza la camisa: ahí no se mueve nada
  const ABRE_MAX = 34;    // píxeles que baja la mandíbula

  function labioEn(x) {
    for (let i = 0; i < LABIO.length - 1; i++) {
      const [x0, y0] = LABIO[i], [x1, y1] = LABIO[i + 1];
      if (x >= x0 && x <= x1) return y0 + (y1 - y0) * (x - x0) / (x1 - x0);
    }
    return null;
  }

  export function crearAvatar (canvas, src) {
    const ctx = canvas.getContext("2d");
    const img = new Image();
    let abre = 0, meta = 0, hablando = false, fijo = null, t0 = performance.now();

    function dibujar(t) {
      // la boca persigue su meta suavemente
      if (hablando) {
        const s = (t - t0) / 1000;
        meta = 0.15 + 0.85 * Math.abs(Math.sin(s * 9) * (0.6 + 0.4 * Math.sin(s * 3.1 + 1)));
      } else meta = 0;
      abre += (meta - abre) * 0.45;
      if (fijo !== null) abre = fijo;

      const W = img.width, H = img.height;
      canvas.width = W; canvas.height = H;
      // leve respiración
      const r = 1 + Math.sin(t / 900) * 0.004;
      const cab = abre * 4;
      ctx.setTransform(r, 0, 0, r, W * (1 - r) / 2, H * (1 - r) + cab);
      ctx.drawImage(img, 0, 0);

      if (abre > 0.02) {
        const x0 = LABIO[0][0], x1 = LABIO[LABIO.length - 1][0], cx = (x0 + x1) / 2;
        for (let x = x0; x < x1; x += 1) {
          const top = labioEn(x);
          const campana = Math.pow(Math.cos(((x - cx) / (x1 - x0)) * Math.PI), 1.2);
          const d = abre * ABRE_MAX * campana;
          // interior de la boca
          const g = ctx.createLinearGradient(0, top, 0, top + d);
          g.addColorStop(0, "#1e0505"); g.addColorStop(0.55, "#3a0c0c"); g.addColorStop(1, "#c0505a");
          ctx.fillStyle = g;
          ctx.fillRect(x, top - 1, 1.5, d + 2);
          // mandíbula estirada hacia abajo
          ctx.drawImage(img, x, top, 1, ABAJO - top, x, top + d, 1.5, ABAJO - top - d);
        }
      }
      requestAnimationFrame(dibujar);
    }
    img.onload = () => requestAnimationFrame(dibujar);
    img.src = src;

    function vozLocal() {
      const vs = speechSynthesis.getVoices().filter(v => v.localService);
      return vs.find(v => /^es/i.test(v.lang) && /CO|419|MX|US/i.test(v.lang))
          || vs.find(v => /^es/i.test(v.lang)) || null;
    }

    return {
      hablar(texto, alTerminar) {
        speechSynthesis.cancel();
        const u = new SpeechSynthesisUtterance(texto);
        const v = vozLocal(); if (v) u.voice = v;
        u.lang = v ? v.lang : "es-CO"; u.rate = 0.95;
        u.onstart = () => { hablando = true; t0 = performance.now(); };
        u.onend = u.onerror = () => { hablando = false; alTerminar && alTerminar(); };
        speechSynthesis.speak(u);
      },
      callar() { speechSynthesis.cancel(); hablando = false; },
      // para pruebas: fija la apertura (0 a 1)
      _abrir(n) { fijo = n; }
    };
  }
