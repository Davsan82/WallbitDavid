# Wallbit David

Panel personal y privado de solo lectura. Permite consultar saldos, movimientos, posiciones, subidas y caídas en una selección de mercado, alertas de precio, estimaciones de compras y cierres mensuales. La interfaz está en español.

## Iniciar la app

Requiere Node.js 24 o superior y una cuenta Wallbit con una clave con permiso `read`. No hay dependencias de npm que instalar.

```sh
npm run setup
npm start
```

Abre [http://127.0.0.1:3000](http://127.0.0.1:3000). El asistente crea un usuario para esta instalación. Después de iniciar sesión, pega tu clave de Wallbit en **Configuración → Conectar cuenta**. Puedes revocar la clave desde Wallbit o desconectarla del panel en cualquier momento.

La aplicación usa una sola cuenta por instalación. `.env` contiene el correo, el hash de la contraseña y la clave de cifrado de la instalación. La clave API de Wallbit se cifra antes de guardarla en SQLite, y no se entrega al navegador después de conectar. Conserva una copia privada de `.env` y de la base de datos si quieres poder restaurar tus datos. Reemplazar la clave con otra distinta o desconectar borra del panel los saldos históricos y las etiquetas privadas de movimientos.

## Qué muestra cada vista

- **Resumen y portafolio.** Saldos por moneda, conversiones indicativas a USD, posiciones, valor estimado y concentración. La evolución empieza con la primera sincronización. El impacto de precio por posición compara las dos últimas capturas con la cantidad anterior. Es una aproximación separada de los depósitos y retiros.
- **Movimientos y reportes.** Filtros por moneda, estado y fechas, categorías editables, resumen mensual por moneda y exportación CSV. Los aportes netos se informan cuando Wallbit devuelve los tipos de transferencia interna reconocidos. Los montos sin categoría financiera no se agregan a ingresos o gastos. La exportación admite hasta 1.250 movimientos en un mes.
- **Mercados.** Selección inicial de 20 símbolos, filtros para acciones y ETFs, variaciones de 1, 7 y 30 días, búsqueda en el catálogo de Wallbit, costos de ETFs seleccionados y simulador. Las cotizaciones y comisiones del simulador son indicativas. La aplicación no envía órdenes ni transferencias.
- **Seguimiento.** Agrega hasta 25 símbolos. Las alertas se registran dentro del panel cuando un precio observado alcanza el umbral. El servidor actualiza datos cada 20 minutos mientras está en marcha. También puedes usar **Actualizar**.

## Cierres históricos opcionales

La app guarda el último precio observado de cada día al sincronizar con Wallbit. Los rankings basados en estas capturas son aproximados y se etiquetan como tales. Para obtener históricos ajustados, configura `MASSIVE_API_KEY` en `.env`. El servidor carga fechas en segundo plano a razón de una solicitud por minuto y mantiene los cierres de su selección y tu lista de seguimiento. Según la antigüedad disponible, puede tardar algunos minutos en mostrar todos los períodos. El universo de la pantalla se identifica como una selección, y no representa el mercado completo.

- [API pública de Wallbit](https://developer.wallbit.io/docs/api-reference/introduction)
- [Cierres diarios ajustados de Massive](https://massive.com/docs/rest/stocks/aggregates/daily-market-summary)

## Alojamiento y verificación

Para uso local, conserva el enlace de loopback. Para una instalación privada en un VPS o contenedor, define `APP_ORIGIN=https://tu-dominio`, configura HTTPS en un proxy inverso y conserva el archivo de SQLite en un volumen persistente. Puedes definir `HOST=0.0.0.0` dentro de una red privada de contenedores si el proxy necesita conectarse a otro contenedor. Al configurar HTTPS la cookie se envía con `Secure`.

```sh
npm test
```

El test funcional simula las respuestas de Wallbit en un servidor HTTP local y comprueba login, conexión cifrada, consultas, límites, seguimiento, categorías, exportación y desconexión. Los tests de datos comprueban comparaciones de precios y valoraciones incompletas.
