"""Genera ayuda.html del panel, la app del técnico y el portal del hotel a
partir de docs/ayuda/contenido.md, y copia a cada app solo las imágenes que usa.

Uso (desde la raíz del repo):  pip install markdown pillow && python3 docs/ayuda/generar.py
Las capturas viven en panel-web/ayuda/ (tiene todas). Para cambiar una, reemplaza
el .jpg ahí y vuelve a correr el script. Después sube el ?v= de los index.html y,
en la app del técnico, VERSION en sw.js."""
import re, shutil, os, html
import markdown

REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..")) + "/"
FOTOS = REPO + "panel-web/ayuda/"
texto = open(REPO + "docs/ayuda/contenido.md", encoding="utf-8").read()
secciones = {}
for bloque in texto.split("@@seccion ")[1:]:
    nombre, cuerpo = bloque.split("\n", 1)
    secciones[nombre.strip()] = cuerpo

PAGINAS = {
    "panel-web": {"titulo": "Instructivo del sistema", "sub": "Panel administrativo, app del técnico y portal del hotel",
                  "partes": ["general", "panel", "tecnico", "hotel", "problemas-panel"], "volver": "← Volver al panel", "numeros": True},
    "app-tecnico": {"titulo": "Ayuda · App del técnico", "sub": "Cómo registrar tu trabajo del día",
                    "partes": ["tecnico", "problemas-tecnico"], "volver": "← Volver a la app", "numeros": False},
    "portal-hotel": {"titulo": "Ayuda · Portal del hotel", "sub": "Cómo usar el portal de Ambiente y Salud",
                     "partes": ["hotel", "problemas-hotel"], "volver": "← Volver al portal", "numeros": False},
}

CSS = """
:root{--azul:#32539C;--azul-osc:#24407C;--azul-pastel:#EAF0F8;--verde:#609C63;--verde-osc:#4A7D4D;--verde-pastel:#EDF5EE;
--tinta:#1e293b;--suave:#64748b;--borde:#e2e8f0;--fondo:#f6f8fb;--blanco:#fff}
*{box-sizing:border-box}
html{scroll-padding-top:80px}
body{margin:0;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:var(--tinta);background:var(--fondo);line-height:1.55;font-size:16px}
.barra{position:sticky;top:0;z-index:5;display:flex;align-items:center;gap:12px;padding:10px 18px;background:var(--blanco);border-bottom:3px solid var(--azul)}
.barra img{height:38px}
.barra .t{flex:1;min-width:0}
.barra .t b{display:block;font-size:17px;color:var(--azul-osc)}
.barra .t span{font-size:13px;color:var(--suave)}
.btn{display:inline-flex;align-items:center;gap:6px;padding:8px 14px;border-radius:9px;border:1px solid var(--borde);background:var(--blanco);color:var(--tinta);font:inherit;font-size:14px;text-decoration:none;cursor:pointer;white-space:nowrap}
.btn.p{background:var(--azul);color:#fff;border-color:var(--azul)}
.cuerpo{display:grid;grid-template-columns:260px minmax(0,1fr);gap:28px;max-width:1180px;margin:0 auto;padding:24px 18px 60px}
nav.indice{position:sticky;top:80px;align-self:start;max-height:calc(100vh - 100px);overflow:auto;background:var(--blanco);border:1px solid var(--borde);border-radius:12px;padding:12px}
nav.indice b{display:block;font-size:12px;letter-spacing:.06em;text-transform:uppercase;color:var(--suave);margin:4px 6px 8px}
nav.indice a{display:block;padding:5px 8px;border-radius:7px;color:var(--tinta);text-decoration:none;font-size:14px}
nav.indice a.n2{font-weight:600;color:var(--azul-osc);margin-top:6px}
nav.indice a.n3{padding-left:18px;color:#334155}
nav.indice a:hover,nav.indice a.activo{background:var(--azul-pastel)}
main{min-width:0}
section.parte{background:var(--blanco);border:1px solid var(--borde);border-radius:14px;padding:6px 26px 22px;margin-bottom:22px}
h2{font-size:24px;color:var(--azul-osc);border-bottom:2px solid var(--verde-pastel);padding-bottom:8px;margin:22px 0 12px}
h3{font-size:19px;color:var(--verde-osc);margin:28px 0 8px}
h3:target,h2:target{background:#fff7d6;border-radius:6px}
p{margin:8px 0}
ol,ul{padding-left:24px}
li{margin:4px 0}
table{width:100%;border-collapse:collapse;margin:12px 0;font-size:15px}
th{background:var(--azul);color:#fff;text-align:left;padding:9px 10px}
td{border-bottom:1px solid var(--borde);padding:9px 10px;vertical-align:top}
tr:nth-child(even) td{background:#f8fafc}
figure{margin:14px 0 18px}
figure img{width:100%;height:auto;border:1px solid var(--borde);border-radius:10px;box-shadow:0 2px 10px rgba(15,23,42,.06);display:block}
figcaption{font-size:14px;color:var(--suave);margin-top:6px;text-align:center}
.wrap-tabla{overflow-x:auto}
@media (max-width:860px){
  .cuerpo{grid-template-columns:1fr;padding:14px 12px 40px;gap:14px}
  nav.indice{position:static;max-height:none}
  section.parte{padding:4px 14px 16px}
  .barra{flex-wrap:wrap;gap:8px 10px;padding:8px 12px}
  .barra img{height:32px}
  .barra .t{order:3;flex-basis:100%}
  .barra .t b{font-size:15px}
  .barra .t span{display:none}
  #btn-volver{margin-left:auto}
  .btn.imp{display:none}
}
@media print{
  .barra,nav.indice{display:none}
  .cuerpo{display:block;padding:0}
  section.parte{border:0;padding:0;break-inside:auto}
  figure{break-inside:avoid}
  h2{break-before:page}
  section.parte:first-child h2{break-before:auto}
  h3{break-after:avoid}
}
"""

JS = """
(function(){
  window.addEventListener('load',function(){ if(location.hash){var t=document.getElementById(location.hash.slice(1)); if(t) t.scrollIntoView();} setTimeout(function(){document.documentElement.style.scrollBehavior='smooth';},300); });
  var enlaces=[].slice.call(document.querySelectorAll('nav.indice a'));
  var titulos=enlaces.map(function(a){return document.getElementById(a.getAttribute('href').slice(1));}).filter(Boolean);
  function marcar(){
    var y=window.scrollY+100,actual=titulos[0];
    titulos.forEach(function(t){if(t.offsetTop<=y)actual=t;});
    enlaces.forEach(function(a){a.classList.toggle('activo',actual&&a.getAttribute('href')==='#'+actual.id);});
  }
  window.addEventListener('scroll',marcar,{passive:true});marcar();
  document.getElementById('btn-imprimir').addEventListener('click',function(){window.print();});
  var volver=document.getElementById('btn-volver');
  volver.addEventListener('click',function(e){ if(history.length>1 && document.referrer && document.referrer.indexOf(location.host)>=0){e.preventDefault();history.back();} });
})();
"""

from PIL import Image
def dims(f):
    w, h = Image.open(FOTOS + f).size
    return f'width="{w}" height="{h}" decoding="async"'

def render(md, numeros):
    if not numeros:
        md = re.sub(r"^(#{2,3}) \d+(?:\.\d+)? ", r"\1 ", md, flags=re.M)
    h = markdown.markdown(md, extensions=["tables", "attr_list", "sane_lists"])
    h = re.sub(r'<p><img alt="([^"]*)" src="([^"]+)" ?/?>\s*<em>(.*?)</em></p>',
               lambda m: f'<figure><img src="ayuda/{m.group(2)}" alt="{m.group(1)}" {dims(m.group(2))}><figcaption>{m.group(3)}</figcaption></figure>', h)
    h = re.sub(r'<p><img alt="([^"]*)" src="([^"]+)" ?/?></p>',
               lambda m: f'<figure><img src="ayuda/{m.group(2)}" alt="{m.group(1)}" {dims(m.group(2))}></figure>', h)
    h = h.replace("<table>", '<div class="wrap-tabla"><table>').replace("</table>", "</table></div>")
    return h

for app, cfg in PAGINAS.items():
    cuerpos, indice, imagenes = [], [], []
    for parte in cfg["partes"]:
        md = secciones[parte]
        imagenes += re.findall(r"!\[[^\]]*\]\(([^)]+)\)", md)
        h = render(md, cfg["numeros"])
        for nivel, id_, titulo in re.findall(r'<h([23]) id="([^"]+)">(.*?)</h\1>', h):
            indice.append(f'<a class="n{nivel}" href="#{id_}">{titulo}</a>')
        cuerpos.append(f'<section class="parte">{h}</section>')
    pagina = f"""<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>{html.escape(cfg['titulo'])} · Ambiente y Salud</title>
<meta name="robots" content="noindex">
<link rel="icon" href="{'assets/favicon.png' if app != 'app-tecnico' else 'icono.png'}">
<style>{CSS}</style>
</head>
<body>
<header class="barra">
  <img src="{'assets/logo-asa.png' if app != 'app-tecnico' else 'logo-asa.png'}" alt="Ambiente y Salud">
  <div class="t"><b>{html.escape(cfg['titulo'])}</b><span>{html.escape(cfg['sub'])}</span></div>
  <button class="btn imp" id="btn-imprimir" type="button">🖨 Imprimir</button>
  <a class="btn p" id="btn-volver" href="./">{cfg['volver']}</a>
</header>
<div class="cuerpo">
  <nav class="indice"><b>Contenido</b>{''.join(indice)}</nav>
  <main>{''.join(cuerpos)}</main>
</div>
<script>{JS}</script>
</body>
</html>
"""
    destino = REPO + app
    open(destino + "/ayuda.html", "w", encoding="utf-8").write(pagina)
    carpeta = destino + "/ayuda"
    os.makedirs(carpeta, exist_ok=True)
    for img in imagenes:
        if os.path.abspath(FOTOS + img) != os.path.abspath(carpeta + "/" + img):
            shutil.copy(FOTOS + img, carpeta + "/" + img)
    if app != "panel-web":
        for f in os.listdir(carpeta):
            if f.endswith(".jpg") and f not in imagenes:
                os.remove(os.path.join(carpeta, f))
    tam = sum(os.path.getsize(carpeta + "/" + i) for i in set(imagenes))
    print(app, "secciones:", len(indice), "imágenes:", len(set(imagenes)), f"{tam // 1024} KB")
