/** Small but valid sample files used by the seed, the demo data and the tests. */
import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

export function pdfBuffer(title: string) {
  const text = title.replace(/[()\\]/g, '');
  const stream = `BT /F1 20 Tf 72 720 Td (Teeth Lab sample document: ${text}) Tj ET`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let body = '%PDF-1.4\n';
  const offsets = objects.map((object, i) => {
    const offset = body.length;
    body += `${i + 1} 0 obj\n${object}\nendobj\n`;
    return offset;
  });
  const xref = body.length;
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  body += offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('');
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(body, 'latin1');
}

export async function samplePdf(title: string) {
  const buffer = pdfBuffer(title);
  const tmpPath = path.join(os.tmpdir(), `teethlab-${randomUUID()}.pdf`);
  await fs.writeFile(tmpPath, buffer);
  return { tmpPath, size: buffer.length };
}

/** A crown-like binary STL (a domed, lobed surface of revolution). */
export function crownStl() {
  const rings = 24;
  const segments = 64;
  const point = (r: number, s: number): [number, number, number] => {
    const t = r / rings;
    const angle = (s / segments) * Math.PI * 2;
    const cusp = t > 0.6 ? 0.9 * Math.cos(angle * 4) * Math.sin((t - 0.6) * Math.PI * 2.5) : 0;
    const radius = t < 0.75 ? 4 + 1.1 * Math.sin(t * Math.PI) : 4.8 * Math.cos(((t - 0.75) / 0.25) * (Math.PI / 2));
    const height = t < 0.75 ? t * 9 : 6.75 + Math.sin(((t - 0.75) / 0.25) * (Math.PI / 2)) * 1.4 + cusp;
    return [radius * Math.cos(angle), radius * 0.85 * Math.sin(angle), height];
  };
  const triangles: [number, number, number][][] = [];
  for (let r = 0; r < rings; r += 1) {
    for (let s = 0; s < segments; s += 1) {
      const a = point(r, s);
      const b = point(r, s + 1);
      const c = point(r + 1, s + 1);
      const d = point(r + 1, s);
      triangles.push([a, b, c], [a, c, d]);
    }
  }
  const buffer = Buffer.alloc(84 + triangles.length * 50);
  buffer.write('Teeth Lab sample crown', 0, 'ascii');
  buffer.writeUInt32LE(triangles.length, 80);
  triangles.forEach(([a, b, c], i) => {
    const u = [b![0] - a![0], b![1] - a![1], b![2] - a![2]];
    const v = [c![0] - a![0], c![1] - a![1], c![2] - a![2]];
    const n = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!];
    const length = Math.hypot(n[0]!, n[1]!, n[2]!) || 1;
    let offset = 84 + i * 50;
    for (const value of [n[0]! / length, n[1]! / length, n[2]! / length, ...a!, ...b!, ...c!]) {
      buffer.writeFloatLE(value, offset);
      offset += 4;
    }
  });
  return buffer;
}
