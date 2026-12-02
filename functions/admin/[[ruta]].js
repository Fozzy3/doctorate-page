// CMS del sitio en /admin/* (código y pruebas en cms/; ver cms/README.md).
import { onRequest as cms } from '../../cms/src/app.js';

export const onRequest = (contexto) => cms(contexto);
