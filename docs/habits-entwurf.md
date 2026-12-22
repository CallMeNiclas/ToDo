# Habit-Kachel in „Heute“ (Entwurf, noch nicht gebaut)

Freigegeben am 22.12.2026, gebaut wird erst nach der App-Überarbeitung. Alles hier ist aus dem Entwurf übernommen, die Zahlen sind Beispiele.

- Platz: eigene Kachel über den Top 3, rechts oben „1 von 2 ›“ (öffnet die Habits-Seite)
- Je Habit ein Feld (zwei nebeneinander): Ring = Fortschritt, Icon in der Mitte, Name, darunter „noch 1.100“ bzw. „erledigt 08:12“
- Erledigt: Feld in der Habit-Farbe getönt, Haken unten rechts am Ring
- Alles geschafft: Kachel schrumpft auf eine Zeile mit kleinen Icons und „alle geschafft ›“
- Antippen: Abhak-Habit = abhaken, Zahl-Habit = Stand eintragen, Fokus-Habit = Fokus starten

## Markup

```js
const ck = '<svg class="i" viewBox="0 0 24 24"><path d="m5 12.5 4.6 4.5L19 7.5"/></svg>';
const ring = (h) => { const r = 21, c = 2 * Math.PI * r, p = Math.min(1, h.now / h.goal); return `<span class="hb-r"><svg viewBox="0 0 48 48"><circle cx="24" cy="24" r="${r}"/><circle class="on" cx="24" cy="24" r="${r}" stroke-dasharray="${p * c} ${c}" transform="rotate(-90 24 24)"/></svg>${art(h.ico, S.today)}${h.done ? `<b>${ck}</b>` : ''}</span>`; };
// offen
`<div class="hb-g">${H.map((h) => `<div class="hb${h.done ? ' done' : ''}" style="--c:${h.c}">${ring(h)}<span class="hb-t"><b>${h.name}</b><small>${h.sub}</small></span></div>`).join('')}</div>`
// alles geschafft (statt Kachel mit Feldern)
`<div class="sec crd hb-all"><div class="sec-h">${art('habits', S.today)}Habits<span class="hb-min">${H.map((h) => `<i style="--c:${h.c}">${art(h.ico, S.today)}<b>${ck}</b></i>`).join('')}</span><span class="meta">alle geschafft ${ic('right')}</span></div></div>`
```

## CSS

```css
/* habits block */
.crd .sec-h .meta svg.i { width: 13px; height: 13px; vertical-align: -2px; }
.hb-g { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; padding: 2px 2px 2px; }
.hb { display: flex; align-items: center; gap: 10px; min-width: 0; padding: 10px 8px 10px 10px; border-radius: 14px; background: var(--hover-card); }
.hb.done { background: color-mix(in srgb, var(--c) 20%, var(--card)); }
.hb-r { position: relative; width: 46px; height: 46px; flex: none; display: grid; place-items: center; }
.hb-r > svg:first-child { position: absolute; inset: 0; width: 46px; height: 46px; fill: none; }
.hb-r circle { stroke: color-mix(in srgb, var(--muted) 30%, transparent); stroke-width: 4.500; fill: none; }
.hb-r circle.on { stroke: var(--c); stroke-linecap: round; }
.hb-r .art { width: 25px; height: 25px; }
.hb-r .art circle, .hb-r .art ellipse { stroke: none; }
.hb-r b, .hb-min b { position: absolute; right: -3px; bottom: -3px; width: 21px; height: 21px; border-radius: 50%; background: var(--c); display: grid; place-items: center; box-shadow: 0 0 0 2.500px color-mix(in srgb, var(--c) 20%, var(--card)); }
.hb-r b svg.i, .hb-min b svg.i { width: 13px; height: 13px; color: #fff; stroke-width: 3.600; }
.hb-t { min-width: 0; line-height: 1.3; } .hb-t b { display: block; font-size: 15px; font-weight: 650; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.hb-t small { font-size: 13px; color: var(--muted); white-space: nowrap; }
.hb.done .hb-t small { color: var(--fg2); }
.sec.hb-all { padding: 10px 8px; } .hb-all .sec-h { padding: 0 6px; }
.hb-min { display: inline-flex; gap: 12px; margin-left: 8px; } .hb-min i { position: relative; width: 26px; height: 26px; }
.hb-min .art { width: 24px; height: 24px; } .hb-min b { width: 15px; height: 15px; right: -6px; bottom: -4px; box-shadow: 0 0 0 2px var(--card); } .hb-min b svg.i { width: 9px; height: 9px; }
```

## Icons (für `ART` in `public/js/icons.js`)

```js
  habits: `<defs><linearGradient id="a{i}" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#7be495"/><stop offset=".5" stop-color="#2fa858"/><stop offset="1" stop-color="#176b36"/></linearGradient><radialGradient id="b{i}" cx=".45" cy=".35" r=".75"><stop stop-color="#fff"/><stop offset="1" stop-color="#dff0e4"/></radialGradient></defs>
    <circle cx="20" cy="20" r="18" fill="url(#a{i})"/><circle cx="20" cy="20" r="13.600" fill="url(#b{i})"/><path d="M13.500 20.500l4.600 4.600 8.600-9.800" fill="none" stroke="#1f8c43" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>`,
  shoe: `<defs><linearGradient id="a{i}" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#63d884"/><stop offset="1" stop-color="#23894a"/></linearGradient><linearGradient id="b{i}" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#fff"/><stop offset="1" stop-color="#c9ced9"/></linearGradient></defs>
    <path d="M3.500 11.500c2.200 1.800 5.400 1.700 7.600-.5.900-.9 2.300-.8 3 .2 3.400 4.700 7.400 7.600 13.500 8.800 5.600 1.100 9.400 3 9.400 7.500V29H2.500V14c0-1.200.2-2 1-2.500z" fill="url(#a{i})"/><path d="M2.500 20.500c7 .3 10.500 3.500 17 5.500 4.500 1.400 10 1.500 17.500 1.500V29H2.500z" fill="#fff" opacity=".32"/>
    <path d="M1.500 28.500h36.300c.7 0 1.200.6 1 1.300-.5 2.200-2 3.700-4.600 3.700H5c-2.200 0-3.500-1.400-3.500-3.500z" fill="url(#b{i})"/><path d="M3 31.200h34" stroke="#9aa1b0" stroke-width=".9" opacity=".7"/>
    <g stroke="#fff" stroke-width="2" stroke-linecap="round"><path d="M14.300 16.600l3.300-2.400M17.700 19.700l3.100-2.600M21.600 22l2.700-2.800"/></g>`,
  drink: `<defs><linearGradient id="a{i}" x1="0" y1="0" x2="1" y2="0"><stop stop-color="#9be15d"/><stop offset=".5" stop-color="#4fae3a"/><stop offset="1" stop-color="#2d7a24"/></linearGradient><linearGradient id="b{i}" x1="0" y1="0" x2="1" y2="0"><stop stop-color="#fff" stop-opacity=".95"/><stop offset=".5" stop-color="#dfe8f0" stop-opacity=".75"/><stop offset="1" stop-color="#b4c0cf" stop-opacity=".9"/></linearGradient></defs>
    <path d="M22 9l4.500-8 3 1.500L25.500 10z" fill="#ff6a5f"/><path d="M8 8h24l-3 28.200A3 3 0 0 1 26 39H14a3 3 0 0 1-3-2.800z" fill="url(#b{i})"/><path d="M9.800 14.500h20.400l-2.300 20.800a2 2 0 0 1-2 1.800H14.100a2 2 0 0 1-2-1.800z" fill="url(#a{i})"/><ellipse cx="20" cy="14.500" rx="10.200" ry="2" fill="#b9ef83"/><path d="M21.300 14.800l1.800-5.600 2.800 1-1.600 4.600z" fill="#ff6a5f" opacity=".85"/><path d="M13 19l1.400 13" stroke="#fff" stroke-width="2.200" stroke-linecap="round" opacity=".55"/><circle cx="22" cy="23" r="1.300" fill="#d6ffae" opacity=".8"/><circle cx="19" cy="29" r="1" fill="#d6ffae" opacity=".8"/>`,
```
