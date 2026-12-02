# CMS del Doctorado en Ingeniería

Admin web en **https://www.ciber-ud.com/admin** para editar el sitio sin tocar
código: páginas, noticias, docentes, estudiantes y grupos, y subir documentos e
imágenes. Todo corre en Cloudflare, sin servidor propio.

```
editor ─▶ Cloudflare Access ─▶ Pages Function /admin ─▶ API de GitHub ─▶ commit ─▶ build de Pages
          (PIN al correo)      · valida el JWT de Access   (token con
                               · correo en CMS_EDITORES     Contents r/w)
                               · código TOTP propio
                               · estado en D1
```

- **Código:** `cms/src/` (un solo camino). `functions/admin/index.js` y
  `functions/admin/[[ruta]].js` solo lo conectan a `/admin` y `/admin/*`.
- **Sin contraseñas:** la identidad la da Cloudflare Access (PIN de un solo uso
  al correo). El CMS agrega un segundo factor TOTP (app autenticadora).
- **Sin servidor:** publicar es un commit por la API de GitHub. Cloudflare Pages
  ve el commit y reconstruye el sitio en unos minutos.

## Puesta en marcha (una sola vez, en el dashboard)

### 1. Zero Trust: equipo y método de ingreso

1. En [dash.cloudflare.com](https://dash.cloudflare.com) entra a **Zero Trust**.
   La primera vez pide un **nombre de equipo** (por ejemplo `doctorado-ud`). Tu
   dominio de equipo queda `https://doctorado-ud.cloudflareaccess.com`.
2. Elige el plan **Free**: hasta **50 usuarios**. Cloudflare pide registrar un
   medio de pago al activar Zero Trust aunque el plan Free no cobra (así lo
   confirman respuestas en la comunidad de Cloudflare; el dashboard lo muestra
   al activarlo).
3. En **Settings → Authentication → Login methods** verifica que esté **One-time
   PIN**. Si no aparece, agrégalo.

### 2. Aplicación de Access para /admin

1. **Access → Applications → Add an application → Self-hosted**.
2. Nombre: `CMS Doctorado`. Duración de sesión: 12 horas, por ejemplo.
3. Destinos (*public hostnames*). Agrega **las dos** rutas, porque en Access un
   comodín no cubre la ruta padre:
   - `www.ciber-ud.com` con ruta `admin`
   - `www.ciber-ud.com` con ruta `admin/*`
   - Si el dominio sin `www` (`ciber-ud.com`) también sirve el sitio en vez de
     redirigir a `www`, agrega esas mismas dos rutas para `ciber-ud.com`.
4. Política: **Allow**, *Include → Emails* → los correos de los editores.
5. Login methods: **One-time PIN**.
6. Guarda. En la aplicación (*Additional settings* / *Overview*) copia el
   **Application Audience (AUD) Tag**: es `ACCESS_AUD`.

> `*.pages.dev` y los previews no pasan por Access. El CMS valida él mismo el JWT
> en cada petición, así que ahí responde **403**. No hay forma de entrar sin Access.

### 3. Base de datos D1

1. **Workers & Pages → D1 → Create database** → nombre `doctorado-cms`.
2. En el proyecto de Pages: **Settings → Bindings → Add → D1 database**.
   Variable name `CMS_DB`, base `doctorado-cms`. Hazlo en **Production**, y en
   Preview si lo usas.
3. No hay que crear tablas: el CMS las crea solo en el primer uso.

### 4. Token de GitHub (fine-grained)

1. GitHub → **Settings → Developer settings → Personal access tokens →
   Fine-grained tokens → Generate new token**.
2. *Resource owner*: el dueño del repo. *Repository access*: **Only select
   repositories** → `doctorate-page`.
3. *Permissions → Repository permissions → **Contents: Read and write***. Nada más
   (*Metadata: Read* se agrega solo).
4. Expiración: un año y un recordatorio para renovarlo.
5. Si `main` tiene reglas que exigen pull request, el token no podrá publicar:
   agrégalo a la *bypass list* o quita esa regla.

### 5. Variables y secretos del proyecto de Pages

En **Settings → Variables and Secrets** (Production):

| Nombre | Tipo | Valor |
|---|---|---|
| `ACCESS_EQUIPO` | texto | nombre del equipo, sin `.cloudflareaccess.com` (p. ej. `doctorado-ud`) |
| `ACCESS_AUD` | texto | el AUD tag del paso 2 |
| `GITHUB_REPO` | texto | `Fozzy3/doctorate-page` |
| `GITHUB_BRANCH` | texto | `main` |
| `GITHUB_TOKEN` | **secreto** | el token del paso 4 |
| `CMS_CLAVE` | **secreto** | salida de `openssl rand -base64 32` |
| `CMS_EDITORES` | **secreto** | `{"ana@udistrital.edu.co": "Ana Ruiz", "luis@udistrital.edu.co": "Luis Pérez"}` |

`NODE_VERSION=22`, la variable que ya tiene el proyecto, se queda como está.
Guarda una copia de `CMS_CLAVE` en un lugar seguro: si se pierde o cambia, los
secretos 2FA guardados quedan ilegibles y todos los editores deben enrolarse de
nuevo (`DELETE FROM editores;`).

Si falta alguna, el CMS responde *«CMS sin configurar: faltan …»*.

### 6. Redesplegar

Los bindings y secretos se aplican en el **siguiente despliegue**: en
**Deployments** usa *Retry deployment* en el último, o haz un push.

### 7. Primer ingreso de cada editor

1. Entra a `https://www.ciber-ud.com/admin`. Access pide el correo y envía un PIN.
2. El CMS muestra una clave 2FA. Agrégala en la app autenticadora (Google
   Authenticator, Microsoft Authenticator, Aegis…) y confirma con el código de 6
   dígitos. La clave **no se vuelve a mostrar**.
3. Desde ahí, cada ingreso pide el PIN de Access más el código de la app.

Cada editor debe enrolarse **apenas se le da acceso**: el primero que pase Access
con ese correo es quien enrola el 2FA.

## Operación

| Tarea | Cómo |
|---|---|
| Agregar editor | Agrega su correo a la política de Access **y** a `CMS_EDITORES`; redespliega. |
| Quitar editor | Quítalo de `CMS_EDITORES` (y de Access); redespliega. Pierde el acceso en su siguiente clic. |
| Reiniciar su 2FA (celular perdido) | En D1 → *Console*: `DELETE FROM editores WHERE correo = 'persona@udistrital.edu.co';` |
| Desbloquear (5 códigos malos = 15 min) | `UPDATE editores SET bloqueado_hasta = 0, fallos = 0 WHERE correo = '…';` |
| Ver la auditoría | `SELECT fecha, correo, ip, accion, archivo FROM auditoria ORDER BY id DESC LIMIT 100;` |

Cada publicación dispara un build de Pages (el plan Free permite 500 al mes).

## Tope de subida: 3 MB

Lo fija la **CPU**, no la memoria. El plan Free de Workers da **10 ms de CPU**
por petición; el tiempo de red no cuenta, pero codificar el archivo en base64
para la API de GitHub sí.

| Medición (V8 en Node 22) | Costo |
|---|---|
| base64 con `btoa` por trozos | ~12 ms/MiB: ni 1 MB cabría |
| base64 con tabla de 12 bits a bytes (el que se usa) | ~2,4 ms/MiB |
| total estimado con el parseo del formulario | ~3 ms/MiB → **3 MB ≈ 9 ms** |

- 3 MB cubre el **95 %** de los 486 documentos actuales del sitio (4 MB, el 98 %).
- **25 MB no cabe ni en memoria.** El isolate tiene 128 MB y el archivo existe
  ~4,7 veces a la vez: cuerpo de la petición, archivo, base64 (×1,33) y cuerpo del
  PUT (×1,33). Eso da ~117 MB más la base del isolate.
- Con **Workers Paid** (5 USD/mes, CPU de hasta 30 s) se puede subir la constante
  `TOPE_SUBIDA` de `cms/src/app.js` hasta **20 MB**, que es el límite de memoria.
- Un PDF más pesado se comprime (por ejemplo «Reducir tamaño» al exportar) o se
  sube por git.

## Seguridad

- **Identidad:** Cloudflare Access (PIN al correo). La función valida el JWT en
  cada petición: cabecera `Cf-Access-Jwt-Assertion`, solo RS256, llave elegida
  por `kid` desde `https://<equipo>.cloudflareaccess.com/cdn-cgi/access/certs`,
  `iss` exacto, `aud` = AUD tag, `exp` y `nbf`. Los certificados se guardan en
  caché; un `kid` desconocido los recarga como mucho una vez por minuto. No hay
  ningún bypass en el código.
- **Autorización:** el correo debe estar en `CMS_EDITORES` además de en la
  política de Access.
- **Segundo factor:** TOTP (RFC 6238), ventana ±30 s. El anti-replay es atómico
  en D1: un código no sirve dos veces, ni con dos peticiones simultáneas. 5 fallos
  bloquean 15 min. Los secretos se guardan cifrados con AES-GCM, con una clave
  derivada (HKDF) de `CMS_CLAVE` y el correo como dato autenticado: el secreto de
  una fila no sirve para otro correo.
- **Sesión del CMS:** cookie `__Host-` firmada con HMAC, HttpOnly, Secure y
  SameSite=Strict, atada al correo del JWT. Expira tras 30 min sin actividad
  (se renueva en cada petición) o 12 h en total. «Salir» la borra y cierra
  también la sesión de Access.
- **Escrituras:** token CSRF firmado y verificación de `Origin` en cada POST.
  CSP `default-src 'none'`: el admin no ejecuta ningún JavaScript. También
  `frame-ancestors 'none'`, `nosniff`, `no-referrer` y HSTS.
- **Publicación:** cada formulario lleva el `sha` con el que se abrió el archivo.
  Si GitHub ya tiene otro (409/422), no se publica y el texto del editor vuelve
  en el formulario. El autor de cada commit es el editor.
- **Subidas:** lista blanca de extensiones (pdf, docx, xlsx, png, jpg, webp) y
  verificación de la **firma real** del contenido, no del MIME del navegador.
  Nombres saneados y nunca se sobrescribe sin confirmación explícita.
- **Rutas:** toda ruta se valida por segmentos (sin `..`). Los enlaces que se
  guardan solo pueden ser `/ruta` o `http(s)://`.

**Límites honestos.**
- Quien controla el correo controla el primer factor; el TOTP cubre ese riesgo.
- El primer ingreso enrola el 2FA, así que conviene enrolar apenas se da acceso.
- Los administradores de la cuenta de Cloudflare pueden cambiar la función o los
  secretos. Mantén esa cuenta con 2FA.
- Los editores son de confianza: el Markdown admite HTML.
- La lista de cada sección muestra nombres de archivo, no títulos: leer cada
  archivo pasaría de las 50 subpeticiones del plan Free.

## Qué edita y qué no (v1)

| Contenido | Formulario | Crear | Borrar |
|---|---|---|---|
| Páginas `.md` | campos + Markdown | sí | no |
| Páginas `.mdx` (con bloques) | archivo completo como texto | no | no |
| Noticias | campos + Markdown | sí | sí |
| Docentes, estudiantes, grupos | campos | sí | no |
| Documentos e imágenes | subir / reemplazar formato vivo (≤ 3 MB) | sí | no |

Queda fuera de la v1:
- `src/data/programacion.ts` (canal) y `src/data/nav.ts` (menú) son código.
- **Una página nueva no aparece sola en el menú**: queda publicada en
  `/<dirección>/` y hay que enlazarla desde otra página o agregarla a `nav.ts`.

Los campos de los formularios replican el schema de `src/content.config.ts` en
`cms/src/contenido.js` → `COLECCIONES`; si cambia el schema, hay que cambiarlos
ahí. Los campos que el CMS no conoce se conservan intactos.

## Desarrollo

```sh
cd cms && npm test   # Node 22; sin dependencias
```

Las pruebas usan solo dobles locales: JWT firmados con una llave RSA generada en
la prueba, certificados y GitHub simulados con `fetch`, y D1 sobre `node:sqlite`.
Cubren el JWT (válido, vencido, aud/iss incorrecto, kid desconocido, firma mala,
alg), TOTP con los vectores del RFC y anti-replay, AES-GCM, la cookie firmada,
conflictos 409/422, el flujo completo editar → PUT, las subidas y la ida y vuelta
byte a byte de todo el contenido real del repo.
