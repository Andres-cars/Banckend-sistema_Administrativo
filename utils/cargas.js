


export const MAX_HORAS_DOCENTE = Number(process.env.MAX_HORAS_DOCENTE) || 30;


export const HORAS_MIN_CARGA = 1;
export const HORAS_MAX_CARGA = 20;


export const DIAS_CLASE = ['LUNES', 'MARTES', 'MIERCOLES', 'JUEVES', 'VIERNES'];


export function sumarHoras(cargas = []) {
  return cargas.reduce((suma, c) => suma + Number(c.horas_semanales || 0), 0);
}


export function horasEsperadasCurso(periodosClasePorDia) {
  return Number(periodosClasePorDia || 0) * DIAS_CLASE.length;
}


export function estadoHorasCurso(horas, esperadas) {
  if (horas === esperadas) return 'COMPLETO';
  return horas < esperadas ? 'FALTAN' : 'EXCEDE';
}


export function validarHorasCarga(valor) {
  const horas = Number(valor);
  if (!Number.isInteger(horas) || horas < HORAS_MIN_CARGA || horas > HORAS_MAX_CARGA) {
    throw new Error(`Las horas semanales deben ser un número entero entre ${HORAS_MIN_CARGA} y ${HORAS_MAX_CARGA}`);
  }
  return horas;
}