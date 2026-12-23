// Menüüpunkt „Etapid“ (registreerimine, /vus/) ilmub siis, kui registreerimine on kõigile avatud (VUS_AVALIK=1).
(async () => {
  try {
    const r = await fetch("api/vus/olek");
    if (!r.ok || !(await r.json()).avalik) return;
    const nav = document.querySelector(".site-nav");
    const a = document.createElement("a");
    a.href = "vus/";
    a.className = "site-nav-link";
    a.innerHTML = '<span class="site-nav-num" aria-hidden="true">04</span>Etapid';
    nav.append(a);
    nav.classList.add("on-etapid");
  } catch (e) {
    // registreerimist pole (näiteks Netlify peegel): menüü jääb kolme punktiga
  }
})();
