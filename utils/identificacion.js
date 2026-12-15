// utils/identificacion.js
//  identificación del docente, obligatoria y única.
// - 10 dígitos  → se valida como cédula ecuatoriana (provincia y dígito verificador).
// - Otro formato → se acepta como pasaporte: de 5 a 20 letras o números.

export const MENSAJE_CEDULA = 'La cédula no es válida: revisa sus 10 dígitos.';
export const MENSAJE_FORMATO = 'La identificación debe ser una cédula de 10 dígitos o un pasaporte de 5 a 20 letras o números.';

// Quita espacios y guiones y pasa las letras a mayúsculas
export function normalizarIdentificacion(valor) {
  return String(valor ?? '').replace(/[\s-]/g, '').toUpperCase();
}

// Algoritmo del Registro Civil: provincia 01–24 (o 30), tercer dígito menor que 6
// y dígito verificador por módulo 10 con coeficientes 2,1,2,1,2,1,2,1,2.
export function esCedulaValida(cedula) {
  if (!/^\d{10}$/.test(cedula)) return false;
  const provincia = Number(cedula.slice(0, 2));
  if (!((provincia >= 1 && provincia <= 24) || provincia === 30)) return false;
  if (Number(cedula[2]) >= 6) return false;

  let suma = 0;
  for (let i = 0; i < 9; i++) {
    let producto = Number(cedula[i]) * (i % 2 === 0 ? 2 : 1);
    if (producto > 9) producto -= 9;
    suma += producto;
  }
  const verificador = (10 - (suma % 10)) % 10;
  return verificador === Number(cedula[9]);
}

// Devuelve la identificación normalizada o lanza un error con un mensaje para el usuario
export function validarIdentificacion(valor) {
  const id = normalizarIdentificacion(valor);
  if (!id) throw new Error('La identificación es obligatoria.');

  if (/^\d{10}$/.test(id)) {
    if (!esCedulaValida(id)) throw new Error(MENSAJE_CEDULA);
    return id;
  }
  if (!/^[A-Z0-9]{5,20}$/.test(id)) throw new Error(MENSAJE_FORMATO);
  return id;
}