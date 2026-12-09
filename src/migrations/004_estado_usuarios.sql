ALTER TABLE public.usuarios ADD COLUMN IF NOT EXISTS motivo_estado text;
ALTER TABLE public.usuarios ADD COLUMN IF NOT EXISTS fecha_estado timestamptz;
ALTER TABLE public.apelaciones ADD COLUMN IF NOT EXISTS respuesta text;
ALTER TABLE public.apelaciones ADD COLUMN IF NOT EXISTS fecha_resolucion timestamptz;
