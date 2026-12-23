"use strict";
const API = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) ? "/api" : DIRECCION;
const SERVICIOS = { video: "Video", foto: "Fotografía", sesion: "Sesión de fotos", invitaciones: "Invitaciones", tazas: "Tazas", otro: "Otra cosa" };
const PARA = { general: "Para todo", video: "Video", foto: "Fotografía", sesion: "Sesión de fotos", invitaciones: "Invitaciones", tazas: "Tazas" };
const SIN_USO_MIN = 15; // minutos sin tocar nada para volver a pedir el PIN

const $ = (s, en = document) => en.querySelector(s);
const $$ = (s, en = document) => [...en.querySelectorAll(s)];
const esc = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const centavos = (n) => Math.round(n * 100) / 100;
const suma = (lista, f) => centavos(lista.reduce((t, x) => t + f(x), 0));
const pesos = (n) => (n < 0 ? "−" : "") + "$" + Math.abs(n).toLocaleString("es-MX", { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 });
const leerDinero = (t) => { const s = String(t).replace(/[$\s]/g, "").replace(/,(?=\d{3}(\D|$))/g, ""); return /^\d+(\.\d{1,2})?$/.test(s) ? Number(s) : NaN; };
const dos = (n) => String(n).padStart(2, "0");
const hoy = () => { const d = new Date(); return `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())}`; };
const enPalabras = (t, forma) => { const [a, m, d] = t.split("-"); return new Date(+a, m - 1, +d || 1).toLocaleDateString("es-MX", forma); };
const nombreMes = (t) => enPalabras(t, { month: "long", year: "numeric" });

const app = $("#app"), entrada = $("#entrada"), ventana = $("#ventana"), aviso = $("#aviso");
let llave = null, datos = null, enEspera = false, ultimoUso = Date.now();
const ver = { mes: hoy().slice(0, 7), todo: false, filtro: "todo" };
try { llave = sessionStorage.getItem("cuentas-llave"); } catch { /* pedirá el PIN */ }

/* ---------- Hablar con la hoja ---------- */
async function pedir(cuerpo) {
  if (!API) throw new Error("Falta conectar esta página con la hoja de Google.");
  const corte = new AbortController(), reloj = setTimeout(() => corte.abort(), 40000);
  let r;
  try { r = await (await fetch(API, { method: "POST", body: JSON.stringify(cuerpo), credentials: "omit", signal: corte.signal })).json(); }
  catch { throw new Error("No hubo conexión. Revisa tu internet e intenta otra vez."); }
  finally { clearTimeout(reloj); }
  if (r.ok) return r;
  if (r.error === "sesion") bloquear();
  if (r.error === "cambio") cargar().catch(() => {});
  throw Object.assign(new Error(r.mensaje || "Algo falló. Intenta otra vez."), { codigo: r.error });
}
async function guardar(registro) {
  const r = (await pedir({ accion: "guardar", llave, registro })).registro, i = datos.findIndex((x) => x.id === r.id);
  if (i >= 0) datos[i] = r; else datos.push(r);
  pintar();
}
const cargar = async () => { datos = (await pedir({ accion: "leer", llave })).datos; pintar(); };

/* ---------- PIN ---------- */
function recordar(v) { llave = v; try { v ? sessionStorage.setItem("cuentas-llave", v) : sessionStorage.removeItem("cuentas-llave"); } catch { /* sigue mientras la página esté abierta */ } }
function bloquear() {
  recordar(null); datos = null; ocultarAviso();
  if (ventana.open) { enEspera = true; ventana.close(); }
  app.hidden = true; for (const s of ["#lista", "#cifras"]) $(s).replaceChildren();
  entrada.hidden = false; $("#pin").value = ""; $("#pin").focus();
}
function abrir() { entrada.hidden = true; app.hidden = false; ultimoUso = Date.now(); pintar(); if (enEspera) { enEspera = false; ventana.showModal(); } }
$("#form-pin").addEventListener("submit", async (e) => {
  e.preventDefault();
  const boton = $("button", e.target), pin = $("#pin").value.trim();
  if (boton.disabled) return;
  boton.disabled = true; boton.textContent = "Entrando…"; $("#error-pin").textContent = "";
  try { const r = await pedir({ accion: "entrar", pin }); recordar(r.llave); datos = r.datos; $("#pin").value = ""; abrir(); }
  catch (error) { $("#error-pin").textContent = error.message; $("#pin").value = ""; $("#pin").focus(); }
  boton.disabled = false; boton.textContent = "Entrar";
});
$("#salir").addEventListener("click", () => { const l = llave; bloquear(); pedir({ accion: "salir", llave: l }).catch(() => {}); });
for (const t of ["pointerdown", "keydown"]) addEventListener(t, () => { ultimoUso = Date.now(); }, true);
const revisarUso = () => { if (!app.hidden && Date.now() - ultimoUso > SIN_USO_MIN * 60000) bloquear(); };
setInterval(revisarUso, 20000);
document.addEventListener("visibilitychange", () => { if (document.hidden) return; revisarUso(); if (!app.hidden && !ventana.open) cargar().catch(() => {}); });

/* ---------- Cuentas ---------- */
const debe = (r) => r.tipo === "trabajo" ? centavos(r.total - r.pagado) : 0;
const vivos = () => datos.filter((r) => r.borrado !== "si");
const enMes = (r) => ver.todo || r.fecha.startsWith(ver.mes);
const esServicio = () => ver.filtro !== "todo" && ver.filtro !== "deben";
// Si un trabajo lleva varias cosas y solo han dado una parte, el pago se reparte según el precio de cada una.
const porcion = (r, dinero) => esServicio() ? dinero * r[ver.filtro] / r.total : dinero;
const nombreParte = (r, k) => k === "otro" ? r.otroNombre || "Otra cosa" : k === "general" ? PARA.general : SERVICIOS[k];
const partes = (r) => ["video", "foto", "sesion", "invitaciones", "tazas", "otro", "general"].filter((k) => r[k] > 0);

/* ---------- Pantalla ---------- */
function pintar() {
  if (!datos || app.hidden) return;
  const todos = vivos(), delFiltro = todos.filter((r) => !esServicio() || r[ver.filtro] > 0), delMes = delFiltro.filter(enMes);
  const dieron = suma(delMes, (r) => porcion(r, r.pagado)), gastos = suma(delMes, (r) => r.tipo === "gasto" ? porcion(r, r.total) : 0);
  const queda = centavos(dieron - gastos), deben = suma(delFiltro, (r) => porcion(r, debe(r)));
  const verDeben = ver.filtro === "deben";

  $("#fechas").innerHTML = ver.todo ? `<strong>Todas las fechas</strong><button type="button" class="enlace" data-todo="no">Ver por mes</button>`
    : `<div class="mover"><button type="button" data-mover="-1" aria-label="Mes anterior">‹</button><strong>${esc(nombreMes(ver.mes))}</strong><button type="button" data-mover="1" aria-label="Mes siguiente">›</button></div><button type="button" class="enlace" data-todo="si">Ver todo</button>`;
  $("#cifras").innerHTML = `<div class="queda"><h1>Te queda${esServicio() ? " de " + SERVICIOS[ver.filtro].toLowerCase() : ""}</h1><p class="${queda < 0 ? "menos" : ""}">${pesos(queda)}</p></div>
    <dl><div><dt>Te han pagado</dt><dd>${pesos(dieron)}</dd></div><div><dt>Has gastado</dt><dd>${pesos(gastos)}</dd></div><div><dt>Te deben (de todos los meses)</dt><dd>${pesos(deben)}</dd></div></dl>`;
  const filtros = { todo: "Todo", deben: "Me deben", ...SERVICIOS };
  if (ver.filtro !== "otro" && !todos.some((r) => r.otro > 0)) delete filtros.otro;
  $("#filtros").innerHTML = Object.entries(filtros).map(([k, t]) => `<button type="button" data-filtro="${k}" aria-pressed="${ver.filtro === k}">${t}</button>`).join("");

  const lista = (verDeben ? todos.filter((r) => debe(r) > 0) : delMes).slice().sort((a, b) => b.fecha.localeCompare(a.fecha));
  const donde = verDeben ? "" : ver.todo ? "" : " en " + esc(nombreMes(ver.mes));
  $("#lista").innerHTML = `<h2>${verDeben ? "Quién te debe" : esServicio() ? SERVICIOS[ver.filtro] : "Lo que has anotado"}</h2>` + (lista.length ? `<ul>${lista.map(tarjeta).join("")}</ul>` : `<p class="vacio">${verDeben ? "Nadie te debe." : `No hay nada anotado${donde}.`}</p>`);
  const borrados = datos.length - todos.length;
  $("#ver-papelera").hidden = !borrados; $("#ver-papelera").textContent = `Ver lo eliminado (${borrados})`;
  if (ventana.open && $(".papelera", ventana)) verPapelera();
}
function tarjeta(r) {
  const d = debe(r), gasto = r.tipo === "gasto", p = partes(r);
  return `<li class="${r.tipo}">
    <div class="arriba"><div><h3>${esc(r.nombre)}</h3><p class="fecha">${enPalabras(r.fecha, { day: "numeric", month: "long" })}${ver.todo || ver.filtro === "deben" ? " de " + r.fecha.slice(0, 4) : ""}</p></div>
      <p class="monto"><small>${gasto ? "Gasto" : "Trabajo"}</small><strong>${gasto ? "−" : ""}${pesos(r.total)}</strong></p></div>
    <ul class="partes">${gasto ? `<li>${esc(nombreParte(r, p[0]))}</li>` : p.map((k) => `<li>${esc(nombreParte(r, k))}${p.length > 1 ? " " + pesos(r[k]) : ""}</li>`).join("")}</ul>
    ${r.notas ? `<p class="nota">${esc(r.notas)}</p>` : ""}
    ${gasto ? "" : d ? `<p class="debe"><strong>Te debe ${pesos(d)}</strong>${r.pagado ? ` <span>Ya te dio ${pesos(r.pagado)}</span>` : ""}</p>` : `<p class="pagado">Ya te pagó todo</p>`}
    <div class="botones">${d ? `<button type="button" class="boton chico" data-pago="${r.id}">Ya me pagó todo</button>` : ""}<button type="button" class="boton chico claro" data-editar="${r.id}">Editar</button><button type="button" class="boton chico claro" data-borrar="${r.id}">Eliminar</button></div></li>`;
}

/* ---------- Anotar y editar ---------- */
let volverA = null, alGuardar = null;
function mostrar(titulo, cuerpo) {
  ventana.innerHTML = `<form novalidate><header><h2 id="titulo">${titulo}</h2><button type="button" class="enlace" data-cerrar>Cerrar</button></header>${cuerpo}</form>`;
  if (!ventana.open) { volverA = document.activeElement; ventana.showModal(); }
}
const campo = (id, texto, valor = "", extra = "") => `<p class="campo"><label for="${id}">${texto}</label><input id="${id}" autocomplete="off" ${extra} value="${esc(valor)}"></p>`;
const campoDinero = (id, texto, valor) => `<p class="campo dinero"><label for="${id}">${texto}</label><span>$</span><input id="${id}" type="text" inputmode="decimal" maxlength="12" autocomplete="off" value="${esc(valor || "")}"></p>`;
const elegir = (tipo, nombre, texto, opciones, marcadas) => `<fieldset><legend>${texto}</legend><div class="opciones">${Object.entries(opciones).map(([k, t]) => `<label><input type="${tipo}" name="${nombre}" value="${k}" ${marcadas.includes(k) ? "checked" : ""}><span>${t}</span></label>`).join("")}</div></fieldset>`;
const final = (r) => `<p class="campo"><label for="notas">Notas, si quieres poner algo</label><textarea id="notas" rows="3" maxlength="1000">${esc(r.notas)}</textarea></p>${campo("fecha", "Fecha", r.fecha, 'type="date"')}<p class="error" role="alert"></p><button class="boton" type="submit">Guardar</button>`;
const marcadas = (n) => $$(`[name=${n}]:checked`, ventana).map((x) => x.value);
const falta = (mensaje, id) => { const c = id && $("#" + id, ventana); if (c) { c.setAttribute("aria-invalid", "true"); c.focus(); } throw new Error(mensaje); };
const cantidad = (id, que) => { const n = leerDinero($("#" + id, ventana).value); if (!(n > 0) || n > 9999999) falta(`Escribe ${que}, solo con números. Por ejemplo: 150.`, id); return n; };
const comunes = (r) => ({ id: r.id, tipo: r.tipo, modificado: r.modificado || "", nombre: $("#nombre", ventana).value.trim(), notas: $("#notas", ventana).value.trim(), fecha: $("#fecha", ventana).value || falta("Falta la fecha.", "fecha") });

function formTrabajo(viejo) {
  const r = viejo || { id: crypto.randomUUID(), tipo: "trabajo", fecha: hoy() };
  const lleva = viejo ? partes(r) : SERVICIOS[ver.filtro] ? [ver.filtro] : [];
  const pago = !viejo ? [] : [debe(r) === 0 ? "todo" : r.pagado ? "parte" : "nada"];
  mostrar(viejo ? "Editar trabajo" : "Anotar trabajo", `
    ${campo("nombre", "¿Para quién es?", r.nombre, 'maxlength="120"')}
    ${elegir("checkbox", "lleva", "¿Qué lleva? Puedes elegir varias cosas", SERVICIOS, lleva)}
    <div id="precios">${Object.keys(SERVICIOS).map((k) => `<div data-precio="${k}" ${lleva.includes(k) ? "" : "hidden"}>${k === "otro" ? campo("otroNombre", "¿Qué otra cosa?", r.otroNombre, 'maxlength="60"') : ""}${campoDinero("p-" + k, `Precio de ${k === "otro" ? "esa cosa" : SERVICIOS[k].toLowerCase()}`, r[k])}</div>`).join("")}<p class="suma" hidden></p></div>
    ${elegir("radio", "pago", "¿Ya te pagó?", { todo: "Sí, todo", parte: "Solo una parte", nada: "Todavía nada" }, pago)}
    <div id="dio" ${pago[0] === "parte" ? "" : "hidden"}>${campoDinero("pagado", "¿Cuánto te ha dado?", pago[0] === "parte" ? r.pagado : "")}<p class="resta"></p></div>
    ${final(r)}`);
  calcular();
  alGuardar = async () => {
    const n = { ...comunes(r) }, elegidas = marcadas("lleva");
    if (!n.nombre) falta("Escribe para quién es.", "nombre");
    if (!elegidas.length) falta("Elige qué lleva: video, fotografía, tazas u otra cosa.");
    for (const k of elegidas) {
      if (k === "otro") n.otroNombre = $("#otroNombre", ventana).value.trim() || falta("Escribe qué otra cosa lleva.", "otroNombre");
      n[k] = cantidad("p-" + k, k === "otro" ? "el precio de esa cosa" : "el precio de " + SERVICIOS[k].toLowerCase());
    }
    const total = suma(elegidas, (k) => n[k]), como = marcadas("pago")[0];
    if (!como) falta("Elige si ya te pagó.");
    n.pagado = como === "todo" ? total : como === "nada" ? 0 : cantidad("pagado", "cuánto te ha dado");
    if (n.pagado > total) falta(`Lo que te dio no puede ser más que el total, ${pesos(total)}.`, "pagado");
    await guardar(n);
  };
}
function calcular() {
  if (!$("#precios", ventana)) return;
  const elegidas = marcadas("lleva"), total = suma(elegidas, (k) => leerDinero($("#p-" + k, ventana).value) || 0);
  $$("[data-precio]", ventana).forEach((d) => { d.hidden = !elegidas.includes(d.dataset.precio); });
  const s = $(".suma", ventana); s.hidden = elegidas.length < 2; s.textContent = `Total: ${pesos(total)}`;
  $("#dio", ventana).hidden = marcadas("pago")[0] !== "parte";
  const resta = centavos(total - leerDinero($("#pagado", ventana).value));
  $(".resta", ventana).textContent = resta > 0 ? `Te falta cobrar ${pesos(resta)}` : "";
}
function formGasto(viejo) {
  const r = viejo || { id: crypto.randomUUID(), tipo: "gasto", fecha: hoy() };
  mostrar(viejo ? "Editar gasto" : "Anotar gasto", `
    ${campo("nombre", "¿En qué gastaste?", r.nombre, 'maxlength="120"')}
    ${campoDinero("monto", "¿Cuánto fue?", r.total)}
    ${elegir("radio", "para", "¿Para qué fue?", PARA, [viejo ? partes(r)[0] : PARA[ver.filtro] ? ver.filtro : "general"])}
    ${final(r)}`);
  alGuardar = async () => {
    const n = comunes(r);
    if (!n.nombre) falta("Escribe en qué gastaste.", "nombre");
    n[marcadas("para")[0]] = cantidad("monto", "cuánto fue");
    await guardar(n);
  };
}
function verPapelera() {
  const lista = datos.filter((r) => r.borrado === "si");
  mostrar("Lo eliminado", `<p>Esto ya no cuenta en tu dinero.</p>${lista.length ? `<ul class="papelera">${lista.map((r) => `<li><p><strong>${esc(r.nombre)}</strong> ${r.tipo === "gasto" ? "Gasto" : "Trabajo"} de ${pesos(r.total)}</p><div class="botones"><button type="button" class="boton chico claro" data-restablecer="${r.id}">Restablecer</button><button type="button" class="enlace" data-siempre="${r.id}">Eliminar para siempre</button></div></li>`).join("")}</ul>` : `<p class="vacio">No hay nada eliminado.</p>`}<p class="error" role="alert"></p>`);
}

/* ---------- Avisos y botones ---------- */
let relojAviso, alDeshacer = null;
const ocultarAviso = () => aviso.classList.remove("visible");
function avisar(texto, deshacer) {
  alDeshacer = deshacer;
  aviso.innerHTML = `<span>${esc(texto)}</span>${deshacer ? `<button type="button" data-deshacer>Deshacer</button>` : ""}`;
  aviso.classList.add("visible"); clearTimeout(relojAviso); relojAviso = setTimeout(ocultarAviso, deshacer ? 9000 : 3500);
}
ventana.addEventListener("close", () => { if (enEspera) return; ventana.replaceChildren(); if (volverA?.isConnected) volverA.focus(); });
async function trabajar(boton, tarea, texto = "Guardando…") {
  if (boton.disabled) return;
  const antes = boton.textContent, error = $(".error", ventana);
  boton.disabled = true; boton.textContent = texto; if (error) error.textContent = "";
  $$("[aria-invalid]", ventana).forEach((c) => c.removeAttribute("aria-invalid"));
  try { await tarea(); }
  catch (e) { if (error?.isConnected) { error.textContent = e.message; error.scrollIntoView({ block: "nearest" }); } else if (!app.hidden) avisar(e.message); }
  boton.disabled = false; boton.textContent = antes;
}
ventana.addEventListener("submit", (e) => { e.preventDefault(); const b = $("[type=submit]", e.target); if (b) trabajar(b, async () => { await alGuardar(); ventana.close(); avisar("Guardado"); }); });
ventana.addEventListener("input", (e) => { $(".error", ventana).textContent = ""; e.target.removeAttribute("aria-invalid"); calcular(); });
const uno = (id) => datos.find((r) => r.id === id);
document.addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b || b.disabled) return;
  const x = b.dataset;
  if (x.nuevo) x.nuevo === "trabajo" ? formTrabajo() : formGasto();
  else if (x.editar) { const r = uno(x.editar); r.tipo === "trabajo" ? formTrabajo(r) : formGasto(r); }
  else if (x.borrar) trabajar(b, async () => { await guardar({ ...uno(x.borrar), borrado: "si" }); avisar("Se eliminó", { id: x.borrar, borrado: "" }); }, "Eliminando…");
  else if (x.restablecer) trabajar(b, async () => { await guardar({ ...uno(x.restablecer), borrado: "" }); avisar("Ya está de vuelta"); }, "Un momento…");
  else if (x.pago) trabajar(b, async () => { const { id, pagado, total } = uno(x.pago); await guardar({ ...uno(id), pagado: total }); avisar("Ya te pagó todo", { id, pagado }); });
  else if ("deshacer" in x) trabajar(b, async () => { await guardar({ ...uno(alDeshacer.id), ...alDeshacer }); avisar("Quedó como estaba"); }, "Un momento…");
  else if (x.siempre) { b.textContent = "Sí, eliminar. Ya no se recupera"; b.dataset.seguro = x.siempre; delete b.dataset.siempre; b.classList.add("peligro"); }
  else if (x.seguro) trabajar(b, async () => { await pedir({ accion: "eliminar", llave, id: x.seguro }); datos = datos.filter((r) => r.id !== x.seguro); pintar(); }, "Eliminando…");
  else if (x.filtro) { ver.filtro = x.filtro; pintar(); $(`[data-filtro="${x.filtro}"]`).focus(); }
  else if (x.todo) { ver.todo = x.todo === "si"; pintar(); $("[data-todo]").focus(); }
  else if (x.mover) { let [a, m] = ver.mes.split("-").map(Number); m += +x.mover; if (m < 1) { m = 12; a--; } if (m > 12) { m = 1; a++; } ver.mes = `${a}-${dos(m)}`; pintar(); $(`[data-mover="${x.mover}"]`).focus(); }
  else if ("cerrar" in x) ventana.close();
  else if (b.id === "ver-papelera") verPapelera();
});

if (window.top !== window.self) document.body.replaceChildren(); // no se deja meter dentro de otra página
else if (llave) cargar().then(abrir).catch((e) => { if (llave) bloquear(); if (e.codigo !== "sesion") $("#error-pin").textContent = e.message; });
else $("#pin").focus();
