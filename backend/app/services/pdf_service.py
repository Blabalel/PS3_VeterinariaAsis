"""Servicio de generación de PDFs para historiales clínicos."""

from pathlib import Path

from fpdf import FPDF
from fpdf.enums import MethodReturnValue, XPos, YPos
from fpdf.fonts import FontFace

from app.schemas.validaciones import ZONA_CLINICA

_FUENTES = Path(__file__).resolve().parent.parent / "assets" / "fonts"
_PRIORIDADES = {
    "critica": "Crítica",
    "crítica": "Crítica",
    "moderada": "Moderada",
    "leve": "Leve",
}
_COLUMNAS = (10, 24, 25, 46, 73)
_ALTO_LINEA = 4.5
_RELLENO = 2
_LINEAS_POR_FILA = 36


class HistorialPDF(FPDF):
    """Personaliza la página del informe clínico que genera FPDF."""

    def footer(self):
        """Numera cada página al pie del informe."""
        self.set_y(-14)
        self.set_font("Roboto", "", 9)
        self.cell(0, 6, text=f"Página {self.page_no()} de {{nb}}", align="R")


def _texto(valor, reemplazo: str = "Sin registrar") -> str:
    if valor is None or valor == "":
        return reemplazo
    return str(valor).replace("\r\n", "\n").replace("\r", "\n").replace("\t", " ")


def _filas_consulta(pdf, indice, historial):
    fecha = historial.fecha_consulta
    if fecha and fecha.tzinfo:
        fecha = fecha.astimezone(ZONA_CLINICA)
    fecha_texto = fecha.strftime("%d/%m/%Y\n%H:%M") if fecha else "Sin registrar"
    prioridad = _PRIORIDADES.get(
        (historial.nivel_gravedad or "").lower(), "Sin clasificar"
    )
    puntos = historial.puntaje_riesgo
    puntaje = (
        "Sin puntaje"
        if puntos is None
        else f"{puntos} {'punto' if puntos == 1 else 'puntos'}"
    )
    motivo = _texto(historial.motivo, "Sin motivo registrado")
    notas = _texto(historial.notas_veterinario, "Sin notas de revisión")

    # Una fila de fpdf2 no se puede partir entre páginas. Separa los textos largos
    # en filas de continuación y deja que la tabla repita el encabezado.
    columnas_texto = [
        pdf.multi_cell(
            pdf.epw * ancho / sum(_COLUMNAS),
            _ALTO_LINEA,
            text=texto,
            padding=_RELLENO,
            dry_run=True,
            output=MethodReturnValue.LINES,
            align="L",
        )
        for ancho, texto in zip(_COLUMNAS[-2:], (motivo, notas))
    ]
    for inicio in range(0, max(map(len, columnas_texto)), _LINEAS_POR_FILA):
        yield (
            str(indice),
            fecha_texto if inicio == 0 else "Continuación",
            f"{prioridad}\n{puntaje}" if inicio == 0 else "",
            *(
                "\n".join(lineas[inicio : inicio + _LINEAS_POR_FILA])
                for lineas in columnas_texto
            ),
        )


def generar_pdf_historial(paciente, historiales) -> bytes:
    """Construye el informe de la ficha y sus consultas en formato PDF."""
    pdf = HistorialPDF()
    pdf.set_margins(16, 16, 16)
    pdf.set_auto_page_break(True, margin=18)
    pdf.add_font("Roboto", fname=_FUENTES / "Roboto-Regular.ttf")
    pdf.add_font("Roboto", style="B", fname=_FUENTES / "Roboto-Bold.ttf")
    pdf.alias_nb_pages()
    pdf.add_page()
    pdf.set_text_color(0)
    pdf.set_draw_color(0)
    pdf.set_line_width(0.2)

    pdf.set_font("Roboto", "B", 10)
    pdf.cell(
        0,
        6,
        text="VETERINARIA SAN FRANCISCO DE ASÍS",
        new_x=XPos.LMARGIN,
        new_y=YPos.NEXT,
    )
    pdf.set_font("Roboto", "B", 18)
    pdf.cell(0, 10, text="Historial clínico", new_x=XPos.LMARGIN, new_y=YPos.NEXT)
    pdf.ln(3)

    _escribir_ficha_paciente(pdf, paciente)
    pdf.ln(6)
    _escribir_tabla_consultas(pdf, historiales)
    return bytes(pdf.output())


def _escribir_ficha_paciente(pdf, paciente):
    pdf.set_font("Roboto", "", 10)
    with pdf.table(
        col_widths=(28, 150),
        text_align="LEFT",
        line_height=5,
        padding=_RELLENO,
        first_row_as_headings=False,
    ) as tabla:
        for etiqueta, dato in (
            ("Paciente", _texto(paciente.nombre)),
            ("Especie", _texto(paciente.especie)),
            ("Raza", _texto(paciente.raza)),
            ("Sexo", _texto(paciente.sexo)),
        ):
            fila = tabla.row()
            fila.cell(etiqueta, style=FontFace(emphasis="B"))
            fila.cell(dato)


def _escribir_tabla_consultas(pdf, historiales):
    pdf.set_font("Roboto", "B", 12)
    pdf.cell(0, 7, text="Consultas", new_x=XPos.LMARGIN, new_y=YPos.NEXT)
    pdf.set_font("Roboto", "", 9)
    with pdf.table(
        col_widths=_COLUMNAS,
        text_align=("CENTER", "LEFT", "LEFT", "LEFT", "LEFT"),
        v_align="TOP",
        line_height=_ALTO_LINEA,
        padding=_RELLENO,
    ) as tabla:
        tabla.row(
            ("#", "Fecha", "Prioridad y puntaje", "Motivo", "Notas del veterinario")
        )
        if not historiales:
            tabla.row().cell(
                "Este paciente todavía no tiene consultas registradas.",
                colspan=len(_COLUMNAS),
            )
        for indice, historial in enumerate(historiales, 1):
            for fila in _filas_consulta(pdf, indice, historial):
                tabla.row(fila)
