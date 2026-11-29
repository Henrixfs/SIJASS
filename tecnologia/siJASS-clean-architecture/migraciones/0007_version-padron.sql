-- Up Migration
-- Marca de versión del padrón por JASS para la caché del listado (s2c-cache-padron).
--
-- La marca cambia, en la misma transacción, cada vez que cambia algo de lo que el listado se calcula
-- (asociado, membresia, cuota, pago), venga el cambio de donde venga. Los disparadores son
-- diferidos: la fila de la marca se bloquea solo al confirmar, después de todos los bloqueos que la
-- operación ya tiene, así que no forma ciclos de espera con ellos.
--
-- Es un UUID y no un contador: al restaurar un respaldo, o al revertir y reaplicar, no se repiten
-- marcas ya usadas como clave de caché. Una tabla nueva que afecte al listado necesita su disparador.
--
-- Migración aditiva. Sin IF NOT EXISTS: aplicar -> revertir -> aplicar solo termina bien si la
-- reversión elimina todo lo que esta migración crea.

CREATE TABLE version_padron (
  -- Sin clave foránea: solo la escriben los disparadores, con una JASS que ya referencian esas filas.
  jass_id      uuid NOT NULL,
  marca        uuid NOT NULL DEFAULT gen_random_uuid(),
  -- Transacción que puso la marca: una operación que toca miles de filas la cambia una sola vez.
  transaccion  xid8 NOT NULL DEFAULT pg_current_xact_id(),
  CONSTRAINT version_padron_pkey PRIMARY KEY (jass_id)
);

-- La aplicación solo la lee, y solo la de la JASS de la transacción.
ALTER TABLE version_padron ENABLE ROW LEVEL SECURITY;
CREATE POLICY aislamiento_jass ON version_padron
  USING (jass_id = nullif(current_setting('app.jass_id', true), '')::uuid);
REVOKE ALL ON version_padron FROM sijass_app;
GRANT SELECT ON version_padron TO sijass_app;

-- SECURITY DEFINER: escribe la marca como propietario, aunque la transacción corra como sijass_app.
CREATE FUNCTION cambiar_version_padron() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  afectada uuid;
BEGIN
  IF TG_OP = 'DELETE' THEN
    afectada := OLD.jass_id;
  ELSE
    afectada := NEW.jass_id;
  END IF;
  -- Las membresías de plataforma no tienen JASS.
  IF afectada IS NULL THEN
    RETURN NULL;
  END IF;
  INSERT INTO version_padron AS v (jass_id) VALUES (afectada)
    ON CONFLICT (jass_id) DO UPDATE SET marca = gen_random_uuid(), transaccion = pg_current_xact_id()
    WHERE v.transaccion <> pg_current_xact_id();
  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER asociado_version_padron
  AFTER INSERT OR UPDATE OR DELETE ON asociado
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION cambiar_version_padron();
CREATE CONSTRAINT TRIGGER membresia_version_padron
  AFTER INSERT OR UPDATE OR DELETE ON membresia
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION cambiar_version_padron();
CREATE CONSTRAINT TRIGGER cuota_version_padron
  AFTER INSERT OR UPDATE OR DELETE ON cuota
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION cambiar_version_padron();
CREATE CONSTRAINT TRIGGER pago_version_padron
  AFTER INSERT OR UPDATE OR DELETE ON pago
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION cambiar_version_padron();

-- Las JASS que ya existen parten con una marca.
INSERT INTO version_padron (jass_id) SELECT id FROM jass;

-- Down Migration
DROP TRIGGER pago_version_padron ON pago;
DROP TRIGGER cuota_version_padron ON cuota;
DROP TRIGGER membresia_version_padron ON membresia;
DROP TRIGGER asociado_version_padron ON asociado;
DROP FUNCTION cambiar_version_padron();
DROP TABLE version_padron;
