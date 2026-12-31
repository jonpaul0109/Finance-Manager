# Mis Finanzas — PWA reconstruida sobre Finance.xlsx

Esta versión reemplaza por completo el diseño anterior: la base de
datos local (IndexedDB) ahora replica 1:1 la estructura de tu
`Finance.xlsx` — mismos nombres de campo, mismas categorías y
subcategorías, mismos catálogos. Sigue siendo una PWA sin servidor,
sin Termux, sin ninguna dependencia externa (funciona offline desde la
primera vez que la abrís).

## Qué se implementó (con interfaz completa)

- **Cuentas**: Efectivo, Cuenta bancaria, Tarjeta de crédito (con
  límite, corte, pago, tasa de interés — se guarda también en la tabla
  `credit_cards` dedicada del esquema).
- **Movimientos**: Ingreso, Gasto, Transferencia. Comida (categoría
  Alimentación) despliega un detalle específico: tipo de comida,
  momento (desayuno/almuerzo/cena/merienda), personas, lugar — igual
  que la tabla `food_expenses`. Etiquetas (tags) seleccionables por
  movimiento.
- **Categorías y subcategorías**: las 19 categorías y 56 subcategorías
  exactas de tu Excel (verifiqué programáticamente que coinciden 100%).
- **Tarjetas — Corriente vs Diferido**: se mantiene de la versión
  anterior, con el ciclo real de facturación (corte → pago) y el
  detalle individual de cada compra diferida.
- **Deudas**: cronograma de cuotas real (`debt_installments`),
  generado automáticamente al crear la deuda. Si ponés una tasa de
  interés, usa el sistema de amortización francés (cuota fija,
  capital+interés calculados mes a mes) — si la tasa es 0, reparte el
  capital en partes iguales. Cada pago se aplica a la cuota más
  antigua pendiente primero.
- **Impuestos**: entidad propia con tipo, año fiscal, período, fecha
  límite y estado (pendiente/pagado/vencido).
- **Presupuestos**: uno por mes (año+mes), con un límite por categoría
  (`budget_categories`) — alerta en Inicio si te acercás o superás.
- **Metas de ahorro**: monto objetivo, fecha objetivo opcional,
  cuenta asociada, aportes que quedan registrados como gasto (categoría
  Ahorro) y como `savings_contributions`.
- **Vehículos**: gasto total y del mes, asociable a cualquier gasto
  (se mantiene de la versión anterior, no está en el Excel original
  pero lo agregué a pedido tuyo).

## Qué NO se implementó (a propósito)

Como acordamos: **audit_log** (historial de cambios), **attachments**
(adjuntar archivos) y **notifications** (notificaciones push) — bajo
valor para una app personal offline de un solo usuario.

## Estructura

```
finanzas_pwa/
├── index.html
├── manifest.json
├── service-worker.js
├── icons/
├── css/style.css
└── js/
    ├── idb.js        # IndexedDB: 22 tablas (keyPath "id" interno,
    │                    todos los demas campos calcan el Excel)
    ├── defaults.js     # siembra categorias/subcategorias/tags/settings
    │                     EXACTOS del Excel (verificado programaticamente)
    ├── calc.js          # saldos, amortizacion francesa, presupuestos,
    │                      corriente/diferido, vencimientos
    ├── ui.js             # helpers DOM + formato + enums
    ├── charts.js          # barra de progreso (sin libreria externa)
    ├── forms.js            # Cuenta, Vehiculo, Movimiento, Deuda (+pago),
    │                         Impuesto (+pago), Presupuesto, Meta (+aporte)
    ├── render.js            # las 5 vistas
    ├── export.js             # CSV de movimientos
    └── app.js                 # controlador principal
```

## Cómo lo probé

Corrí la app completa en un navegador real (Chromium headless), cero
errores de consola en todo el flujo:
- Creación de cuenta bancaria y tarjeta de crédito.
- **Deuda con interés**: $1,000 al 12% anual a 6 meses → cuota
  $172.55 (verifiqué la fórmula de amortización francesa a mano:
  coincide exacto). Primera cuota: $10.00 de interés + $162.55 de
  capital → saldo $837.45 (exacto).
- Pago de cuota aplicado correctamente a la más antigua pendiente.
- Presupuesto de $50 en Alimentación + gasto de $60 → alerta "te
  pasaste — 120%" en Inicio y en Metas.
- Gasto de comida con detalle completo (tipo, momento, personas,
  lugar) + etiqueta "Trabajo" — quedó guardado y visible en
  Movimientos.
- Meta de ahorro + aporte de $100 → 10% de progreso mostrado
  correctamente.
- **Encontré y corregí un bug real durante las pruebas**: el campo
  opcional "Fecha objetivo" de una meta de ahorro se rellenaba solo
  con la fecha de hoy en vez de quedar vacío. Ya está arreglado y
  verificado.
- Exportación CSV: descarga con todos los campos correctos.
- Recargué la página: todos los datos persistieron.

## Instalación

Igual que siempre — subí la carpeta a GitHub Pages (o a la carpeta que
ya tengas), abrí la URL en Chrome del celular, menú (⋮) → "Instalar
app".

## Aviso sobre datos existentes

Como el nombre de la base de datos interna cambió (`misfinanzas` →
`financemanager`) y la estructura es distinta a la versión anterior,
**si ya habías cargado datos con la versión previa de la app, no se
van a migrar automáticamente** — esta es una base nueva, limpia, en el
mismo dispositivo. Si necesitás rescatar esos datos viejos, avisame
antes de reinstalar y armamos algo para exportarlos primero.

## Correcciones posteriores

- **Edición de deudas**: si todavía no pagaste ninguna cuota, editar
  monto/tasa/cuotas/fecha ahora **regenera el cronograma completo**
  automáticamente (antes el registro se guardaba pero la cuota y el
  saldo mostrados quedaban congelados del cronograma viejo, dando la
  falsa impresión de que "no se guardaba nada"). Si ya pagaste al
  menos una cuota, esos campos quedan bloqueados (con una nota
  explicando por qué) para no invalidar el historial de pagos, pero
  podés seguir editando nombre, acreedor, tipo, día de pago, cuenta y
  notas normalmente.
- **Corriente/Diferido de tarjetas ahora visible en "Deudas"**: antes
  solo se veía dentro de Cuentas. Ahora la pestaña Deudas tiene una
  sección "💳 Tarjetas de Crédito" con la deuda total, el próximo pago
  (monto + fecha) y el detalle de cada compra diferida — junto a
  Préstamos e Impuestos, como una vista completa de todo lo que debés.
- Se agregaron botones "Editar" explícitos en Cuentas, Deudas,
  Vehículos y Metas (antes había que tocar toda la tarjeta, que no era
  obvio).

## Segunda ronda de correcciones

- La sección "💳 Tarjetas de Crédito" en Deudas ahora tiene sus propios
  botones: **"+ Registrar compra"** (abre el formulario de gasto con
  la tarjeta ya seleccionada, mostrando de una el selector
  Corriente/Diferido), **"Registrar pago"** (transferencia para pagar
  la tarjeta, con la tarjeta ya precargada como destino), **"Editar"**
  y **"Eliminar"** (antes faltaba el botón de eliminar por completo en
  esta sección).

## Tercera ronda de correcciones

- **Editar movimientos**: en "Movimientos" no había forma de editar
  ninguna transacción ni transferencia, solo verla o eliminarla — si
  ingresabas un monto o categoría erróneos, la única salida era
  borrar y volver a cargar todo. Ahora cada movimiento tiene su botón
  "Editar", que recupera correctamente el monto, cuenta, categoría,
  etiquetas, detalle de comida (si aplica), y tipo de pago
  corriente/diferido (si es una compra de tarjeta).
- Corregí de paso un bug de orden: la lista de Movimientos comparaba
  el campo `id` de transacciones y transferencias como si fueran
  comparables, pero son contadores independientes de tablas distintas
  -- podía mostrar el orden cronológico incorrecto cuando había ambos
  tipos el mismo día. Ahora ordena por fecha de creación real.
- Sobre "solo permite 3 compras": probé registrar 6 compras diferidas
  seguidas en la misma tarjeta y las 6 se guardaron y mostraron bien,
  no encontré ningún límite. Es probable que la confusión viniera de
  no poder editar una compra mal cargada (ahora sí se puede). Si te
  sigue pasando avisame con más detalle -- qué mensaje o comportamiento
  ves exactamente al intentar la compra número 4.

## Cuarta corrección

- **Bug real encontrado por vos**: una compra diferida recién
  registrada mostraba "cuota 2/N" en vez de "cuota 1/N" (como si ya se
  hubiera facturado un pago que nunca se hizo). La causa: la función
  que cuenta "meses transcurridos" comparaba solo el número de mes
  calendario (ej. septiembre - agosto = 1), ignorando el día del mes.
  Una compra del 12 de agosto, vista el 7 de septiembre (todavía sin
  cumplir el mes completo), ya contaba como "1 mes pasado" solo porque
  cambió el número de mes en el calendario. Ahora se compara también
  el día del mes, así que un mes recién cuenta como transcurrido
  cuando se cumple la fecha exacta del aniversario mensual de la
  compra. Verificado: una compra hecha hoy ahora muestra "cuota 1/N"
  y el monto completo pendiente, correctamente.

## Quinta corrección (importante)

- **El service worker nunca actualizaba su versión de caché** desde la
  primera entrega -- por eso, aunque el código ya estaba corregido en
  el paquete descargable, tu teléfono seguía sirviendo el JavaScript
  viejo desde el cache offline. Subí la versión de cache
  (`misfinanzas-cache-v2`), lo que fuerza a descartar todo lo cacheado
  y traer los archivos nuevos la próxima vez que abras la app CON
  internet. **Importante**: después de instalar esta versión, abrí la
  app una vez con conexión a internet para que se actualice el cache;
  después va a seguir funcionando offline con la version nueva.
- **Bug real de corte/pago**: cuando el día de pago coincide
  exactamente con el día de corte (como tu tarjeta Diners, corte=pago),
  la comparación usaba `<=` en vez de `<`, lo que empujaba el pago un
  mes de más aunque el corte recién estuviera cerrando. Verificado con
  tu caso exacto (corte=pago=18, compra de hoy): ahora "Próximo pago"
  muestra correctamente este mes, no el siguiente.

## Sexta corrección

- **Compras corrientes ahora visibles en la tarjeta**: antes solo se
  listaban individualmente las compras diferidas (con su "↳"); las
  corrientes solo contaban para el total pero no aparecían en ningún
  detalle -- confirmado como bug real. Ahora cada compra corriente
  también aparece con su propia línea, en Cuentas y en Deudas.

## Septima entrega

- **Nueva sección "💳 Deuda" en Inicio**: muestra la deuda total
  (tarjetas + préstamos + impuestos pendientes) y cuánto vence
  específicamente este mes calendario, con el desglose por tipo
  (tarjetas, préstamos, impuestos) y su parte correspondiente a este
  mes cada uno.
- Sobre el reporte de "Patrimonio Neto sumando todo": probé la fórmula
  (activos - pasivos) con un escenario real -- banco con ingreso y
  gasto, más una tarjeta de crédito con deuda -- y calculó
  correctamente (no reproduje el error). Si te sigue pasando, pasame
  una captura o los montos exactos que estás viendo para investigar
  el caso puntual.

## Octava corrección (bug critico de carga)

- **"(a.date || "").localeCompare is not a function" al recargar**:
  en `computeUpcoming`, el proximo pago de una tarjeta se guardaba
  como objeto `Date` (no como texto), mientras que las deudas e
  impuestos guardaban la fecha como texto ("YYYY-MM-DD"). Al ordenar
  la lista combinada de vencimientos, si el primer elemento era el
  pago de una tarjeta, `.localeCompare` fallaba porque los objetos
  `Date` no tienen ese metodo. Esto rompia la carga completa de la
  app apenas hubiera una tarjeta con dia de pago configurado y un
  gasto reciente. Corregido: ahora todas las fechas en esa lista son
  texto de forma consistente. Verificado recargando la pagina con ese
  escenario exacto -- carga limpio, sin errores.

## Meses de gracia en compras diferidas

- Al registrar (o editar) un gasto con tarjeta en **Diferido**, aparece
  el campo **"Meses de gracia (0 si no hay)"** (0 a 36).
- Durante la gracia no se factura ninguna cuota: la cuota 1 empieza al
  terminar. El monto completo igual cuenta en la deuda total y en
  "Diferido pendiente".
- "Próximo pago" y "A pagar este mes" no incluyen la compra mientras
  esté en gracia; entra recién en el ciclo donde cae la cuota 1.
- En la tarjeta se ve: `en gracia (faltan 2 mes(es)) · cuota 1/6:
  $100.00/mes empieza 2027-01-09 · restan $600.00`. Después de la
  gracia: `cuota 1/6 ... (gracia 2m)`.
- La lista de Movimientos muestra `Diferido 6x (gracia 2m)` y el CSV
  tiene la nueva columna "Meses de Gracia".
- Las compras diferidas ya guardadas quedan con gracia 0 (sin cambios).
- Caché del service worker en v6: abrir la app con internet una vez.

## Detalle de próximos vencimientos (v7)
- En Inicio → "Próximos vencimientos", cada tarjeta y préstamo tiene un botón **Ver detalle**.
- **Tarjeta:** corte y fecha de pago, consumos corrientes, cuotas de diferidos y total del corte
  (y abonos ya hechos, si los hay). Por cada diferido: cuota de este mes (n de N), cuotas por
  pagar (incluida esta), total que falta y lo que quedará después del pago. También lista los
  diferidos en gracia y los consumos corrientes del corte.
- **Préstamo:** cuota del mes con capital e interés, cuotas pagadas y por pagar, total que falta
  (con los intereses), saldo de capital y fecha de la última cuota.
- Caché del service worker en v7: abrir la app con internet una vez.

## Actualizaciones automáticas (v8)
- El service worker ahora usa "red primero": con internet siempre carga la versión más nueva;
  sin conexión usa la copia guardada.
- Cuando se publica una versión nueva, la app se recarga sola una vez al abrirla.
- El número de versión se ve junto a "MisFinanzas" en la barra superior.
- Pasar de v6/v7 a v8 requiere abrir la app dos veces (la versión vieja todavía usaba la caché primero).

## Pestaña Activos (v9)
- Nueva pestaña **🏦 Activos** para lo que tenés afuera:
  - **Dinero prestado (me deben):** a quién, monto, interés acordado en $, fecha esperada de cobro y cobros parciales.
  - **Pólizas / depósitos a plazo:** institución, capital, tasa anual, plazo en días y retención sobre el interés.
    Interés simple base 360. Muestra la fecha de vencimiento y cuánto recibís. Botones Marcar cobrada y Renovar
    (con o sin capitalizar el interés).
  - **Inversiones:** monto inicial, aportes, retiros y actualización del valor actual; calcula ganancia o pérdida y %.
  - **Otros activos:** valor estimado (moto, terreno, equipo…).
- Los activos suman al **Patrimonio neto** del Inicio.
- Las pólizas por vencer y los cobros esperados (30 días o atrasados) aparecen en **Próximos vencimientos**.
- No mueven el saldo de las cuentas bancarias.
- La base de datos pasa a versión 2 (solo agrega tablas nuevas; los datos existentes no se tocan).

## Aumentar deuda (v10)
- En cada préstamo de la pestaña Activos hay un botón **+ Aumentar deuda** para sumar lo que te deben
  (otro préstamo a la misma persona, intereses, mora). Tiene fecha y nota, y queda en el Historial.
- La tarjeta muestra prestado + interés + aumentos = total, lo cobrado y lo que falta.
- Si un préstamo ya estaba cobrado completo, al aumentarlo vuelve a la lista de pendientes.
