// utils/curso.js
//  nomenclatura única de los cursos.
// El nombre se forma con grado, paralelo y sección: «8.° A EGB», «1.° B BGU», «Inicial A».
// El nivel y la sección (tipo_educacion) se deducen del grado, para que no haya combinaciones incoherentes.

export const GRADOS = ['Inicial', '1ro', '2do', '3ro', '4to', '5to', '6to', '7mo', '8vo', '9no', '10mo', '1ro BGU', '2do BGU', '3ro BGU'];
export const PARALELOS = ['A', 'B', 'C', 'D'];

const esInicial = (grado) => /inicial/i.test(String(grado));
const esBachillerato = (texto) => /bgu|bachillerato/i.test(String(texto));

// Nivel educativo según el grado
export function nivelDe(grado = '') {
  if (esInicial(grado)) return 'Educación Inicial';
  if (esBachillerato(grado)) return 'Bachillerato General Unificado';
  return 'Educación General Básica';
}

// Sección que define la jornada (bloques horarios) del curso
//  - BGU                 → BACHILLERATO (07:30–13:05, receso 10:30–10:50)
//  - 8vo, 9no, 10mo      → BASICA       (07:30–13:05, receso 10:30–10:50)
//  - Inicial, 1ro a 7mo  → ESCUELA      (07:30–12:00, receso 10:00–10:30)
export function tipoEducacionDe(nivel = '', grado = '') {
  if (esBachillerato(`${nivel} ${grado}`)) return 'BACHILLERATO';
  const numero = parseInt(String(grado).trim(), 10);
  if ([8, 9, 10].includes(numero)) return 'BASICA';
  return 'ESCUELA';
}

// Nombre único del curso. Acepta cualquier objeto con grado y paralelo (y opcionalmente nivel).
export function nombreCurso(curso) {
  if (!curso) return '';
  const grado = String(curso.grado || '').trim();
  const paralelo = String(curso.paralelo || '').trim().toUpperCase();
  if (esInicial(grado)) return `${grado.replace(/inicial/i, 'Inicial')} ${paralelo}`.trim();

  const numero = grado.match(/\d+/)?.[0];
  if (!numero) return `${grado} ${paralelo}`.trim();
  const sufijo = esBachillerato(`${curso.nivel || ''} ${grado}`) ? 'BGU' : 'EGB';
  return `${numero}.° ${paralelo} ${sufijo}`.replace(/\s+/g, ' ').trim();
}

// Valida grado y paralelo; devuelve los datos completos del curso o lanza un error
export function datosCurso({ grado, paralelo }) {
  const g = String(grado || '').trim();
  const p = String(paralelo || '').trim().toUpperCase();
  if (!GRADOS.includes(g)) throw new Error('El grado no es válido.');
  if (!PARALELOS.includes(p)) throw new Error(`El paralelo debe ser ${PARALELOS.join(', ')}.`);
  const nivel = nivelDe(g);
  return { nivel, grado: g, paralelo: p, tipo_educacion: tipoEducacionDe(nivel, g) };
}