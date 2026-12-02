"""Genera 3 versiones de la propuesta del servidor IA: sin precios, +10 % y +20 %.
Cada reemplazo afirma cuántas veces aparece, así que si el HTML cambia, falla."""
import re
import sys
from decimal import Decimal as D, ROUND_HALF_UP
from pathlib import Path

DIR = Path.home() / "Documents/repos/doctorado-pagina/docs/servidor-ia"
SRC = (DIR / "analisis-servidor-ia.html").read_text()


def rep(html, old, new, n=1):
    c = html.count(old)
    assert c == n, f"esperaba {n}, hay {c}: {old[:70]!r}"
    return html.replace(old, new)


def fmt(x, dec=1):
    q = D(1).scaleb(-dec)
    s = f"{D(x).quantize(q, ROUND_HALF_UP):,}"  # 1,234.5
    s = s.replace(",", "X").replace(".", ",").replace("X", ".")
    return s.replace("-", "−")


def rango(a, b, dec=1):
    return fmt(a, dec) if fmt(a, dec) == fmt(b, dec) else f"{fmt(a, dec)} – {fmt(b, dec)}"


# Fuentes de precio sin montos (los enlaces muestran el precio real de cada tienda)
FUENTES = {
    1: 'RTX PRO 6000 Max-Q 96 GB: <a href="https://tauretcomputadores.com/product/tarjeta-grafica-profesional-pny-nvidia-rtx-pro-6000-blackwell-max-q-workstation-edition-96gb-gddr7-ventilador-unico">Tauret Computadores</a>.',
    2: 'RTX 5090 32 GB: <a href="https://enjoyvideogames.com.co/product/tarjeta-de-video-msi-gaming-geforce-rtx-5090-32gb-oc/">Enjoy Videogames</a>; <a href="https://tauretcomputadores.com/product/tarjeta-de-video-asus-tuf-gaming-geforce-rtx-5090-gddr7-32gb">Tauret Computadores</a>.',
    3: 'RAM DDR5 RDIMM ECC de 64 GB: <a href="https://systorecolombia.com/111-memorias-ddr5">Systore Colombia</a>.',
    4: 'Placa ASUS Pro WS TRX50-SAGE WiFi: <a href="https://tauretcomputadores.com/product/board-asus-prime-pro-ws-trx50-sage-wifi-socket-str5">Tauret Computadores</a>.',
    5: 'Fuente Seasonic PRIME PX-2200: <a href="https://www.dottechnology.co/producto/fuente-de-poder-seasonic-prime-px-atx-3-1-2200w-80-plus-platinum-220v/">Dot Technology</a>.',
    6: 'Chasis rack 4U EATX: <a href="https://listado.mercadolibre.com.co/chasis-rack-servidor">Mercado Libre</a>. Disipador Arctic Freezer 4U-M: <a href="https://cometware.com/tienda/arctic-freezer-4u-m/">Cometware</a>.',
    7: 'UPS Powest 3 kVA rack 220 V: <a href="https://www.apcomputadores.com/producto/ups-online-powest-3kva-rack/">AP Computadores</a>. PDU Tripp Lite con 4 tomas C19: <a href="https://listado.mercadolibre.com.co/pdu-rack">Mercado Libre</a>.',
    8: '* ASUS ESC4000A-E12-26WGP con 2 fuentes de 2.600 W: <a href="https://mitxpc.com/products/esc4000a-e12-26wgp">MITXPC</a>.',
    9: '* AMD EPYC 9135: <a href="https://www.pcnation.com/amd-100-000001150-nt9957">PCNation</a>; <a href="https://www.cdw.com/product/amd-epyc-9135-server-cpu/9098366">CDW</a>.',
    10: '* AMD Ryzen Threadripper 9960X: <a href="https://www.microcenter.com/product/698409/amd-ryzen-threadripper-9960x-shimada-peak-42ghz-24-core-str5-boxed-processor-heatsink-not-included">Micro Center</a>; <a href="https://www.bestbuy.com/product/amd-ryzen-threadripper-9960x-24-core-48-thread-4-2-ghz-5-4-ghz-max-boost-socket-str5-pci-express-5-0-desktop-processor-black/JXKQHH5L23">Best Buy</a>.',
    11: '* SSD Kingston DC2000B 480 GB: <a href="https://www.zoro.com/kingston-480g-dc2000b-pcie-40-m2-2280-enterprise-ssd-sedc2000bm8480g/i/G321707265/">Zoro</a>; <a href="https://www.cdw.com/product/kingston-480gb-dc2000b-pcie-4.0-m.2-2280-enterprise-ssd/8012697">CDW</a>. Samsung PM9A3 3,84 TB: <a href="https://aaawave.com/products/samsung-pm9a3-3-84tb-u-2-gen4-nvme-2-5-enterprise-solid-state-drive-mzql23t8hcls-00a07">AAAwave</a>; <a href="https://www.newegg.com/samsung-pm9a3-3-84tb/p/2U3-0005-000J0">Newegg</a>.',
}


def fuentes_sin_montos(html):
    for i, txt in FUENTES.items():
        html, n = re.subn(rf'<li id="f{i}">.*?</li>', f'<li id="f{i}">{txt}</li>', html)
        assert n == 1, i
    return html


MODALIDAD_OLD = 'Unos 140 M son cerca de 80 SMMLV (SMMLV 2026: $1.750.905), así que procede contratación directa (Acuerdo 03 de 2015, art. 18; Res. 262 de 2015)'
MODALIDAD_NEW = 'La modalidad de contratación depende del valor en SMMLV (Acuerdo 03 de 2015, art. 18; Res. 262 de 2015)'


# ---------- versión con precios escalados ----------
# (componente, valor bajo, valor alto) tal como están en el original
A = [("68,0", 68.0, 68.0), ("16,4", 16.4, 16.4), ("5,9 – 6,4", 5.9, 6.4),
     ("19,5 – 23,2", 19.5, 23.2), ("13,1 – 14,6", 13.1, 14.6)]
B = [("31,6 – 40,0", 31.6, 40.0), ("5,8 – 6,6", 5.8, 6.6), ("4,0", 4.0, 4.0),
     ("1,6", 1.6, 1.6), ("3,1", 3.1, 3.1), ("26,0 – 30,9", 26.0, 30.9),
     ("13,1 – 14,6", 13.1, 14.6)]
EXTRA_A = [("6,4 – 6,7", 6.4, 6.7), ("4,2 – 4,4", 4.2, 4.4)]  # reserva, estampillas
EXTRA_B = [("4,5 – 5,3", 4.5, 5.3), ("3,0 – 3,5", 3.0, 3.5)]
PRESUPUESTO = D("154")


def esc(v, f):
    return D(str(v)) * f


def r1(x):
    return x.quantize(D("0.1"), ROUND_HALF_UP)


def totales(lineas, extra, f):
    lo = [r1(esc(a, f)) for _, a, _ in lineas]
    hi = [r1(esc(b, f)) for _, _, b in lineas]
    sub = (sum(lo), sum(hi))
    ups = r1(esc(5.0, f))
    ex = [(r1(esc(a, f)), r1(esc(b, f))) for _, a, b in extra]
    tot = (sub[0] + ups + ex[0][0] + ex[1][0], sub[1] + ups + ex[0][1] + ex[1][1])
    return lo, hi, sub, ups, ex, tot


def saldo(tot):
    lo, hi = PRESUPUESTO - tot[1], PRESUPUESTO - tot[0]
    if hi < 0:
        return f"Supera los 154 M en {rango(-hi, -lo)} M"
    if lo < 0:
        return f"Frente a 154 M: de {fmt(hi)} M de saldo a {fmt(-lo)} M por encima"
    return f"Saldo frente a 154 M: {rango(lo, hi)} M"


def tabla(html, inicio, fin, lineas, extra, sub_old, tot_old, f):
    i, j = html.index(inicio), html.index(fin)
    t = html[i:j]
    lo, hi, sub, ups, ex, tot = totales(lineas, extra, f)
    for (old, _, _), a, b in zip(lineas, lo, hi):
        t = rep(t, f'<td class="n">{old}<', f'<td class="n">{rango(a, b)}<', t.count(f'<td class="n">{old}<'))
    t = rep(t, f'<td class="n">{sub_old}</td>', f'<td class="n">{rango(*sub)}</td>')
    t = rep(t, '<td class="n">5,0<', f'<td class="n">{fmt(ups)}<')
    for (old, _, _), (a, b) in zip(extra, ex):
        t = rep(t, f'<td class="n">{old}<', f'<td class="n">{rango(a, b)}<')
    t = rep(t, f'<td class="n">{tot_old}</td>', f'<td class="n">{rango(*tot)}</td>')
    return html[:i] + t + html[j:], lo, hi, ex, tot


def escalada(f):
    f = D(str(f))
    h = SRC
    h = rep(h, '<p><b>Precios publicados por proveedores en Colombia</b> a octubre de 2026 (referencias en la sección 9). Los componentes marcados con * no se venden al público en Colombia, solo por cotización; se estiman como precio internacional × 3.238,88 (TRM<sup class="ref"><a href="#f12">12</a></sup>) × 1,15 (importación y margen) × 1,19 (IVA).</p>',
            '<p><b>Valores estimados con IVA</b> a octubre de 2026, con base en precios de mercado (referencias en la sección 9). Los componentes marcados con * no se venden al público en Colombia, solo por cotización; su valor se estima a partir de precios internacionales y la TRM<sup class="ref"><a href="#f12">12</a></sup>.</p>')
    h, loA, hiA, exA, totA = tabla(h, '<h2><span>2</span>', '<h2><span>3</span>', A, EXTRA_A, "122,9 – 128,6", "138,4 – 144,6", f)
    h, loB, hiB, exB, totB = tabla(h, '<h2><span>3</span>', '<h2><span>4</span>', B, EXTRA_B, "85,1 – 100,8", "97,5 – 114,6", f)
    # tarjetas
    h = rep(h, '<p class="total">138,4 – 144,6 M</p>', f'<p class="total">{rango(*totA)} M</p>')
    h = rep(h, '<p class="nota">Saldo frente a 154 M: 9,4 – 15,6 M</p>', f'<p class="nota">{saldo(totA)}</p>')
    h = rep(h, '<p class="total">97,5 – 114,6 M</p>', f'<p class="total">{rango(*totB)} M</p>')
    h = rep(h, '<p class="nota">Saldo frente a 154 M: 39,4 – 56,5 M</p>', f'<p class="nota">{saldo(totB)}</p>')
    # costo por GB de memoria de GPU = precio de la(s) GPU / GB
    h = rep(h, '<td>0,71 M</td><td>0,49 – 0,62 M</td>',
            f'<td>{fmt(loA[0] / 96, 2)} M</td><td>{rango(loB[0] / 64, hiB[0] / 64, 2)} M</td>')
    # sección 5
    est = (min(exA[1][0], exB[1][0]), max(exA[1][1], exB[1][1]))
    res = (min(exA[0][0], exB[0][0]), max(exA[0][1], exB[0][1]))
    h = rep(h, 'El proveedor las suma al precio: 3,0 – 4,4 M', f'El proveedor las suma al precio: {rango(*est)} M')
    h = rep(h, 'Reserva del 5 % (supuesto): 4,5 – 6,7 M', f'Reserva del 5 % (supuesto): {rango(*res)} M')
    h = rep(h, MODALIDAD_OLD, MODALIDAD_NEW)
    return fuentes_sin_montos(h), totA, totB


# ---------- versión sin precios ----------
def sin_precios():
    h = SRC
    h = rep(h, '<p class="kicker">Propuesta técnica y económica</p>', '<p class="kicker">Propuesta técnica</p>')
    h = rep(h, '    <div><b>Presupuesto</b> $154.000.000 con IVA</div>\n', '')
    h = re.sub(r'  <div class="recuadro">\n    <p><b>Precios publicados.*?</div>\n',
               '  <div class="recuadro">\n    <p>Los componentes marcados con * no se venden al público en Colombia; se consiguen solo por cotización.</p>\n  </div>\n',
               h, count=1, flags=re.S)
    for t in ("138,4 – 144,6", "97,5 – 114,6"):
        h = rep(h, f'    <p class="total">{t} M</p>\n', '')
    h = re.sub(r'    <p class="nota">Saldo frente a 154 M:.*?</p>\n', '', h)
    assert "Saldo" not in h
    # tablas 2 y 3: quitar la columna de precio (la referencia pasa a la especificación) y las filas de costo
    i, j = h.index('<h2><span>2</span>'), h.index('<h2><span>4</span>')
    t = h[i:j]
    t = t.replace('<th class="n">M con IVA</th>', '')
    t = re.sub(r'\s*<tr class="(sub|total)">.*?</tr>', '', t)
    t = re.sub(r'\s*<tr><td>(Reserva|Estampillas)</td>.*?</tr>', '', t)
    t, n = re.subn(r'</td><td class="n">[^<]*(<sup.*?</sup>)?</td></tr>', r'\1</td></tr>', t)
    assert n == 14 and "M con IVA" not in t and 'class="n"' not in t, n
    h = h[:i] + t + h[j:]
    h = rep(h, '    <tr><td>Costo por GB de memoria de GPU</td><td>0,71 M</td><td>0,49 – 0,62 M</td></tr>\n', '')
    # sección 5
    h = rep(h, 'El proveedor las suma al precio: 3,0 – 4,4 M', 'El proveedor las suma al precio')
    h = rep(h, 'Reserva del 5 % (supuesto): 4,5 – 6,7 M', 'El proveedor lo incluye en su precio')
    # sección 6: sin costo de energía
    h = rep(h, '~7.000 kWh ≈ 6,1 M<sup class="ref"><a href="#f14">14</a></sup>', '~7.000 kWh')
    h = rep(h, '~14.450 kWh ≈ 12,7 M<sup class="ref"><a href="#f14">14</a></sup>', '~14.450 kWh')
    h = re.sub(r'<p class="pie">Tarifa de Enel.*?</p>\n', '', h, count=1)
    # sección 8
    h = rep(h, ', así que los totales de las secciones 2 y 3 no cambian.', '.')
    h = rep(h, 'AI Enterprise es opcional: 1.125 USD por GPU al año con precio educativo', 'AI Enterprise es opcional y se paga por GPU al año')
    h = rep(h, 'Windows Server (desde 1.176 USD por 16 núcleos, más licencias por usuario)', 'Windows Server (se licencia por núcleos y por usuario)')
    h = rep(h, MODALIDAD_OLD, MODALIDAD_NEW)
    h = rep(h, '<td class="n">$0', '<td class="n">Sin costo', 8)
    h = fuentes_sin_montos(h)
    # quitar fuentes que ya no se citan (TRM y tarifa) y renumerar
    h = re.sub(r'\s*<li id="f(12|14)">.*?</li>', '', h)
    assert '#f12"' not in h and '#f14"' not in h
    viejos = [int(x) for x in re.findall(r'<li id="f(\d+)"', h)]
    nuevo = {v: k for k, v in enumerate(viejos, 1)}
    h = re.sub(r'id="f(\d+)"', lambda m: f'id="f{nuevo[int(m[1])]}"', h)
    h = re.sub(r'href="#f(\d+)">\d+<', lambda m: f'href="#f{nuevo[int(m[1])]}">{nuevo[int(m[1])]}<', h)
    assert not re.search(r'\$\s?\d|\d USD|\d M\b', h), re.findall(r'.{30}(?:\$\s?\d|\d USD|\d M\b).{10}', h)
    return h


if __name__ == "__main__":
    # check: factor 1 reproduce los totales del original (B ±0,2: el original suma precios sin redondear)
    _, tA, tB = escalada(1)
    assert abs(tA[0] - D("138.4")) <= D("0.1") and abs(tA[1] - D("144.6")) <= D("0.1"), tA
    assert abs(tB[0] - D("97.5")) <= D("0.2") and abs(tB[1] - D("114.6")) <= D("0.2"), tB
    salidas = {"analisis-servidor-ia-sin-precios.html": sin_precios()}
    for f, nombre in ((1.1, "analisis-servidor-ia-r1.html"), (1.2, "analisis-servidor-ia-r2.html"), (1.5, "analisis-servidor-ia-r3.html")):
        h, tA, tB = escalada(f)
        salidas[nombre] = h
        print(nombre, "A:", rango(*tA), "B:", rango(*tB))
    for nombre, h in salidas.items():
        (DIR / nombre).write_text(h)
    print("ok")
