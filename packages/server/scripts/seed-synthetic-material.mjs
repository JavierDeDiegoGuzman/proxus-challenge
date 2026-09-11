import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const requestedName =
  process.argv.slice(2).find((value) => value !== "--") ?? "proxus-material-sintetico.pdf";
if (!/^[A-Za-z0-9._-]+\.pdf$/i.test(requestedName))
  throw new Error("Usa un nombre simple terminado en .pdf.");
const output = resolve(process.env.PROXUS_SEED_DIRECTORY ?? ".data/materials/pdfs", requestedName);
const lines = [
  "BT /F1 18 Tf 72 740 Td (Material sintético para comprobar Proxus) Tj ET",
  "BT /F1 12 Tf 72 700 Td (La repetición espaciada programa repasos según respuestas previas.) Tj ET",
  "BT /F1 12 Tf 72 676 Td (Una respuesta correcta independiente produce Good; un error produce Again.) Tj ET",
  "BT /F1 12 Tf 72 652 Td (La práctica adicional correcta conserva la fecha programada.) Tj ET",
];
const stream = lines.join("\n");
const objects = [
  "<< /Type /Catalog /Pages 2 0 R >>",
  "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
  "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
  "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  `<< /Length ${Buffer.byteLength(stream, "ascii")} >>\nstream\n${stream}\nendstream`,
];

let pdf = "%PDF-1.4\n";
const offsets = [0];
for (const [index, object] of objects.entries()) {
  offsets.push(Buffer.byteLength(pdf, "ascii"));
  pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
}
const xrefOffset = Buffer.byteLength(pdf, "ascii");
pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
for (const offset of offsets.slice(1)) pdf += `${String(offset).padStart(10, "0")} 00000 n \n`;
pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;

await mkdir(resolve(process.cwd(), ".data/materials/pdfs"), { recursive: true });
await writeFile(output, pdf, "ascii");
console.log(`PDF sintético creado en ${output}`);
