// src/index.js
import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import { testConnection } from './config/database.js';
import { syncDatabase } from './models/index.js';
import { CORS_ORIGIN } from './config/config.js';

// IMPORTAR RUTAS
import authRoutes from './router/auth.routes.js';
import docenteRoutes from './router/docente.routes.js';
import cursoRoutes from './router/curso.routes.js';
import asignaturaRoutes from './router/asignatura.routes.js'
import aulaRoutes from './router/aula.routes.js';
import cargaHorariaRoutes from './router/cargaHoraria.routes.js'; 
import horarioRoutes from './router/horario.routes.js';
import adminRoutes from './router/admin.routes.js';
import historialRoutes from './router/historial.routes.js';
import periodoRoutes from './router/periodo.routes.js';
import chatbotRoutes from './router/chatbot.routes.js';
import jornadaRoutes from './router/jornada.routes.js'; 
// Cargar variables de entorno
dotenv.config();

const app = express();
const PORT = process.env.PORT || 3000;

// ============================================
// MIDDLEWARES
// ============================================
app.use(cors({ origin: CORS_ORIGIN })); 
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// ============================================
// RUTAS
// ============================================

// Ruta raíz
// Rutas
app.get('/', (req, res) => {
  res.json({
    name: 'Sistema de Gestión Académica API',
    version: '1.0.0',
    status: 'running',
    endpoints: {
      health: '/api/health',
      auth: {
        login: 'POST /api/auth/login',
        profile: 'GET /api/auth/profile',
      },
      docentes: {
        getAll: 'GET /api/docentes',
        create: 'POST /api/docentes',
      },
      cursos: {
        getAll: 'GET /api/cursos',
        create: 'POST /api/cursos',
      },
      asignaturas: {
        getAll: 'GET /api/asignaturas',
        getById: 'GET /api/asignaturas/:id',
        create: 'POST /api/asignaturas',
        update: 'PUT /api/asignaturas/:id',
        delete: 'DELETE /api/asignaturas/:id',
      },
    },
  });
});

// Ruta de health check
app.get('/api/health', (req, res) => {
  res.json({
    status: 'OK',
    message: 'Servidor funcionando correctamente',
    timestamp: new Date().toISOString(),
    database: 'MySQL'
  });
});

// RUTAS DE AUTENTICACIÓN
app.use('/api/auth', authRoutes);
app.use('/api/docentes', docenteRoutes);
app.use('/api/cursos', cursoRoutes);
app.use('/api/asignaturas', asignaturaRoutes);
app.use('/api/aulas', aulaRoutes);
app.use('/api/cargas-horarias', cargaHorariaRoutes);
app.use('/api/horarios', horarioRoutes);
app.use('/api/admins', adminRoutes);
app.use('/api/historial', historialRoutes);
app.use('/api/periodos', periodoRoutes);
app.use('/api/chatbot', chatbotRoutes);
app.use('/api/jornadas', jornadaRoutes); 
// ============================================
// MANEJO DE ERRORES GLOBAL
// ============================================
app.use((err, req, res, next) => {
  console.error('❌ Error:', err);
  res.status(err.status || 500).json({
    success: false,
    message: err.message || 'Error interno del servidor',
  });
});

// ============================================
// INICIAR SERVIDOR
// ============================================
const startServer = async () => {
  try {
    // Probar conexión a MySQL
    await testConnection();

    // Sincronizar modelos con la base de datos
    await syncDatabase(false);

    // Iniciar servidor
    app.listen(PORT, () => {
      console.log('═══════════════════════════════════════');
      console.log('🚀 Servidor iniciado correctamente');
      console.log(`📡 Puerto: ${PORT}`);
      console.log(`🌐 http://localhost:${PORT}`);
      console.log(`🔍 Health: http://localhost:${PORT}/api/health`);
      console.log(`🔐 Login: POST http://localhost:${PORT}/api/auth/login`);
      console.log('═══════════════════════════════════════');
    });
  } catch (error) {
    console.error('❌ Error al iniciar el servidor:', error);
    process.exit(1);
  }
};

startServer();