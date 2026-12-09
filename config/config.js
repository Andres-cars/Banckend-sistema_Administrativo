// src/config/config.js
import dotenv from 'dotenv';
dotenv.config();

export const PORT = process.env.PORT || 3000;
export const NODE_ENV = process.env.NODE_ENV || 'development';

export const DB_CONNECTION = process.env.DB_CONNECTION || 'mysql';
export const DB_HOST = process.env.DB_HOST || 'localhost';
export const DB_PORT = process.env.DB_PORT || 3306;
export const DB_DATABASE = process.env.DB_DATABASE || 'gestion_academica';
export const DB_USERNAME = process.env.DB_USERNAME || 'root';
export const DB_PASSWORD = process.env.DB_PASSWORD || '';

// ✅ A3.1 (SEG-10): sin clave de respaldo en el código; el servidor no arranca sin TOKEN_KEY
if (!process.env.TOKEN_KEY) {
  throw new Error('Falta TOKEN_KEY en el archivo .env');
}
export const TOKEN_KEY = process.env.TOKEN_KEY;
export const JWT_EXPIRES = process.env.JWT_EXPIRES || '8h';

// ✅ A3.1 (SEG-10): origen permitido para CORS (dirección del frontend)
export const CORS_ORIGIN = process.env.CORS_ORIGIN || 'http://localhost:4200';

// ✅ Chatbot híbrido (OpenAI)
export const OPENAI_API_KEY = process.env.OPENAI_API_KEY || '';
export const OPENAI_MODEL = process.env.OPENAI_MODEL || '';
export const CHATBOT_TIMEOUT_MS = Number(process.env.CHATBOT_TIMEOUT_MS || 15000);
export const OPENAI_TEMPERATURE = process.env.OPENAI_TEMPERATURE !== undefined && process.env.OPENAI_TEMPERATURE !== ''
  ? Number(process.env.OPENAI_TEMPERATURE) : null;

export const OPENAI_REASONING_EFFORT = process.env.OPENAI_REASONING_EFFORT || '';