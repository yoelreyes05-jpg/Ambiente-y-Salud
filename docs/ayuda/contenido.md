@@seccion general
## 1. Cómo está organizado el sistema {#sistema}

El sistema tiene tres partes que comparten los mismos datos: lo que el técnico registra en su teléfono aparece al momento en el panel y en el portal del hotel.

| Parte | Quién la usa | Para qué | Dónde se abre |
| --- | --- | --- | --- |
| Panel administrativo | Administración, operaciones y comercial de ASA | Configurar plantas, áreas y puntos; programar el cronograma; dar seguimiento a solicitudes; ver el recuento; crear usuarios y cuentas de hotel | **asa.solidpest.online/admin**, en la computadora |
| App del técnico | Técnicos de ASA | Escanear el QR de cada punto, registrar el servicio, las plagas y las fotos, y pedir la firma | **asa.solidpest.online/tecnico**, en el teléfono (se instala como app) |
| Portal del hotel | Calidad, ama de llaves y gerencia de cada hotel | Ver lo que se hizo hoy y lo que falta, enviar habitaciones al técnico, ver el historial, el recuento y el cronograma | **asa.solidpest.online/hotel** |

**Para entrar** a cualquiera de las tres partes se usa un correo y una contraseña. Las cuentas del personal de ASA se crean en *Usuarios*; las de los hoteles, en *Accesos del hotel* (sección 2.8).

**Los colores significan lo mismo en todas las pantallas:** verde = hecho, rojo = por hacer, amarillo = no se pudo hacer (sigue pendiente), azul = elegido o enviado.

@@seccion panel
## 2. Panel administrativo {#panel}

El panel es donde se configura todo lo que luego usan el técnico y el hotel. El menú de la izquierda está dividido en Operación, Catálogos y Administración; cada persona ve solo los módulos que su rol permite. El botón **❓ Ayuda** de arriba abre esta guía en la parte del módulo donde estás.

### 2.1 Entrar al panel {#entrar-panel}

1. Abre **asa.solidpest.online/admin** en la computadora.
2. Escribe tu correo y tu contraseña.
3. Toca **Entrar**. Si fallas la clave 5 veces, el correo se bloquea 15 minutos.

![Pantalla de entrada del panel](p01.jpg)
*Entrada al panel administrativo.*

### 2.2 Plantas (hoteles) {#plantas}

Cada hotel es una planta. Desde aquí se crean, se buscan y se abren.

1. En el menú toca **Plantas**.
2. Busca el hotel por nombre o por cliente.
3. Toca la tarjeta del hotel para abrirlo.
4. Para una nueva, toca **+ Nueva planta** y llena nombre, cliente, tipo y dirección.

Los botones de arriba descargan en Excel **todos los puntos** o **todas las áreas** de todos los hoteles, y crean puntos desde un Excel de coordenadas GPS.

![Lista de plantas](p02.jpg)
*Plantas: buscador, botones de Excel y tarjetas de cada hotel.*

### 2.3 Dentro de una planta {#dentro-planta}

Al abrir un hotel ves sus pestañas:

- **Servicios de hoy:** lo que los técnicos registraron en el día, agrupado por tipo. Toca cualquier tarjeta para ver las preguntas, plagas y fotos.
- **Pendientes por área** y **No realizados:** lo que falta y por qué no se pudo.
- **Puntos de control:** la lista de puntos con su código, tipo, área, frecuencia y estrategia.
- **Días anteriores**, **Órdenes y firmas** y **Mapa**.
- **Áreas:** las zonas del hotel (cocina, buffet, villas…).

El botón **Generar reporte** arma el PDF del servicio.

![Servicios de hoy de una planta](p03.jpg)
*Pestaña Servicios de hoy: resumen del día y tarjetas por tipo de servicio.*

### 2.4 Áreas y puntos de control {#areas-puntos}

**Áreas.** En la pestaña **Áreas**:

1. Toca **+ Área** para crear una, o toca un área para cambiarle el nombre o eliminarla. El cambio llega solo a todos sus puntos.
2. Usa **Fusionar duplicadas** si la misma área quedó escrita dos veces.
3. Usa **Mover puntos** si unos puntos quedaron en el área equivocada.

![Áreas de una planta](p05.jpg)
*Pestaña Áreas: + Área, Fusionar duplicadas y Mover puntos.*

**Puntos.** En la pestaña **Puntos de control**:

1. Filtra por tipo y por área.
2. Toca **+ Punto** para uno, o **Crear en masa** / **Importar Excel** para muchos.
3. Marca varios puntos para cambiarles la **frecuencia** o la **estrategia** de una vez.
4. **Imprimir QR** y **Etiquetas QR** sacan las etiquetas para pegar en la pared. **QR impreso** asigna etiquetas que ya estaban impresas.
5. **Dar de baja** quita puntos sin borrar su historial.

La columna **Preguntas** debe tener un número: un punto sin preguntas no le muestra nada que verificar al técnico.

![Puntos de control de una planta](p04.jpg)
*Pestaña Puntos de control: filtros, creación, etiquetas QR y cambios en masa.*

### 2.5 Cronograma {#cronograma}

El cronograma es la programación de servicios de cada semana.

1. En el menú toca **Cronograma**.
2. Cambia de semana con las flechas ◀ ▶ y filtra por planta.
3. Elige la vista: semanal, por planta o lista.
4. Toca **+ Servicio** para agregar uno, o toca un servicio para editarlo.
5. Para no escribir todo cada semana: **Copiar semana anterior**, **Copiar semana a las siguientes** o **Subir Excel**.
6. **Servicios repetidos…** junta los servicios escritos de forma distinta para que el calendario del hotel quede limpio.

Lo que se programa aquí es lo que el hotel ve en su pestaña Cronograma.

![Cronograma semanal](p06.jpg)
*Cronograma: la semana con los servicios de cada planta, en su color.*

### 2.6 Solicitudes de los hoteles {#solicitudes}

Aquí llega todo lo que piden los hoteles desde su portal: habitaciones, plagas y servicios.

1. Toca **Solicitudes**. El globo rojo del menú indica cuántas hay sin abrir.
2. Filtra por planta y por estado (abiertas, todas…).
3. Toca una solicitud para ver el detalle, asignarla a un técnico y escribir mensajes al hotel.
4. La columna **Avance** muestra cuántas habitaciones ya hizo el técnico.

![Solicitudes de los hoteles](p07.jpg)
*Solicitudes: las nuevas salen marcadas como NUEVA; el avance muestra lo hecho.*

### 2.7 Recuento de todos los hoteles {#recuento}

El recuento dice, por hotel y por tipo de punto, cuántos puntos se trabajaron en un período.

1. Toca **Recuento** y elige las fechas o un período.
2. Cada casilla dice *realizados / puntos* y el porcentaje de cumplimiento.
3. Toca un hotel para ver su detalle, ordénalos por menor cumplimiento o búscalos por nombre.
4. **Imprimir** saca la tabla en una hoja horizontal.

![Recuento de todos los hoteles](p08.jpg)
*Recuento: realizados / puntos por hotel y por tipo, con el cumplimiento.*

### 2.8 Cuentas de acceso para los hoteles {#accesos-hotel}

Cada hotel entra a su portal con una cuenta que crea ASA.

1. En el menú toca **Accesos del hotel**.
2. Toca **+ Nueva cuenta**.
3. Escribe el nombre de la persona, el correo y una contraseña de al menos 8 caracteres. El correo puede llevar tilde: el sistema la quita sola.
4. Marca las plantas que esa cuenta puede ver.
5. Toca **Guardar** y entrégale la clave por un canal seguro, junto con la dirección **asa.solidpest.online/hotel**.

En la lista puedes ver el último acceso de cada cuenta, desactivarla o cambiarle las plantas.

![Accesos del hotel](p09.jpg)
*Accesos del hotel: cada cuenta con sus plantas y su último acceso.*

![Nueva cuenta de hotel](p10.jpg)
*Nueva cuenta de hotel: nombre, correo, contraseña y plantas que puede ver.*

### 2.9 Usuarios de ASA {#usuarios}

Solo el administrador entra a **Usuarios**.

1. Toca **+ Nuevo usuario**.
2. Escribe nombre, correo, contraseña y rol: administrador, operaciones, comercial o técnico.
3. Para un técnico, vincúlalo a su ficha de empleado.
4. Desde la lista puedes editar, cambiar la contraseña, dar de baja o eliminar.

Los permisos de cada rol se ajustan en **Configuración**.

![Usuarios del sistema](p11.jpg)
*Usuarios: personal de ASA con su rol y estado.*

@@seccion tecnico
## 3. App del técnico {#tecnico}

El técnico trabaja todo el día desde el teléfono: escanea cada punto, deja la evidencia y al final pide la firma. La ubicación debe estar activa durante su horario.

### 3.1 Entrar e instalar {#entrar-tecnico}

1. Abre **asa.solidpest.online/tecnico** en el teléfono.
2. Escribe tu correo y tu contraseña y toca **Entrar**.
3. En el menú del navegador toca **Agregar a pantalla de inicio** para tenerla como una app.
4. Elige el hotel donde vas a trabajar.

### 3.2 La pantalla de inicio {#inicio-tecnico}

Arriba ves el hotel, la fecha y tu nombre. En verde, los puntos que realizaste hoy; a la derecha, los que te tocan. La barra muestra el avance de tu ruta.

Desde los botones principales trabajas todo el día: **Escanear punto**, **Buscar por nombre o habitación**, **Cotejo de fumigación** y **Firma de recibido**.

![Inicio de la app del técnico](t01.jpg)
*Inicio: avance del día y botones principales.*

### 3.3 Tu lista del día {#lista-tecnico}

Más abajo está tu lista, separada en **Por hacer** y **Hechos**. Cada punto muestra su código, su área y su tipo; tócalo para abrirlo.

Usa los filtros para ver un solo tipo (por ejemplo Habitación o Registros). Con **Quitar filtro** vuelves a ver todo.

![Lista del día y filtro por tipo](t03.jpg)
*Lista del día (izquierda) y filtro por tipo de punto (derecha).*

### 3.4 Registrar un punto {#registrar}

1. Toca **Escanear punto** y apunta la cámara al código QR. Si no se lee, tómale una foto o búscalo por nombre.
2. Se abre la ficha: código, habitación, villa, piso y la última vez que se trabajó.
3. Marca el estado del punto (por ejemplo *Todo bien* o *Con actividad*).
4. Si hay plagas, marca el nivel de actividad y cuéntalas con los botones + y −.
5. Llena el checklist: si se realizó el tratamiento, el tipo, las áreas y el producto. Lo que tiene asterisco (\*) es obligatorio.
6. Toma las fotos de evidencia o elígelas de la galería, escribe una observación si hace falta y toca **Guardar inspección**.

![Escanear, ficha del punto y plagas](t06.jpg)
*Pasos 1 a 4: escanear el QR, la ficha con el estado del punto y el conteo de plagas.*

![Checklist y fotos](t07.jpg)
*Pasos 5 y 6: el checklist, las fotos y Guardar inspección.*

Lo que se marca en plagas es lo que sale en el reporte de plagas del hotel.

### 3.5 Cuando no se pudo hacer {#no-se-pudo}

1. Marca **No pude entrar** (o Dañado, No está, Lo reemplacé).
2. Escoge el motivo, por ejemplo *El huésped estaba dentro*.
3. Escribe con quién hablaste y toca **Guardar inspección**.

El punto queda pendiente, en amarillo, y el hotel ve el motivo en su portal.

![No se pudo hacer](t10.jpg)
*No pude entrar: el motivo y con quién se habló.*

### 3.6 Buscar un punto y cotejo de fumigación {#buscar-cotejo}

- **Buscar:** si un QR está dañado, toca *Buscar por nombre o habitación*, escribe el número o el área y toca el punto.
- **Cotejo de fumigación:** marca de una sola vez los offices, carritos y registros trabajados, con el producto aplicado, sin escanearlos uno por uno.

![Buscar y cotejo de fumigación](t12.jpg)
*Buscar por nombre o habitación (izquierda) y cotejo de fumigación (derecha).*

### 3.7 Sin señal {#sin-senal}

Lo que guardes sin señal se queda en el teléfono, en **Por enviar**, y se envía solo cuando vuelve la conexión. No borres la app ni cierres la sesión mientras haya algo por enviar.

![Por enviar sin señal](t13.jpg)
*Por enviar: lo guardado sin señal espera la conexión.*

### 3.8 Firma de recibido {#firma}

1. Al terminar, entra en **Firma de recibido**.
2. Escoge si firman todo lo pendiente o solo una parte (por ejemplo, el ama de llaves sus villas y el chef sus cocinas).
3. Escribe el nombre y el cargo de quien recibe.
4. Que firme con el dedo en el recuadro y toca **Firmar**.

La orden queda finalizada y el hotel la ve en su portal.

![Firma de recibido](t14.jpg)
*Firma de recibido: qué se firma (izquierda) y el recuadro para firmar (derecha).*

### 3.9 El menú {#menu-tecnico}

En el menú de los tres puntos (⋮) están los mensajes con la oficina, el mapa del hotel, el cronograma de la semana, chinche y código rosa, el chequeo del vehículo, cambiar de hotel y esta **Ayuda**.

![Menú de la app](t16.jpg)
*El menú de los tres puntos.*

@@seccion hotel
## 4. Portal del hotel {#hotel}

El portal es lo que ve el personal de cada hotel. Funciona en la computadora y en el teléfono, y muestra solo las plantas que ASA le asignó a esa cuenta. El ama de llaves puede tener menos pestañas que calidad.

### 4.1 Entrar {#entrar-hotel}

1. Abre **asa.solidpest.online/hotel**.
2. Escribe el correo y la contraseña del hotel y toca **Entrar**. El correo funciona con o sin tilde.
3. Si tu cuenta tiene personas autorizadas, después te pide confirmar con tu correo personal.
4. Si tienes varios hoteles, cámbialo en el selector de arriba.

![Entrada al portal del hotel](h01.jpg)
*Entrada al portal del hotel.*

### 4.2 Hoy {#hoy}

Muestra lo que se hizo en el día: servicios realizados, con actividad, individuos contados y lo que no se pudo hacer, con el nombre de los técnicos. Los servicios aparecen agrupados por tipo, con la hora y el resultado.

![Pestaña Hoy](h02.jpg)
*Hoy: resumen del día y servicios por tipo.*

### 4.3 Por hacer {#por-hacer}

Cada habitación o punto aparece en un cuadro: verde = hecho, rojo = por hacer, amarillo = no se pudo.

1. Elige el tipo (Habitación, Apertura…) y la villa o el área.
2. Usa el filtro **Todo / Solo lo que falta / Solo lo hecho**.
3. Toca **Imprimir** para sacar la lista de lo que tengas en pantalla, con fecha y nombre del hotel.

![Pestaña Por hacer](h03.jpg)
*Por hacer: cada habitación por villa y piso, con su color.*

### 4.4 Enviar habitaciones al técnico (por lotes) {#enviar-habitaciones}

1. Entra en **Solicitudes** y toca **Enviar habitaciones**.
2. Escribe los números (por ejemplo 4312, 4315, 4320-4325) o tócalos en la lista.
3. En cada villa usa los atajos: **Toda**, **Solo por hacer** o **Quitar**.
4. Elige cómo enviarlas:
    - **Por lotes:** cada villa va en su propio lote y el técnico ve el avance de cada uno.
    - **Todo en una sola solicitud.**
5. Elige la fecha de los lotes (misma fecha, un lote por día o manual), la urgencia y una nota opcional.
6. Toca **Enviar**. El técnico las recibe al momento y cada habitación se pone en verde cuando la termina.

![Enviar habitaciones: cómo enviarlas](h05.jpg)
*Enviar habitaciones: números, por lotes o en una sola solicitud, y fechas.*

![Enviar habitaciones: elegir por villa](h05b.jpg)
*Cada villa forma su lote; en azul las habitaciones elegidas.*

En la lista de **Solicitudes** ves cada lote con su avance (hechas y por hacer). Desde ahí también puedes **Reportar una plaga**.

![Lotes enviados](h06.jpg)
*Los lotes enviados, cada uno con su avance.*

### 4.5 Historial y recuento {#historial}

1. Entra en **Historial** y elige el área, el tipo de tratamiento y las fechas (o un período).
2. El **Recuento** dice, por tipo de punto, cuántos tiene el hotel, cuántos se trabajaron, cuántos no se pudo y el porcentaje de cumplimiento.
3. Toca una fila del recuento para ver solo ese tipo.
4. **Imprimir** saca el tipo elegido; también están el reporte de auditoría (PDF) y el de no realizados.

Más abajo están las plagas encontradas y cada servicio del período.

![Historial y recuento](h07.jpg)
*Historial: filtros, botones de impresión y la tabla de recuento.*

### 4.6 Cronograma {#cronograma-hotel}

Muestra lo que ASA programó para el hotel, por año, mes, semana o fechas. Cada color es un tipo de servicio; toca un día para ver su semana abajo. **Imprimir** saca el calendario del mes en una hoja.

![Cronograma del hotel](h08.jpg)
*Cronograma del mes: cada color es un tipo de servicio.*

@@seccion problemas-panel
## 5. Problemas comunes {#problemas}

| Situación | Qué hacer |
| --- | --- |
| No me deja entrar: "Credenciales inválidas" | Revisa el correo y la clave. Tras 5 intentos fallidos el correo queda bloqueado 15 minutos. Un administrador puede cambiar la contraseña desde *Usuarios* o *Accesos del hotel*. |
| Un cambio nuevo no aparece | Recarga la página con Ctrl+F5 (en el teléfono, cierra y vuelve a abrir la app). |
| El QR de un punto no se lee | En la app usa *Buscar por nombre o habitación*. Para reemplazar la etiqueta, imprime de nuevo su QR desde *Puntos de control*. |
| El técnico no tenía señal | Lo guardado queda en *Por enviar* y se envía solo al volver la conexión. No borrar la app ni cerrar sesión. |
| El técnico no ve preguntas al abrir un punto | El punto no tiene estrategia o su estrategia no tiene preguntas. Asígnale una en *Puntos de control*. |
| Un área aparece repetida | En la pestaña *Áreas* de la planta usa *Fusionar duplicadas*. |
| Un servicio sale repetido en el cronograma del hotel | En *Cronograma* usa *Servicios repetidos…* para unificar los nombres. |
| El hotel no ve una planta | En *Accesos del hotel* abre su cuenta y marca esa planta. |
| Un usuario no ve un módulo del panel | Ajusta los permisos de su rol en *Configuración*. |

@@seccion problemas-tecnico
## 4. Problemas comunes {#problemas}

| Situación | Qué hacer |
| --- | --- |
| No me deja entrar | Revisa el correo y la clave. Tras 5 intentos fallidos se bloquea 15 minutos; pide a la oficina que te cambie la contraseña. |
| El QR no se lee | Toca *No lee — tomar foto del QR* o *Buscar por nombre o habitación*. Avisa a la oficina para reponer la etiqueta. |
| No tengo señal | Sigue trabajando: lo guardado queda en *Por enviar* y se envía solo. No borres la app ni cierres la sesión. |
| Al abrir un punto no salen preguntas | Avisa a la oficina: a ese punto le falta su estrategia. |
| La app se ve vieja o no carga | Ciérrala y vuelve a abrirla con señal; se actualiza sola. |
| No aparece un hotel | Toca *Cambiar de hotel*. Si no está, la oficina debe asignártelo. |

@@seccion problemas-hotel
## 3. Problemas comunes {#problemas}

| Situación | Qué hacer |
| --- | --- |
| No me deja entrar | Revisa el correo y la clave. Tras 5 intentos fallidos se bloquea 15 minutos. Ambiente y Salud puede cambiarte la contraseña. |
| No veo uno de nuestros hoteles | Pide a Ambiente y Salud que lo agregue a tu cuenta. |
| No veo una pestaña (por ejemplo Historial) | Tu perfil no la tiene activa; Ambiente y Salud puede habilitarla. |
| Un cambio nuevo no aparece | Recarga la página con Ctrl+F5 (en el teléfono, cierra y vuelve a abrir). |
| Una habitación sigue en rojo aunque se hizo | Revisa la fecha elegida y pregunta al técnico si quedó *Por enviar* por falta de señal. |
