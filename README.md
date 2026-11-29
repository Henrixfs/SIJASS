# SIJASS — Sistema Inteligente de Gestión y Monitoreo de Agua para JASS

**Análisis y diseño arquitectónico** · Curso **IS-488 Arquitectura de Software**
Universidad Nacional de San Cristóbal de Huamanga — Escuela Profesional de Ingeniería de Sistemas

**Autor:** Flores Saras, Henry Josue (27220123)

**Docente:** Ing. Lizbeth Jaico Quispe

Ayacucho, Perú — 2026

> **Estado del proyecto:** documentación de arquitectura (diseño propuesto) y un prototipo de dominio en TypeScript. SIJASS no es todavía una aplicación desplegada, no es una solución sanitaria certificada y no incluye IA validada en campo.

---

## Descripción

SIJASS es una solución de software para las **Juntas Administradoras de Servicios de Saneamiento (JASS)** de la región Ayacucho, organizaciones comunales que administran el agua potable en el ámbito rural.

El sistema atiende dos necesidades:

1. **Trazabilidad de las mediciones de cloro residual**, hoy anotadas en cuadernos: quién midió, cuándo, en qué reservorio, con qué método y qué correcciones se hicieron.
2. **Digitalización del control de asociados, cuotas y pagos**, que también se lleva en registros físicos.

Como los reservorios suelen estar en zonas sin cobertura, el registro de mediciones funciona **sin conexión** y se sincroniza después. La inteligencia artificial del MVP es un **asistente documental RAG** que responde preguntas sobre documentos técnicos aprobados, citando sus fuentes.

### Cambio de alcance (octubre de 2026)

La versión anterior proponía estimar el cloro con visión artificial a partir de fotografías del reactivo DPD. Esa capacidad **se retira del MVP** porque no existe un dataset etiquetado ni una referencia instrumental que permita entrenarla y validarla. En su lugar:

- el operador obtiene la lectura con el procedimiento de campo establecido y la **registra manualmente**; la fotografía es evidencia opcional;
- la IA del MVP es un **asistente RAG** con un modelo preentrenado, que cita documento, versión y página, o se abstiene;
- la detección de anomalías, el análisis predictivo y la estimación fotográfica pasan a etapas futuras condicionadas a datos suficientes.

Ver [estrategia de IA sin dataset](docs/06-estrategia-ia/estrategia-ia-sin-dataset.md).

---

## Alcance del MVP

| Capacidad | Modo | Restricción clave |
|---|---|---|
| JASS, reservorios, usuarios y roles | En línea | Autorización por rol y JASS en el servidor |
| Asociados, cuotas, pagos y morosidad | **Solo en línea** | Sin pagos ni conciliación sin conexión |
| Registro manual de mediciones con foto opcional | En línea y sin conexión | El sistema no infiere concentraciones de imágenes |
| Correcciones auditables | En línea y sin conexión | Se conserva el valor original; conflictos explícitos |
| Sincronización de mediciones | Diferida | UUID por operación e idempotencia transaccional |
| Historial, reportes y validaciones determinísticas | En línea | Las advertencias no son dictamen sanitario |
| Asistente documental RAG | **Solo en línea** | Citas verificables, abstención sin evidencia, sin escrituras |

Detalle en [alcance y hoja de ruta](docs/00-alcance-y-roadmap.md).

**Límite sanitario:** SIJASS apoya el registro, la consulta y la revisión humana. No certifica la potabilidad ni genera instrucciones de tratamiento o dosificación química.

---

## Arquitectura objetivo

> **Monolito modular NestJS** con **Clean Architecture** + **PWA React** con registro de mediciones sin conexión + **servicio RAG Python/FastAPI** en línea, comunicados mediante **API REST/JSON** documentada con OpenAPI.

```mermaid
flowchart TB
  U[Operador, tesorero y consejo] --> W[PWA React + TypeScript + Vite]
  W --> LOCAL[(Dexie / IndexedDB)]
  W -->|HTTPS · REST/JSON| API[API NestJS · monolito modular]
  M[Cliente móvil futuro] -. mismo contrato OpenAPI .-> API
  API --> DB[(PostgreSQL)]
  API -->|red interna| RAG[Servicio RAG · Python + FastAPI]
  RAG --> V[(pgvector · sujeto a evaluación)]
  RAG --> LLM[Modelo de lenguaje preentrenado configurable]
```

### Stack tecnológico

| Componente | Tecnología | Estado |
|---|---|---|
| Frontend | React + TypeScript + Vite | Diseño propuesto |
| PWA | `vite-plugin-pwa` + Workbox | Diseño propuesto |
| Persistencia local | Dexie + IndexedDB | Diseño propuesto |
| Backend | Node.js + NestJS, monolito modular con Clean Architecture | Diseño propuesto |
| Comunicación | API REST/JSON sobre HTTPS con OpenAPI | Diseño propuesto |
| Base de datos central | PostgreSQL | Diseño propuesto |
| Servicio de IA | Python + FastAPI (asistente RAG) | Diseño propuesto |
| Recuperación documental | PostgreSQL + pgvector | Sujeto a evaluación |
| Modelo de lenguaje | Preentrenado y configurable | Proveedor por decidir |
| Clientes móviles | React Native, Capacitor, Flutter u otra alternativa | Futuro |
| Dominio de referencia y API | TypeScript con pruebas `node:test`; NestJS 12 | Prototipo |

### Drivers dominantes

| Driver | Consecuencia arquitectónica |
|---|---|
| **DA01** — Captura sin conexión | PWA con Dexie/IndexedDB, cola local visible y sincronización idempotente |
| **DA02** — Ausencia de dataset DPD | Registro manual; visión artificial solo como investigación futura |
| **DA05** — Equipo pequeño | Monolito modular en lugar de microservicios |
| **DA06** — Varias JASS | Autorización por recurso y aislamiento entre organizaciones |
| **DA10/DA11** — Información confiable e IA segura | RAG con corpus aprobado, citas, abstención y sin escrituras |

---

## Estructura del repositorio

```text
.
├── README.md
├── docs/
│   ├── 00-alcance-y-roadmap.md                  # Alcance MVP, estados, hoja de ruta y deuda técnica
│   ├── 01-analisis-de-sistema/
│   │   ├── 01-actores.md                        # Actores y matriz RBAC
│   │   ├── 02-historias-del-usuario.md          # HU01–HU13
│   │   ├── 03-requisitos-funcionales.md         # RF01–RF15
│   │   ├── 04-atributos-de-calidad.md           # RNF01–RNF10
│   │   ├── 05-restricciones.md                  # RC01–RC14 y marco normativo
│   │   ├── 06-driver-arquitectonicos.md         # DA01–DA12
│   │   ├── 07-decisiones-arquitectonicas.md     # ADR-001–ADR-015
│   │   └── 08-escenarios-atributos-calidad.md   # EC-01–EC-12
│   ├── 02-arquitectura-software/
│   │   ├── arquitectura-inicial.md              # Visión general, stack y despliegue
│   │   ├── componentes-arquitectonicos.md       # Catálogo de componentes
│   │   ├── enfoque-arquitectonico.md            # Clean Architecture pragmática
│   │   └── estilo-arquitectonico.md             # Estilos combinados y fallos
│   ├── 03-diseno-de-software/diseno-interno/
│   │   ├── diseno-interno-de-modulos.md         # Módulos, sincronización, RAG, contratos HTTP
│   │   ├── patrones-de-diseno.md                # Patrones de diseño
│   │   └── principios-de-diseno.md              # Principios SOLID
│   ├── 04-modelo-c4/                            # Niveles 1 a 4 del modelo C4
│   ├── 05-trazabilidad-y-validacion/
│   │   ├── matriz-trazabilidad.md               # HU → RF → RNF → DA → ADR → pruebas
│   │   └── plan-pruebas.md                      # PT01–PT25
│   ├── 06-estrategia-ia/
│   │   └── estrategia-ia-sin-dataset.md         # Asistente RAG y evolución de la IA
│   └── 07-evaluacion-final/
│       ├── rubrica-trabajo-final.md             # Los 16 criterios oficiales (C01–C16)
│       └── matriz-cumplimiento.md               # Estado y evidencia por criterio
├── scripts/
│   └── verificar-docs.mjs                       # Verificación de enlaces e identificadores
└── tecnologia/
    ├── siJASS-clean-architecture/               # Dominio, persistencia y API NestJS (prototipo)
    ├── sijass-web/                              # Interfaz React: personal y portal del asociado
    └── e2e/                                     # Pruebas E2E con Playwright
```

---

## Documentación

| Etapa | Documento | Contenido |
|---|---|---|
| 0 | [Alcance y hoja de ruta](docs/00-alcance-y-roadmap.md) | Estados, MVP, etapas, deuda técnica y decisiones abiertas |
| 1 | [Actores](docs/01-analisis-de-sistema/01-actores.md) | 8 actores y matriz de permisos |
| 2 | [Historias de usuario](docs/01-analisis-de-sistema/02-historias-del-usuario.md) | 13 historias priorizadas con MoSCoW |
| 3 | [Requisitos funcionales](docs/01-analisis-de-sistema/03-requisitos-funcionales.md) | 15 requisitos con criterios verificables |
| 4 | [Atributos de calidad](docs/01-analisis-de-sistema/04-atributos-de-calidad.md) | 10 atributos con medidas propuestas |
| 5 | [Restricciones](docs/01-analisis-de-sistema/05-restricciones.md) | 14 restricciones y marco normativo |
| 6 | [Drivers arquitectónicos](docs/01-analisis-de-sistema/06-driver-arquitectonicos.md) | 12 drivers |
| 7 | [Decisiones arquitectónicas](docs/01-analisis-de-sistema/07-decisiones-arquitectonicas.md) | 15 ADR con contexto, alternativas, consecuencias y estado |
| 8 | [Escenarios de calidad](docs/01-analisis-de-sistema/08-escenarios-atributos-calidad.md) | 12 escenarios evaluables |
| 9 | [Arquitectura inicial](docs/02-arquitectura-software/arquitectura-inicial.md) · [Componentes](docs/02-arquitectura-software/componentes-arquitectonicos.md) · [Enfoque](docs/02-arquitectura-software/enfoque-arquitectonico.md) · [Estilo](docs/02-arquitectura-software/estilo-arquitectonico.md) | Arquitectura de software |
| 10 | [Diseño interno](docs/03-diseno-de-software/diseno-interno/diseno-interno-de-modulos.md) · [Patrones](docs/03-diseno-de-software/diseno-interno/patrones-de-diseno.md) · [SOLID](docs/03-diseno-de-software/diseno-interno/principios-de-diseno.md) | Diseño de software |
| 11 | [C4 nivel 1](docs/04-modelo-c4/Nivel1-Diagrama-de-Contexto-del-Sistema.md) · [nivel 2](docs/04-modelo-c4/Nivel2-Diagrama-de-Contenedores.md) · [nivel 3](docs/04-modelo-c4/Nivel3-Diagrama-de-Componentes.md) · [nivel 4](docs/04-modelo-c4/Nivel4-Diagrama-de-Codigo.md) | Modelo C4 |
| 12 | [Matriz de trazabilidad](docs/05-trazabilidad-y-validacion/matriz-trazabilidad.md) · [Plan de pruebas](docs/05-trazabilidad-y-validacion/plan-pruebas.md) | Trazabilidad y validación |
| 13 | [Estrategia de IA](docs/06-estrategia-ia/estrategia-ia-sin-dataset.md) | RAG sin dataset propio |
| 14 | [Rúbrica del trabajo final](docs/07-evaluacion-final/rubrica-trabajo-final.md) · [Matriz de cumplimiento](docs/07-evaluacion-final/matriz-cumplimiento.md) | 16 criterios de evaluación y su estado real |
| — | [Prototipo](tecnologia/siJASS-clean-architecture/README.md) | Código de dominio existente |

---

## Estado de implementación

| Artefacto | Estado |
|---|---|
| Requisitos, decisiones y diagramas | Diseño propuesto; pendiente de validación con usuarios reales |
| Dominio de medición manual de cloro, registro idempotente y persistencia en PostgreSQL (adaptadores en memoria y PostgreSQL con una misma batería de contrato) | Prototipo; sin correcciones (RF08), advertencias (RF15), auditoría, usuarios ni API |
| Pruebas del prototipo | 73 pruebas unitarias y 52 de integración contra PostgreSQL 16. Con `retirar-node-20` (Node.js 22 como mínimo), el CI de `main` pasa `Prototipo` en Node.js 22, 24 y 26, `Documentación` e `Integración (PostgreSQL)`: [ejecución 43921573566](https://github.com/Henrixfs/SIJASS/actions/runs/43921573566) sobre el merge `03e6b9b` del [PR #7](https://github.com/Henrixfs/SIJASS/pull/7). Evidencia previa: [PR #3](https://github.com/Henrixfs/SIJASS/actions/runs/41888011941) (base reproducible) y [PR #5](https://github.com/Henrixfs/SIJASS/actions/runs/43899642952) (dominio y persistencia) |
| Acceso por perfiles, padrón, cuotas, pagos con reversa, portal del asociado y auditoría (API NestJS + interfaz React + PostgreSQL), de `s1b-acceso-cuotas-pagos` | Prototipo; **verificado en local el 2026-11-19** (256 pruebas unitarias, 215 de integración, 56 de interfaz y 5 E2E en navegador) y **en CI** ([PR #9](https://github.com/Henrixfs/SIJASS/pull/9), [ejecución](https://github.com/Henrixfs/SIJASS/actions/runs/44635444554), todos los jobs en verde); no desplegado |
| Reservorios y mediciones manuales de cloro por API e interfaz, de `s1c-reservorios-mediciones` | Prototipo; verificado en local el 2026-11-19 (278 pruebas unitarias, 245 de integración, 84 de interfaz y 7 E2E) y en CI ([ejecución](https://github.com/Henrixfs/SIJASS/actions/runs/44640749517)) |
| Asistente documental con citas, abstención y límite de dosis, con corpus de **EJEMPLO** (`s1d-asistente-tecnico`) | Prototipo; verificado en local el 2026-11-19 (393 pruebas unitarias, 264 de integración, 94 de interfaz y 9 E2E) y en CI ([ejecución](https://github.com/Henrixfs/SIJASS/actions/runs/44644551404)); sin corpus aprobado ni proveedor de modelo |
| Contrato OpenAPI, sonda de salud, caché estática, contenedor, verificación de despliegue y escenarios k6 (`s1e-despliegue-evidencia`) | Prototipo; verificado en local y en CI ([PR #12](https://github.com/Henrixfs/SIJASS/pull/12), commit `2a42eeb` (hoy `d85db0e`, tras un rebase), [ejecución 44651717598](https://github.com/Henrixfs/SIJASS/actions/runs/44651717598): `Prototipo` (Node 22, 24 y 26), `Documentación`, `Integración (PostgreSQL)`, `Interfaz y E2E (navegador)` e `Imagen del contenedor` en verde); **sin despliegue**: dominio, DNS, HTTPS real, CDN y hosting pendientes (ver [`docs/08-despliegue/`](docs/08-despliegue/despliegue-y-bloqueos.md)) |
| Caché opcional del listado del padrón en Redis (`s2c-cache-padron`, ADR-018) | Prototipo; verificado el 2026-11-29 en local y en CI ([PR #18](https://github.com/Henrixfs/SIJASS/pull/18), commit `940481d`); sin desplegar ([análisis](docs/07-evaluacion-final/analisis-bd-y-cache.md#8-caché-del-listado-del-padrón-adr-018)) |
| PWA, sincronización, servicio RAG FastAPI y despliegue real | No implementados |

La documentación se actualizó antes que el código: el prototipo **no satisface aún** los requisitos del MVP. Ver la [deuda técnica](docs/00-alcance-y-roadmap.md#6-deuda-técnica-conocida) y el [plan de pruebas](docs/05-trazabilidad-y-validacion/plan-pruebas.md).

---

## Verificación local

Requiere Node.js 22 o superior. Desde la raíz del repositorio:

```bash
node scripts/verificar-docs.mjs
```

Comprueba que los enlaces relativos de los `.md` resuelven, que los identificadores (HU, RF, RNF, ADR, PT, DT) existen en su documento fuente y que la [rúbrica](docs/07-evaluacion-final/rubrica-trabajo-final.md) y la [matriz de cumplimiento](docs/07-evaluacion-final/matriz-cumplimiento.md) conservan los criterios C01–C16. Termina con código distinto de 0 si encuentra un problema. Para el prototipo de dominio, véase su [README](tecnologia/siJASS-clean-architecture/README.md).

---

## Cómo ver los diagramas

Los diagramas están escritos en **Mermaid** dentro de los archivos `.md` y GitHub los renderiza automáticamente. También pueden visualizarse en [mermaid.live](https://mermaid.live).

---

## Referencias

- Bass, L., Clements, P., & Kazman, R. (2021). *Software Architecture in Practice* (4th ed.). Addison-Wesley.
- Brown, S. (2018). *The C4 model for visualising software architecture*. https://c4model.com
- Martin, R. C. (2017). *Clean Architecture: A Craftsman's Guide to Software Structure and Design*. Prentice Hall.
- Nygard, M. (2011). *Documenting architecture decisions*. https://cognitect.com/blog/2011/11/15/documenting-architecture-decisions
- Lewis, P. et al. (2020). *Retrieval-Augmented Generation for Knowledge-Intensive NLP Tasks*. NeurIPS 2020. https://arxiv.org/abs/2005.11401
- OWASP Foundation. (2024). *OWASP Top 10 for LLM Applications 2025*. https://genai.owasp.org/resource/owasp-top-10-for-llm-applications-2025/
- MDN Web Docs. *Storage quotas and eviction criteria*. https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria
- Ministerio de Salud. (2010). *D. S. N.° 031-2010-SA — Reglamento de la Calidad del Agua para Consumo Humano*. https://www.gob.pe/institucion/minsa/normas-legales/244805-031-2010-sa
- Ministerio de Salud. (2026). *R. M. N.° 568-2026-MINSA* — publicación del **proyecto** de un nuevo reglamento de calidad del agua (no es una norma aprobada). https://www.gob.pe/institucion/minsa/normas-legales/8274822-568-2026-minsa
- Ministerio de Justicia y Derechos Humanos. (2024). *D. S. N.° 016-2024-JUS — Reglamento de la Ley N.° 29733, Ley de Protección de Datos Personales*. https://www.gob.pe/institucion/smv/normas-legales/6426760-016-2024-jus
