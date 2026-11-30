## 1. Servidor

- [x] 1.1 Consultas `GET /v1/caja/resumen` y `GET /v1/pagos`, con permisos y aislamiento por JASS.
- [x] 1.2 Estado de cuenta sin leer las membresías de toda la JASS.
- [x] 1.3 Contrato OpenAPI y colección Postman.

## 2. Interfaz

- [x] 2.1 Resumen y «Cuotas y pagos» con las consultas nuevas; pagos por páginas.
- [x] 2.2 Cajón de cobro con buscador, persona confirmada, errores con reintento y relectura tras un rechazo.

## 3. Verificación

- [x] 3.1 Pruebas locales del 2026-11-29 (PostgreSQL 16): unitarias 639 de 639 (líneas 98,52 %); integración 462 de 462; caché con Redis 4 de 4; interfaz 179 de 179; tamaños de pantalla 23 de 23; extremo a extremo 15 de 15. Lint y compilación de API e interfaz, colección Postman y verificación documental correctos.
- [x] 3.2 Medición local del 2026-11-29 con 2 000 asociados, 6 000 cuotas y 666 pagos ficticios (`scripts/sembrar-carga.mjs`), API, base y Chrome en el mismo equipo. «+150 ms» retrasa cada solicitud a la API para simular la red. «Antes» es `cb9af9c`.

| Acción | Antes | Después | Antes, +150 ms | Después, +150 ms |
|---|---|---|---|---|
| Entrar a «Mi caja» | 70,2 s · 2 001 solicitudes | 1,5 s · 1 | 100,2 s · 2 001 | 2,0 s · 1 |
| Abrir «Asociados» | 67,4 s · 2 001 | 0,6 s · 1 | 102,2 s · 2 001 | 1,0 s · 1 |
| Abrir «Cuotas y pagos» | 69,3 s · 2 001 | 0,8 s · 2 | 101,1 s · 2 001 | 1,0 s · 2 |
| Abrir «Registrar pago» | 5,8 s · 2 000 personas dibujadas | 0,6 s · 6 | 5,9 s | 1,1 s |
| Buscar un DNI | sin buscador | 0,9 s | sin buscador | 1,4 s |
| Registrar un pago | no medido | 0,4 s | no medido | 1,0 s |

Tiempo del servidor, mediana de 7 con la versión nueva: resumen 187 ms, pagos 165 ms, padrón por páginas 231 ms, estado de cuenta 79 ms (antes 120 ms).

- [x] 3.3 Revisión en pantalla del Resumen, «Cuotas y pagos», la búsqueda y un cobro, sin errores en la consola; capturas del cobro a 360 y 1 440 px.
- [ ] 3.4 Medición en AWS tras desplegar.
