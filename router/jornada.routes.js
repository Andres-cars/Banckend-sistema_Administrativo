// router/jornada.routes.js
// ornadas por sección — solo el administrador
import { Router } from 'express';
import { getAll, getBySeccion, updateBloques } from '../controller/jornada.controller.js';
import { verifyToken } from '../middlewares/auth.middleware.js';
import { isAdmin } from '../middlewares/role.middleware.js';

const router = Router();

router.use(verifyToken, isAdmin);

router.get('/', getAll);
router.get('/:seccion', getBySeccion);
router.put('/:seccion/bloques', updateBloques);

export default router;