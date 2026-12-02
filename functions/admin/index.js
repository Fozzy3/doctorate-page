// /admin exacto: la doc de Pages no garantiza que [[ruta]].js lo atienda. Mismo CMS.
import { onRequest as cms } from '../../cms/src/app.js';

export const onRequest = (contexto) => cms(contexto);
