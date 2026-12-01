export function createSplashHtml(logoBase64: string) {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'none'">
  <title>APX</title>
  <style>
    * { box-sizing: border-box; }
    html, body { width: 100%; height: 100%; margin: 0; overflow: hidden; background: #080808; }
    body { color: #f5f5f5; font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; opacity: 1; transform: scale(1); transition: opacity 260ms ease, transform 260ms ease; -webkit-font-smoothing: antialiased; }
    body.leaving { opacity: 0; transform: scale(.985); }
    main { position: relative; display: flex; width: 100%; height: 100%; flex-direction: column; align-items: center; justify-content: center; padding: 42px 24px 52px; }
    .brand { position: relative; display: grid; width: 240px; height: 126px; place-items: center; animation: reveal 720ms cubic-bezier(.2,.8,.2,1) both; }
    .brand::before { position: absolute; inset: 14px 28px; border-radius: 50%; background: radial-gradient(ellipse, rgba(193,18,47,.25) 0%, rgba(193,18,47,.09) 42%, transparent 76%); content: ""; filter: blur(20px); }
    .mark { position: relative; display: block; width: 208px; }
    .mark img { display: block; width: 100%; height: auto; filter: drop-shadow(0 0 18px rgba(193,18,47,.16)); }
    .mark svg { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
    .tagline { margin: 17px 0 0; color: #b8b8b8; font-size: 10px; font-weight: 600; letter-spacing: .27em; text-indent: .27em; animation: reveal 720ms 100ms cubic-bezier(.2,.8,.2,1) both; }
    .overcome { margin: 16px 0 0; color: #c1122f; font-size: 12px; font-weight: 800; letter-spacing: .42em; text-indent: .42em; animation: reveal 720ms 170ms cubic-bezier(.2,.8,.2,1) both; }
    .loader { position: absolute; bottom: 34px; display: flex; align-items: center; gap: 7px; }
    .loader span { width: 4px; height: 4px; border-radius: 50%; background: #c1122f; opacity: .32; animation: pulse 1.15s ease-in-out infinite; }
    .loader span:nth-child(2) { animation-delay: 150ms; }
    .loader span:nth-child(3) { animation-delay: 300ms; }
    @keyframes reveal { from { opacity: 0; transform: translateY(7px) scale(.96); } to { opacity: 1; transform: translateY(0) scale(1); } }
    @keyframes pulse { 50% { opacity: .95; transform: scale(1.35); } }
    @media (prefers-reduced-motion: reduce) { *, *::before, *::after { animation-duration: .01ms !important; transition-duration: .01ms !important; } }
  </style>
</head>
<body>
  <main aria-label="APX is starting">
    <div class="brand"><span class="mark"><img src="data:image/png;base64,${logoBase64}" alt="APX"><svg aria-hidden="true" viewBox="0 0 671 177" preserveAspectRatio="none"><path fill="#c1122f" d="M438 11H492L664 166H606Z"/><path fill="#c1122f" d="M432 166H488L659 11H605Z"/></svg></span></div>
    <p class="tagline">BUILT BY GAMERS. FOR GAMERS.</p>
    <p class="overcome">OVERCOME.</p>
    <div class="loader" role="status" aria-label="Loading APX"><span></span><span></span><span></span></div>
  </main>
</body>
</html>`
}
