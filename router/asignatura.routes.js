// src/routes/asignatura.routes.js
import { Router } from 'express';
import {
  getAll,
  getById,
  create,
  update,
  deleteAsignatura,
  search,
  cambiarEstado,
  impacto,
} from '../controller/asignatura.controller.js';
import { verifyToken } from '../middlewares/auth.middleware.js';
import { isAdmin } from '../middlewares/role.middleware.js';

const router = Router();

// Todas las rutas requieren autenticación
router.use(verifyToken);

// Rutas para administradores
router.get('/', isAdmin, getAll);
router.get('/search', isAdmin, search);
router.get('/:id/impacto', isAdmin, impacto); 
router.get('/:id', isAdmin, getById);
router.post('/', isAdmin, create);
router.put('/:id', isAdmin, update);
router.patch('/:id/estado', isAdmin, cambiarEstado); 
router.delete('/:id', isAdmin, deleteAsignatura);

export default router;