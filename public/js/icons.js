// Menu, header and section icons: small coloured illustrations (40×40), the same on every device.
// {i} = unique id per use (gradients), {m1}/{m2} = the next two months on the "Geplant" calendar.
const MONTHS = ['JAN', 'FEB', 'MÄR', 'APR', 'MAI', 'JUN', 'JUL', 'AUG', 'SEP', 'OKT', 'NOV', 'DEZ'];
const ART = {
  // section headings (Overview, Heute)
  dayplan: `<defs><linearGradient id="a{i}" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#5aa2ff"/><stop offset="1" stop-color="#1f62d6"/></linearGradient><linearGradient id="b{i}" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#fff"/><stop offset="1" stop-color="#e3e6ee"/></linearGradient></defs>
    <rect x="3" y="4" width="34" height="34" rx="7" fill="#a9b1c2"/><rect x="3" y="3" width="34" height="33.5" rx="7" fill="url(#b{i})"/><path d="M3 12.5V10a7 7 0 0 1 7-7h20a7 7 0 0 1 7 7v2.5z" fill="url(#a{i})"/><g fill="#eef1f7" stroke="#8790a3" stroke-width=".5"><rect x="10.5" y=".8" width="3" height="6.4" rx="1.5"/><rect x="26.5" y=".8" width="3" height="6.4" rx="1.5"/></g>
    <rect x="7" y="16" width="17" height="5" rx="1.8" fill="#f6bf26"/><rect x="13" y="22.7" width="20" height="5" rx="1.8" fill="#33b679"/><rect x="7" y="29.4" width="14" height="4" rx="1.8" fill="#e67c73"/>`,
  sunrise: `<defs><radialGradient id="a{i}" cx=".5" cy=".4" r=".7"><stop stop-color="#fff3a6"/><stop offset=".5" stop-color="#ffce3a"/><stop offset="1" stop-color="#f58a0b"/></radialGradient><linearGradient id="b{i}" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#63b3ff"/><stop offset="1" stop-color="#1f5fd0"/></linearGradient></defs>
    <g stroke="#ffb22e" stroke-width="3" stroke-linecap="round"><path d="M20 2.5v4.5M7.3 8.3l3.2 3.2M32.7 8.3l-3.2 3.2M2.5 20.5h4M37.5 20.5h-4"/></g><path d="M8.5 25.5a11.5 11.5 0 0 1 23 0z" fill="url(#a{i})"/><rect x="2" y="25" width="36" height="5.2" rx="2.6" fill="url(#b{i})"/><rect x="7" y="32.3" width="26" height="4.2" rx="2.1" fill="#4a93f2" opacity=".75"/><path d="M13 21.5a7.5 7.5 0 0 1 4.5-4.7" stroke="#fff" stroke-width="2" stroke-linecap="round" fill="none" opacity=".75"/>`,
  lockpin: `<defs><linearGradient id="a{i}" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#6f7787"/><stop offset="1" stop-color="#22262f"/></linearGradient><linearGradient id="b{i}" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#7c5cf0"/><stop offset=".55" stop-color="#3c7df2"/><stop offset="1" stop-color="#36c2d8"/></linearGradient><linearGradient id="c{i}" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#ffb866"/><stop offset=".5" stop-color="#ff8a1c"/><stop offset="1" stop-color="#cf5600"/></linearGradient></defs>
    <rect x="5" y="1" width="22" height="38" rx="5.5" fill="url(#a{i})"/><rect x="7" y="3" width="18" height="34" rx="3.8" fill="url(#b{i})"/><rect x="12.5" y="4.8" width="7" height="2.2" rx="1.1" fill="#11141b"/><rect x="11" y="10.5" width="10" height="3.6" rx="1.2" fill="#fff" opacity=".9"/><rect x="9" y="25" width="14" height="8" rx="2.4" fill="#fff"/><path d="M11.3 29l1.5 1.5 2.5-2.9" fill="none" stroke="#2ea551" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/><path d="M17.5 29h3.5" stroke="#b9c0cd" stroke-width="1.7" stroke-linecap="round"/>
    <g transform="translate(29.5 13) rotate(35) scale(.62) translate(-20 -16)"><path d="M18.7 25h2.6L20.5 38h-1z" fill="#c9cfda"/><path d="M14.5 6.5h11l1.2 10.5H13.3z" fill="url(#c{i})"/><rect x="11.5" y="1.5" width="17" height="6.5" rx="3" fill="url(#c{i})"/><path d="M8.5 24.5c0-5 4.5-8.5 11.5-8.5s11.5 3.5 11.5 8.5c0 1.2-.9 2-2 2h-19c-1.1 0-2-.8-2-2z" fill="url(#c{i})"/></g>`,
  pin: `<defs><linearGradient id="a{i}" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#ffb866"/><stop offset=".5" stop-color="#ff8a1c"/><stop offset="1" stop-color="#cf5600"/></linearGradient><linearGradient id="b{i}" x1="0" y1="0" x2="1" y2="0"><stop stop-color="#f2f4f8"/><stop offset="1" stop-color="#8d93a1"/></linearGradient></defs>
    <g transform="translate(20 20) scale(1.1) rotate(38) translate(-20 -19)"><path d="M18.9 25h2.2L20.4 39.5h-.8z" fill="url(#b{i})"/><path d="M13.5 14h13l1 6.5H12.5z" fill="#d96a08"/><rect x="11.5" y="1.5" width="17" height="6" rx="3" fill="url(#a{i})"/><path d="M14.5 6.5h11l1.2 10.5H13.3z" fill="url(#a{i})"/><path d="M8.5 24.5c0-5 4.5-8.5 11.5-8.5s11.5 3.5 11.5 8.5c0 1.2-.9 2-2 2h-19c-1.1 0-2-.8-2-2z" fill="url(#a{i})"/><path d="M16.5 8.5l-.7 7" stroke="#fff" stroke-width="1.8" stroke-linecap="round" opacity=".55"/><path d="M11.5 22.5c.6-1.9 2.3-3.2 4.7-3.8" stroke="#fff" stroke-width="1.8" stroke-linecap="round" fill="none" opacity=".6"/></g>`,
  clip: `<defs><linearGradient id="a{i}" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#6db1ff"/><stop offset=".5" stop-color="#2f7df0"/><stop offset="1" stop-color="#1750b8"/></linearGradient><linearGradient id="b{i}" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#f2f4f8"/><stop offset="1" stop-color="#9298a6"/></linearGradient></defs>
    <rect x="5" y="4" width="30" height="35" rx="4.5" fill="url(#a{i})"/><rect x="8.5" y="8" width="23" height="27.5" rx="2" fill="#fdfdff"/><rect x="13" y="1" width="14" height="8" rx="2.5" fill="url(#b{i})"/><g fill="none" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 16l1.8 1.8 3-3.5M12 23.5l1.8 1.8 3-3.5" stroke="#2ea551"/><path d="M20.5 16.3H28M20.5 23.8H28M12.5 30.5H24" stroke="#b9c0cd"/></g>`,
  moon: `<defs><linearGradient id="a{i}" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#fff0a8"/><stop offset=".5" stop-color="#ffd23f"/><stop offset="1" stop-color="#ec9a0a"/></linearGradient></defs>
    <path d="M25 3.5A17 17 0 1 0 37 26 14.5 14.5 0 0 1 25 3.5z" fill="url(#a{i})"/><circle cx="14" cy="22" r="2.6" fill="#e09a14" opacity=".45"/><circle cx="20.5" cy="30" r="1.9" fill="#e09a14" opacity=".45"/><circle cx="17" cy="14" r="1.5" fill="#e09a14" opacity=".4"/><path d="M32.5 6l1.2 3 3 1.2-3 1.2-1.2 3-1.2-3-3-1.2 3-1.2z" fill="#fff3b8"/>`,
  // lists
  inbox: `<defs><linearGradient id="a{i}" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#6db1ff"/><stop offset=".45" stop-color="#2f7df0"/><stop offset="1" stop-color="#1750b8"/></linearGradient><linearGradient id="b{i}" x1="0" y1="0" x2="1" y2="0"><stop stop-color="#c79a63"/><stop offset="1" stop-color="#8a5f34"/></linearGradient><linearGradient id="c{i}" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#ff7a70"/><stop offset="1" stop-color="#e02d25"/></linearGradient></defs>
    <rect x="19.5" y="27" width="6" height="12" rx="1.2" fill="url(#b{i})"/>
    <path d="M11 6.5h18.5A8.5 8.5 0 0 1 38 15v12.6a1.9 1.9 0 0 1-1.9 1.9H11z" fill="url(#a{i})"/>
    <path d="M12 8.3h17.5c2.5 0 4.6 1.3 5.7 3.2H12z" fill="#fff" opacity=".28"/>
    <path d="M2.5 15a8.5 8.5 0 0 1 17 0v12.6a1.9 1.9 0 0 1-1.9 1.9H4.4a1.9 1.9 0 0 1-1.9-1.9z" fill="#8ec5ff"/>
    <path d="M4.3 15a6.7 6.7 0 0 1 13.4 0v11.8a.9.9 0 0 1-.9.9H5.2a.9.9 0 0 1-.9-.9z" fill="#0f2f6e"/>
    <g transform="rotate(-7 10 21)"><rect x="1.6" y="16.2" width="15.8" height="10.8" rx="1.3" fill="#fff"/><path d="M2.2 17l7.3 5.8L16.8 17" fill="none" stroke="#b9c3d6" stroke-width="1.3" stroke-linejoin="round"/></g>
    <rect x="27.6" y="4" width="2.2" height="15" rx="1.1" fill="#b3221b"/><rect x="28.2" y="3" width="9" height="6.4" rx="1.3" fill="url(#c{i})"/><circle cx="28.7" cy="18.6" r="2" fill="#dfe8f7"/>`,
  overview: `<defs><radialGradient id="a{i}" cx=".42" cy=".35" r=".75"><stop stop-color="#fff"/><stop offset=".62" stop-color="#f4f5f9"/><stop offset="1" stop-color="#b7bccb"/></radialGradient><radialGradient id="b{i}" cx=".4" cy=".35" r=".8"><stop stop-color="#6b4a2c"/><stop offset=".6" stop-color="#2d1b0f"/><stop offset="1" stop-color="#0d0805"/></radialGradient></defs>
    <ellipse cx="10.8" cy="20" rx="8.8" ry="13" fill="url(#a{i})" stroke="#a3a9ba" stroke-width=".7"/><ellipse cx="29.2" cy="20" rx="8.8" ry="13" fill="url(#a{i})" stroke="#a3a9ba" stroke-width=".7"/>
    <ellipse cx="13.6" cy="22" rx="4.9" ry="6.7" fill="url(#b{i})"/><ellipse cx="32" cy="22" rx="4.9" ry="6.7" fill="url(#b{i})"/>
    <ellipse cx="12" cy="19.2" rx="1.7" ry="2.1" fill="#fff"/><ellipse cx="30.4" cy="19.2" rx="1.7" ry="2.1" fill="#fff"/><circle cx="15.3" cy="25" r=".9" fill="#fff" opacity=".6"/><circle cx="33.7" cy="25" r=".9" fill="#fff" opacity=".6"/>`,
  upcoming: `<defs><linearGradient id="a{i}" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#a48bff"/><stop offset="1" stop-color="#6d45e6"/></linearGradient><linearGradient id="b{i}" x1="1" y1="1" x2=".25" y2=".25"><stop stop-color="#fff"/><stop offset=".55" stop-color="#e4defa"/><stop offset="1" stop-color="#a99bd8"/></linearGradient><linearGradient id="c{i}" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#fff"/><stop offset="1" stop-color="#e8e6f2"/></linearGradient></defs>
    <rect x="7" y="9" width="31" height="29.5" rx="4.5" fill="#8f86b5"/><rect x="5" y="7" width="31.5" height="29.8" rx="4.5" fill="#c3badf"/><rect x="3" y="5" width="32" height="30" rx="4.5" fill="#f0edfb"/>
    <text x="33.7" y="32.8" text-anchor="end" font-family="Inter,-apple-system,sans-serif" font-weight="800" font-size="7" letter-spacing="-.2" fill="#6d45e6">{m2}</text>
    <path d="M2 8.5A4.5 4.5 0 0 1 6.5 4h24A4.5 4.5 0 0 1 35 8.5V17.5L12.5 34h-6A4.5 4.5 0 0 1 2 29.5z" fill="url(#c{i})"/>
    <path d="M2 15V8.5A4.5 4.5 0 0 1 6.5 4h24A4.5 4.5 0 0 1 35 8.5V15z" fill="url(#a{i})"/>
    <text x="18.5" y="13" text-anchor="middle" font-family="Inter,-apple-system,sans-serif" font-weight="800" font-size="8.4" fill="#fff">{m1}</text>
    <g fill="#8b83a8"><rect x="5.2" y="18" width="4" height="3.6" rx="1"/><rect x="11" y="18" width="4" height="3.6" rx="1"/><rect x="5.2" y="23.8" width="4" height="3.6" rx="1"/></g>
    <path d="M35 17.5c-5 2.2-11.5 2.6-17.5 1.3 1 5.7-1 11.5-5 15.2z" fill="url(#b{i})"/>
    <g fill="#e9e9ef" stroke="#77718f" stroke-width=".5"><rect x="8.5" y="1.5" width="2.8" height="5.5" rx="1.4"/><rect x="17.1" y="1.5" width="2.8" height="5.5" rx="1.4"/><rect x="25.7" y="1.5" width="2.8" height="5.5" rx="1.4"/></g>`,
  anytime: `<defs><radialGradient id="a{i}" cx=".42" cy=".36" r=".72"><stop stop-color="#fffbe0"/><stop offset=".4" stop-color="#ffe262"/><stop offset="1" stop-color="#f6a50b"/></radialGradient><linearGradient id="b{i}" x1="0" y1="0" x2="1" y2="0"><stop stop-color="#8b909c"/><stop offset=".4" stop-color="#e8ebf1"/><stop offset="1" stop-color="#777c88"/></linearGradient><radialGradient id="c{i}"><stop stop-color="#ffd83d" stop-opacity=".55"/><stop offset="1" stop-color="#ffd83d" stop-opacity="0"/></radialGradient></defs>
    <circle cx="20" cy="16.5" r="19" fill="url(#c{i})"/>
    <path d="M20 2.5c-7.6 0-13 5.6-13 12.7 0 4.5 2.2 7.3 4.3 9.6 1.6 1.8 2.5 3.3 2.7 5.2h12c.2-1.9 1.1-3.4 2.7-5.2 2.1-2.3 4.3-5.1 4.3-9.6 0-7.1-5.4-12.7-13-12.7z" fill="url(#a{i})"/>
    <path d="M16.8 29.5l-1.8-11.5 2.7 2 2.3-2 2.3 2 2.7-2-1.8 11.5" fill="none" stroke="#c46a00" stroke-width="1.4" stroke-linejoin="round" stroke-linecap="round"/>
    <path d="M11 13.5c.5-3.6 2.8-6 6-6.9" stroke="#fff" stroke-width="2.2" stroke-linecap="round" fill="none" opacity=".9"/>
    <rect x="13.6" y="29.6" width="12.8" height="3" rx="1.5" fill="url(#b{i})"/><rect x="14.2" y="32.7" width="11.6" height="2.8" rx="1.4" fill="url(#b{i})"/><path d="M16 35.6h8c-.4 2-1.9 3.2-4 3.2s-3.6-1.2-4-3.2z" fill="#565b67"/>`,
  logbook: `<defs><linearGradient id="a{i}" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#5fd37a"/><stop offset=".5" stop-color="#2ea551"/><stop offset="1" stop-color="#177338"/></linearGradient><linearGradient id="b{i}" x1="0" y1="0" x2="1" y2="0"><stop stop-color="#0f5a2a"/><stop offset="1" stop-color="#1c8240"/></linearGradient></defs>
    <path d="M8.5 5h24A3.5 3.5 0 0 1 36 8.5V34a3.5 3.5 0 0 1-3.5 3.5h-24A4.5 4.5 0 0 1 4 33V9.5A4.5 4.5 0 0 1 8.5 5z" fill="#125f2d"/>
    <path d="M8 29h27v5.8H8a2.9 2.9 0 0 1 0-5.8z" fill="#fdfaf0"/><path d="M8 31h27M8 32.9h27" stroke="#cfc8b2" stroke-width=".7"/>
    <path d="M8.5 2.5h24A3.5 3.5 0 0 1 36 6v21.5A2.5 2.5 0 0 1 33.5 30H8.5A4.5 4.5 0 0 0 4 33V7a4.5 4.5 0 0 1 4.5-4.5z" fill="url(#a{i})"/>
    <path d="M8.5 2.5h1.7V30H8.5A4.5 4.5 0 0 0 4 33V7a4.5 4.5 0 0 1 4.5-4.5z" fill="url(#b{i})"/>
    <rect x="14.5" y="8.5" width="17" height="14" rx="2.5" fill="#fff" opacity=".95"/><path d="M18.7 15.7l3.2 3.2 5.7-6.4" fill="none" stroke="#1f8c43" stroke-width="2.7" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M26 29.5h5V39l-2.5-2.2L26 39z" fill="#ff4f45"/>`,
  focus: `<defs><linearGradient id="a{i}" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#ffc071"/><stop offset=".45" stop-color="#ff8b1f"/><stop offset="1" stop-color="#d85a00"/></linearGradient><radialGradient id="b{i}" cx=".45" cy=".35" r=".75"><stop stop-color="#fff"/><stop offset="1" stop-color="#dfe2ea"/></radialGradient><linearGradient id="c{i}" x1="0" y1="0" x2="1" y2="0"><stop stop-color="#8b909c"/><stop offset=".45" stop-color="#eef0f5"/><stop offset="1" stop-color="#7b808c"/></linearGradient></defs>
    <rect x="17.6" y="3.5" width="4.8" height="6" fill="url(#c{i})"/><rect x="14.5" y="1" width="11" height="4.6" rx="1.8" fill="url(#c{i})"/><rect x="31" y="6.8" width="5" height="5.2" rx="1.5" transform="rotate(45 33.5 9.4)" fill="url(#c{i})"/>
    <circle cx="20" cy="23.5" r="15.5" fill="url(#a{i})"/><circle cx="20" cy="23.5" r="11.8" fill="url(#b{i})"/>
    <path d="M20 23.5V13.2a10.3 10.3 0 0 1 8.9 15.450z" fill="#ff8b1f" opacity=".9"/>
    <g stroke="#5b606d" stroke-width="1.3" stroke-linecap="round"><path d="M20 13.3v1.5M20 32.2v1.5M9.8 23.5h1.5M28.7 23.5h1.5"/></g>
    <path d="M20 23.5l5.2 3" stroke="#23262e" stroke-width="2.2" stroke-linecap="round"/><circle cx="20" cy="23.5" r="2.1" fill="#23262e"/>`,
  areaShut: `<defs><linearGradient id="a{i}" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#d9a566"/><stop offset="1" stop-color="#b57c3f"/></linearGradient><linearGradient id="b{i}" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#a56c33"/><stop offset="1" stop-color="#7c4c20"/></linearGradient></defs>
    <path d="M20 3L37 11 20 19.5 3 11z" fill="#efc78f"/><path d="M3 11l17 8.5V38L4.2 30.1A2.2 2.2 0 0 1 3 28.1z" fill="url(#a{i})"/><path d="M37 11l-17 8.5V38l15.8-7.9a2.2 2.2 0 0 0 1.2-2z" fill="url(#b{i})"/>
    <path d="M9.7 7.850L26.7 16.150v5.6l-4.7 2.350v-5.6L5.1 10z" fill="none"/><path d="M13.8 5.9l17 8.2v6.2l-4.6 2.3v-6.3L9.4 8z" fill="#f8e6c4" opacity=".95"/><path d="M26.2 16.3l4.6-2.2v6.2l-4.6 2.3z" fill="#d9bd8c"/>
    <path d="M6.2 24.6l5.6 2.8M6.2 27.6l3.6 1.8" stroke="#7c4c20" stroke-width="1.3" stroke-linecap="round" opacity=".7"/>`,
  areaOpen: `<defs><linearGradient id="a{i}" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#d9a566"/><stop offset="1" stop-color="#b57c3f"/></linearGradient><linearGradient id="b{i}" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#a56c33"/><stop offset="1" stop-color="#7c4c20"/></linearGradient></defs>
    <path d="M20 8L35 15 20 22.5 5 15z" fill="#5b3614"/><path d="M20 8l15 7-3 1.5L20 11 8 16.5 5 15z" fill="#7a4b20"/>
    <path d="M5 15L20 8 14.5 2.5 .8 9z" fill="#c8915033"/><path d="M5 15L20 8 14.8 2.3 1 8.8z" fill="#dcae72"/><path d="M35 15L20 8l5.2-5.7L39 8.8z" fill="#c8925a"/>
    <path d="M5 15l15 7.5V38.5L6.2 31.6A2.2 2.2 0 0 1 5 29.6z" fill="url(#a{i})"/><path d="M35 15l-15 7.5V38.5l13.8-6.9a2.2 2.2 0 0 0 1.2-2z" fill="url(#b{i})"/>
    <path d="M5 15l15 7.5-4.8 5L.8 20z" fill="#efc78f"/><path d="M35 15l-15 7.5 4.8 5L39.2 20z" fill="#cf9c60"/>`,
};
let uid = 0;

/** Illustration by name; `today` (YYYY-MM-DD) sets the months on the calendar. */
export const art = (name, today) => {
  const m = +today.slice(5, 7) - 1;
  return `<svg class="art" viewBox="0 0 40 40" aria-hidden="true">${ART[name].replace(/\{i\}/g, '_' + ++uid).replace('{m1}', MONTHS[(m + 1) % 12]).replace('{m2}', MONTHS[(m + 2) % 12])}</svg>`;
};

/** Calendar leaf with a red strip: month on top, day number below. */
export const leaf = (today) => `<span class="leaf" aria-hidden="true"><b>${MONTHS[+today.slice(5, 7) - 1]}</b>${+today.slice(8, 10)}</span>`;
