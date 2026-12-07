-- ============================================================================
-- 003_alcance_envio.sql
-- Alcance de envío de las subastas + envío del ganador + pasarela Stripe.
--
-- Alcance (elige el subastador al publicar):
--   - Internacional    : se puede recibir en cualquier país.
--   - NacionalTodo     : solo en un país (pais_envio), todo su territorio.
--   - NacionalRegiones : solo ciertas regiones/municipios de un país
--                        (tabla subasta_zonas_envio).
--
-- El ganador define su dirección de entrega en envios_pedidos; el backend
-- valida que respete el alcance de la subasta.
--
-- Pagos: columnas para la pasarela Stripe (modo test o live según la key
-- configurada en el .env del backend).
--
-- Ejecutar UNA VEZ en Supabase (SQL Editor). Es idempotente (IF NOT EXISTS).
-- ============================================================================

ALTER TABLE public.subastas
  ADD COLUMN IF NOT EXISTS alcance_envio character varying(20)
    NOT NULL DEFAULT 'Internacional',
  ADD COLUMN IF NOT EXISTS pais_envio character varying(100);

COMMENT ON COLUMN public.subastas.alcance_envio IS 'Alcance del envío: Internacional | NacionalTodo | NacionalRegiones';
COMMENT ON COLUMN public.subastas.pais_envio IS 'País al que se puede enviar (obligatorio en modos nacionales)';

-- ---------------------------------------------------------------------------
-- Zonas de envío específicas (departamentos/regiones o municipios)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.subasta_zonas_envio (
  id_zona    bigserial PRIMARY KEY,
  id_subasta bigint       NOT NULL REFERENCES public.subastas (id_subasta) ON DELETE CASCADE,
  tipo       character varying(10) NOT NULL,      -- 'Region' | 'Ciudad'
  codigo     character varying(30)  NOT NULL,    -- Region: código GeoNames (p.ej. ANT) · Ciudad: "ANT:Medellín"
  nombre     character varying(160) NOT NULL,    -- Etiqueta visible (p.ej. "Antioquia" / "Medellín (Antioquia)")
  lat        double precision,
  lng        double precision,
  created_at timestamp with time zone DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_zonas_envio_subasta ON public.subasta_zonas_envio (id_subasta);
CREATE INDEX IF NOT EXISTS idx_zonas_envio_codigo ON public.subasta_zonas_envio (id_subasta, tipo, codigo);

COMMENT ON TABLE public.subasta_zonas_envio IS 'Regiones (departamentos) o municipios a los que se envía cuando alcance_envio = NacionalRegiones';

-- ---------------------------------------------------------------------------
-- Envío definido por el ganador (validado contra el alcance de la subasta)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.envios_pedidos (
  id_envio         bigserial PRIMARY KEY,
  id_subasta       bigint      NOT NULL UNIQUE REFERENCES public.subastas (id_subasta) ON DELETE CASCADE,
  id_comprador     uuid        NOT NULL REFERENCES public.usuarios (id_usuario) ON DELETE CASCADE,
  pais             character varying(100) NOT NULL,
  region_codigo    character varying(20)  NOT NULL,
  region_nombre    character varying(150) NOT NULL,
  ciudad           character varying(150) NOT NULL,
  direccion        character varying(300) NOT NULL,
  estado           character varying(20)  NOT NULL DEFAULT 'Definido',
  fecha_definicion timestamp with time zone DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_envios_comprador ON public.envios_pedidos (id_comprador);

COMMENT ON TABLE public.envios_pedidos IS 'Dirección de entrega elegida por el ganador; única por subasta';

-- ---------------------------------------------------------------------------
-- Pagos: pasarela Stripe (además de la simulada)
-- ---------------------------------------------------------------------------
ALTER TABLE public.pagos
  ADD COLUMN IF NOT EXISTS pasarela character varying(20) NOT NULL DEFAULT 'Simulada',
  ADD COLUMN IF NOT EXISTS stripe_intent_id character varying(100),
  ADD COLUMN IF NOT EXISTS modo_pasarela character varying(10);

COMMENT ON COLUMN public.pagos.pasarela IS 'Pasarela usada: Simulada | Stripe';
COMMENT ON COLUMN public.pagos.stripe_intent_id IS 'PaymentIntent de Stripe asociado al pago';
COMMENT ON COLUMN public.pagos.modo_pasarela IS 'test | live — depende de la key configurada en el backend';
