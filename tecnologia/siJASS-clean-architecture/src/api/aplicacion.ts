import { Module, type DynamicModule, type INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { NextFunction, Request, Response } from 'express';
import { existsSync } from 'node:fs';
import { join, sep } from 'node:path';
import type { Casos } from '../aplicacion/casos.js';
import { CASOS } from './comun.js';
import { CONTROLADORES } from './controladores.js';
import { montarDocumentacion } from './documentacion.js';
import { FiltroErrores, GuardiaAcceso } from './guardia-y-filtro.js';

@Module({})
class ModuloApi {
  static con(casos: Casos): DynamicModule {
    return { module: ModuloApi, controllers: CONTROLADORES, providers: [{ provide: CASOS, useValue: casos }] };
  }
}

export interface OpcionesAplicacion {
  readonly casos: Casos;
  readonly origenesPermitidos?: readonly string[];
  /** Carpeta de la interfaz construida; si existe, la API la sirve con respaldo a `index.html`. */
  readonly directorioWeb?: string;
  /** Contrato OpenAPI; si existe, la API publica Swagger UI en `/docs`. */
  readonly archivoOpenapi?: string;
  readonly registrar?: (mensaje: string) => void;
  /** Con `true` Express usa `X-Forwarded-For` (un salto) para el origen; solo detrás de un proxy propio. */
  readonly confiarEnProxy?: boolean;
}

/** Cabeceras seguras en toda respuesta y `Cache-Control: no-store` en la API. */
function cabecerasSeguras(solicitud: Request, respuesta: Response, siguiente: NextFunction): void {
  respuesta.setHeader('X-Content-Type-Options', 'nosniff');
  respuesta.setHeader('X-Frame-Options', 'DENY');
  respuesta.setHeader('Referrer-Policy', 'no-referrer');
  if (solicitud.path.startsWith('/v1/')) respuesta.setHeader('Cache-Control', 'no-store');
  siguiente();
}

/**
 * Tiempos de conexión compatibles con el balanceador (`s3b`): el ALB mantiene viva una conexión
 * ociosa 60 s; si Node la cerrara antes (su valor por omisión es 5 s), el ALB podría reutilizar un
 * socket ya cerrado y responder 502. Node debe esperar más que el ALB, y las cabeceras un poco más.
 */
export const TIEMPOS_CONEXION = { keepAliveMs: 65_000, cabecerasMs: 66_000 } as const;

export function ajustarTiemposDeConexion(servidor: { keepAliveTimeout: number; headersTimeout: number }): void {
  servidor.keepAliveTimeout = TIEMPOS_CONEXION.keepAliveMs;
  servidor.headersTimeout = TIEMPOS_CONEXION.cabecerasMs;
}

/**
 * Construye la aplicación NestJS sin ponerla a escuchar (las pruebas HTTP usan `listen(0)`).
 * Los casos de uso llegan ya construidos: el dominio y la aplicación no conocen a Nest.
 */
export async function crearAplicacion(opciones: OpcionesAplicacion): Promise<INestApplication> {
  const app = await NestFactory.create<NestExpressApplication>(ModuloApi.con(opciones.casos), {
    logger: ['error', 'warn'],
    bodyParser: true,
    // Con conexiones ociosas de 65 s, `close()` esperaría a que expiren: al cerrar se cortan.
    forceCloseConnections: true,
  });
  app.disable('x-powered-by');
  ajustarTiemposDeConexion(app.getHttpServer());
  if (opciones.confiarEnProxy === true) app.set('trust proxy', 1);
  app.useBodyParser('json', { limit: '100kb' });
  // Fotos de incidencias (s1f) y documentos del asistente (s2e): el cuerpo llega como Buffer; más de 5 MiB responde 413.
  app.useBodyParser('raw', { type: ['image/jpeg', 'image/png', 'application/pdf', 'text/plain'], limit: '5mb' });
  app.use(cabecerasSeguras);
  app.useGlobalGuards(new GuardiaAcceso(opciones.casos));
  app.useGlobalFilters(new FiltroErrores(opciones.casos, opciones.registrar));
  if (opciones.origenesPermitidos && opciones.origenesPermitidos.length > 0) {
    app.enableCors({ origin: [...opciones.origenesPermitidos], methods: ['GET', 'POST', 'PUT', 'DELETE'], allowedHeaders: ['Authorization', 'Content-Type', 'Idempotency-Key', 'If-Match'] });
  }
  // Antes del respaldo de la SPA: `/docs` no es una ruta de la interfaz.
  montarDocumentacion(app, opciones.archivoOpenapi);
  if (opciones.directorioWeb && existsSync(join(opciones.directorioWeb, 'index.html'))) {
    const raiz = opciones.directorioWeb;
    // Caché estática (s1e, D2): los archivos de /assets/ llevan hash en el nombre, así que son
    // inmutables; todo lo demás (index.html, favicon) se revalida siempre.
    // `cacheControl: false` (de serve-static) evita el `max-age` automático; lo fija `setHeaders`.
    const opcionesEstaticas = {
      index: false,
      etag: true,
      cacheControl: false,
      setHeaders: (respuesta: Response, ruta: string) => {
        const inmutable = ruta.split(sep).join('/').includes('/assets/');
        respuesta.setHeader('Cache-Control', inmutable ? 'public, max-age=31536000, immutable' : 'no-cache');
      },
    };
    app.useStaticAssets(raiz, opcionesEstaticas as Parameters<typeof app.useStaticAssets>[1]);
    // Respaldo de la SPA: un GET que no sea API ni /assets/ devuelve index.html (un /assets/ inexistente es 404).
    app.use((solicitud: Request, respuesta: Response, siguiente: NextFunction) => {
      if (solicitud.method !== 'GET' || solicitud.path.startsWith('/v1/') || solicitud.path.startsWith('/assets/') || solicitud.path.startsWith('/docs')) return siguiente();
      respuesta.setHeader('Cache-Control', 'no-cache');
      respuesta.sendFile(join(raiz, 'index.html'));
    });
  }
  await app.init();
  return app;
}
