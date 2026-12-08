
ALTER TABLE public.subastas
  ADD COLUMN IF NOT EXISTS pais character varying(100),
  ADD COLUMN IF NOT EXISTS region character varying(150),
  ADD COLUMN IF NOT EXISTS ciudad character varying(150),
  ADD COLUMN IF NOT EXISTS direccion character varying(300),
  ADD COLUMN IF NOT EXISTS latitud double precision,
  ADD COLUMN IF NOT EXISTS longitud double precision,
  ADD COLUMN IF NOT EXISTS radio_cobertura_km numeric(7, 2);

COMMENT ON COLUMN public.subastas.pais IS 'País de envío del lote (mínimo obligatorio si hay ubicación)';
COMMENT ON COLUMN public.subastas.region IS 'Región/departamento/estado de envío';
COMMENT ON COLUMN public.subastas.ciudad IS 'Ciudad/municipio de envío';
COMMENT ON COLUMN public.subastas.direccion IS 'Dirección exacta de recogida/envío (opcional)';
COMMENT ON COLUMN public.subastas.latitud IS 'Latitud WGS84 del punto de envío elegido en el mapa';
COMMENT ON COLUMN public.subastas.longitud IS 'Longitud WGS84 del punto de envío elegido en el mapa';
COMMENT ON COLUMN public.subastas.radio_cobertura_km IS 'Radio de cobertura del envío en km (se dibuja como círculo)';

CREATE INDEX IF NOT EXISTS idx_subastas_pais ON public.subastas (pais);
