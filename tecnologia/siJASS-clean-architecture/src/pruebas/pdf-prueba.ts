/** Un PDF mínimo y válido para las pruebas: una página por texto, en Helvetica (Latin-1). */
export function pdfDePrueba(paginas: readonly string[]): Buffer {
  const objetos: string[] = ['<< /Type /Catalog /Pages 2 0 R >>', '', '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'];
  const agregar = (objeto: string): number => objetos.push(objeto);
  const hijas = paginas.map((texto) => {
    const escapado = texto.replace(/[\\()]/g, (c) => `\\${c}`);
    // Líneas cortas para que el texto quede dentro de la página.
    const lineas = escapado.match(/.{1,80}(?:\s|$)|\S+/g) ?? [];
    const contenido = lineas.length === 0 ? '' : `BT /F1 10 Tf 14 TL 40 760 Td ${lineas.map((l) => `(${l.trimEnd()}) Tj T*`).join(' ')} ET`;
    const flujo = agregar(`<< /Length ${Buffer.byteLength(contenido, 'latin1')} >>\nstream\n${contenido}\nendstream`);
    return agregar(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${flujo} 0 R >>`);
  });
  objetos[1] = `<< /Type /Pages /Kids [${hijas.map((n) => `${n} 0 R`).join(' ')}] /Count ${hijas.length} >>`;

  let pdf = '%PDF-1.4\n';
  const posiciones = objetos.map((objeto, i) => {
    const posicion = Buffer.byteLength(pdf, 'latin1');
    pdf += `${i + 1} 0 obj\n${objeto}\nendobj\n`;
    return posicion;
  });
  const tabla = Buffer.byteLength(pdf, 'latin1');
  pdf += `xref\n0 ${objetos.length + 1}\n0000000000 65535 f \n${posiciones.map((p) => `${String(p).padStart(10, '0')} 00000 n \n`).join('')}`;
  pdf += `trailer\n<< /Size ${objetos.length + 1} /Root 1 0 R >>\nstartxref\n${tabla}\n%%EOF`;
  return Buffer.from(pdf, 'latin1');
}
