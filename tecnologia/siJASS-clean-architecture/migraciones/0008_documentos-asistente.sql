-- Up Migration
-- Documentos propios de cada JASS para el asistente (s2e-documentos-asistente, design.md D2).
-- Se guarda el texto por página, no el archivo. Migración aditiva: no modifica tablas existentes.
-- Sin IF NOT EXISTS: aplicar -> revertir -> aplicar solo termina bien si la reversión elimina todo
-- lo que esta migración crea.

CREATE TABLE documento_asistente (
  id             uuid        NOT NULL,
  jass_id        uuid        NOT NULL,
  titulo         text        NOT NULL,
  formato        text        NOT NULL,
  -- Lista de {numero, texto}: solo las páginas con texto, con su número original.
  paginas        jsonb       NOT NULL,
  -- Caracteres de las páginas utilizables: cuentan para el tope de la biblioteca.
  caracteres     integer     NOT NULL,
  sha256         text        NOT NULL,
  subido_por     uuid        NOT NULL,
  subido_en      timestamptz NOT NULL,
  CONSTRAINT documento_asistente_pkey PRIMARY KEY (id),
  CONSTRAINT documento_asistente_jass_fkey FOREIGN KEY (jass_id) REFERENCES jass (id),
  CONSTRAINT documento_asistente_usuario_fkey FOREIGN KEY (subido_por) REFERENCES usuario (id),
  CONSTRAINT documento_asistente_archivo_key UNIQUE (jass_id, sha256),
  CONSTRAINT documento_asistente_titulo_check CHECK (length(btrim(titulo)) BETWEEN 1 AND 150),
  CONSTRAINT documento_asistente_formato_check CHECK (formato IN ('pdf', 'txt')),
  CONSTRAINT documento_asistente_paginas_check CHECK (jsonb_typeof(paginas) = 'array' AND jsonb_array_length(paginas) BETWEEN 1 AND 200),
  CONSTRAINT documento_asistente_caracteres_check CHECK (caracteres BETWEEN 1 AND 200000),
  CONSTRAINT documento_asistente_hash_check CHECK (sha256 ~ '^[0-9a-f]{64}$')
);

-- El rol de la aplicación no actualiza documentos: se cargan o se eliminan.
GRANT SELECT, INSERT, DELETE ON documento_asistente TO sijass_app;
REVOKE UPDATE ON documento_asistente FROM sijass_app;

-- Seguridad por filas: solo se ve y se escribe la JASS de la transacción.
ALTER TABLE documento_asistente ENABLE ROW LEVEL SECURITY;
CREATE POLICY aislamiento_jass ON documento_asistente
  USING (jass_id = nullif(current_setting('app.jass_id', true), '')::uuid)
  WITH CHECK (jass_id = nullif(current_setting('app.jass_id', true), '')::uuid);

-- Down Migration
-- Borra los documentos cargados: con datos reales, respaldar antes.

DROP POLICY aislamiento_jass ON documento_asistente;
REVOKE SELECT, INSERT, DELETE ON documento_asistente FROM sijass_app;
DROP TABLE documento_asistente;
